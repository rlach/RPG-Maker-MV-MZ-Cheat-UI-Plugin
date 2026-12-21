import { getCatalogDrawingContext } from '../../translate-engines/plugins/CatalogDrawingContext.js';
import {
    normalizeImageResourceUrl,
    originalBitmapImageUrl,
    rememberOriginalBitmapImageUrl,
} from '../ScreenDumpCollector.js';
import { ensureImageTranslationRuntime } from '../ImageTranslationRuntime.js';
import { normalizeVariableEscapeText, resolveReferenceName } from './VariableEscapeText.js';
import { installSaveMapNameDisplay } from './SaveMapNameDisplay.js';
import { createTranslationBatchManager } from '../../translate-engines/batch-manager/TranslationBatchManagerFactory.js';
import { installActorNameConditionTranslation } from './ActorNameConditions.js';
import { installActionEnemyIdentity } from './ActionEnemyIdentity.js';
import {
    isVariableDisplayContext,
    installVariableDisplayContexts,
} from './VariableDisplayContext.js';
import {
    installCommandTranslationHook,
    isTranslationActive,
} from '../CommandTranslationManager.js';
import { PLUGIN_TRANSLATOR_REGISTRY } from '../../translate-engines/plugins/PluginTranslatorRegistry.js';
import { createEncryptedImageLoader } from './TranslatedImageResource.js';

export const translateOnTheFlyRuntimeMethods = {
    setupTranslationHook() {
        const self = this;
        installActorNameConditionTranslation(self);
        installActionEnemyIdentity();
        installVariableDisplayContexts(self);
        installSaveMapNameDisplay(self);

        let localeSetupAttempts = 0;
        const maxLocaleSetupAttempts = 20;
        const applyLocaleWithRetry = () => {
            localeSetupAttempts += 1;

            try {
                if (self._originalGameLocale === undefined) {
                    self._originalGameLocale = $dataSystem.locale;
                }
                $dataSystem.locale = self.targetLang || 'en';
                return;
            } catch (error) {
                if (localeSetupAttempts >= maxLocaleSetupAttempts) {
                    console.log(
                        '[TranslateOnTheFly] Failed to set $dataSystem.locale, continuing without it',
                        error
                    );
                    return;
                }
            }

            setTimeout(applyLocaleWithRetry, 1000);
        };

        setTimeout(applyLocaleWithRetry, 1000);

        // Name-input tables use the system locale. Keep UI localization while
        // allowing games with full-width passwords to retain their native table.
        if (typeof Window_NameInput !== 'undefined') {
            const table =
                Window_NameInput.prototype._translateOriginalTable ||
                Window_NameInput.prototype.table;
            Window_NameInput.prototype._translateOriginalTable = table;
            Window_NameInput.prototype.table = function (...args) {
                if (self.autoSwitchNameInputLanguage !== false) return table.apply(this, args);
                const locale = $dataSystem.locale;
                try {
                    $dataSystem.locale = self._originalGameLocale ?? locale;
                    return table.apply(this, args);
                } finally {
                    $dataSystem.locale = locale;
                }
            };
        }

        const markCurrentMessageAsEventOrigin = (kind, interpreter) => {
            if (!window.$gameMessage) {
                return;
            }

            const eventId =
                interpreter && typeof interpreter._eventId === 'number' ? interpreter._eventId : 0;

            $gameMessage._translateMessageOrigin = {
                source: 'event',
                kind,
                eventId,
                at: Date.now(),
            };
        };

        const clearCurrentMessageOrigin = () => {
            if (!window.$gameMessage) {
                return;
            }

            delete $gameMessage._translateMessageOrigin;
        };

        const isBattleSystemMessage = () => {
            if (!window.$gameMessage) {
                return false;
            }

            const inBattle = !!(
                window.$gameParty &&
                typeof $gameParty.inBattle === 'function' &&
                $gameParty.inBattle()
            );

            if (!inBattle) {
                return false;
            }

            const origin = $gameMessage._translateMessageOrigin;
            if (origin && origin.source === 'event') {
                return false;
            }

            const interpreter =
                typeof self.findMessageInterpreter === 'function'
                    ? self.findMessageInterpreter()
                    : null;
            if (interpreter && interpreter._waitMode === 'message') {
                return false;
            }

            return true;
        };

        const applyLifecycleTranslations = (trigger) => {
            const shouldApplyLifecycleCache =
                self.isTranslationEnabled() ||
                !!self.enableTranslation ||
                (typeof self.isNonOtfTranslationProcessActive === 'function' &&
                    self.isNonOtfTranslationProcessActive());

            if (!shouldApplyLifecycleCache) {
                return;
            }

            if (!self.batchManager) {
                self.batchManager = createTranslationBatchManager(self);
            }

            if (self.batchManager?.applyDataOnLifecycle) {
                self.batchManager.applyDataOnLifecycle({ trigger });
            }
        };

        const currentTitleScene = () => {
            const scene = globalThis.SceneManager?._scene;
            return typeof Scene_Title !== 'undefined' && scene instanceof Scene_Title
                ? scene
                : null;
        };

        const shouldReturnTranslatedVariableValue = () => {
            return (
                self.isTranslationEnabled() ||
                !!self.enableTranslation ||
                (typeof self.isNonOtfTranslationProcessActive === 'function' &&
                    self.isNonOtfTranslationProcessActive())
            );
        };

        const observeCurrentMapDisplayName = () => {
            if (!isTranslationActive(self)) return;
            const originalDisplayName = window.$dataMap?.displayName;
            if (typeof originalDisplayName !== 'string' || originalDisplayName.trim() === '') {
                return;
            }

            const cacheKey = self.getCacheKey(originalDisplayName, 'map_name');
            self.trackCacheKeyUsage(cacheKey);
        };

        const getSafeCurrentMessageText = () => {
            if (!window.$gameMessage) {
                return '';
            }

            for (const catalog of getCatalogDrawingContext().catalogs) {
                if (catalog.isComposedMessage?.($gameMessage._texts)) return '';
            }

            if (typeof $gameMessage._translateOriginalText === 'string') {
                return $gameMessage._translateOriginalText;
            }

            if (typeof $gameMessage.allText === 'function') {
                try {
                    const text = $gameMessage.allText();
                    return typeof text === 'string' ? text : text ? String(text) : '';
                } catch (error) {
                    if (!self._loggedAllTextFallbackError) {
                        console.warn(
                            '[TranslateOnTheFly] Game_Message.allText failed, using _texts fallback',
                            error
                        );
                        self._loggedAllTextFallbackError = true;
                    }
                }
            }

            const texts = Array.isArray($gameMessage._texts) ? $gameMessage._texts : [];
            return texts.join('\n');
        };

        const resolveMessageTextCacheState = (originalText, hasPortrait) => {
            if (!originalText || !originalText.trim()) {
                return {
                    activeKey: null,
                    lookupKeys: [],
                    ready: true,
                    translated: null,
                    resolvedKey: null,
                };
            }

            const normalizedSourceText = PLUGIN_TRANSLATOR_REGISTRY.resolveMessageCacheSourceText({
                runtime: self,
                text: originalText,
                hasPortrait: !!hasPortrait,
                gameMessage: $gameMessage || null,
            });

            const keySourceText =
                typeof normalizedSourceText === 'string' && normalizedSourceText.length > 0
                    ? normalizedSourceText
                    : originalText;

            const activeKey = self.getMessageCacheKey(keySourceText, {
                hasPortrait: !!hasPortrait,
            });

            const lookupKeys = self.getMessageCacheLookupKeys(keySourceText, {
                hasPortrait: !!hasPortrait,
            });

            if (keySourceText !== originalText) {
                lookupKeys.push(
                    ...self.getMessageCacheLookupKeys(originalText, {
                        hasPortrait: !!hasPortrait,
                    })
                );
            }

            const dedupedLookupKeys = Array.from(new Set(lookupKeys));

            for (const key of dedupedLookupKeys) {
                if (!self.hasUsableCacheValue(key)) {
                    continue;
                }

                return {
                    activeKey,
                    sourceText: keySourceText,
                    lookupKeys: dedupedLookupKeys,
                    ready: true,
                    translated: self.translationCache.get(key),
                    resolvedKey: key,
                };
            }

            return {
                activeKey,
                sourceText: keySourceText,
                lookupKeys: dedupedLookupKeys,
                ready: false,
                translated: null,
                resolvedKey: null,
            };
        };

        const resolveScrollTextCacheKey = (originalText) => {
            if (typeof originalText !== 'string' || originalText.trim() === '') {
                return null;
            }

            return self.getCacheKey(originalText, 'scroll_text');
        };

        const applyScrollTextFromCache = (scrollWindow, originalText) => {
            const cacheKey = resolveScrollTextCacheKey(originalText);
            if (!cacheKey) {
                return false;
            }

            self.trackCacheKeyUsage(cacheKey);
            if (!self.hasUsableCacheValue(cacheKey)) {
                return false;
            }

            const translated = self.translationCache.get(cacheKey);
            if (typeof translated !== 'string') {
                return false;
            }

            scrollWindow._text = translated;
            if (typeof scrollWindow.refresh === 'function') {
                scrollWindow.refresh();
            }

            return true;
        };

        const imported = typeof Imported === 'object' && Imported ? Imported : {};
        const hasStrictMessageCore = !!(
            imported.VisuMZ_1_MessageCore ||
            imported.YEP_MessageCore ||
            imported.ExternalMessage
        );
        const shouldHookInterpreterCommands = !hasStrictMessageCore;

        const applyCachedActorNameFromCommand320 = (params) => {
            if (!isTranslationActive(self)) {
                return;
            }

            if (!Array.isArray(params) || !window.$gameActors) {
                return;
            }

            const actorId = Number(params[0]);
            const originalName = typeof params[1] === 'string' ? params[1].trim() : '';
            if (!Number.isFinite(actorId) || actorId <= 0 || !originalName) {
                return;
            }

            const actor =
                typeof $gameActors.actor === 'function' ? $gameActors.actor(actorId) : null;
            if (!actor) {
                return;
            }

            const speakerKey = self.getCacheKey(originalName, 'speaker');

            // Ensure the key exists so Names Manager can list it as cache-only actor_name.
            if (
                self.translationCache instanceof Map &&
                !self.translationCache.has(speakerKey) &&
                typeof self.setCacheValue === 'function'
            ) {
                self.setCacheValue(speakerKey, '');
            }

            if (typeof self.trackCacheKeyUsage === 'function') {
                self.trackCacheKeyUsage(speakerKey);
            }

            if (!self.hasUsableCacheValue(speakerKey)) {
                return;
            }

            const translated = self.translationCache.get(speakerKey);
            if (typeof translated !== 'string' || !translated.trim()) {
                return;
            }

            actor.setName(self.normalizeSpeakerNameCase(translated.trim()));
        };

        const shouldUseImageCacheTranslation = () => {
            return (
                !!self.enableImageReplacement &&
                typeof self.targetLang === 'string' &&
                self.targetLang.trim() !== ''
            );
        };

        const resolveTranslatedImagePath = (folder, filename) => {
            if (!shouldUseImageCacheTranslation()) {
                return null;
            }

            const nodeRequire = globalThis?.require;
            if (typeof nodeRequire !== 'function') {
                return null;
            }

            const safeFolder = typeof folder === 'string' ? folder : '';
            const safeFilename = typeof filename === 'string' ? filename.trim() : '';
            if (!safeFolder || !safeFilename) {
                return null;
            }

            const normalizedFolder = safeFolder.replaceAll('\\', '/');
            if (!normalizedFolder.startsWith('img/')) {
                return null;
            }

            const relativeImageFolder = normalizedFolder.replace(/^img\//, '').replace(/\/$/, '');
            const normalizedFilename = safeFilename.replaceAll('\\', '/');
            const baseFileName = normalizedFilename.replace(/(\.png_|\.rpgmvp|\.webp|\.png)$/i, '');

            if (
                relativeImageFolder.includes('..') ||
                normalizedFilename.startsWith('/') ||
                normalizedFilename.includes('..') ||
                !baseFileName ||
                baseFileName.endsWith('/')
            ) {
                return null;
            }

            const splitCacheDirectory = self.getSplitCacheDirectoryPath();
            if (!splitCacheDirectory || typeof splitCacheDirectory !== 'string') {
                return null;
            }

            const worker = ensureImageTranslationRuntime();
            return worker.modifiedImagePath(
                worker.store(self),
                [relativeImageFolder, baseFileName].filter(Boolean).join('/'),
                true
            );
        };

        const loadEncryptedImage = createEncryptedImageLoader();
        const installImageManagerBitmapHook = () => {
            if (
                (typeof ImageManager !== 'object' && typeof ImageManager !== 'function') ||
                !ImageManager ||
                typeof ImageManager.loadBitmap !== 'function'
            ) {
                return false;
            }

            if (ImageManager._translateImageCacheHookInstalled) {
                return true;
            }

            if (!ImageManager._translateOriginalLoadBitmap) {
                ImageManager._translateOriginalLoadBitmap = ImageManager.loadBitmap;
            }

            const originalFromUrl = ImageManager.loadBitmapFromUrl;
            let loadingThroughFolder = false;
            const loadOriginalFromFolder = (manager, folder, filename, hue, smooth) => {
                const previous = loadingThroughFolder;
                loadingThroughFolder = true;
                try {
                    return ImageManager._translateOriginalLoadBitmap.call(
                        manager,
                        folder,
                        filename,
                        hue,
                        smooth
                    );
                } finally {
                    loadingThroughFolder = previous;
                }
            };
            const loadWithImageReplacement = (
                manager,
                folder,
                filename,
                hue,
                smooth,
                originalUrl,
                loadOriginal
            ) => {
                const markReplacement = (bitmap) =>
                    rememberOriginalBitmapImageUrl(bitmap, originalUrl);
                const applyOverlay = (bitmap) => {
                    if (shouldUseImageCacheTranslation()) {
                        try {
                            const worker = ensureImageTranslationRuntime();
                            const replacement = worker.findReplacement(self, folder, filename);
                            if (replacement)
                                return markReplacement(
                                    worker.translatedBitmap(replacement, hue, smooth, bitmap)
                                );
                        } catch (error) {
                            console.warn('[ImageTranslation] Cannot load image variant', error);
                        }
                    }
                    return bitmap;
                };
                try {
                    const translatedImagePath = resolveTranslatedImagePath(folder, filename);
                    if (!translatedImagePath) return applyOverlay(loadOriginal());

                    const nodeRequire = globalThis?.require;
                    if (typeof nodeRequire !== 'function') {
                        return loadOriginal();
                    }

                    const path = nodeRequire('path');
                    const translatedFolder = `${path.dirname(translatedImagePath).replaceAll('\\', '/')}/`;
                    const translatedFilename = path.basename(
                        translatedImagePath,
                        path.extname(translatedImagePath)
                    );

                    let restoreMZEncryptedImages = null;
                    let restoreMVEncryptedImages = null;
                    const decrypter = globalThis?.Decrypter;

                    if (
                        (typeof Utils === 'object' || typeof Utils === 'function') &&
                        Utils &&
                        typeof Utils.hasEncryptedImages === 'function'
                    ) {
                        const wasEncrypted = !!Utils.hasEncryptedImages();
                        if (
                            wasEncrypted &&
                            Object.prototype.hasOwnProperty.call(Utils, '_hasEncryptedImages')
                        ) {
                            restoreMZEncryptedImages = Utils._hasEncryptedImages;
                            Utils._hasEncryptedImages = false;
                        }
                    }

                    if (
                        (typeof decrypter === 'object' || typeof decrypter === 'function') &&
                        decrypter &&
                        typeof decrypter.hasEncryptedImages === 'boolean' &&
                        decrypter.hasEncryptedImages
                    ) {
                        restoreMVEncryptedImages = decrypter.hasEncryptedImages;
                        decrypter.hasEncryptedImages = false;
                    }

                    try {
                        if (/\.(rpgmvp|png_)$/i.test(translatedImagePath)) {
                            return markReplacement(
                                applyOverlay(
                                    loadEncryptedImage(translatedImagePath, manager, hue, smooth)
                                )
                            );
                        }
                        if (/\.webp$/i.test(translatedImagePath)) {
                            const url = nodeRequire('url').pathToFileURL(translatedImagePath).href;
                            const bitmap = originalFromUrl
                                ? originalFromUrl.call(manager, url)
                                : manager.loadNormalBitmap(url, hue || 0);
                            if (smooth !== undefined) bitmap.smooth = smooth;
                            return markReplacement(applyOverlay(bitmap));
                        }
                        const translatedBitmap = loadOriginalFromFolder(
                            manager,
                            translatedFolder,
                            translatedFilename,
                            hue,
                            smooth
                        );

                        return markReplacement(applyOverlay(translatedBitmap));
                    } finally {
                        if (restoreMZEncryptedImages !== null) {
                            Utils._hasEncryptedImages = restoreMZEncryptedImages;
                        }
                        if (restoreMVEncryptedImages !== null) {
                            decrypter.hasEncryptedImages = restoreMVEncryptedImages;
                        }
                    }
                } catch (_error) {
                    console.warn(
                        '[TranslateOnTheFly] Failed to load translated image from cache',
                        _error
                    );
                    return loadOriginal();
                }
            };

            ImageManager.loadBitmap = function (folder, filename, hue, smooth) {
                const loadOriginal = () =>
                    loadOriginalFromFolder(this, folder, filename, hue, smooth);
                return loadWithImageReplacement(
                    this,
                    folder,
                    filename,
                    hue,
                    smooth,
                    folder + encodeURIComponent(filename) + '.png',
                    loadOriginal
                );
            };

            const resolveDirectImageUrlParts = (url) => {
                if (
                    typeof url !== 'string' ||
                    !/^(?:\.\/)*img\/.+\.(?:png|png_|rpgmvp|webp)(?:[?#].*)?$/i.test(url)
                )
                    return null;
                const key = normalizeImageResourceUrl(url)?.logicalRelativePath;
                if (
                    !key ||
                    key
                        .split('/')
                        .some(
                            (part) => !part || part === '.' || part === '..' || /[\\:]/.test(part)
                        )
                )
                    return null;
                const separator = key.lastIndexOf('/') + 1;
                return { folder: 'img/' + key.slice(0, separator), filename: key.slice(separator) };
            };

            if (typeof originalFromUrl === 'function') {
                ImageManager.loadBitmapFromUrl = function (url) {
                    const loadOriginal = () => {
                        const previous = loadingThroughFolder;
                        loadingThroughFolder = true;
                        try {
                            return originalFromUrl.call(this, url);
                        } finally {
                            loadingThroughFolder = previous;
                        }
                    };
                    if (loadingThroughFolder || !shouldUseImageCacheTranslation())
                        return loadOriginal();

                    const parts = resolveDirectImageUrlParts(url);
                    if (!parts) return loadOriginal();
                    return loadWithImageReplacement(
                        this,
                        parts.folder,
                        parts.filename,
                        undefined,
                        undefined,
                        url,
                        loadOriginal
                    );
                };
            }

            if (
                typeof Bitmap === 'function' &&
                typeof Bitmap.load === 'function' &&
                !Bitmap._translateImageCacheHookInstalled
            ) {
                const originalBitmapLoad = Bitmap.load;
                Bitmap._translateOriginalLoad = originalBitmapLoad;
                Bitmap._translateImageCacheHookInstalled = true;
                Bitmap.load = function (url) {
                    const loadOriginal = () => {
                        const previous = loadingThroughFolder;
                        loadingThroughFolder = true;
                        try {
                            return originalBitmapLoad.call(this, url);
                        } finally {
                            loadingThroughFolder = previous;
                        }
                    };
                    if (loadingThroughFolder || !shouldUseImageCacheTranslation())
                        return loadOriginal();

                    const parts = resolveDirectImageUrlParts(url);
                    if (!parts) return loadOriginal();
                    return loadWithImageReplacement(
                        ImageManager,
                        parts.folder,
                        parts.filename,
                        undefined,
                        undefined,
                        url,
                        loadOriginal
                    );
                };
            }

            ImageManager._translateImageCacheHookInstalled = true;
            if (shouldUseImageCacheTranslation()) {
                const scene = currentTitleScene();
                for (const sprite of [scene?._backSprite1, scene?._backSprite2]) {
                    const bitmap = sprite?.bitmap;
                    if (!bitmap || originalBitmapImageUrl(bitmap)) continue;
                    const image = normalizeImageResourceUrl(bitmap.url || bitmap._url);
                    const key = image?.logicalRelativePath;
                    if (!key) continue;
                    const separator = key.lastIndexOf('/') + 1;
                    const replacement = loadWithImageReplacement(
                        ImageManager,
                        'img/' + key.slice(0, separator),
                        key.slice(separator),
                        0,
                        true,
                        image.rawUrl,
                        () => bitmap
                    );
                    if (replacement === bitmap) continue;
                    replacement.addLoadListener(() => {
                        if (
                            shouldUseImageCacheTranslation() &&
                            currentTitleScene() === scene &&
                            sprite.bitmap === bitmap
                        )
                            sprite.bitmap = replacement;
                    });
                }
            }
            console.log('[TranslateOnTheFly] ImageManager image-cache hook installed');
            return true;
        };

        if (!installImageManagerBitmapHook()) {
            let imageManagerHookRetryCount = 0;
            const maxImageManagerHookRetries = 20;
            const imageManagerRetryTimer = setInterval(() => {
                imageManagerHookRetryCount += 1;
                if (installImageManagerBitmapHook()) {
                    clearInterval(imageManagerRetryTimer);
                    return;
                }

                if (imageManagerHookRetryCount >= maxImageManagerHookRetries) {
                    clearInterval(imageManagerRetryTimer);
                    console.warn(
                        '[TranslateOnTheFly] Failed to install ImageManager image-cache hook'
                    );
                }
            }, 500);
        }

        // Store original canStart if not already stored
        if (!Window_Message.prototype._originalCanStart) {
            Window_Message.prototype._originalCanStart = Window_Message.prototype.canStart;
        }

        if (!Game_Message.prototype._translateOriginalClear) {
            Game_Message.prototype._translateOriginalClear = Game_Message.prototype.clear;
        }

        Game_Message.prototype.clear = function () {
            Game_Message.prototype._translateOriginalClear.call(this);
            delete this._translateMessageOrigin;
        };

        if (!Game_Variables.prototype._translateOriginalValue) {
            Game_Variables.prototype._translateOriginalValue = Game_Variables.prototype.value;
        }

        Game_Variables.prototype.value = function (variableId) {
            const originalValue = Game_Variables.prototype._translateOriginalValue.call(
                this,
                variableId
            );
            const safeVariableId = Number(variableId) || 0;

            if (
                safeVariableId <= 0 ||
                !isVariableDisplayContext() ||
                !shouldReturnTranslatedVariableValue() ||
                !self.isVariableSafeForTranslation(safeVariableId) ||
                typeof originalValue !== 'string' ||
                originalValue === ''
            ) {
                return originalValue;
            }

            const cacheKey = self.getCacheKey(originalValue, 'variable_value');
            for (const type of ['variable_value', 'actor_name']) {
                const key = self.getCacheKey(originalValue, type);
                if (self.hasUsableCacheValue(key)) {
                    self.trackCacheKeyUsage(key, { harvestMissing: false });
                    return normalizeVariableEscapeText(self.translationCache.get(key));
                }
            }

            const displayName = resolveReferenceName(originalValue, self);
            if (displayName !== originalValue) return displayName;
            if (typeof self.trackCacheKeyUsage === 'function') {
                self.trackCacheKeyUsage(cacheKey);
            }

            return originalValue;
        };

        if (shouldHookInterpreterCommands) {
            const previousCommand101 = Game_Interpreter.prototype.command101;
            if (!Game_Interpreter.prototype._translateOriginalCommand101) {
                Game_Interpreter.prototype._translateOriginalCommand101 =
                    Game_Interpreter.prototype.command101;
            }
            Game_Interpreter.prototype.command101 = function (...args) {
                if (window.$gameMessage && !$gameMessage.isBusy()) {
                    markCurrentMessageAsEventOrigin('command101', this);
                }
                return Game_Interpreter.prototype._translateOriginalCommand101.apply(this, args);
            };
            if (window.$externMessage?.replaceCommand101 === previousCommand101)
                window.$externMessage.replaceCommand101 = Game_Interpreter.prototype.command101;
            if (!Game_Interpreter.prototype._translateOriginalCommand102) {
                Game_Interpreter.prototype._translateOriginalCommand102 =
                    Game_Interpreter.prototype.command102;
            }
            Game_Interpreter.prototype.command102 = function (...args) {
                if (window.$gameMessage && !$gameMessage.isBusy()) {
                    markCurrentMessageAsEventOrigin('command102', this);
                }
                return Game_Interpreter.prototype._translateOriginalCommand102.apply(this, args);
            };
            if (!Game_Interpreter.prototype._translateOriginalCommand320) {
                Game_Interpreter.prototype._translateOriginalCommand320 =
                    Game_Interpreter.prototype.command320;
            }
            Game_Interpreter.prototype.command320 = function (...args) {
                console.log('Intercepted command 320 with args', args);
                const result = Game_Interpreter.prototype._translateOriginalCommand320.apply(
                    this,
                    args
                );
                console.log('Result of original command 320', result);
                // MZ command signature is command320(params).
                // Prefer explicit args[0], then fall back to current command parameters.
                const params = Array.isArray(args[0])
                    ? args[0]
                    : this.currentCommand && this.currentCommand()
                      ? this.currentCommand().parameters
                      : null;
                console.log('Applying cached actor name from command 320 with params', params);
                applyCachedActorNameFromCommand320(params);
                return result;
            };
        }

        // Override canStart to block until translation is ready
        Window_Message.prototype.canStart = function () {
            // Store reference to this message window and $gameMessage for Alt+R refresh
            self.currentMessageWindow = this;
            self.currentGameMessage = $gameMessage;

            const originalCanStart = Window_Message.prototype._originalCanStart.call(this);
            const translationEnabled = self.isTranslationEnabled();
            const skipping = self.isSkippingMessages();
            const allowTranslation = translationEnabled && !skipping;
            const useCacheOnly =
                (translationEnabled && skipping) || (!translationEnabled && self.enableTranslation);

            if (translationEnabled && skipping) {
                if (self.isRealtimeAbortRequested()) {
                    self.clearRealtimeAbortRequest();
                }

                if (
                    self.isForegroundDialogBatchActive() ||
                    (self.pendingTranslations instanceof Map && self.pendingTranslations.size > 0)
                ) {
                    self.requestBatchQueueAbort();
                }
            }

            if (translationEnabled && allowTranslation && !$gameMessage._translateOriginalText) {
                // Lightweight trace to confirm hook runs after restart
                // console.log('[TranslateOnTheFly] canStart hook engaged, allowTranslation');
            }

            if (!originalCanStart || (!translationEnabled && !useCacheOnly)) {
                return originalCanStart;
            }

            // Skip system-composed battle messages (already localized via SystemMessages strategy)
            // so they are not re-translated, marked as seen, or cached as concrete variants.
            if (isBattleSystemMessage()) {
                return originalCanStart;
            }

            let originalText = getSafeCurrentMessageText();
            const hasText = !!(originalText && originalText.trim().length > 0);

            // Remember original text (even empty) for later key lookups (startInput)
            if ($gameMessage._translateOriginalText === undefined) {
                $gameMessage._translateOriginalText = originalText || '';
            }

            const messageHasPortrait = self.hasCurrentMessagePortrait($gameMessage);
            const textCacheState = hasText
                ? resolveMessageTextCacheState(originalText, messageHasPortrait)
                : {
                      activeKey: null,
                      lookupKeys: [],
                      ready: true,
                      translated: null,
                      resolvedKey: null,
                  };
            const cacheKey = textCacheState.activeKey;
            // Use the same plugin-normalized source for foreground requests and
            // their stored original context as for cache lookup and harvesting.
            originalText = textCacheState.sourceText ?? originalText;
            $gameMessage._translateOriginalText = originalText;
            const choices = ($gameMessage.choices && $gameMessage.choices()) || [];
            // Freeze source choices once so translated replacements never become cache keys.
            if (
                !Array.isArray($gameMessage._translateOriginalChoices) &&
                Array.isArray(choices) &&
                choices.length > 0
            ) {
                $gameMessage._translateOriginalChoices = choices.slice();
            }
            const originalChoices =
                $gameMessage._translateOriginalChoices || (Array.isArray(choices) ? choices : []);
            const hasChoices = Array.isArray(originalChoices) && originalChoices.length > 0;
            const choiceCacheKeys = hasChoices
                ? originalChoices.map((choice) => self.getCacheKey(choice, 'choice'))
                : [];

            const originalSpeakerName = self.resolveSpeakerSourceName(
                $gameMessage._translateOriginalSpeaker || $gameMessage._speakerName || ''
            );
            const hasSpeakerName = !!(originalSpeakerName && originalSpeakerName.trim().length > 0);
            const speakerKey = hasSpeakerName
                ? self.getCacheKey(originalSpeakerName, 'speaker')
                : null;
            const legacySpeakerKey = hasSpeakerName
                ? `speaker:${self.sourceLang}-${self.targetLang}-${originalSpeakerName.replace(/\n+$/, '')}`
                : null;
            if (hasSpeakerName) {
                $gameMessage._translateOriginalSpeaker = originalSpeakerName;
            }

            if (allowTranslation && self.consumeRealtimeAbortRequest()) {
                if (hasText) {
                    self.replaceMessageText(originalText);
                }

                if (hasChoices) {
                    self.replaceChoiceText(originalChoices);
                }

                if (hasSpeakerName) {
                    self.replaceSpeakerName(originalSpeakerName);
                }

                this._translationApplied = true;
                return originalCanStart;
            }

            const textReady = !hasText || textCacheState.ready;
            const choicesReady =
                !hasChoices || choiceCacheKeys.every((key) => self.hasUsableCacheValue(key));
            const speakerReady = !hasSpeakerName || self.hasUsableCacheValue(speakerKey);

            if (useCacheOnly) {
                // Cache-only mode should do at most one pass per message to avoid
                // repeated hot-path work when canStart is polled every frame.
                if (this._translationApplied) {
                    return originalCanStart;
                }

                if (hasText) {
                    const seenTextKey = textCacheState.resolvedKey || cacheKey;
                    self.trackCacheKeyUsage(seenTextKey, { harvestMissing: true });
                }
                if (hasChoices) {
                    for (const choice of originalChoices) {
                        self.trackCacheKeyUsage(self.getCacheKey(choice, 'choice'));
                    }
                }

                if (hasText && textReady) {
                    const translatedText = textCacheState.translated;
                    if (translatedText !== undefined) {
                        self.replaceMessageText(translatedText);
                    }
                }

                if (hasChoices && choicesReady) {
                    const translatedChoices = originalChoices.map((choice, idx) => {
                        const key = choiceCacheKeys[idx];
                        return self.translationCache.get(key) || choice;
                    });
                    self.replaceChoiceText(translatedChoices);
                }

                if (hasSpeakerName && speakerReady) {
                    const cachedSpeaker = self.translationCache.get(speakerKey);
                    self.replaceSpeakerName(cachedSpeaker);
                }

                this._translationApplied = true;

                return originalCanStart;
            }

            if (hasText) {
                const seenTextKey = textCacheState.resolvedKey || cacheKey;
                // On cache hit, track the exact key that resolved the translation so Seen
                // reflects the real source key (e.g. message_portrait fallback).
                self.trackCacheKeyUsage(seenTextKey, {
                    harvestMissing: !textCacheState.resolvedKey,
                });
            }
            if (hasChoices) {
                for (const choice of originalChoices) {
                    self.trackCacheKeyUsage(self.getCacheKey(choice, 'choice'));
                }
            }

            // Check if this message was already translated
            if (!this._translationApplied) {
                // If we have cached translation, apply it now (text + choices + speaker)
                if (allowTranslation && textReady && choicesReady && speakerReady) {
                    if (hasText) {
                        const translatedText = textCacheState.translated;
                        if (translatedText !== undefined && translatedText !== null) {
                            self.replaceMessageText(translatedText);
                        }
                    }

                    if (hasChoices) {
                        const translatedChoices = originalChoices.map((choice, idx) => {
                            const key = choiceCacheKeys[idx];
                            return self.translationCache.get(key) || choice;
                        });
                        self.replaceChoiceText(translatedChoices);
                    }

                    if (hasSpeakerName && speakerReady) {
                        const cachedSpeaker =
                            self.translationCache.get(speakerKey) ||
                            self.translationCache.get(legacySpeakerKey);
                        self.replaceSpeakerName(cachedSpeaker);
                    }

                    this._translationApplied = true;
                    console.log('[TranslateOnTheFly] Applied cached translation');
                    return originalCanStart;
                }

                // If translation is pending, keep blocking
                if (
                    allowTranslation &&
                    (self.isForegroundDialogBatchActive() ||
                        (cacheKey && self.pendingTranslations.has(cacheKey)) ||
                        (hasChoices &&
                            choiceCacheKeys.some((key) => self.pendingTranslations.has(key))))
                ) {
                    return false;
                }

                // If main text translation failed and is in cooldown, don't retry yet (show original)
                if (allowTranslation && cacheKey && self.failedTranslations.has(cacheKey)) {
                    const failedTime = self.failedTranslations.get(cacheKey);
                    const cooldownMs = 5000; // Wait 5 seconds before retrying failed translation
                    if (Date.now() - failedTime < cooldownMs) {
                        // Show original, don't try to translate again
                        if (!this._translationApplied) {
                            this._translationApplied = true;
                        }
                        return originalCanStart;
                    } else {
                        // Cooldown expired, remove from failed and allow retry
                        self.failedTranslations.delete(cacheKey);
                    }
                }

                // Start translation with unified batch approach (maxDepth=0 for single, >0 for lookahead)
                if (allowTranslation && hasText && !textReady) {
                    const maxDepth = self.translateFullEventInRealtime ? 999 : 0; // 0 = only current message, 999 = scan ahead
                    const logPrefix = maxDepth > 0 ? 'ahead translation batch' : 'translation';
                    console.log(
                        `[TranslateOnTheFly] Starting 01 ${logPrefix} for:`,
                        originalText.substring(0, 50)
                    );

                    self.requestForegroundDialogBatch({
                        currentText: originalText,
                        currentSpeakerName: originalSpeakerName,
                        cacheKey,
                        hasPortrait: messageHasPortrait,
                        maxDepth,
                        sourceTrigger: 'Starting 01',
                    });
                }

                // Choices: respect cooldown on failures to avoid loops
                if (
                    allowTranslation &&
                    hasChoices &&
                    !choicesReady &&
                    choiceCacheKeys.some((key) => self.failedTranslations.has(key))
                ) {
                    const failedTime = Math.max(
                        ...choiceCacheKeys.map((key) => self.failedTranslations.get(key) || 0)
                    );
                    const cooldownMs = 5000;
                    if (Date.now() - failedTime < cooldownMs) {
                        // Use original choices during cooldown and skip retry
                        self.replaceChoiceText(originalChoices);
                        // Still apply cached text/speaker if available so dialog is translated
                        if (!this._translationApplied) {
                            if (hasText && textReady) {
                                const translatedText = textCacheState.translated;
                                if (translatedText !== undefined && translatedText !== null) {
                                    self.replaceMessageText(translatedText);
                                }
                            }
                            if (hasSpeakerName && speakerReady) {
                                const cachedSpeaker =
                                    self.translationCache.get(speakerKey) ||
                                    self.translationCache.get(legacySpeakerKey);
                                if (cachedSpeaker) {
                                    self.replaceSpeakerName(cachedSpeaker);
                                }
                            }
                            this._translationApplied = true;
                        }
                        return originalCanStart;
                    } else {
                        for (const key of choiceCacheKeys) {
                            self.failedTranslations.delete(key);
                        }
                        // fall through to start translation below
                    }
                }

                // If no text or text already cached, but choices are missing, trigger batch translation as well
                if (
                    allowTranslation &&
                    hasChoices &&
                    !choicesReady &&
                    !choiceCacheKeys.some((key) => self.pendingTranslations.has(key))
                ) {
                    const maxDepth = self.translateFullEventInRealtime ? 999 : 0;
                    const logPrefix =
                        maxDepth > 0
                            ? 'ahead translation batch for choices'
                            : 'translation for choices';
                    console.log(`[TranslateOnTheFly] Starting 02 ${logPrefix}`);

                    self.requestForegroundDialogBatch({
                        currentText: originalText || '',
                        currentSpeakerName: originalSpeakerName,
                        cacheKey:
                            cacheKey ||
                            self.getMessageCacheKey(originalText || '', {
                                hasPortrait: messageHasPortrait,
                            }),
                        hasPortrait: messageHasPortrait,
                        maxDepth,
                        sourceTrigger: 'Starting 02',
                    });
                }

                // Choices are now translated together with text in startAheadTranslation batch
                // Just apply them if cached
                if (choicesReady) {
                    const cachedChoices = originalChoices.map((choice, idx) => {
                        const key = choiceCacheKeys[idx];
                        return self.translationCache.get(key) || choice;
                    });
                    self.replaceChoiceText(cachedChoices);
                }

                // Speaker: respect cooldown on failures to avoid loops
                if (
                    allowTranslation &&
                    hasSpeakerName &&
                    !speakerReady &&
                    self.failedTranslations.has(speakerKey)
                ) {
                    const failedTime = self.failedTranslations.get(speakerKey);
                    const cooldownMs = 5000;
                    if (Date.now() - failedTime < cooldownMs) {
                        // Keep original speaker during cooldown
                        self.replaceSpeakerName(originalSpeakerName);
                        // Do not start translation now
                        return false; // still block start until text is handled above
                    } else {
                        self.failedTranslations.delete(speakerKey);
                    }
                }

                // Start translation for speaker via unified foreground batch path.
                if (allowTranslation && hasSpeakerName && !speakerReady) {
                    const maxDepth = self.translateFullEventInRealtime ? 999 : 0;
                    self.requestForegroundDialogBatch({
                        currentText: originalText || '',
                        currentSpeakerName: originalSpeakerName,
                        cacheKey:
                            cacheKey ||
                            self.getMessageCacheKey(originalText || '', {
                                hasPortrait: messageHasPortrait,
                            }),
                        hasPortrait: messageHasPortrait,
                        maxDepth,
                        sourceTrigger: 'speaker',
                    });
                }

                // Block start until all translations are done
                if (allowTranslation && !speakerReady && hasSpeakerName) {
                    return false;
                }

                if (allowTranslation) {
                    return false;
                }
            }

            // Translation already applied, allow start
            return originalCanStart;
        };

        // Reset translation flag when message terminates
        if (!Window_Message.prototype._originalTerminateMessage) {
            Window_Message.prototype._originalTerminateMessage =
                Window_Message.prototype.terminateMessage;
        }

        Window_Message.prototype.terminateMessage = function () {
            this._translationApplied = false;
            if ($gameMessage) {
                // Clear stored original choices to avoid stale keys
                delete $gameMessage._translateOriginalChoices;
                delete $gameMessage._translateOriginalText;
                delete $gameMessage._translateOriginalSpeaker;
                clearCurrentMessageOrigin();
            }
            Window_Message.prototype._originalTerminateMessage.call(this);
        };

        if (typeof Window_ScrollText !== 'undefined') {
            if (!Window_ScrollText.prototype._translateOriginalStartMessage) {
                Window_ScrollText.prototype._translateOriginalStartMessage =
                    Window_ScrollText.prototype.startMessage;
            }

            Window_ScrollText.prototype.startMessage = function (...args) {
                const result = Window_ScrollText.prototype._translateOriginalStartMessage.apply(
                    this,
                    args
                );

                const translationEnabled = self.isTranslationEnabled();
                const skipping = self.isSkippingMessages();
                const allowTranslation = translationEnabled && !skipping;
                const useCacheOnly =
                    (translationEnabled && skipping) ||
                    (!translationEnabled && self.enableTranslation);

                if (!allowTranslation && !useCacheOnly) {
                    return result;
                }

                const originalText = typeof this._text === 'string' ? this._text : '';
                this._translateOriginalText = originalText;

                if (applyScrollTextFromCache(this, originalText)) {
                    return result;
                }

                if (!allowTranslation) {
                    return result;
                }

                const cacheKey = resolveScrollTextCacheKey(originalText);
                if (!cacheKey) {
                    return result;
                }

                if (self.pendingTranslations.has(cacheKey)) {
                    return result;
                }

                if (self.failedTranslations.has(cacheKey)) {
                    const failedTime = self.failedTranslations.get(cacheKey);
                    const cooldownMs = 5000;
                    if (Date.now() - failedTime < cooldownMs) {
                        return result;
                    }

                    self.failedTranslations.delete(cacheKey);
                }

                if (!self.batchManager) {
                    self.batchManager = createTranslationBatchManager(self);
                }

                self.pendingTranslations.set(cacheKey, true);

                self.batchManager
                    .runBatchedTranslation(
                        [
                            {
                                kind: 'directItems',
                                items: [
                                    {
                                        type: 'scroll_text',
                                        id: 'scroll_text_rt_0',
                                        value: originalText,
                                        cacheKey,
                                    },
                                ],
                                translationPhaseLabel: 'OTF - translating scroll text',
                                backgroundJob: false,
                                itemLimit: self.batchItemsLimit || 20,
                                charLimit: self.charLimit || 1000,
                                showSummary: false,
                            },
                        ],
                        {
                            translationPhaseLabel: 'OTF - translating scroll text',
                            backgroundJob: false,
                            showSummary: false,
                        }
                    )
                    .then((batchResult) => {
                        const translated = self.translationCache.get(cacheKey);
                        if (
                            typeof translated === 'string' &&
                            translated.trim() !== '' &&
                            this._translateOriginalText === originalText
                        ) {
                            this._text = translated;
                            if (typeof this.refresh === 'function') {
                                this.refresh();
                            }
                            return;
                        }

                        const failures = Array.isArray(batchResult?.failures)
                            ? batchResult.failures
                            : [];
                        if (failures.some((failure) => failure?.cacheKey === cacheKey)) {
                            self.failedTranslations.set(cacheKey, Date.now());
                        }
                    })
                    .catch((error) => {
                        self.failedTranslations.set(cacheKey, Date.now());
                        console.warn('[TranslateOnTheFly] Failed to translate scroll text', error);
                    })
                    .finally(() => {
                        self.pendingTranslations.delete(cacheKey);
                    });

                return result;
            };
        }

        // Hook Game_Message.setChoices to translate choices as soon as they are set
        if (!Game_Message.prototype._originalSetChoices) {
            Game_Message.prototype._originalSetChoices = Game_Message.prototype.setChoices;
        }

        Game_Message.prototype.setChoices = function (choices, defaultType, cancelType) {
            Game_Message.prototype._originalSetChoices.call(this, choices, defaultType, cancelType);

            // Store original choices for stable cache keys (they may be mutated later).
            // If a plugin translator already preserved the original source values,
            // use that snapshot instead of the potentially translated array.
            if (Array.isArray(choices) && Array.isArray(choices._translateOriginalChoices)) {
                this._translateOriginalChoices = choices._translateOriginalChoices.slice();
            } else {
                this._translateOriginalChoices = (choices || []).slice();
            }

            const translationEnabled = self.isTranslationEnabled();
            const skipping = self.isSkippingMessages();
            const allowTranslation = translationEnabled && !skipping;
            const useCacheOnly =
                (translationEnabled && skipping) || (!translationEnabled && self.enableTranslation);

            if (translationEnabled && skipping) {
                return;
            }

            if (!allowTranslation && !useCacheOnly) {
                return;
            }

            if (isBattleSystemMessage()) {
                return;
            }

            for (const choice of this._translateOriginalChoices) {
                self.trackCacheKeyUsage(self.getCacheKey(choice, 'choice'));
            }

            const choiceKeys = this._translateOriginalChoices.map((choice) =>
                self.getCacheKey(choice, 'choice')
            );

            // If all choices already cached, replace immediately
            if (choiceKeys.length > 0 && choiceKeys.every((key) => self.hasUsableCacheValue(key))) {
                const translated = this._translateOriginalChoices.map((choice, idx) => {
                    const key = choiceKeys[idx];
                    return self.translationCache.get(key) || choice;
                });
                self.replaceChoiceText(translated);
                return;
            }

            if (!allowTranslation || skipping) {
                return;
            }

            const pendingChoiceItems = [];
            for (let i = 0; i < this._translateOriginalChoices.length; i++) {
                const choice = this._translateOriginalChoices[i];
                const cacheKey = choiceKeys[i];
                if (!choice || typeof choice !== 'string' || choice.trim() === '') {
                    continue;
                }
                if (!cacheKey || self.hasUsableCacheValue(cacheKey)) {
                    continue;
                }
                if (self.pendingTranslations.has(cacheKey)) {
                    continue;
                }

                pendingChoiceItems.push({
                    type: 'choice',
                    id: `choice_rt_${i}`,
                    value: choice,
                    cacheKey,
                });
            }

            if (pendingChoiceItems.length === 0) {
                return;
            }

            if (!self.batchManager) {
                self.batchManager = createTranslationBatchManager(self);
            }

            self.batchManager
                .runBatchedTranslation(
                    [
                        {
                            kind: 'directItems',
                            items: pendingChoiceItems,
                            translationPhaseLabel: 'OTF - translating choices',
                            backgroundJob: false,
                            itemLimit: self.batchItemsLimit || 20,
                            charLimit: self.charLimit || 1000,
                            showSummary: false,
                        },
                    ],
                    {
                        translationPhaseLabel: 'OTF - translating choices',
                        backgroundJob: false,
                        showSummary: false,
                    }
                )
                .then(() => {
                    const refreshedChoices = this._translateOriginalChoices.map(
                        (entryChoice, idx) => {
                            const key = choiceKeys[idx];
                            return self.translationCache.get(key) || entryChoice;
                        }
                    );
                    self.replaceChoiceText(refreshedChoices);
                })
                .catch((error) => {
                    console.warn(
                        '[TranslateOnTheFly] Failed to translate choices in setChoices',
                        error
                    );
                });
        };

        // Block entering choice input until choices are translated
        if (!Window_Message.prototype._originalStartInput) {
            Window_Message.prototype._originalStartInput = Window_Message.prototype.startInput;
        }

        Window_Message.prototype.startInput = function () {
            const translationEnabled = self.isTranslationEnabled();
            const skipping = self.isSkippingMessages();
            const allowTranslation = translationEnabled && !skipping;
            const useCacheOnly =
                (translationEnabled && skipping) || (!translationEnabled && self.enableTranslation);

            if (translationEnabled && skipping) {
                if (self.isRealtimeAbortRequested()) {
                    self.clearRealtimeAbortRequest();
                }

                if (self.isForegroundDialogBatchActive()) {
                    self.requestBatchQueueAbort();
                }
            }

            const originalText = getSafeCurrentMessageText();
            const hasText = !!(originalText && originalText.trim().length > 0);
            const messageHasPortrait = self.hasCurrentMessagePortrait($gameMessage);
            const textCacheState = hasText
                ? resolveMessageTextCacheState(originalText, messageHasPortrait)
                : {
                      activeKey: null,
                      lookupKeys: [],
                      ready: true,
                      translated: null,
                      resolvedKey: null,
                  };
            const textKey = textCacheState.activeKey;
            const originalSpeakerName = self.resolveSpeakerSourceName(
                $gameMessage._translateOriginalSpeaker || $gameMessage._speakerName || ''
            );
            const originalChoices = Array.isArray($gameMessage._translateOriginalChoices)
                ? $gameMessage._translateOriginalChoices
                : Array.isArray($gameMessage.choices && $gameMessage.choices())
                  ? $gameMessage.choices()
                  : [];

            if (allowTranslation && self.consumeRealtimeAbortRequest()) {
                if (hasText) {
                    self.replaceMessageText(originalText);
                }
                if (originalChoices.length > 0) {
                    self.replaceChoiceText(originalChoices);
                }
                if (originalSpeakerName && originalSpeakerName.trim()) {
                    self.replaceSpeakerName(originalSpeakerName);
                }

                this._translationApplied = true;
                return Window_Message.prototype._originalStartInput.call(this);
            }

            if (allowTranslation) {
                if (self.isForegroundDialogBatchActive()) {
                    return false;
                }

                // Block input if main text translation is still pending or missing
                if (hasText && textKey) {
                    if (self.pendingTranslations.has(textKey)) {
                        return false; // wait for text translation
                    }

                    // If translation already applied on this window, allow
                    if (!this._translationApplied && !textCacheState.ready) {
                        return false; // text not translated/applied yet
                    }
                }
            }

            if ((translationEnabled || useCacheOnly) && $gameMessage.isChoice()) {
                const choices = $gameMessage.choices();
                // Keep a stable source snapshot to avoid using translated choices as keys.
                if (
                    !Array.isArray($gameMessage._translateOriginalChoices) &&
                    Array.isArray(choices) &&
                    choices.length > 0
                ) {
                    $gameMessage._translateOriginalChoices = choices.slice();
                }
                const originalChoices =
                    $gameMessage._translateOriginalChoices ||
                    (Array.isArray(choices) ? choices : []);
                const choiceKeys = originalChoices.map((choice) =>
                    self.getCacheKey(choice, 'choice')
                );

                if (useCacheOnly) {
                    const translatedChoices = originalChoices.map((choice, idx) => {
                        const key = choiceKeys[idx];
                        return self.translationCache.get(key) || choice;
                    });
                    self.replaceChoiceText(translatedChoices);
                    return Window_Message.prototype._originalStartInput.call(this);
                }

                // If choices translation is pending, wait
                if (
                    allowTranslation &&
                    choiceKeys.some((key) => self.pendingTranslations.has(key))
                ) {
                    return false; // keep waiting
                }

                // If previous choice translation failed and in cooldown, proceed with originals
                if (
                    allowTranslation &&
                    choiceKeys.some((key) => self.failedTranslations.has(key))
                ) {
                    const failedTime = Math.max(
                        ...choiceKeys.map((key) => self.failedTranslations.get(key) || 0)
                    );
                    const cooldownMs = 5000;
                    if (Date.now() - failedTime < cooldownMs) {
                        self.replaceChoiceText(originalChoices);
                        return Window_Message.prototype._originalStartInput.call(this);
                    }
                    // cooldown expired -> retry below and clear flag
                    for (const key of choiceKeys) {
                        self.failedTranslations.delete(key);
                    }
                }

                // Choices should already be translated from main batch
                // If not cached by now, something went wrong - use originals
                const choicesReady =
                    choiceKeys.length === 0 ||
                    choiceKeys.every((key) => self.hasUsableCacheValue(key));
                if (!choicesReady && allowTranslation) {
                    console.warn(
                        '[TranslateOnTheFly] Choices not in cache (should have been translated with text)'
                    );
                    self.replaceChoiceText(originalChoices);

                    // Kick off a batch translate for the event (unless already pending) and block until ready
                    if (!choiceKeys.some((key) => self.pendingTranslations.has(key))) {
                        const maxDepth = self.translateFullEventInRealtime ? 999 : 0;
                        const logPrefix =
                            maxDepth > 0
                                ? 'ahead translation batch for choices (startInput fallback)'
                                : 'translation for choices (startInput fallback)';
                        console.log(`[TranslateOnTheFly] Starting 03 ${logPrefix}`);

                        self.requestForegroundDialogBatch({
                            currentText: originalText || '',
                            currentSpeakerName: originalSpeakerName,
                            cacheKey:
                                textKey ||
                                self.getMessageCacheKey(originalText || '', {
                                    hasPortrait: messageHasPortrait,
                                }),
                            hasPortrait: messageHasPortrait,
                            maxDepth,
                            sourceTrigger: 'Starting 03',
                        });
                    }

                    return false; // wait for batch to complete
                }

                // Cached -> ensure applied then proceed
                if (choicesReady) {
                    const cachedChoices = originalChoices.map((choice, idx) => {
                        const key = choiceKeys[idx];
                        return self.translationCache.get(key) || choice;
                    });
                    self.replaceChoiceText(cachedChoices);
                }
            }

            return Window_Message.prototype._originalStartInput.call(this);
        };

        if (!DataManager._extractSaveContents) {
            DataManager._extractSaveContents = DataManager.extractSaveContents;
        }

        if (!DataManager._onLoad) {
            DataManager._onLoad = DataManager.onLoad;
        }

        DataManager.extractSaveContents = function (contents) {
            DataManager._extractSaveContents(contents);
            console.log(
                '[TranslateOnTheFly] Extracted save contents, applying cached translations if any'
            );

            applyLifecycleTranslations('extractSaveContents');
            console.log(
                '[TranslateOnTheFly] Applied cached translations to $dataActors, $dataClasses, $dataEnemies and their game objects'
            );
        };

        if (!DataManager._createGameObjects) {
            DataManager._createGameObjects = DataManager.createGameObjects;
        }

        DataManager.createGameObjects = function () {
            DataManager._createGameObjects();
            console.log(
                '[TranslateOnTheFly] Created game objects, applying cached translations if any'
            );
            applyLifecycleTranslations('createGameObjects');
            console.log('[TranslateOnTheFly] Applied cached translations to data containers');
        };

        if (!DataManager._loadDatabase) {
            DataManager._loadDatabase = DataManager.loadDatabase;
        }

        DataManager.loadDatabase = function () {
            DataManager._loadDatabase();
            console.log(
                '[TranslateOnTheFly] Loaded database, applying cached system message translations if any'
            );
            applyLifecycleTranslations('loadDatabase');
            console.log('[TranslateOnTheFly] Applied cached translations to system messages');
        };

        if (typeof Scene_Title !== 'undefined') {
            const originalCreateCommandWindow =
                Scene_Title.prototype._translateOriginalCreateCommandWindow ||
                Scene_Title.prototype.createCommandWindow;

            if (!Scene_Title.prototype._translateOriginalCreateCommandWindow) {
                Scene_Title.prototype._translateOriginalCreateCommandWindow =
                    originalCreateCommandWindow;
            }

            Scene_Title.prototype.createCommandWindow = function () {
                applyLifecycleTranslations('sceneTitleCreateCommandWindow');
                return originalCreateCommandWindow.call(this);
            };
        }

        if (typeof Scene_Load !== 'undefined') {
            const originalHelpWindowText =
                Scene_Load.prototype._translateOriginalHelpWindowText ||
                Scene_Load.prototype.helpWindowText;

            if (!Scene_Load.prototype._translateOriginalHelpWindowText) {
                Scene_Load.prototype._translateOriginalHelpWindowText = originalHelpWindowText;
            }

            Scene_Load.prototype.helpWindowText = function () {
                applyLifecycleTranslations('sceneLoadHelpWindowText');
                return originalHelpWindowText.call(this);
            };
        }

        if (typeof Scene_Map !== 'undefined') {
            const originalOnMapLoaded =
                Scene_Map.prototype._translateOriginalOnMapLoaded ||
                Scene_Map.prototype.onMapLoaded;

            if (!Scene_Map.prototype._translateOriginalOnMapLoaded) {
                Scene_Map.prototype._translateOriginalOnMapLoaded = originalOnMapLoaded;
            }

            Scene_Map.prototype.onMapLoaded = function () {
                applyLifecycleTranslations('sceneMapOnMapLoaded');
                observeCurrentMapDisplayName();
                return originalOnMapLoaded.call(this);
            };
        }

        // Map display names are also logic identifiers in event scripts (for
        // example RJ01295905 uses them to select transfer/fade-in branches).
        // Translate only the map-name window's draw argument, never map data or
        // Game_Map.displayName(), which scripts and plugins can also read.
        if (typeof Window_MapName !== 'undefined') {
            const originalDrawText =
                Window_MapName.prototype._translateOriginalDrawText ||
                Window_MapName.prototype.drawText;
            if (!Window_MapName.prototype._translateOriginalDrawText) {
                Window_MapName.prototype._translateOriginalDrawText = originalDrawText;
            }
            Window_MapName.prototype.drawText = function (text, ...args) {
                if (isTranslationActive(self) && typeof text === 'string' && text.trim()) {
                    const cacheKey = self.getCacheKey(text, 'map_name');
                    self.trackCacheKeyUsage(cacheKey);
                    if (self.hasUsableCacheValue(cacheKey)) {
                        text = self.translationCache.get(cacheKey);
                    }
                }
                return originalDrawText.call(this, text, ...args);
            };
        }

        // Hook Window_Command.prototype.makeCommandList to apply cached
        // translations after the original populates this._list.
        installCommandTranslationHook(self);
        const title = currentTitleScene();
        if (title?._commandWindow && isTranslationActive(self)) {
            applyLifecycleTranslations('sceneTitleLateHook');
            title._commandWindow.refresh();
        }
    },
};
