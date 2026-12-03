import { getCatalogDrawingContext } from '../CatalogDrawingContext.js';
import { DisplaySourceCatalog } from '../DisplaySourceCatalog.js';
import { collectBoundDisplaySources } from './BoundDisplaySources.js';
import { readOriginalPluginEventLists } from './TranslatorHelpers.js';
import { readOriginalUiPlugins } from './MyGameTextCatalog.js';
import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { FtkrCustomSimpleActorStatusTranslator } from './FtkrCustomSimpleActorStatusTranslator.js';
import { normalizeText, parseJsonSafely } from './TranslatorHelpers.js';

/**
 * FTKR_CSS_DetailedStatus translator
 *
 * Plugin: FTKR_CSS_DetailedStatus.js
 * Supported versions:
 * - v2.1.4 (MV): detailed status layout labels from statusList entries.
 *
 * Notes:
 * - Translatable text is stored in plugin parameter `statusList` (struct array).
 * - Command tokens (for example `name`, `param(%1)`, `custom(%1)`) are never
 *   translated because they are parser/control syntax, not display payload.
 * - Runtime translation occurs only at drawing, with a shared FTKR render guard.
 *   Runtime status definitions remain original and safe for subsequent MT scans.
 */

const CACHE_TYPE = 'plugin_ftkr_css_detailed_status';

const KNOWN_STATUS_CONTROL_TOKENS = new Set([
    'name',
    'nickname',
    'class',
    'level',
    'hp',
    'mp',
    'tp',
    'face',
    'face(%1)',
    'chara',
    'sv',
    'state',
    'state2(%1)',
    'profile',
    'param(%1)',
    'pbase(%1)',
    'pdiff(%1)',
    'equip(%1)',
    'eparam(%1)',
    'custom(%1)',
    'gauge(%1)',
    'agauge(%1)',
    'cgauge(%1)',
    'image',
    'image(%1)',
    'message',
    'text(%1)',
    'eval(%1)',
    'streval(%1)',
    'line',
    'aop(%1)',
    'aopbase(%1)',
    'aopdiff(%1)',
    'eaop(%1)',
    'iname',
    'iicon',
    'idesc',
    'itype',
    'ietype',
    'iscope',
    'ielement',
    'iparam(%1)',
    'iimage(%1)',
    'mapname',
]);

function isStatusControlToken(text) {
    const normalized = normalizeText(text).toLowerCase();
    if (!normalized) {
        return false;
    }

    if (KNOWN_STATUS_CONTROL_TOKENS.has(normalized)) {
        return true;
    }

    return /^[a-z_][a-z0-9_]*(\(%1\))?$/.test(normalized);
}

function shouldTranslateStatusValue(textToken) {
    return normalizeText(textToken).toLowerCase() === 'text(%1)';
}

export class FtkrCssDetailedStatusTranslator extends BasePluginTranslator {
    constructor() {
        super();
        this.displayCatalog = new DisplaySourceCatalog(this.getPluginName(), this.getCacheType());
        this._scanPrepared = false;
        this._scanEntries = [];
        this._scanPromise = null;
        this._simpleActorStatusTranslator = new FtkrCustomSimpleActorStatusTranslator();
    }

    getPluginName() {
        return 'FTKR_CSS_DetailedStatus';
    }

    getPluginLabel() {
        return 'FTKR CSS DetailedStatus';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    appendTextEntry(text, source, output) {
        if (!this.isUsableText(text)) {
            return;
        }

        output.push({ text, source });
    }

    parseStatusList(rawValue) {
        const parsedArray = parseJsonSafely(rawValue, []);
        if (!Array.isArray(parsedArray)) {
            return [];
        }

        return parsedArray
            .map((entry) => parseJsonSafely(entry, entry))
            .filter((entry) => entry && typeof entry === 'object');
    }

    collectStatusListEntries(rawStatusList, scope, output) {
        const statusList = this.parseStatusList(rawStatusList);

        for (let index = 0; index < statusList.length; index++) {
            const entry = statusList[index];
            const textToken = normalizeText(entry?.text);
            const valueText = normalizeText(entry?.value);

            if (this.isUsableText(textToken) && !isStatusControlToken(textToken)) {
                this.appendTextEntry(textToken, { scope, index, field: 'text' }, output);
            }

            if (this.isUsableText(valueText) && shouldTranslateStatusValue(textToken)) {
                const extracted = collectBoundDisplaySources([], [valueText]);
                for (const entry of extracted)
                    output.push({ ...entry, source: { scope, index, field: 'value' } });
                if (!extracted.length && !/[$;{}]|\bif\s*\(/.test(valueText))
                    this.appendTextEntry(valueText, { scope, index, field: 'value' }, output);
            }
        }
    }

    collectParameterEntries(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object') {
            return;
        }

        this.collectStatusListEntries(parameters.statusList, scope, output);
    }

    resolveCombinedRuntimeTranslation(text, runtime) {
        if (this._simpleActorStatusTranslator._scanEntries.some((entry) => entry.text === text))
            return this._simpleActorStatusTranslator.translateCssText(text, runtime);
        if (!this._scanEntries.some((entry) => entry.text === text))
            return this.displayCatalog.resolveText(text, runtime);
        return this.resolveRuntimeTranslation(text, runtime, this.getCacheType(), {
            requireRuntimeTranslationActive: true,
            harvestMissing: false,
        });
    }

    enablePluginTranslation() {
        const windowStatusPrototype = window.Window_Status?.prototype;
        const windowBasePrototype = window.Window_Base?.prototype;

        if (!windowStatusPrototype?.refresh || !globalThis.FTKR?.CSS?.DS?.detailedStatus) {
            return false;
        }

        if (
            !windowBasePrototype?.drawCssActorStatusBase ||
            !windowBasePrototype?.drawText ||
            !windowBasePrototype?.drawTextEx
        ) {
            return false;
        }

        getCatalogDrawingContext().catalogs.add(this.displayCatalog);
        const getRuntime = this.getRuntime.bind(this);
        const resolveCombinedRuntimeTranslation = this.resolveCombinedRuntimeTranslation.bind(this);

        const originalDrawCssActorStatusBase = windowBasePrototype.drawCssActorStatusBase;
        windowBasePrototype.drawCssActorStatusBase = function () {
            this.__ftkrCssDetailedTranslationDepth =
                (Number(this.__ftkrCssDetailedTranslationDepth) || 0) + 1;
            try {
                return originalDrawCssActorStatusBase.apply(this, arguments);
            } finally {
                this.__ftkrCssDetailedTranslationDepth = Math.max(
                    0,
                    (Number(this.__ftkrCssDetailedTranslationDepth) || 1) - 1
                );
            }
        };

        for (const method of ['drawText', 'drawTextEx']) {
            const original = windowBasePrototype[method];
            windowBasePrototype[method] = function (text, ...args) {
                if (
                    this.__ftkrCssTranslatedRender ||
                    !(Number(this.__ftkrCssDetailedTranslationDepth) > 0)
                )
                    return original.call(this, text, ...args);
                const translated = resolveCombinedRuntimeTranslation(text, getRuntime());
                if (translated === text) return original.call(this, text, ...args);
                this.__ftkrCssTranslatedRender = true;
                try {
                    return original.call(this, translated, ...args);
                } finally {
                    this.__ftkrCssTranslatedRender = false;
                }
            };
        }

        if (this._pluginDetected) this.precomputeCounts().catch(console.error);
        return true;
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
                this.displayCatalog.entries = new Map(
                    this._scanEntries.map((entry) => [entry.text, entry])
                );
                this.displayCatalog.compileSourceEntries();
                this._scanPrepared = true;
            })
            .catch((error) => {
                console.warn('[FtkrCssDetailedStatusTranslator] Scan failed', error);
                throw error;
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    async buildScanEntries() {
        const entries = [];

        for (const plugin of await readOriginalUiPlugins([this.getPluginName()]))
            this.collectParameterEntries(plugin.parameters, 'originalPluginParameter', entries);
        await this._simpleActorStatusTranslator.precomputeCounts();
        const expressions = [];
        for (const plugin of await readOriginalUiPlugins([this.getPluginName()]))
            for (const row of this.parseStatusList(plugin.parameters.statusList))
                if (shouldTranslateStatusValue(row.text)) expressions.push(row.value);
        entries.push(
            ...collectBoundDisplaySources(await readOriginalPluginEventLists(), expressions)
        );
        const simpleTexts = new Set(
            this._simpleActorStatusTranslator._scanEntries.map((entry) => entry.text)
        );
        return entries.filter((entry) => !simpleTexts.has(entry.text));
    }

    buildUniquePendingItems(runtime) {
        const byCacheKey = new Map();

        for (const entry of this._scanEntries) {
            const text = entry?.text;
            if (!this.isUsableText(text)) {
                continue;
            }

            const cacheKey = runtime.getCacheKey(text, this.getCacheType());
            if (byCacheKey.has(cacheKey)) {
                continue;
            }

            byCacheKey.set(cacheKey, {
                type: this.getCacheType(),
                id: `plugin_ftkr_css_detailed_status_${byCacheKey.size}`,
                value: text,
                cacheKey,
            });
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
}
