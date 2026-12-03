import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { readOriginalPluginEventLists } from './TranslatorHelpers.js';

/**
 * EventInformation.js translator
 *
 * Supported plugin:
 * - EventInformation.js v1.1.0 (MV)
 * - EventInformation.js v1.0.0 (MV): Game_Event.pd_EI_setInformation before bitmap sizing.
 *
 * Notes:
 * - Collects text from leading comment blocks (code 108/408) in map event pages and common events.
 * - Parses `info:` directives only and preserves command prefixes/literals (`info`, `infoMove`).
 * - Runtime hook patches `_PD_EventInfomation.convertEscapeCharacters` so cached translations resolve
 *   against the original source payload before variable escape conversion runs.
 */
export class EventInformationTranslator extends BasePluginTranslator {
    constructor() {
        super();
        this._scanPrepared = false;
        this._scanEntries = [];
        this._scanPromise = null;
    }

    getPluginName() {
        return 'EventInformation';
    }

    getPluginLabel() {
        return 'EventInformation';
    }

    getCacheType() {
        return 'plugin_event_information';
    }

    async precomputeCounts() {
        if (this._scanPrepared) {
            return;
        }

        if (this._scanPromise) {
            return this._scanPromise;
        }

        this._scanPromise = this.buildScanEntries()
            .then((entries) => {
                this._scanEntries = Array.isArray(entries) ? entries : [];
                this._scanPrepared = true;
            })
            .catch((error) => {
                console.warn('[EventInformationTranslator] Scan failed', error);
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    async buildScanEntries() {
        const entries = [];
        for (const list of await readOriginalPluginEventLists())
            this.collectInfoEntriesFromLeadingComments(list, {}, entries);
        return entries;
    }

    collectInfoEntriesFromLeadingComments(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        let index = 0;
        while (index < list.length) {
            const cmd = list[index];
            const code = Number(cmd?.code);
            if (code !== 108 && code !== 408) {
                break;
            }

            const commentText = String(cmd?.parameters?.[0] || '');
            const tokens = commentText.toLowerCase().replaceAll('　', ' ').split(' ');

            for (const token of tokens) {
                const params = token.replaceAll(':', ',').replaceAll('：', ',').split(',');
                if (params[0] !== 'info') {
                    continue;
                }

                const text = String(params[1] || '');
                if (!this.isUsableText(text)) {
                    continue;
                }

                output.push({
                    text,
                    source: {
                        ...baseMeta,
                        cmdIdx: index,
                    },
                });
            }

            index += 1;
        }
    }

    buildUniquePendingItems(runtime) {
        const byCacheKey = new Map();

        for (const entry of this._scanEntries) {
            const text = typeof entry.text === 'string' ? entry.text : '';
            if (!this.isUsableText(text)) {
                continue;
            }

            const cacheKey = runtime.getCacheKey(text, this.getCacheType());
            if (!byCacheKey.has(cacheKey)) {
                byCacheKey.set(cacheKey, {
                    type: this.getCacheType(),
                    id: `plugin_event_information_${byCacheKey.size}`,
                    value: text,
                    cacheKey,
                });
            }
        }

        return Array.from(byCacheKey.values());
    }

    collectUntranslated({ runtime }) {
        if (!runtime) {
            return [];
        }

        const items = this.buildUniquePendingItems(runtime);
        return items.filter((item) => !runtime.hasUsableCacheValue(item.cacheKey));
    }

    getCachedCountsSync({ runtime }) {
        if (!runtime) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        const items = this.buildUniquePendingItems(runtime);
        const totalStrings = items.length;
        const leftStrings = items.filter(
            (item) => !runtime.hasUsableCacheValue(item.cacheKey)
        ).length;

        return {
            total: totalStrings,
            left: leftStrings,
            totalStrings,
            leftStrings,
        };
    }

    enablePluginTranslation() {
        const eventInformation = globalThis._PD_EventInfomation;
        if (typeof eventInformation?.convertEscapeCharacters !== 'function') {
            const prototype = window.Game_Event?.prototype;
            const draw = prototype?.pd_EI_setInformation;
            if (typeof draw !== 'function') return false;
            const translator = this;
            prototype.pd_EI_setInformation = function (text, ...args) {
                const runtime = translator.getRuntime();
                const displayed = translator.isRuntimeTranslationActive(runtime)
                    ? translator.resolveRuntimeTranslation(text, runtime)
                    : text;
                return draw.call(this, displayed, ...args);
            };
            return true;
        }

        const originalConvertEscapeCharacters = eventInformation.convertEscapeCharacters;
        const applyRuntimeTranslation = (text) => {
            const runtime = this.getRuntime();
            const sourceText = String(text ?? '');

            if (!this.isRuntimeTranslationActive(runtime)) {
                return sourceText;
            }

            return this.resolveRuntimeTranslation(sourceText, runtime, this.getCacheType(), {
                requireRuntimeTranslationActive: true,
            });
        };

        eventInformation.convertEscapeCharacters = function (text) {
            const resolvedSourceText = applyRuntimeTranslation(text);
            return originalConvertEscapeCharacters.call(this, resolvedSourceText);
        };

        return true;
    }
}
