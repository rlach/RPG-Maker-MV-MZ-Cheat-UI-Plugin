import { defineHookFlag } from './TranslatorHelpers.js';
/**
 * K_OriginalMenuScreenTranslator
 *
 * Translator for K_OriginalMenuScreen.js (MV, version not specified in source)
 *
 * This plugin adds a custom information bar to the main menu. The translatable
 * surface is made up of the configurable Information_* parameter strings plus
 * the fixed labels shown in the top bar:
 * - "場所" (map label)
 * - "プレイ時間" (playtime label)
 *
 * Map locations use standard map_name cache entries at drawing only; playtime
 * and the original map name remain unchanged.
 */

import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

const CACHE_TYPE = 'plugin_k_original_menu_screen';
const INFORMATION_PARAM_PREFIX = 'Information_';
const LOCATION_LABEL_TEXT = '場所';
const PLAYTIME_LABEL_TEXT = 'プレイ時間';

export class KOriginalMenuScreenTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'K_OriginalMenuScreen';
    }

    getPluginLabel() {
        return 'K Original Menu Screen';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    buildScanEntries() {
        const entries = [];
        const parameters = this._resolvePluginParameters();
        if (!parameters) {
            return entries;
        }

        this._collectInformationEntries(parameters, entries);

        if (this._shouldCollectLocationInfo(parameters)) {
            entries.push(
                {
                    text: LOCATION_LABEL_TEXT,
                    source: { scope: 'uiLabel', field: 'locationLabel' },
                },
                {
                    text: PLAYTIME_LABEL_TEXT,
                    source: { scope: 'uiLabel', field: 'playtimeLabel' },
                }
            );
        }

        return entries;
    }

    enablePluginTranslation() {
        const sceneMenuCtor = window.Scene_Menu;
        if (!sceneMenuCtor?.prototype) {
            return false;
        }

        const sceneMenuPrototype = sceneMenuCtor.prototype;
        const originalCreateInformationWindow = sceneMenuPrototype.createInformationWindow;
        if (typeof originalCreateInformationWindow !== 'function') {
            return false;
        }

        if (sceneMenuPrototype.__CHEAT_K_ORIGINAL_MENU_SCREEN_CREATE_INFO_PATCHED__) {
            return true;
        }

        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const cacheType = this.getCacheType();

        const patchInformationWindowInstance = (windowInstance) => {
            if (!windowInstance || typeof windowInstance !== 'object') {
                return;
            }

            if (windowInstance.__CHEAT_K_ORIGINAL_MENU_SCREEN_WINDOW_PATCHED__) {
                return;
            }

            if (
                typeof windowInstance.setText !== 'function' ||
                typeof windowInstance.drawText !== 'function'
            ) {
                return;
            }

            const originalSetText = windowInstance.setText;
            const originalDrawText = windowInstance.drawText;

            windowInstance.setText = function (text) {
                let renderedText = text;

                try {
                    const runtime = getRuntime();
                    if (isRuntimeTranslationActive(runtime)) {
                        renderedText = resolveRuntimeTranslation(renderedText, runtime, cacheType, {
                            requireRuntimeTranslationActive: true,
                            missValue: renderedText,
                        });
                    }
                } catch (error) {
                    console.warn(
                        '[KOriginalMenuScreenTranslator] Failed to translate information text',
                        error
                    );
                }

                return originalSetText.call(this, renderedText);
            };

            windowInstance.drawText = function (text, x, y, maxWidth, align) {
                let renderedText = text;

                try {
                    const runtime = getRuntime();
                    if (isRuntimeTranslationActive(runtime)) {
                        if (text === LOCATION_LABEL_TEXT || text === PLAYTIME_LABEL_TEXT) {
                            renderedText = resolveRuntimeTranslation(
                                renderedText,
                                runtime,
                                cacheType,
                                {
                                    requireRuntimeTranslationActive: true,
                                    missValue: renderedText,
                                }
                            );
                        } else if (text === window.$gameMap?.displayName()) {
                            renderedText = resolveRuntimeTranslation(text, runtime, 'map_name', {
                                requireRuntimeTranslationActive: true,
                            });
                        }
                    }
                } catch (error) {
                    console.warn(
                        '[KOriginalMenuScreenTranslator] Failed to translate information label',
                        error
                    );
                }

                return originalDrawText.call(this, renderedText, x, y, maxWidth, align);
            };

            defineHookFlag(windowInstance, '__CHEAT_K_ORIGINAL_MENU_SCREEN_WINDOW_PATCHED__');
        };

        sceneMenuPrototype.createInformationWindow = function () {
            const result = originalCreateInformationWindow.apply(this, arguments);

            try {
                patchInformationWindowInstance(this._informationWindow);
            } catch (error) {
                console.warn(
                    '[KOriginalMenuScreenTranslator] Failed to patch information window instance',
                    error
                );
            }

            return result;
        };

        defineHookFlag(sceneMenuPrototype, '__CHEAT_K_ORIGINAL_MENU_SCREEN_CREATE_INFO_PATCHED__');

        return true;
    }

    _resolvePluginParameters() {
        return this.resolvePluginParameters();
    }

    _shouldCollectLocationInfo(parameters) {
        const value = parameters?.Add_LocationInfo;
        return value !== 0 && value !== '0' && value !== false;
    }

    _collectInformationEntries(parameters, output) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        for (const [paramKey, value] of Object.entries(parameters)) {
            if (!paramKey.startsWith(INFORMATION_PARAM_PREFIX)) {
                continue;
            }

            const text = String(value || '').trim();
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text,
                source: {
                    scope: 'pluginParam',
                    paramKey,
                },
            });
        }
    }
}
