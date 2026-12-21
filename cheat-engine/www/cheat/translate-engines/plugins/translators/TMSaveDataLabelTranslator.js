// TMSaveDataLabelTranslator.js
// Translator for TMSaveDataLabel.js (v2.0.0, MV).
// Translates label names/footers configured in plugin parameters and applies
// runtime translation in Window_SavefileList#drawSaveDataLabel.

import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

const PARAM_FIELDS = Array.from('ABCDEFG', (id) => [`label${id}Name`, `label${id}Footer`]).flat();

export class TMSaveDataLabelTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'TMSaveDataLabel';
    }

    getPluginLabel() {
        return 'TM SaveDataLabel';
    }

    getCacheType() {
        return 'plugin_tm_save_data_label';
    }

    trackObservedText(runtime, text) {
        if (!runtime || !this.isUsableText(text)) {
            return;
        }

        const cacheKey = runtime.getCacheKey(text, this.getCacheType());
        runtime.trackCacheKeyUsage(cacheKey);
    }

    translateObservedText(runtime, text) {
        if (!this.isUsableText(text)) {
            return text;
        }

        return this.resolveRuntimeTranslation(text, runtime, this.getCacheType(), {
            requireRuntimeTranslationActive: true,
            missValue: text,
        });
    }

    translateLabelValue(runtime, value) {
        return typeof value === 'string'
            ? this.resolveRuntimeTranslation(
                  value,
                  runtime,
                  ['variable_value', 'plugin_tm_solo_menu', this.getCacheType()],
                  { requireRuntimeTranslationActive: true, harvestMissing: false }
              )
            : value;
    }

    hookAutoLabel(prototype) {
        const drawAutoLabel = prototype.drawAutoLabel;
        const translator = this;
        prototype.drawAutoLabel = function (x, y, config, labelData) {
            const runtime = translator.getRuntime();
            if (!labelData || !config || !translator.isRuntimeTranslationActive(runtime))
                return drawAutoLabel.call(this, x, y, config, labelData);
            return drawAutoLabel.call(
                this,
                x,
                y,
                { ...config, footer: translator.translateObservedText(runtime, config.footer) },
                {
                    ...labelData,
                    convertedName: translator.translateObservedText(
                        runtime,
                        labelData.convertedName
                    ),
                    value: translator.translateLabelValue(runtime, labelData.value),
                }
            );
        };
    }

    enablePluginTranslation() {
        const savefileListProto = window.Window_SavefileList?.prototype;
        if (!savefileListProto) {
            return false;
        }

        if (savefileListProto.__CHEAT_TM_SAVE_DATA_LABEL_TRANSLATOR_HOOKED__) {
            return true;
        }

        if (typeof savefileListProto.drawSaveDataLabel !== 'function') {
            if (typeof savefileListProto.drawAutoLabel !== 'function') return false;
            this.hookAutoLabel(savefileListProto);
            savefileListProto.__CHEAT_TM_SAVE_DATA_LABEL_TRANSLATOR_HOOKED__ = true;
            return true;
        }

        const thisTranslator = this;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const trackObservedText = this.trackObservedText.bind(this);
        const translateObservedText = this.translateObservedText.bind(this);
        const originalDrawSaveDataLabel = savefileListProto.drawSaveDataLabel;

        savefileListProto.drawSaveDataLabel = function (x, y, label) {
            if (!label || typeof label !== 'object') {
                return originalDrawSaveDataLabel.call(this, x, y, label);
            }

            try {
                const runtime = getRuntime();
                const sourceName = label.name;
                const sourceFooter = label.footer;
                const translatedValue = thisTranslator.translateLabelValue(runtime, label.value);

                trackObservedText(runtime, sourceName);
                trackObservedText(runtime, sourceFooter);

                if (!isRuntimeTranslationActive(runtime)) {
                    return originalDrawSaveDataLabel.call(this, x, y, label);
                }

                const translatedName = translateObservedText(runtime, sourceName);
                const translatedFooter = translateObservedText(runtime, sourceFooter);

                if (
                    translatedName === sourceName &&
                    translatedFooter === sourceFooter &&
                    translatedValue === label.value
                ) {
                    return originalDrawSaveDataLabel.call(this, x, y, label);
                }

                const nextLabel = {
                    ...label,
                    value: translatedValue,
                    name: translatedName,
                    footer: translatedFooter,
                };

                return originalDrawSaveDataLabel.call(this, x, y, nextLabel);
            } catch (error) {
                console.warn(
                    '[TMSaveDataLabelTranslator] Failed to apply drawSaveDataLabel translation',
                    error
                );
            }

            return originalDrawSaveDataLabel.call(this, x, y, label);
        };

        savefileListProto.__CHEAT_TM_SAVE_DATA_LABEL_TRANSLATOR_HOOKED__ = true;
        return true;
    }

    appendEntriesFromParameters(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        for (const field of PARAM_FIELDS) {
            const text = String(parameters[field] || '').trim();
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text,
                source: {
                    scope,
                    field,
                },
            });
        }
    }

    buildScanEntries() {
        const entries = [];

        const pluginEntry = this.findPluginEntry(this.getPluginName());
        if (pluginEntry?.parameters) {
            this.appendEntriesFromParameters(
                pluginEntry.parameters,
                'pluginEntryParameter',
                entries
            );
        }

        const pluginManager = window.PluginManager;
        if (typeof pluginManager?.parameters === 'function') {
            const runtimeParameters = pluginManager.parameters(this.getPluginName());
            this.appendEntriesFromParameters(
                runtimeParameters,
                'runtimePluginManagerParameter',
                entries
            );
        }

        return entries;
    }

    shouldLazyScanSync() {
        return true;
    }
}
