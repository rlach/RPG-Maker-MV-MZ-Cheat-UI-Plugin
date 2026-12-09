import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { defineHookFlag, parseJsonSafely } from './TranslatorHelpers.js';

/**
 * OptionHelp translator
 *
 * Plugin: OptionHelp.js
 * Supported plugin versions:
 * - v1.1.0 (MZ)
 *
 * Translation notes:
 * - Source text is stored in plugin parameter `helpList` as struct array entries
 *   (`symbol`, `description`).
 * - Runtime hook patches options help refresh and only translates the description
 *   payload; option symbols/command tokens remain untouched.
 */

const PLUGIN_NAME = 'OptionHelp';
const CACHE_TYPE = 'plugin_option_help';
const HOOK_FLAG = '__CHEAT_OPTION_HELP_PATCHED__';

export class OptionHelpTranslator extends ExternBaseTranslator {
    getPluginName() {
        return PLUGIN_NAME;
    }

    getPluginLabel() {
        return 'OptionHelp';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    parseHelpList(rawHelpList) {
        const parsed = parseJsonSafely(rawHelpList, []);
        if (!Array.isArray(parsed)) {
            return [];
        }

        const result = [];
        for (let index = 0; index < parsed.length; index++) {
            const entry = parseJsonSafely(parsed[index], null);
            if (!entry || typeof entry !== 'object') {
                continue;
            }

            const symbol = typeof entry.symbol === 'string' ? entry.symbol : '';
            const description = typeof entry.description === 'string' ? entry.description : '';
            if (!this.isUsableText(description)) {
                continue;
            }

            result.push({ symbol, description, index });
        }

        return result;
    }

    appendEntriesFromParameters(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        const helpList = this.parseHelpList(parameters.helpList);
        for (const item of helpList) {
            output.push({
                text: item.description,
                source: {
                    scope,
                    symbol: item.symbol,
                    index: item.index,
                },
            });
        }
    }

    buildRuntimeHelpMap() {
        const bySymbol = new Map();
        const pushItems = (parameters) => {
            const list = this.parseHelpList(parameters?.helpList);
            for (const item of list) {
                if (!this.isUsableText(item.symbol) || !this.isUsableText(item.description)) {
                    continue;
                }

                bySymbol.set(item.symbol, item.description);
            }
        };

        const pluginEntry = this.findPluginEntry(this.getPluginName());
        if (pluginEntry?.parameters) {
            pushItems(pluginEntry.parameters);
        }

        const runtimeParameters = this.getRuntimeParameters();
        if (runtimeParameters) {
            pushItems(runtimeParameters);
        }

        return bySymbol;
    }

    enablePluginTranslation() {
        const optionsProto = window.Window_Options?.prototype;
        if (!optionsProto || typeof optionsProto.updateHelp !== 'function') {
            return false;
        }

        if (optionsProto[HOOK_FLAG]) {
            return true;
        }

        const originalUpdateHelp = optionsProto.updateHelp;
        const buildRuntimeHelpMap = this.buildRuntimeHelpMap.bind(this);
        const getRuntime = this.getRuntime.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);

        optionsProto.updateHelp = function () {
            originalUpdateHelp.apply(this, arguments);

            try {
                const runtime = getRuntime();
                if (!runtime || !isRuntimeTranslationActive(runtime)) {
                    return;
                }

                const symbol = this.commandSymbol(this.index());
                const helpMap = buildRuntimeHelpMap();
                const sourceDescription = helpMap.get(symbol);
                if (!isUsableText(sourceDescription)) {
                    return;
                }

                const translated = resolveRuntimeTranslation(
                    sourceDescription,
                    runtime,
                    CACHE_TYPE,
                    {
                        requireRuntimeTranslationActive: true,
                        missValue: sourceDescription,
                    }
                );

                this._helpWindow.setText(translated);
            } catch (error) {
                console.warn('[OptionHelpTranslator] Failed to translate option help text', error);
            }
        };

        defineHookFlag(optionsProto, HOOK_FLAG);

        return true;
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

        const runtimeParameters = this.getRuntimeParameters();
        if (runtimeParameters) {
            this.appendEntriesFromParameters(
                runtimeParameters,
                'runtimePluginManagerParameter',
                entries
            );
        }

        return entries;
    }
}
