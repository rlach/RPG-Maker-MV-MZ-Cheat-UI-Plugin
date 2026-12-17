import { installImagePathCompatibility } from '../js/ImagePathCompatibility.js';
import { installScreenDumpTracking } from '../js/ScreenDumpRuntime.js';
import { installRj264923EventCompatibility } from '../js/Rj264923EventCompatibility.js';
// RPG MV API : https://kinoar.github.io/rmmv-doc-web/index.html

import { loadWindowUiLibraries, createWindowUiApp } from '../js/WindowUiLibraries.js';

import MainComponent from '../MainComponent.js';
import { ensureTranslationRuntime } from '../js/translation-runtime/TranslationRuntime.js';
import { Alert } from '../js/AlertHelper.js';
import { MessageCheat } from '../js/CheatHelper.js';
import { PLUGIN_TRANSLATOR_REGISTRY } from '../translate-engines/plugins/PluginTranslatorRegistry.js';
import { ensureHacksRuntime } from '../js/HacksRuntime.js';
import { getRpgMakerName } from '../js/RpgMakerRuntime.js';
import { evaluateCustomTranslatorConsent } from '../js/CustomTranslatorConsent.js';
import { loadCustomTranslators } from '../js/CustomTranslatorLoader.js';

function getMissingBootstrapDependencies() {
    const missing = [];

    if (!globalThis?.Utils || typeof globalThis.Utils.isNwjs !== 'function') {
        missing.push('Utils.isNwjs');
    }

    const makerName = getRpgMakerName();
    if (!makerName) {
        missing.push('Utils.RPGMAKER_NAME');
    }

    if (typeof globalThis.Window_Message === 'undefined') {
        missing.push('Window_Message');
    }

    if (typeof globalThis.Game_Message === 'undefined') {
        missing.push('Game_Message');
    }

    if (
        typeof globalThis.TouchInput === 'undefined' ||
        typeof globalThis.TouchInput._onWheel !== 'function' ||
        typeof globalThis.TouchInput._onMouseDown !== 'function'
    ) {
        missing.push('TouchInput._onWheel/_onMouseDown');
    }

    return missing;
}

function ensureEveryDependencyReadyWithRetry(options = {}) {
    const delayMs = Number(options.delayMs) > 0 ? Number(options.delayMs) : 250;
    const logEvery = Number(options.logEvery) > 0 ? Number(options.logEvery) : 8;

    let attempt = 0;

    return new Promise((resolve) => {
        const tryEnsure = () => {
            attempt += 1;

            const missing = getMissingBootstrapDependencies();
            if (missing.length === 0) {
                console.log(`[Cheat] Bootstrap dependencies ready (attempt ${attempt})`);
                resolve(true);
                return;
            }

            if (attempt === 1 || attempt % logEvery === 0) {
                console.warn(
                    `[Cheat] Waiting for bootstrap dependencies (attempt ${attempt}): ${missing.join(', ')}`
                );
            }

            setTimeout(tryEnsure, delayMs);
        };

        tryEnsure();
    });
}

window.__ensureEveryDependencyReadyWithRetry = ensureEveryDependencyReadyWithRetry;

let _runtimeWired = false;

function ensureTranslateOnTheFlyRuntime() {
    try {
        const runtime = ensureTranslationRuntime();

        if (runtime && !_runtimeWired) {
            _runtimeWired = true;
            runtime.setMessageSkipProvider(() => !!(MessageCheat && MessageCheat.skip));
            runtime.onNotify((level, msg) => {
                if (typeof Alert[level] === 'function') {
                    Alert[level](msg);
                }
            });
        }

        return runtime;
    } catch (err) {
        console.warn('[TranslateOnTheFly] Failed to ensure runtime translator', err);
        return null;
    }
}

window.__ensureTranslateOnTheFlyRuntime = ensureTranslateOnTheFlyRuntime;
window.__ensureTranslationRuntime = ensureTranslateOnTheFlyRuntime;

function ensureTranslateOnTheFlyRuntimeWithRetry(options = {}) {
    const maxAttempts = Number(options.maxAttempts) > 0 ? Number(options.maxAttempts) : 20;
    const delayMs = Number(options.delayMs) > 0 ? Number(options.delayMs) : 500;

    let attempt = 0;
    const tryEnsure = () => {
        attempt += 1;
        const runtime = ensureTranslateOnTheFlyRuntime();
        if (runtime) {
            console.log(`[TranslateOnTheFly] Runtime bootstrap ready (attempt ${attempt})`);
            return runtime;
        }

        if (attempt >= maxAttempts) {
            console.warn(`[TranslateOnTheFly] Runtime bootstrap failed after ${attempt} attempts`);
            return null;
        }

        setTimeout(tryEnsure, delayMs);
        return null;
    };

    return tryEnsure();
}

async function bootstrapCheatUi() {
    await ensureEveryDependencyReadyWithRetry({ delayMs: 250, logEvery: 8 });
    installImagePathCompatibility();
    installScreenDumpTracking();
    if (getRpgMakerName() === 'MV') installRj264923EventCompatibility();

    ensureTranslateOnTheFlyRuntimeWithRetry({ maxAttempts: 30, delayMs: 500 });

    // initialize vue
    await loadWindowUiLibraries(window);
    const app = createWindowUiApp(window, {
        components: { MainComponent },
        template: '<v-app><v-main><main-component /></v-main></v-app>',
    });
    window.__CHEAT_APP__ = app.mount('#app');
    window.addEventListener('beforeunload', () => app.unmount(), { once: true });

    ensureHacksRuntime();

    // Detection must start at bootstrap so runtime hooks mount early.
    // Count precompute stays lazy and is still triggered only by modal/phase flow.
    setTimeout(async () => {
        const runtime = ensureTranslateOnTheFlyRuntimeWithRetry({ maxAttempts: 10, delayMs: 500 });

        try {
            const consent = await evaluateCustomTranslatorConsent();
            if (consent.approved && consent.files.length > 0) {
                await loadCustomTranslators(consent.files, PLUGIN_TRANSLATOR_REGISTRY);
            }
        } catch (error) {
            console.warn('[Cheat] Custom translator consent/load failed', error);
        }

        console.log('[Cheat] Starting plugin translation detection');
        PLUGIN_TRANSLATOR_REGISTRY.ensureDetectionStarted({ runtime });
    }, 0);
}

bootstrapCheatUi();

// Override SceneManager to keep game active when cheat window (main or external) has focus
if (typeof SceneManager !== 'undefined' && !window.__CHEAT_EXTERNAL_WINDOW__) {
    SceneManager.isGameActive = function () {
        try {
            // Check if main game window has focus
            const mainWindowActive = window.document.hasFocus();

            // Check if external cheat window has focus
            let externalWindowActive = false;
            const manager = window.__CHEAT_WINDOW_MANAGER__;
            if (manager && manager.externalWindow) {
                try {
                    const extWin = manager.externalWindow;
                    if (extWin && !extWin.closed) {
                        const extDomWindow = extWin.window || extWin;
                        if (
                            extDomWindow &&
                            extDomWindow.document &&
                            typeof extDomWindow.document.hasFocus === 'function'
                        ) {
                            externalWindowActive = extDomWindow.document.hasFocus();
                        }
                    }
                } catch (e) {
                    // Cross-origin or closed window - ignore
                }
            }

            return mainWindowActive || externalWindowActive;
        } catch (e) {
            console.log(
                '[Cheat] SceneManager.isGameActive override error, falling back to original',
                e
            );
            return true;
        }
    };
    console.log('[Cheat] SceneManager.isGameActive override installed');
}
