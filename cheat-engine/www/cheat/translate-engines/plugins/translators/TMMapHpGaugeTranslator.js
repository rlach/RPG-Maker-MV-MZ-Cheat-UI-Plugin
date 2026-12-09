import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { defineHookFlag, parseJsonSafely } from './TranslatorHelpers.js';

/**
 * TMMapHpGauge translator.
 *
 * Supported plugin versions:
 * - TMMapHpGauge.js v1.3.0 (MV)
 * - TMMapHpGauge.js v1.4.4 (MV)
 *
 * Translation notes:
 * - Collects VN gauge display names (`name`) from plugin parameters `gaugeA`-`gaugeD`.
 * - Runtime hook patches the plugin's gauge window draw path
 *   (`Window_MapHpGauge#drawVnGauge`) via the scene-owned instance.
 * - Seen tracking is performed at the draw observation point using original
 *   authored VN gauge names.
 */

const CACHE_TYPE = 'plugin_tm_map_hp_gauge';
const GAUGE_PARAMETER_KEYS = Object.freeze(['gaugeA', 'gaugeB', 'gaugeC', 'gaugeD']);

export class TMMapHpGaugeTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'TMMapHpGauge';
    }

    getPluginLabel() {
        return 'TM Map HP Gauge';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    enablePluginTranslation() {
        let sceneBaseProto = globalThis.Scene_Base?.prototype;
        if (!sceneBaseProto || typeof sceneBaseProto.createMapHpGaugeWindow !== 'function') {
            sceneBaseProto = globalThis.Scene_Map?.prototype;
            if (!sceneBaseProto || typeof sceneBaseProto.createMapHpGaugeWindow !== 'function') {
                console.log(
                    '[TMMapHpGaugeTranslator] Unsupported game or plugin version detected',
                    sceneBaseProto,
                    sceneBaseProto?.createMapHpGaugeWindow
                );
                return false;
            }
        }

        if (sceneBaseProto.__CHEAT_TM_MAP_HP_GAUGE_TRANSLATOR_HOOKED__) {
            return true;
        }

        const patchGaugeWindowInstance = this.patchGaugeWindowInstance.bind(this);
        const originalCreateMapHpGaugeWindow = sceneBaseProto.createMapHpGaugeWindow;

        sceneBaseProto.createMapHpGaugeWindow = function () {
            const result = originalCreateMapHpGaugeWindow.apply(this, arguments);

            try {
                patchGaugeWindowInstance(this._mapHpGaugeWindow);
            } catch (error) {
                console.warn(
                    '[TMMapHpGaugeTranslator] Failed to patch map HP gauge window instance',
                    error
                );
            }

            return result;
        };

        defineHookFlag(sceneBaseProto, '__CHEAT_TM_MAP_HP_GAUGE_TRANSLATOR_HOOKED__');

        try {
            patchGaugeWindowInstance(globalThis.SceneManager?._scene?._mapHpGaugeWindow);
        } catch (error) {
            console.warn(
                '[TMMapHpGaugeTranslator] Failed to patch current map HP gauge window instance',
                error
            );
        }

        return true;
    }

    patchGaugeWindowInstance(windowInstance) {
        if (!windowInstance) {
            return;
        }

        const gaugeWindowProto = Object.getPrototypeOf(windowInstance);
        if (!gaugeWindowProto || typeof gaugeWindowProto.drawVnGauge !== 'function') {
            return;
        }

        if (gaugeWindowProto.__CHEAT_TM_MAP_HP_GAUGE_DRAW_VN_HOOKED__) {
            return;
        }

        const getRuntime = this.getRuntime.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const cacheType = this.getCacheType();
        const originalDrawVnGauge = gaugeWindowProto.drawVnGauge;

        gaugeWindowProto.drawVnGauge = function (params, gauge) {
            let nextGauge = gauge;

            try {
                const runtime = getRuntime();
                const originalName = typeof gauge?.name === 'string' ? gauge.name : '';

                if (runtime && isUsableText(originalName)) {
                    if (isRuntimeTranslationActive(runtime)) {
                        const translatedName = resolveRuntimeTranslation(
                            originalName,
                            runtime,
                            cacheType,
                            {
                                requireRuntimeTranslationActive: true,
                                missValue: originalName,
                            }
                        );

                        if (translatedName !== originalName) {
                            nextGauge = {
                                ...gauge,
                                name: translatedName,
                            };
                        }
                    } else {
                        const cacheKey = runtime.getCacheKey(originalName, cacheType);
                        runtime.trackCacheKeyUsage(cacheKey);
                    }
                }
            } catch (error) {
                console.warn('[TMMapHpGaugeTranslator] Failed to translate VN gauge name', error);
            }

            return originalDrawVnGauge.call(this, params, nextGauge);
        };

        defineHookFlag(gaugeWindowProto, '__CHEAT_TM_MAP_HP_GAUGE_DRAW_VN_HOOKED__');
    }

    buildScanEntries() {
        const entries = [];

        const pluginEntry = this.findPluginEntry(this.getPluginName());
        if (pluginEntry?.parameters) {
            this.appendGaugeNameEntries(pluginEntry.parameters, 'pluginEntryParameter', entries);
        }

        const pluginManager = globalThis.PluginManager;
        if (typeof pluginManager?.parameters === 'function') {
            const runtimeParameters = pluginManager.parameters(this.getPluginName());
            this.appendGaugeNameEntries(
                runtimeParameters,
                'runtimePluginManagerParameter',
                entries
            );
        }

        return entries;
    }

    appendGaugeNameEntries(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        for (const parameterKey of GAUGE_PARAMETER_KEYS) {
            const gaugeConfig = parseJsonSafely(parameters[parameterKey], null);
            if (!gaugeConfig || typeof gaugeConfig !== 'object') {
                continue;
            }

            const gaugeType = String(gaugeConfig.type || '')
                .trim()
                .toUpperCase();
            if (gaugeType !== 'VN') {
                continue;
            }

            const gaugeName = typeof gaugeConfig.name === 'string' ? gaugeConfig.name : '';
            if (!this.isUsableText(gaugeName)) {
                continue;
            }

            output.push({
                text: gaugeName,
                source: {
                    scope,
                    parameterKey,
                },
            });
        }
    }

    shouldLazyScanSync() {
        return true;
    }
}
