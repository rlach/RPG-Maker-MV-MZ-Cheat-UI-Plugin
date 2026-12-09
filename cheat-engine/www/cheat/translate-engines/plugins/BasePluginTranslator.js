import { BasePhase } from '../translation-phases/BasePhase.js';
import { shouldApplyHook } from '../../js/HookGuardHelper.js';
import { Alert } from '../../js/AlertHelper.js';
import { normalizeText, walkNestedJsonLike } from './translators/TranslatorHelpers.js';

export class BasePluginTranslator extends BasePhase {
    // Override this if your plugin can't be enabled too early or has race condition if enabled before certain game code is loaded.
    initialDelayBeforeEnablePluginTranslationMs = 0;

    constructor() {
        super();
        this._pluginDetected = false;
        this._detectionChecked = false;
        this._enableAttemptCount = 0;
        this._enableRetryCount = 0;
        this._enableSucceeded = false;
        this._enableFinalized = false;
    }

    /**
     * @returns {string}
     */
    getPluginName() {
        throw new Error('getPluginName() must be implemented by plugin translator');
    }

    /**
     * @returns {string}
     */
    getPluginLabel() {
        return this.getPluginName();
    }

    /** Optional portable presentation settings. Fields use number, boolean or text types. */
    getSettingsSchema() {
        return [];
    }

    getPluginSettings() {
        const saved = this.getRuntime()?.pluginTranslatorSettings?.[this.getPluginName()] || {};
        return Object.fromEntries(
            this.getSettingsSchema().map((field) => {
                let value = saved[field.key] ?? field.default;
                if (field.type === 'number') {
                    value = Number(value);
                    if (!Number.isFinite(value)) value = field.default;
                    value = Math.min(
                        field.max ?? Infinity,
                        Math.max(field.min ?? -Infinity, value)
                    );
                } else if (field.type === 'boolean') {
                    value = value === true;
                } else {
                    value = String(value ?? '');
                }
                return [field.key, value];
            })
        );
    }

    savePluginSettings(values) {
        const runtime = this.getRuntime();
        const name = this.getPluginName();
        const previous = runtime.pluginTranslatorSettings || {};
        runtime.pluginTranslatorSettings = { ...previous, [name]: { ...values } };
        const normalized = this.getPluginSettings();
        runtime.pluginTranslatorSettings = { ...previous, [name]: normalized };
        runtime.saveGameTranslationSettings();
        this.onPluginSettingsChanged();
        return normalized;
    }

    onPluginSettingsChanged() {
        // Optional immediate refresh of the plugin's presentation.
    }

    getPluginAliases() {
        return [this.getPluginName()];
    }

    getCacheType() {
        return 'plugin';
    }

    getKind() {
        const normalized = String(this.getPluginName() || 'plugin')
            .trim()
            .toLowerCase()
            .replaceAll(/[^a-z0-9]+/g, '-')
            .replaceAll(/(^-|-$)/g, '');
        return `plugin:${normalized || 'unknown'}`;
    }

    getTranslationPhaseLabel() {
        return `translating plugin ${this.getPluginLabel()}`;
    }

    detectPlugin() {
        if (!Array.isArray(window.$plugins)) {
            return false;
        }

        const pluginNames = this.getPluginAliases()
            .map((name) =>
                String(name || '')
                    .trim()
                    .toLowerCase()
            )
            .filter(Boolean);

        if (pluginNames.length <= 0) {
            return false;
        }

        return window.$plugins
            .filter((p) => p && typeof p.name === 'string' && p.status === true)
            .map((p) => p.name.split('/').pop()?.trim() || '')
            .filter((p) => !!p)
            .some((pluginName) => {
                return pluginNames.includes(pluginName.toLowerCase());
            });
    }

    findPluginEntry(pluginName) {
        if (!Array.isArray(window.$plugins)) {
            return null;
        }

        const needle = normalizeText(pluginName).trim().toLowerCase();
        if (!needle) {
            return null;
        }

        const matches = window.$plugins.filter(
            (plugin) =>
                normalizeText(plugin?.name?.split('/').pop()?.trim()).toLowerCase() === needle
        );
        return matches.find((plugin) => plugin.status === true) || matches[0] || null;
    }

    getRuntimeParameters(pluginName = this.getPluginName()) {
        const pluginManager = window.PluginManager;
        if (!pluginManager || typeof pluginManager.parameters !== 'function') {
            return null;
        }

        const parameters = pluginManager.parameters(pluginName);
        if (!parameters || typeof parameters !== 'object' || Array.isArray(parameters)) {
            return null;
        }

        return parameters;
    }

    resolvePluginParameters(pluginNames = this.getPluginAliases()) {
        const names = Array.isArray(pluginNames) ? pluginNames : [pluginNames];
        for (const name of names) {
            const pluginEntry = this.findPluginEntry(name);
            if (pluginEntry?.parameters && typeof pluginEntry.parameters === 'object') {
                return pluginEntry.parameters;
            }
        }

        for (const name of names) {
            const runtimeParameters = this.getRuntimeParameters(name);
            if (runtimeParameters && Object.keys(runtimeParameters).length > 0) {
                return runtimeParameters;
            }
        }

        for (const name of names) {
            const runtimeParameters = this.getRuntimeParameters(name);
            if (runtimeParameters) {
                return runtimeParameters;
            }
        }

        return null;
    }

    collectPluginParameterSources(pluginNames = this.getPluginAliases()) {
        const sources = [];
        const names = Array.isArray(pluginNames) ? pluginNames : [pluginNames];
        for (const name of names) {
            const pluginEntry = this.findPluginEntry(name);
            if (pluginEntry?.parameters && typeof pluginEntry.parameters === 'object') {
                sources.push({
                    scope: 'pluginEntryParameter',
                    parameters: pluginEntry.parameters,
                });
            }

            const runtimeParameters = this.getRuntimeParameters(name);
            if (runtimeParameters) {
                sources.push({
                    scope: 'runtimePluginManagerParameter',
                    parameters: runtimeParameters,
                });
            }
        }

        return sources;
    }

    appendParameterTextEntries(output, parameters, keys, scope) {
        if (!Array.isArray(output) || !parameters || typeof parameters !== 'object') {
            return;
        }

        for (const key of keys) {
            const text = parameters[key];
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text: String(text),
                source: {
                    scope,
                    field: key,
                },
            });
        }
    }

    appendNestedParameterEntries(
        output,
        parameters,
        scope,
        { topLevelKeys = [], nestedParamKeys = [], nestedTextKeys = new Set() } = {}
    ) {
        if (!Array.isArray(output) || !parameters || typeof parameters !== 'object') {
            return;
        }

        this.appendParameterTextEntries(output, parameters, topLevelKeys, scope);

        for (const key of nestedParamKeys) {
            walkNestedJsonLike(parameters[key], (current, context) => {
                if (!current || typeof current !== 'object' || Array.isArray(current)) {
                    return;
                }

                for (const [field, value] of Object.entries(current)) {
                    if (!nestedTextKeys.has(field) || !this.isUsableText(value)) {
                        continue;
                    }

                    output.push({
                        text: String(value),
                        source: {
                            scope,
                            field,
                            parameter: key,
                            path: context.path,
                        },
                    });
                }
            });
        }
    }

    translatePositionalTemplate(runtime, sourceText, templateText) {
        if (!this.isUsableText(sourceText) || !this.isUsableText(templateText)) {
            return sourceText;
        }

        const template = String(templateText);
        if (!/%\d+/.test(template)) {
            return sourceText;
        }

        const translatedTemplate = this.resolveRuntimeTranslation(
            template,
            runtime,
            this.getCacheType(),
            {
                requireRuntimeTranslationActive: true,
                missValue: template,
                harvestMissing: false,
            }
        );
        if (!this.isUsableText(translatedTemplate)) {
            return sourceText;
        }

        const placeholders = [];
        const escaped = template.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);
        const regexSource = escaped.replace(/%(\d+)/g, (_match, token) => {
            placeholders.push(token);
            return String.raw`([\s\S]*?)`;
        });
        const match = new RegExp(`^${regexSource}$`).exec(String(sourceText));
        if (!match) {
            return sourceText;
        }

        let rebuilt = String(translatedTemplate);
        for (let i = 0; i < placeholders.length; i += 1) {
            const token = placeholders[i];
            const value = String(match[i + 1] || '');
            rebuilt = rebuilt.replaceAll(`%${token}`, value);
        }

        return rebuilt;
    }

    enablePluginTranslation() {
        // Optional hook point for plugin-specific runtime integration.
        // Return false if integration is not yet ready and should be retried after a delay.
        // Never fail silently, either throw or return false to trigger retry, to ensure issues are visible in logs.
        return true;
    }

    getEnablePluginTranslationStatus() {
        return {
            enabled: !!this._enableSucceeded,
            finalized: !!this._enableFinalized,
            attempts: Math.max(0, Number(this._enableAttemptCount) || 0),
            retries: Math.max(0, Number(this._enableRetryCount) || 0),
        };
    }

    _markEnableSucceeded() {
        this._enableSucceeded = true;
        this._enableFinalized = true;
    }

    _scheduleEnablePluginTranslation() {
        if (this._enableFinalized) {
            return;
        }

        try {
            // Use hook guard to prevent re-initialization if this translator runs in separate window.
            // If another window already mounted the translator hook, treat this translator as active.
            if (!shouldApplyHook(this._getPluginHookName())) {
                this._markEnableSucceeded();
                return;
            }

            const maxRetries = 20;
            const retryDelayMs = 100;

            const tryEnable = () => {
                this._enableAttemptCount += 1;

                const result = this.enablePluginTranslation();
                if (result !== false) {
                    this._markEnableSucceeded();
                    return;
                }

                if (this._enableRetryCount >= maxRetries) {
                    this._enableFinalized = true;
                    Alert.html(
                        `Plugin ${this.getPluginLabel()} failed to initialize.`,
                        null,
                        5000,
                        'warn'
                    );
                    return;
                }

                this._enableRetryCount += 1;
                setTimeout(tryEnable, retryDelayMs);
            };

            setTimeout(tryEnable, this.initialDelayBeforeEnablePluginTranslationMs);
        } catch (error) {
            this._enableFinalized = true;
            console.warn(
                `[PluginTranslator] Failed to enable plugin translation for ${this.getPluginName()}`,
                error
            );
        }
    }

    markDetectedFromPluginManifest() {
        if (this._pluginDetected && this._detectionChecked) {
            return;
        }

        this._pluginDetected = true;
        this._detectionChecked = true;
        this._scheduleEnablePluginTranslation();
    }

    /**
     * Called after a translation batch completes, allowing plugin translators
     * to extract domain-specific knowledge from the batch results.
     * Override in subclasses to populate the knowledge base.
     * @param {Object} _query - The batch query context (pendingItems, options, etc.)
     * @param {Object} _response - The batch response (successes, failures, batchMeta)
     */
    manageKnowledgeBase(_query, _response) {
        // No-op by default. Plugin translators can override.
    }

    /**
     * Generate unique hook guard name for this plugin translator
     * @private
     * @returns {string} Hook name (e.g., 'PLUGIN_MY_PLUGIN_TRANSLATOR_HOOK')
     */
    _getPluginHookName() {
        const pluginName = String(this.getPluginName() || 'unknown')
            .trim()
            .toUpperCase()
            .replaceAll(/[^A-Z0-9]+/g, '_')
            .replaceAll(/(^_|_$)/g, '');

        return `PLUGIN_${pluginName}_HOOK`;
    }

    /**
     * Register XML-style plugin tag configs with the active translation engine.
     * Call this inside enablePluginTranslation() to automatically protect plugin-specific
     * tags during LLM translation (they are encoded/decoded rather than passed raw).
     *
     * @param {Array} tagConfigs - Array of tag config objects (same shape as TAG_CONFIGS entries,
     *   plus style:"xml" and bracket:"none" for XML-colon-separator tags).
     */
    registerPluginCustomTags(tagConfigs) {
        if (!Array.isArray(tagConfigs) || tagConfigs.length === 0) {
            return;
        }

        const runtime =
            window.__ensureTranslationRuntime?.() || window.__TranslationRuntime || null;

        if (typeof runtime?.engine?.addPluginTags !== 'function') {
            return;
        }

        runtime.engine.addPluginTags(this.getPluginName(), tagConfigs);
    }

    precomputeCounts(_context = {}) {
        // Optional hook point for plugin-specific one-time async precompute.
        return Promise.resolve();
    }

    /**
     * Optional hook point for extending shared event-command traversal.
     * Return an object with collectEntriesAt(context) and optional createState(context).
     *
     * collectEntriesAt return contract:
     * - null/undefined: no handling, shared traversal continues normally.
     * - { handled: true, nextIndex?: number }: traversal handled at current index.
     *
     * @returns {object|null}
     */
    getEventCommandTraversalExtension(_context = {}) {
        return null;
    }

    /**
     * @param {object} _context
     * @returns {string|null}
     */
    resolveMessageCacheSourceText(_context = {}) {
        // Optional hook point for plugin-specific message cache key normalization.
        return null;
    }

    ensureDetection() {
        if (this._detectionChecked) {
            return this._pluginDetected;
        }

        this._pluginDetected = !!this.detectPlugin();
        this._detectionChecked = true;

        if (this._pluginDetected) {
            this._scheduleEnablePluginTranslation();
        }

        return this._pluginDetected;
    }

    isDetected() {
        return this.ensureDetection();
    }

    isActive(context = {}) {
        const runtime = context?.runtime;
        if (!this.ensureDetection()) {
            return false;
        }

        if (runtime && typeof runtime.isPluginTranslatorEnabled === 'function') {
            return !!runtime.isPluginTranslatorEnabled(this.getPluginName());
        }

        return true;
    }

    async createEntries(context = {}) {
        if (!this.isActive(context)) {
            return [];
        }

        const counts = this.countAmountSync(context);
        const leftStrings = Math.max(0, Number(counts?.leftStrings || counts?.left || 0));
        if (leftStrings <= 0) {
            return [];
        }

        return [{ priorityMapId: 0, strategy: this }];
    }

    countAmountSync(context = {}) {
        if (!this.ensureDetection()) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        return (
            this.getCachedCountsSync(context) || {
                total: 0,
                left: 0,
                totalStrings: 0,
                leftStrings: 0,
            }
        );
    }

    getCachedCountsSync(_context = {}) {
        return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
    }

    static _resolveGlobalRuntime() {
        return globalThis.__ensureTranslationRuntime?.() || globalThis.__TranslationRuntime || null;
    }

    static ensureGlobalRuntimeContract() {
        const runtime = BasePluginTranslator._resolveGlobalRuntime();
        return BasePluginTranslator.ensureRuntimeContract(runtime);
    }

    static ensureRuntimeContract(runtime) {
        if (!runtime || typeof runtime !== 'object') {
            return null;
        }

        if (runtime.__CHEAT_RUNTIME_CONTRACT_READY__) {
            return runtime;
        }

        if (!(runtime.translationCache instanceof Map)) {
            runtime.translationCache = new Map();
        }

        if (typeof runtime.isTranslationEnabled !== 'function') {
            runtime.isTranslationEnabled = function () {
                return !!this.enabled;
            };
        }

        if (typeof runtime.trackCacheKeyUsage !== 'function') {
            runtime.trackCacheKeyUsage = function () {};
        }

        if (typeof runtime.hasUsableCacheValue !== 'function') {
            runtime.hasUsableCacheValue = function (cacheKey) {
                if (!(this.translationCache instanceof Map)) {
                    return false;
                }

                const value = this.translationCache.get(cacheKey);
                return typeof value === 'string' && !!value.trim();
            };
        }

        if (typeof runtime.cleanTranslatedText !== 'function') {
            runtime.cleanTranslatedText = function (text) {
                return String(text ?? '');
            };
        }

        if (typeof runtime.wrapText !== 'function') {
            runtime.wrapText = function (text) {
                return String(text ?? '');
            };
        }

        if (typeof runtime.hasCurrentMessagePortrait !== 'function') {
            runtime.hasCurrentMessagePortrait = function () {
                return false;
            };
        }

        Object.defineProperty(runtime, '__CHEAT_RUNTIME_CONTRACT_READY__', {
            value: true,
            configurable: true,
            enumerable: false,
            writable: false,
        });

        return runtime;
    }

    /**
     * Canonical helper to validate if a value is usable text for translation.
     * @param {*} value - Value to check
     * @returns {boolean} True if value is a non-empty string
     */
    isUsableText(value) {
        return typeof value === 'string' && value.trim() !== '';
    }

    getRuntime() {
        return BasePluginTranslator.ensureGlobalRuntimeContract();
    }

    /**
     * Resolve translated text from runtime cache.
     * @param {*} text - Source text
     * @param {object|null} runtime - Translation runtime
     * @param {string|string[]} cacheType - Cache type or ordered cache type list
     * @param {object} options - Optional resolver options
     * @param {boolean} [options.requireRuntimeTranslationActive=false] - Require runtime translation active state
     * @param {*} [options.missValue] - Value returned on cache miss/runtime unavailable (defaults to source text)
     * @param {boolean} [options.harvestMissing=true] - Whether to track cache key usage for missing translations
     * @param {boolean} [options.trackUsage=true] - Disable seen/harvest tracking for background hydration
     * @returns {*} Resolved translated text or fallback
     */
    resolveRuntimeTranslation(
        text,
        runtime = this.getRuntime(),
        cacheType = this.getCacheType(),
        options = {}
    ) {
        const missValue = Object.getOwnPropertyDescriptor(options, 'missValue')
            ? options.missValue
            : text;

        if (!this.isUsableText(text) || !runtime) {
            return missValue;
        }

        if (options.requireRuntimeTranslationActive && !this.isRuntimeTranslationActive(runtime)) {
            return missValue;
        }

        const cacheTypes = Array.isArray(cacheType) ? cacheType : [cacheType];
        for (const currentCacheType of cacheTypes) {
            if (!this.isUsableText(currentCacheType)) {
                continue;
            }

            const cacheKey = runtime.getCacheKey(text, currentCacheType);
            if (!runtime.hasUsableCacheValue(cacheKey)) {
                continue;
            }

            const cached = runtime.translationCache.get(cacheKey);
            if (this.isUsableText(cached)) {
                if (options.trackUsage !== false)
                    runtime.trackCacheKeyUsage(cacheKey, {
                        harvestMissing: options.harvestMissing ?? true,
                    });
                return cached;
            }
        }

        // Fallback namespaces are lookup candidates, not additional source owners.
        const ownerType = cacheTypes.find((type) => this.isUsableText(type));
        if (ownerType && options.trackUsage !== false)
            runtime.trackCacheKeyUsage(runtime.getCacheKey(text, ownerType), {
                harvestMissing: options.harvestMissing ?? true,
            });
        return missValue;
    }

    /** Resolve custom message windows through the standard portrait/legacy lookup. */
    resolveRuntimeMessageTranslation(text, runtime = this.getRuntime(), options = {}) {
        if (!this.isUsableText(text) || !this.isRuntimeTranslationActive(runtime)) return text;
        const preferred = runtime.getPreferredMessageCacheEntry(text, options);
        if (this.isUsableText(preferred?.value)) return preferred.value;
        runtime.trackCacheKeyUsage(runtime.getMessageCacheKey(text, options));
        return options.fallbackCacheTypes?.length
            ? this.resolveRuntimeTranslation(text, runtime, options.fallbackCacheTypes, {
                  harvestMissing: false,
              })
            : text;
    }

    isRuntimeTranslationActive(runtime = this.getRuntime()) {
        if (!runtime) {
            return false;
        }

        const translationEnabled = !!(runtime.isTranslationEnabled() || runtime.enabled);
        return translationEnabled || !!runtime.enableTranslation;
    }

    collectUntranslatedFromPending(runtime, items) {
        if (!runtime || !Array.isArray(items)) {
            return [];
        }

        return items.filter((item) => !runtime.hasUsableCacheValue(item.cacheKey));
    }

    countCachedFromPending(runtime, items) {
        if (!runtime || !Array.isArray(items)) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        const totalStrings = items.length;
        const leftStrings = items.filter(
            (item) => !runtime.hasUsableCacheValue(item.cacheKey)
        ).length;
        return { total: totalStrings, left: leftStrings, totalStrings, leftStrings };
    }

    hookCachedDrawText(prototype, { flagName, cacheType = this.getCacheType(), errorLabel } = {}) {
        if (!prototype || typeof prototype.drawText !== 'function' || prototype[flagName]) {
            return;
        }

        const original = prototype.drawText;
        const translator = this;
        const label = errorLabel || `[${this.constructor.name}] Failed to translate drawText`;

        prototype.drawText = function (text, x, y, maxWidth, align) {
            let renderedText = text;
            try {
                const runtime = translator.getRuntime();
                if (
                    !translator.isRuntimeTranslationActive(runtime) ||
                    !translator.isUsableText(text)
                ) {
                    return original.call(this, renderedText, x, y, maxWidth, align);
                }

                const cacheKey = runtime.getCacheKey(text, cacheType);
                if (runtime.hasUsableCacheValue(cacheKey)) {
                    renderedText = translator.resolveRuntimeTranslation(text, runtime, cacheType, {
                        requireRuntimeTranslationActive: true,
                        missValue: text,
                    });
                }
            } catch (error) {
                console.warn(label, error);
            }

            return original.call(this, renderedText, x, y, maxWidth, align);
        };

        Object.defineProperty(prototype, flagName, {
            value: true,
            configurable: true,
            enumerable: false,
            writable: false,
        });
    }

    collectUntranslatedFromPending(runtime, items) {
        if (!runtime || !Array.isArray(items)) {
            return [];
        }

        return items.filter((item) => !runtime.hasUsableCacheValue(item.cacheKey));
    }

    countCachedFromPending(runtime, items) {
        if (!runtime || !Array.isArray(items)) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        const totalStrings = items.length;
        const leftStrings = items.filter(
            (item) => !runtime.hasUsableCacheValue(item.cacheKey)
        ).length;
        return { total: totalStrings, left: leftStrings, totalStrings, leftStrings };
    }

    hookCachedDrawText(prototype, { flagName, cacheType = this.getCacheType(), errorLabel } = {}) {
        if (!prototype || typeof prototype.drawText !== 'function' || prototype[flagName]) {
            return;
        }

        const original = prototype.drawText;
        const translator = this;
        const label = errorLabel || `[${this.constructor.name}] Failed to translate drawText`;

        prototype.drawText = function (text, x, y, maxWidth, align) {
            let renderedText = text;
            try {
                const runtime = translator.getRuntime();
                if (!translator.isRuntimeTranslationActive(runtime) || !translator.isUsableText(text)) {
                    return original.call(this, renderedText, x, y, maxWidth, align);
                }

                const cacheKey = runtime.getCacheKey(text, cacheType);
                if (runtime.hasUsableCacheValue(cacheKey)) {
                    renderedText = translator.resolveRuntimeTranslation(text, runtime, cacheType, {
                        requireRuntimeTranslationActive: true,
                        missValue: text,
                    });
                }
            } catch (error) {
                console.warn(label, error);
            }

            return original.call(this, renderedText, x, y, maxWidth, align);
        };

        Object.defineProperty(prototype, flagName, {
            value: true,
            configurable: true,
            enumerable: false,
            writable: false,
        });
    }
}
