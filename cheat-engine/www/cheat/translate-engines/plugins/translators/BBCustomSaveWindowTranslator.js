import { PluginDisplayVariables } from '../PluginDisplayVariables.js';
/**
 * BBCustomSaveWindowTranslator
 *
 * Translator for BB_CustomSaveWindow.js (v1.0.0 - v1.0.2, MV)
 *
 * BB_CustomSaveWindow customizes save slot layout and exposes configurable labels
 * through plugin parameters. This translator extracts and translates:
 * - ItemNtitle labels (e.g. playtime / gold labels)
 * - ItemValueNunit suffix text appended to variable values
 *
 * RJ01547841 MV fork: catalogs additional source captions, badges and day templates.
 * Saved map names resolve through the standard map_name cache at draw time.
 * Map-name collection stays owned by the core map phase; save data is unchanged.
 */

import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';

export class BBCustomSaveWindowTranslator extends SourceTextCatalogTranslator {
    constructor() {
        super();
        this._scanPrepared = false;
        this.displayTexts = new PluginDisplayVariables(this);
        this._scanEntries = [];
        this._scanPromise = null;
    }

    shouldScanEventData() {
        return false;
    }

    getPluginName() {
        return 'BB_CustomSaveWindow';
    }

    getPluginLabel() {
        return 'BB Custom Save Window';
    }

    isDisplayFragment() {
        return false;
    }
    getCacheType() {
        return 'plugin_bb_custom_save_window';
    }

    async precomputeCounts() {
        if (this._scanPrepared) {
            return;
        }

        if (this._scanPromise) {
            return this._scanPromise;
        }

        this._scanPromise = Promise.resolve(this.buildScanEntries())
            .then(async (entries) => {
                this._scanEntries = Array.isArray(entries) ? entries : [];
                for (const entry of this._scanEntries) this.entries.set(entry.text, entry);
                await super.buildCatalog();
                for (const [key, value] of Object.entries(this._resolvePluginParameters() || {}))
                    if (/^ItemValue\d+$/.test(key) && Number(value) > 0)
                        this.displayTexts.displayVariables.add(Number(value));
                await this.displayTexts.buildCatalog();
                for (const entry of this.displayTexts.entries.values()) {
                    this.entries.set(entry.text, entry);
                    this._scanEntries.push({
                        ...entry,
                        cacheType: entry.cacheType || this.getCacheType(),
                    });
                }
                this.templates = [...this.templates, ...this.displayTexts.templates].sort(
                    (a, b) => b.fixedLength - a.fixedLength
                );
                this._scanPrepared = true;
            })
            .catch((error) => {
                console.warn('[BBCustomSaveWindowTranslator] Scan failed', error);
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    buildScanEntries() {
        const entries = [];
        const parameters = this._resolvePluginParameters();
        if (!parameters) {
            return entries;
        }

        this._collectTitleEntries(parameters, entries);
        this._collectUnitEntries(parameters, entries);
        return entries;
    }

    collectUntranslated({ runtime }) {
        if (!runtime) {
            return [];
        }

        this.prepareDynamicValueTag(runtime);
        const items = this._buildUniquePendingItems(runtime);
        return items.filter((item) => !runtime.hasUsableCacheValue(item.cacheKey));
    }

    getCachedCountsSync({ runtime }) {
        if (!runtime) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        const items = this._buildUniquePendingItems(runtime);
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
        if (
            !window.Window_SavefileList?.prototype ||
            typeof window.Window_SavefileList.prototype.drawContents !== 'function' ||
            typeof window.Window_SavefileList.prototype.drawText !== 'function'
        ) {
            return false;
        }

        const runtimeSource = this._getRuntimeSourceTextGroups();
        this._hookDrawContentsContext();
        this._hookDrawText(runtimeSource);
        this.hookDrawing(window.Window_SavefileList.prototype, 'drawText');
        this.hookDrawing(window.Window_SavefileList.prototype, 'textWidth');
        if (this._pluginDetected)
            this.precomputeCounts().catch((error) =>
                console.error('[BBCustomSaveWindowTranslator] Catalog scan failed', error)
            );
        return true;
    }

    _hookDrawContentsContext() {
        const prototype = window.Window_SavefileList.prototype;
        if (prototype._bbCustomSaveWindowTranslatorDrawContentsHooked) {
            return;
        }

        const original = prototype.drawContents;
        const translator = this;
        prototype.drawContents = function (info, rect, valid) {
            const previousContext = this._bbCustomSaveWindowTranslatorDrawContext;
            const previousMapName = this._bbCustomSaveWindowTranslatorMapName;
            this._bbCustomSaveWindowTranslatorDrawContext = true;
            this._bbCustomSaveWindowTranslatorMapName = info?.mapname;
            try {
                const view = { ...info };
                if (translator.isRuntimeTranslationActive())
                    for (const field of ['value1', 'value2', 'value3', 'value4', 'value5'])
                        if (typeof view[field] === 'string')
                            view[field] = translator.displayTexts.resolveText(
                                view[field],
                                translator.getRuntime()
                            );
                return original.call(this, view, rect, valid);
            } finally {
                this._bbCustomSaveWindowTranslatorDrawContext = previousContext;
                this._bbCustomSaveWindowTranslatorMapName = previousMapName;
            }
        };

        Object.defineProperty(prototype, '_bbCustomSaveWindowTranslatorDrawContentsHooked', {
            value: true,
            configurable: true,
            enumerable: false,
            writable: true,
        });
    }

    _hookDrawText(runtimeSource) {
        const prototype = window.Window_SavefileList.prototype;
        if (prototype._bbCustomSaveWindowTranslatorDrawTextHooked) {
            return;
        }

        const translatableTexts = runtimeSource.translatableTexts;
        const unitTexts = runtimeSource.unitTexts;
        const cacheType = this.getCacheType();
        const original = prototype.drawText;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const isUsableText = this.isUsableText.bind(this);

        prototype.drawText = function (text, x, y, maxWidth, align) {
            let rendered = text;

            try {
                if (!this._bbCustomSaveWindowTranslatorDrawContext || !isUsableText(text)) {
                    return original.call(this, rendered, x, y, maxWidth, align);
                }

                const runtime = getRuntime();
                if (!isRuntimeTranslationActive(runtime)) {
                    return original.call(this, rendered, x, y, maxWidth, align);
                }

                if (text === this._bbCustomSaveWindowTranslatorMapName) {
                    rendered = resolveRuntimeTranslation(text, runtime, 'map_name');
                    return original.call(this, rendered, x, y, maxWidth, align);
                }

                if (translatableTexts.has(text)) {
                    rendered = resolveRuntimeTranslation(text, runtime, cacheType, {
                        requireRuntimeTranslationActive: true,
                        missValue: text,
                    });
                    return original.call(this, rendered, x, y, maxWidth, align);
                }

                for (const unitText of unitTexts) {
                    if (!text.endsWith(unitText)) {
                        continue;
                    }

                    const translatedUnit = resolveRuntimeTranslation(unitText, runtime, cacheType, {
                        requireRuntimeTranslationActive: true,
                        missValue: unitText,
                    });
                    if (translatedUnit !== unitText) {
                        rendered = text.slice(0, -unitText.length) + translatedUnit;
                    }
                    break;
                }
            } catch (error) {
                console.warn(
                    '[BBCustomSaveWindowTranslator] drawText translation hook failed',
                    error
                );
            }

            return original.call(this, rendered, x, y, maxWidth, align);
        };

        Object.defineProperty(prototype, '_bbCustomSaveWindowTranslatorDrawTextHooked', {
            value: true,
            configurable: true,
            enumerable: false,
            writable: true,
        });
    }

    _resolvePluginParameters() {
        const pluginEntry = this.findPluginEntry(this.getPluginName());
        if (pluginEntry?.parameters && typeof pluginEntry.parameters === 'object') {
            return pluginEntry.parameters;
        }

        if (typeof window.PluginManager?.parameters === 'function') {
            const parameters = window.PluginManager.parameters(this.getPluginName());
            if (parameters && typeof parameters === 'object') {
                return parameters;
            }
        }

        return null;
    }

    _collectTitleEntries(parameters, output) {
        for (const [paramKey, value] of Object.entries(parameters)) {
            if (!/^Item\d+title$/i.test(paramKey)) {
                continue;
            }

            const text = String(value || '');
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text,
                source: { scope: 'pluginParam', paramKey },
            });
        }
    }

    _collectUnitEntries(parameters, output) {
        for (const [paramKey, value] of Object.entries(parameters)) {
            if (!/^ItemValue\d+unit$/i.test(paramKey)) {
                continue;
            }

            const text = String(value || '');
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text,
                source: { scope: 'pluginParam', paramKey },
            });
        }
    }

    _getRuntimeSourceTextGroups() {
        if (!this._scanPrepared) {
            this._scanEntries = this.buildScanEntries();
            for (const entry of this._scanEntries) this.entries.set(entry.text, entry);
        }

        const translatableTexts = new Set();
        const unitTexts = [];

        for (const entry of this.entries.values()) {
            const text = String(entry?.text || '');
            if (!this.isUsableText(text)) {
                continue;
            }

            translatableTexts.add(text);
            const paramKey = String(entry?.source?.paramKey || '');
            if (/^ItemValue\d+unit$/i.test(paramKey)) {
                unitTexts.push(text);
            }
        }

        unitTexts.sort((a, b) => b.length - a.length);
        return { translatableTexts, unitTexts };
    }

    _buildUniquePendingItems(runtime) {
        if (!this._scanPrepared) {
            this._scanEntries = this.buildScanEntries();
            for (const entry of this._scanEntries) this.entries.set(entry.text, entry);
        }

        const byCacheKey = new Map();
        for (const entry of this.entries.values()) {
            const text = String(entry?.text || '');
            if (!this.isUsableText(text)) {
                continue;
            }

            const cacheType = entry.cacheType || this.getCacheType();
            const cacheKey = runtime.getCacheKey(text, cacheType);
            if (byCacheKey.has(cacheKey)) {
                continue;
            }

            byCacheKey.set(cacheKey, {
                type: cacheType,
                id: `bb_custom_save_window_${byCacheKey.size}`,
                value: text,
                cacheKey,
            });
        }

        return Array.from(byCacheKey.values());
    }
}
