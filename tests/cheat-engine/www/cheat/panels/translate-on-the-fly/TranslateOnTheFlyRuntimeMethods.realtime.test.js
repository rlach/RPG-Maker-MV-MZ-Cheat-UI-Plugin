import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

vi.mock(
    '../../../../../../cheat-engine/www/cheat/translate-engines/plugins/PluginTranslatorRegistry.js',
    () => ({
        PLUGIN_TRANSLATOR_REGISTRY: {
            ensureDetectionStarted: vi.fn(),
            ensureDetectionCompleted: vi.fn().mockResolvedValue(undefined),
            getDetectedTranslatorInstances: vi.fn(() => []),
            getDetectedPluginSummaries: vi.fn(() => []),
            resolveMessageCacheSourceText: vi.fn(({ text }) => text),
        },
    })
);

vi.mock(
    '../../../../../../cheat-engine/www/cheat/translate-engines/batch-manager/TranslationBatchManagerFactory.js',
    () => ({
        createTranslationBatchManager: vi.fn(() => ({
            runBatchedTranslation: vi.fn().mockResolvedValue({ successes: [], failures: [] }),
            applyDataOnLifecycle: vi.fn(),
            register: vi.fn(),
        })),
    })
);

vi.mock('../../../../../../cheat-engine/www/cheat/js/HookGuardHelper.js', () => ({
    shouldApplyHook: vi.fn(() => true),
    isHookAlreadyApplied: vi.fn(() => false),
    markHookAsApplied: vi.fn(() => true),
    clearAllHookGuards: vi.fn(),
    getAppliedHooks: vi.fn(() => []),
}));

vi.mock('../../../../../../cheat-engine/www/cheat/js/TranslateOnTheFlyState.js', () => ({
    TranslateOnTheFlyState: {
        isEnabled: vi.fn(() => false),
        setEnabled: vi.fn(),
        toggleEnabled: vi.fn(() => false),
        subscribe: vi.fn(() => () => {}),
    },
}));

import { ensureImageTranslationRuntime } from '../../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js';
import { originalBitmapImageUrl } from '../../../../../../cheat-engine/www/cheat/js/ScreenDumpCollector.js';
import { translateOnTheFlyMessageMethods } from '../../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyMessageMethods.js';
import { translateOnTheFlyCoreMethods } from '../../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyCoreMethods.js';
import { translateOnTheFlyRuntimeMethods } from '../../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyRuntimeMethods.js';
import { PLUGIN_TRANSLATOR_REGISTRY } from '../../../../../../cheat-engine/www/cheat/translate-engines/plugins/PluginTranslatorRegistry.js';

function installRpgMakerGlobals({ messageLines = ['JP line 1'], speaker = 'NPC' } = {}) {
    globalThis.window = globalThis;
    globalThis.Imported = {};

    globalThis.$gameMessage = {
        _texts: messageLines.slice(),
        _choices: [],
        _speakerName: speaker,
        _translateOriginalText: undefined,
        _translateOriginalChoices: undefined,
        _translateOriginalSpeaker: undefined,
        _translateMessageOrigin: undefined,
        isBusy: () => false,
        isChoice: () => false,
        allText() {
            return this._texts.join('\n');
        },
        choices() {
            return this._choices;
        },
    };

    globalThis.$gameParty = {
        inBattle: () => false,
    };

    globalThis.$dataSystem = {
        terms: {
            commandsOriginal: [],
            commands: [],
        },
    };

    globalThis.$dataMap = null;

    class Game_Message {
        clear() {}
        isBusy() {
            return false;
        }
        allText() {
            return globalThis.$gameMessage.allText();
        }
        choices() {
            return globalThis.$gameMessage.choices();
        }
        isChoice() {
            return globalThis.$gameMessage.isChoice();
        }
    }

    class Game_Variables {
        value() {
            return '';
        }
    }

    class Game_Interpreter {
        constructor() {
            this._eventId = 1;
            this._index = 0;
            this._list = [];
            this._waitMode = 'message';
        }

        isRunning() {
            return true;
        }

        currentCommand() {
            return this._list[this._index] || null;
        }

        command101() {
            return true;
        }

        command102() {
            return true;
        }

        command320() {
            return true;
        }
    }

    class Window_Message {
        canStart() {
            return true;
        }

        terminateMessage() {}

        startInput() {
            return true;
        }
    }

    class Window_ScrollText {
        constructor() {
            this._text = '';
        }

        refresh() {}

        startMessage() {
            this._text = globalThis.$gameMessage.allText();
            return true;
        }
    }

    class Window_Selectable {
        refresh() {}
    }

    class Window_Command extends Window_Selectable {
        clearCommandList() {
            this._list = [];
        }

        makeCommandList() {}

        createContents() {}

        refresh() {
            this.clearCommandList();
            this.makeCommandList();
            this.createContents();
            Window_Selectable.prototype.refresh.call(this);
        }
    }

    globalThis.Game_Message = Game_Message;
    globalThis.Game_Variables = Game_Variables;
    globalThis.Game_Interpreter = Game_Interpreter;
    globalThis.Window_Message = Window_Message;
    globalThis.Window_ScrollText = Window_ScrollText;
    globalThis.Window_Selectable = Window_Selectable;
    globalThis.Window_Command = Window_Command;

    globalThis.SceneManager = { _scene: {} };
    globalThis.DataManager = {
        extractSaveContents() {},
        createGameObjects() {},
        loadDatabase() {},
    };
    globalThis.Scene_Title = class Scene_Title {
        createCommandWindow() {}
    };
    globalThis.Scene_Load = class Scene_Load {
        helpWindowText() {
            return '';
        }
    };
}

function createRuntime({
    translationEnabled = true,
    cacheEntries = [],
    requestForegroundDialogBatch = null,
    skipActive = false,
} = {}) {
    const skipState = {
        active: !!skipActive,
    };

    const replaceMessageText = vi.fn((translatedText) => {
        globalThis.$gameMessage._texts = String(translatedText || '').split('\n');
    });

    const runtime = {
        resolveSpeakerSourceName: translateOnTheFlyMessageMethods.resolveSpeakerSourceName,
        enabled: false,
        enableTranslation: false,
        _isMessageSkipActive: () => false,
        translateFullEventInRealtime: true,
        interruptQueueForRealtime: false,
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache: new Map(cacheEntries),
        lastSeenByCacheKey: new Map(),
        pendingTranslations: new Map(),
        failedTranslations: new Map(),
        reverseCommandLookup: new Map(),
        _foregroundDialogBatchState: {
            active: false,
            operationKey: '',
            sourceTrigger: '',
            startedAt: 0,
            promise: null,
        },
        engine: {
            cancelActiveRequest: vi.fn(() => true),
            cancelActiveBackgroundRequest: vi.fn(() => false),
            hasActiveBackgroundRequest: vi.fn(() => false),
        },
        batchManager: {
            runBatchedTranslation: vi.fn().mockResolvedValue({ successes: [], failures: [] }),
            applyDataOnLifecycle: vi.fn(),
        },
        isTranslationEnabled() {
            return translationEnabled;
        },
        isNonOtfTranslationProcessActive() {
            return false;
        },
        isForegroundDialogBatchActive() {
            return !!this._foregroundDialogBatchState?.active;
        },
        findMessageInterpreter() {
            return this._testInterpreter || null;
        },
        requestForegroundDialogBatch:
            requestForegroundDialogBatch || vi.fn(() => Promise.resolve(null)),
        trackCacheKeyUsage(cacheKey, options = {}) {
            const shouldHarvestMissing =
                options.harvestMissing === undefined ? true : !!options.harvestMissing;
            if (shouldHarvestMissing && !this.translationCache.has(cacheKey)) {
                this.translationCache.set(cacheKey, '');
            }
            this.lastSeenByCacheKey.set(cacheKey, Date.now());
        },
        hasUsableCacheValue(cacheKey) {
            return (
                this.translationCache.has(cacheKey) && this.translationCache.get(cacheKey) !== ''
            );
        },
        setCacheValue(cacheKey, value) {
            this.translationCache.set(cacheKey, value);
        },
        replaceMessageText,
        replaceChoiceText: vi.fn((choices) => {
            globalThis.$gameMessage._choices = Array.isArray(choices) ? choices.slice() : [];
        }),
        replaceSpeakerName: vi.fn((speaker) => {
            globalThis.$gameMessage._speakerName = speaker;
        }),
        normalizeSpeakerNameCase(value) {
            return value;
        },
        notify: vi.fn(),
        setSkipActive(active) {
            skipState.active = !!active;
        },
    };

    Object.assign(runtime, translateOnTheFlyCoreMethods, translateOnTheFlyRuntimeMethods);
    runtime.isTranslationEnabled = () => translationEnabled;
    runtime.isSkippingMessages = () => skipState.active;

    return runtime;
}

function createMessageInterpreterWithThreeMessages() {
    const interpreter = new globalThis.Game_Interpreter();
    interpreter._eventId = 99;
    interpreter._index = 0;
    interpreter._waitMode = 'message';
    interpreter._list = [
        { code: 101, parameters: ['', 0, 0, 2, 'Narrator'] },
        { code: 401, parameters: ['JP line 1'] },
        { code: 401, parameters: ['JP line 2'] },
        { code: 401, parameters: ['JP line 3'] },
    ];
    return interpreter;
}

describe('TranslateOnTheFly realtime flow', () => {
    beforeEach(() => {
        PLUGIN_TRANSLATOR_REGISTRY.resolveMessageCacheSourceText.mockImplementation(
            ({ text }) => text
        );
        vi.spyOn(console, 'log').mockImplementation(() => {});
        vi.spyOn(console, 'warn').mockImplementation(() => {});
        vi.spyOn(console, 'error').mockImplementation(() => {});
    });

    afterEach(() => {
        vi.restoreAllMocks();
        delete globalThis.window;
        delete globalThis.Imported;
        delete globalThis.$gameMessage;
        delete globalThis.$gameParty;
        delete globalThis.$dataSystem;
        delete globalThis.$dataMap;
        delete globalThis.Game_Message;
        delete globalThis.Game_Variables;
        delete globalThis.Game_Interpreter;
        delete globalThis.Window_Message;
        delete globalThis.Window_ScrollText;
        delete globalThis.Window_Selectable;
        delete globalThis.Window_Command;
        delete globalThis.SceneManager;
        delete globalThis.DataManager;
        delete globalThis.Scene_Title;
        delete globalThis.Scene_Load;
        delete globalThis.Scene_Map;
        delete globalThis.Window_MapName;
        delete globalThis.Window_NameInput;
        vi.unstubAllGlobals();
    });

    it.each([false, true])('recovers a title background loaded before hooks (scene left: %s)', (leftTitle) => {
        installRpgMakerGlobals();
        const runtime = createRuntime();
        runtime.enableImageReplacement = true;
        const original = { _url: 'img/titles1/Start.png' };
        const variant = { addLoadListener: vi.fn() };
        const scene = new Scene_Title();
        scene._backSprite1 = { bitmap: original };
        SceneManager._scene = scene;
        const loadBitmap = vi.fn(() => original);
        vi.stubGlobal('ImageManager', { loadBitmap });
        const worker = ensureImageTranslationRuntime();
        const cached = {};
        const find = vi.spyOn(worker, 'findReplacement').mockReturnValue(cached);
        const translate = vi.spyOn(worker, 'translatedBitmap').mockReturnValue(variant);

        translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);

        expect(find).toHaveBeenCalledWith(runtime, 'img/titles1/', 'Start');
        expect(translate).toHaveBeenCalledWith(cached, 0, true, original);
        expect(loadBitmap).not.toHaveBeenCalled();
        expect(scene._backSprite1.bitmap).toBe(original);
        if (leftTitle) SceneManager._scene = {};
        variant.addLoadListener.mock.lastCall[0]();
        expect(scene._backSprite1.bitmap).toBe(leftTitle ? original : variant);
    });

    it('renders KANI upgrades from MT labels without harvesting combined messages', async () => {
        const { KaniUiTranslator } =
            await import('../../../../../../cheat-engine/www/cheat/translate-engines/plugins/translators/KaniUiTranslator.js');
        installRpgMakerGlobals({ messageLines: [], speaker: '' });
        vi.stubGlobal('__CHEAT_CATALOG_DRAWING__', undefined);
        vi.stubGlobal(
            'Window_Base',
            class {
                drawText() {}
                drawTextEx() {}
            }
        );
        vi.stubGlobal(
            'Bitmap',
            class {
                drawText() {}
            }
        );
        Game_Message.prototype.add = function (text) {
            this._texts.push(text);
        };
        Window_Message.prototype.startMessage = () => $gameMessage.allText();
        const runtime = createRuntime();
        runtime.setupTranslationHook();
        const t = new KaniUiTranslator();
        t.getRuntime = () => runtime;
        t.precomputeCounts = async () => {};
        t.registerPluginCustomTags = vi.fn();
        const label = '【現在の体力Lv】：';
        const question = '強化ポイントを使用して能力を強化しますか？';
        const cost = '[所持強化ポイント]：\\c[24]\\V[127]\\c[0]　/　消費ポイント：\\c[17]';
        for (const [text, value] of [
            [label, 'Health:'],
            [question, 'Upgrade?'],
            [cost, 'Held \\V[127] / Cost: \\c[17]'],
        ]) {
            t.entries.set(text, { text });
            runtime.translationCache.set(runtime.getCacheKey(text, t.getCacheType()), value);
        }
        expect(t.enablePluginTranslation()).toBe(true);
        const staleKey = runtime.getMessageCacheKey(
            [label + '\\c[2]0\\c[0]', question, ' ', cost + '2\\c[0]'].join('\n'),
            { hasPortrait: false }
        );
        runtime.translationCache.set(staleKey, 'Stale message');
        const pluginKeys = [...runtime.translationCache.keys()].filter((key) => key !== staleKey);
        for (const level of [0, 3, 4]) {
            if (level === 4)
                runtime.translationCache.delete(runtime.getCacheKey(label, t.getCacheType()));
            const suffix = '\\c[2]' + level + '\\c[0]';
            const amount = level + 2 + '\\c[0]';
            $gameMessage._texts = [];
            delete $gameMessage._translateOriginalText;
            for (const line of [label + suffix, question, ' ', cost + amount])
                Game_Message.prototype.add.call($gameMessage, line);
            const original = $gameMessage._texts;
            const win = new Window_Message();
            expect(win.canStart()).toBe(true);
            expect(win.startMessage()).toBe(
                [
                    (level === 4 ? label : 'Health:') + suffix,
                    'Upgrade?',
                    ' ',
                    'Held \\V[127] / Cost: \\c[17]' + amount,
                ].join('\n')
            );
            expect($gameMessage._texts).toBe(original);
            win.startInput();
        }
        expect(runtime.requestForegroundDialogBatch).not.toHaveBeenCalled();
        expect([...runtime.lastSeenByCacheKey.keys()].sort()).toEqual(pluginKeys.sort());
        expect(runtime.translationCache.get(staleKey)).toBe('Stale message');
        expect(
            [...runtime.translationCache.keys()].filter((key) => key.startsWith('message:'))
        ).toEqual([staleKey]);
    });
    it('applies image replacement once for both direct MZ URLs and folder loads', () => {
        installRpgMakerGlobals();
        const runtime = createRuntime();
        const original = {};
        const variant = {};
        const originalFromUrl = vi.fn(() => original);
        const manager = {
            loadBitmap(folder, filename) {
                return this.loadBitmapFromUrl(folder + encodeURIComponent(filename) + '.png');
            },
            loadBitmapFromUrl: originalFromUrl,
        };
        vi.stubGlobal('ImageManager', manager);
        runtime.enableImageReplacement = false;
        const worker = ensureImageTranslationRuntime();
        const replacement = {};
        const find = vi.spyOn(worker, 'findReplacement').mockReturnValue(replacement);
        const translate = vi.spyOn(worker, 'translatedBitmap').mockReturnValue(variant);
        translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);

        const url = './img/menus/list/CD-list_bg.png';
        expect(manager.loadBitmapFromUrl(url)).toBe(original);
        expect(find).not.toHaveBeenCalled();
        runtime.enableImageReplacement = true;
        expect(manager.loadBitmapFromUrl(url)).toBe(variant);
        expect(find).toHaveBeenLastCalledWith(runtime, 'img/menus/list/', 'CD-list_bg');
        expect(originalBitmapImageUrl(variant)).toBe(url);
        expect(manager.loadBitmap('img/menus/list/', 'CD-list_bg')).toBe(variant);
        expect(translate).toHaveBeenCalledTimes(2);
        expect(find).toHaveBeenCalledTimes(2);
        expect(originalFromUrl).toHaveBeenCalledTimes(3);
        expect(manager.loadBitmapFromUrl('https://example.test/img/menus/list/CD-list_bg.png')).toBe(original);
        expect(find).toHaveBeenCalledTimes(2);
    });

    it('replaces direct Bitmap.load image URLs once without double-replacing internal calls', () => {
        installRpgMakerGlobals();
        const runtime = createRuntime();
        const original = {};
        const variant = {};
        const originalBitmapLoad = vi.fn(() => original);
        class Bitmap {}
        Bitmap.load = originalBitmapLoad;
        const originalFromUrl = vi.fn((url) => Bitmap.load(url));
        const manager = {
            loadBitmap(folder, filename) {
                return this.loadBitmapFromUrl(folder + encodeURIComponent(filename) + '.png');
            },
            loadBitmapFromUrl: originalFromUrl,
        };
        vi.stubGlobal('Bitmap', Bitmap);
        vi.stubGlobal('ImageManager', manager);
        runtime.enableImageReplacement = true;
        const worker = ensureImageTranslationRuntime();
        const find = vi.spyOn(worker, 'findReplacement').mockReturnValue({});
        const translate = vi.spyOn(worker, 'translatedBitmap').mockReturnValue(variant);
        translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);

        const url = 'img/pictures/pl_system/pl_load_bg.png';
        expect(Bitmap.load(url)).toBe(variant);
        expect(find).toHaveBeenLastCalledWith(runtime, 'img/pictures/pl_system/', 'pl_load_bg');
        expect(originalBitmapImageUrl(variant)).toBe(url);
        expect(manager.loadBitmapFromUrl(url)).toBe(variant);
        expect(manager.loadBitmap('img/pictures/pl_system/', 'pl_load_bg')).toBe(variant);
        expect(find).toHaveBeenCalledTimes(3);
        expect(translate).toHaveBeenCalledTimes(3);
        expect(originalBitmapLoad).toHaveBeenCalledTimes(3);
        expect(Bitmap._translateOriginalLoad(url)).toBe(original);
        expect(find).toHaveBeenCalledTimes(3);
    });


    it.each([true, false])(
        'uses the selected keyboard without changing the translated system locale (automatic=%s)',
        (automatic) => {
            vi.useFakeTimers();
            try {
                installRpgMakerGlobals();
                $dataSystem.locale = 'ja';
                globalThis.Window_NameInput = class {
                    table() {
                        return $dataSystem.locale === 'ja' ? ['１２３４'] : ['1234'];
                    }
                };
                const runtime = createRuntime();
                runtime.autoSwitchNameInputLanguage = automatic;
                runtime.setupTranslationHook();
                vi.advanceTimersByTime(1000);
                expect($dataSystem.locale).toBe('en');
                const input = new Window_NameInput();
                expect(input.table()).toEqual(automatic ? ['1234'] : ['１２３４']);
                expect($dataSystem.locale).toBe('en');
                runtime.autoSwitchNameInputLanguage = !automatic;
                expect(input.table()).toEqual(automatic ? ['１２３４'] : ['1234']);
                expect($dataSystem.locale).toBe('en');
            } finally {
                vi.useRealTimers();
            }
        }
    );

    it.each(['realtime', 'cache-only', 'off'])(
        'preserves map identifiers for transfer conditions while drawing translated names (%s)',
        (mode) => {
            installRpgMakerGlobals();
            const source = '贄の儀式';
            const destination = '贄の住処：サロン';
            globalThis.$dataMap = { displayName: source };
            const observed = [];
            globalThis.Scene_Map = class {
                onMapLoaded() {
                    // Same display-name comparison that gates fade-in in the game.
                    observed.push(
                        $dataMap.displayName === source || $dataMap.displayName === destination
                    );
                }
            };
            globalThis.Window_MapName = class {
                drawText(text, ...args) {
                    this.drawn = [text, ...args];
                    return 7;
                }
            };
            const runtime = createRuntime({
                translationEnabled: mode === 'realtime',
                cacheEntries: [
                    ['map_name:ja-en-' + source, 'Offering Ritual'],
                    ['map_name:ja-en-' + destination, 'Salon'],
                ],
            });
            runtime.enableTranslation = mode === 'cache-only';
            runtime.setupTranslationHook();
            const scene = new Scene_Map();
            scene.onMapLoaded();
            expect($dataMap).toEqual({ displayName: source });
            const nameWindow = new Window_MapName();
            expect(nameWindow.drawText($dataMap.displayName, 0, 0, 300, 'center')).toBe(7);
            expect(nameWindow.drawn).toEqual([
                mode === 'off' ? source : 'Offering Ritual',
                0,
                0,
                300,
                'center',
            ]);
            expect($dataMap.displayName).toBe(source);
            globalThis.$dataMap = { displayName: destination };
            scene.onMapLoaded();
            nameWindow.drawText($dataMap.displayName);
            expect(nameWindow.drawn[0]).toBe(mode === 'off' ? destination : 'Salon');
            expect($dataMap.displayName).toBe(destination);
            expect(observed).toEqual([true, true]);
            expect(runtime.lastSeenByCacheKey.has('map_name:ja-en-' + source)).toBe(mode !== 'off');
            globalThis.$dataMap = { displayName: 'Uncached map' };
            scene.onMapLoaded();
            nameWindow.drawText($dataMap.displayName);
            expect(nameWindow.drawn[0]).toBe('Uncached map');
        }
    );

    it.each([true, false])(
        'uses plugin-normalized text for cache lookup, seen tracking and new requests (cached=%s)',
        (cached) => {
            const source = 'Original♡';
            const displayed = 'Original\\I[12]';
            installRpgMakerGlobals({ messageLines: [displayed], speaker: '' });
            const runtime = createRuntime({
                cacheEntries: cached ? [['message:ja-en-' + source, 'Translated♡']] : [],
            });
            PLUGIN_TRANSLATOR_REGISTRY.resolveMessageCacheSourceText.mockImplementation(
                ({ text }) => (text === displayed ? source : text)
            );
            runtime.setupTranslationHook();
            new Window_Message().canStart();
            expect($gameMessage._translateOriginalText).toBe(source);
            expect(runtime.translationCache.has('message:ja-en-' + displayed)).toBe(false);
            if (cached) {
                expect(runtime.replaceMessageText).toHaveBeenCalledWith('Translated♡');
                expect(runtime.lastSeenByCacheKey.has('message:ja-en-' + source)).toBe(true);
                expect(runtime.requestForegroundDialogBatch).not.toHaveBeenCalled();
            } else {
                expect(runtime.requestForegroundDialogBatch).toHaveBeenCalledWith(
                    expect.objectContaining({
                        currentText: source,
                        cacheKey: 'message:ja-en-' + source,
                    })
                );
            }
        }
    );

    it('correctly translates text realtime when it encounters untranslated event', async () => {
        installRpgMakerGlobals({ messageLines: ['JP line 1'], speaker: '' });

        const runtime = createRuntime();
        runtime._testInterpreter = createMessageInterpreterWithThreeMessages();

        runtime.requestForegroundDialogBatch = vi.fn((payload) => {
            runtime.pendingTranslations.set(payload.cacheKey, true);
            return Promise.resolve(null);
        });

        translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);

        const windowMessage = new globalThis.Window_Message();
        const firstCanStart = windowMessage.canStart();

        expect(firstCanStart).toBe(false);
        expect(runtime.requestForegroundDialogBatch).toHaveBeenCalled();
        expect(runtime.requestForegroundDialogBatch).toHaveBeenCalledWith(
            expect.objectContaining({
                currentText: 'JP line 1',
                currentSpeakerName: '',
                maxDepth: 999,
            })
        );

        const messageKey = runtime.getMessageCacheKey('JP line 1', { hasPortrait: false });
        runtime.pendingTranslations.delete(messageKey);
        runtime.translationCache.set(messageKey, 'EN line 1');

        const secondCanStart = windowMessage.canStart();

        expect(secondCanStart).toBe(true);
        expect(runtime.replaceMessageText).toHaveBeenCalledWith('EN line 1');
    });

    it('does not stop execution when event is translated', () => {
        installRpgMakerGlobals({ messageLines: ['JP line 1'], speaker: '' });

        const runtime = createRuntime();
        runtime._testInterpreter = createMessageInterpreterWithThreeMessages();

        const messageKey = runtime.getMessageCacheKey('JP line 1', { hasPortrait: false });
        runtime.translationCache.set(messageKey, 'EN line 1');

        runtime.requestForegroundDialogBatch = vi.fn();

        translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);

        const windowMessage = new globalThis.Window_Message();
        const canStart = windowMessage.canStart();

        expect(canStart).toBe(true);
        expect(runtime.replaceMessageText).toHaveBeenCalledWith('EN line 1');
        expect(runtime.requestForegroundDialogBatch).not.toHaveBeenCalled();
    });

    it('if user aborts OTF while skip is held it cancels and keeps current text as-is', () => {
        installRpgMakerGlobals({ messageLines: ['JP line 1'], speaker: '' });

        const runtime = createRuntime();
        runtime._testInterpreter = createMessageInterpreterWithThreeMessages();

        runtime.requestForegroundDialogBatch = vi.fn((payload) => {
            runtime.pendingTranslations.set(payload.cacheKey, true);
            return Promise.resolve(null);
        });

        translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);

        const windowMessage = new globalThis.Window_Message();
        const firstCanStart = windowMessage.canStart();

        expect(firstCanStart).toBe(false);
        expect(runtime.requestForegroundDialogBatch).toHaveBeenCalled();

        runtime.setSkipActive(true);

        const secondCanStart = windowMessage.canStart();

        expect(secondCanStart).toBe(true);
        expect(runtime.engine.cancelActiveRequest).toHaveBeenCalledWith('request_aborted');
        expect(runtime.replaceMessageText).not.toHaveBeenCalledWith('JP line 1');
    });

    it('does not start new OTF requests while skip is held and resumes on next normal message', () => {
        installRpgMakerGlobals({ messageLines: ['JP line 1'], speaker: '' });

        const runtime = createRuntime();
        runtime._testInterpreter = createMessageInterpreterWithThreeMessages();

        runtime.requestForegroundDialogBatch = vi.fn((payload) => {
            runtime.pendingTranslations.set(payload.cacheKey, true);
            return Promise.resolve(null);
        });

        translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);

        const windowMessage = new globalThis.Window_Message();
        expect(windowMessage.canStart()).toBe(false);
        expect(runtime.requestForegroundDialogBatch).toHaveBeenCalledTimes(1);

        runtime.setSkipActive(true);
        expect(windowMessage.canStart()).toBe(true);
        expect(runtime.requestForegroundDialogBatch).toHaveBeenCalledTimes(1);

        runtime.pendingTranslations.clear();
        runtime.failedTranslations.clear();
        runtime._foregroundDialogBatchState.active = false;
        windowMessage.terminateMessage();

        globalThis.$gameMessage._texts = ['JP line 2'];
        globalThis.$gameMessage._translateOriginalText = undefined;
        globalThis.$gameMessage._translateOriginalChoices = undefined;
        globalThis.$gameMessage._translateOriginalSpeaker = undefined;

        const skipHeldCanStart = windowMessage.canStart();
        expect(skipHeldCanStart).toBe(true);
        expect(runtime.requestForegroundDialogBatch).toHaveBeenCalledTimes(1);

        runtime.setSkipActive(false);
        windowMessage.terminateMessage();

        globalThis.$gameMessage._texts = ['JP line 3'];
        globalThis.$gameMessage._translateOriginalText = undefined;
        globalThis.$gameMessage._translateOriginalChoices = undefined;
        globalThis.$gameMessage._translateOriginalSpeaker = undefined;

        const afterReleaseCanStart = windowMessage.canStart();
        expect(afterReleaseCanStart).toBe(false);
        expect(runtime.requestForegroundDialogBatch).toHaveBeenCalledTimes(2);
    });

    it('preserves already translated landing text while skip is held', () => {
        installRpgMakerGlobals({ messageLines: ['EN line 1'], speaker: '' });

        const runtime = createRuntime();
        runtime._testInterpreter = createMessageInterpreterWithThreeMessages();

        const messageKey = runtime.getMessageCacheKey('JP line 1', { hasPortrait: false });
        runtime.pendingTranslations.set(messageKey, true);

        translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);

        const windowMessage = new globalThis.Window_Message();
        runtime.setSkipActive(true);

        const canStart = windowMessage.canStart();

        expect(canStart).toBe(true);
        expect(globalThis.$gameMessage._texts.join('\n')).toBe('EN line 1');
        expect(runtime.requestForegroundDialogBatch).not.toHaveBeenCalled();
    });
});

it('uses cached dialogue while cheat skip is held without starting LLM work', () => {
    installRpgMakerGlobals({ messageLines: ['JP line 1'], speaker: '' });
    const runtime = createRuntime({ skipActive: true });
    const key = runtime.getMessageCacheKey('JP line 1', { hasPortrait: false });
    runtime.translationCache.set(key, 'EN line 1');
    translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);
    const messageWindow = new globalThis.Window_Message();
    expect(messageWindow.canStart()).toBe(true);
    expect(globalThis.$gameMessage._texts.join('\n')).toBe('EN line 1');
    expect(runtime.requestForegroundDialogBatch).not.toHaveBeenCalled();
});

it('starts and accepts next-message input on the original dialogue after a failed foreground request releases pending keys',()=>{
    installRpgMakerGlobals({messageLines:['JP line 1'],speaker:''});
    const runtime=createRuntime();
    runtime.requestForegroundDialogBatch=vi.fn(payload=>{runtime.pendingTranslations.set(payload.cacheKey,true);return Promise.resolve(null);});
    translateOnTheFlyRuntimeMethods.setupTranslationHook.call(runtime);
    const messageWindow=new globalThis.Window_Message();
    expect(messageWindow.canStart()).toBe(false);
    const key=runtime.getMessageCacheKey('JP line 1',{hasPortrait:false});
    runtime.pendingTranslations.delete(key);runtime.failedTranslations.set(key,Date.now());
    expect(messageWindow.canStart()).toBe(true);
    expect(messageWindow.startInput()).toBe(true);
    expect(globalThis.$gameMessage._texts.join('\n')).toBe('JP line 1');
});
