import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { defineHookFlag, parseJsonSafely } from './TranslatorHelpers.js';

/**
 * AKUNOU_OptionMessageSpeed translator
 *
 * Supported plugin versions:
 * - AKUNOU_OptionMessageSpeed.js v1.01 (MV)
 *
 * Translation notes:
 * - Translatable text is stored in plugin parameters and in the message-speed
 *   option's displayed status labels.
 * - Runtime hook patches Window_Options so the command label and selected
 *   status text are translated when the options scene renders them.
 */

const PLUGIN_NAME = 'AKUNOU_OptionMessageSpeed';
const CACHE_TYPE = 'plugin_akunou_option_message_speed';
const PARAM_MESSAGE_SPEED_TERM = 'Message Speed Term';
const PARAM_MESSAGE_SPEED_LIST = 'Message Speed List';

export class AKUNOUOptionMessageSpeedTranslator extends ExternBaseTranslator {
    getPluginName() {
        return PLUGIN_NAME;
    }

    getPluginLabel() {
        return 'AKUNOU OptionMessageSpeed';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    buildScanEntries() {
        const entries = [];

        for (const source of this._resolveParameterSources()) {
            const term = source.parameters?.[PARAM_MESSAGE_SPEED_TERM];
            if (this.isUsableText(term)) {
                entries.push({
                    text: String(term),
                    source: {
                        scope: source.scope,
                        field: PARAM_MESSAGE_SPEED_TERM,
                    },
                });
            }

            const list = parseJsonSafely(source.parameters?.[PARAM_MESSAGE_SPEED_LIST], null);
            if (!list || typeof list !== 'object' || Array.isArray(list)) {
                continue;
            }

            for (const key of Object.keys(list)) {
                if (!this.isUsableText(key)) {
                    continue;
                }

                entries.push({
                    text: String(key),
                    source: {
                        scope: source.scope,
                        field: PARAM_MESSAGE_SPEED_LIST,
                        key,
                    },
                });
            }
        }

        return entries;
    }

    enablePluginTranslation() {
        const optionsProto = window.Window_Options?.prototype;
        if (
            !optionsProto ||
            typeof optionsProto.addExtraOptions !== 'function' ||
            typeof optionsProto.keyStatusText !== 'function'
        ) {
            return false;
        }

        if (optionsProto.__CHEAT_AKUNOU_OPTION_MESSAGE_SPEED_PATCHED__) {
            return true;
        }

        const originalAddExtraOptions = optionsProto.addExtraOptions;
        const originalKeyStatusText = optionsProto.keyStatusText;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const cacheType = this.getCacheType();

        optionsProto.addExtraOptions = function () {
            const result = originalAddExtraOptions.apply(this, arguments);

            try {
                const runtime = getRuntime();
                const sourceText = this._aknouMessageSpeedCommandName;
                if (!runtime || !isUsableText(sourceText)) {
                    return result;
                }

                const cacheKey = runtime.getCacheKey(sourceText, cacheType);
                runtime.trackCacheKeyUsage(cacheKey);
                if (!isRuntimeTranslationActive(runtime)) {
                    return result;
                }

                const translated = resolveRuntimeTranslation(sourceText, runtime, cacheType, {
                    requireRuntimeTranslationActive: true,
                    missValue: sourceText,
                });

                if (!isUsableText(translated) || !Array.isArray(this._list)) {
                    return result;
                }

                for (const entry of this._list) {
                    if (entry?.symbol === 'messageSpeedKey') {
                        entry.name = translated;
                        break;
                    }
                }
            } catch (error) {
                console.warn(
                    '[AKUNOUOptionMessageSpeedTranslator] Failed to translate command label',
                    error
                );
            }

            return result;
        };

        optionsProto.keyStatusText = function (symbol, value) {
            const result = originalKeyStatusText.call(this, symbol, value);
            if (symbol !== 'messageSpeedKey' || !isUsableText(result)) {
                return result;
            }

            try {
                const runtime = getRuntime();
                if (!runtime) {
                    return result;
                }

                const cacheKey = runtime.getCacheKey(result, cacheType);
                runtime.trackCacheKeyUsage(cacheKey);

                if (!isRuntimeTranslationActive(runtime)) {
                    return result;
                }

                const translated = resolveRuntimeTranslation(result, runtime, cacheType, {
                    requireRuntimeTranslationActive: true,
                    missValue: result,
                });

                return isUsableText(translated) ? translated : result;
            } catch (error) {
                console.warn(
                    '[AKUNOUOptionMessageSpeedTranslator] Failed to translate status text',
                    error
                );
                return result;
            }
        };

        defineHookFlag(optionsProto, '__CHEAT_AKUNOU_OPTION_MESSAGE_SPEED_PATCHED__');

        return true;
    }

    _resolveParameterSources() {
        return this.collectPluginParameterSources();
    }
}
