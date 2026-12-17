import { isRpgMakerMv } from '../../../js/RpgMakerRuntime.js';
import { withVariableDisplayContext } from '../../../js/translation-runtime/VariableDisplayContext.js';
import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { parseJsonSafely, readOriginalPluginEventLists } from './TranslatorHelpers.js';

const RUNTIME_HOOK_GUARD = '__CHEAT_CBR_ERO_STATUS_MV_TRANSLATOR_HOOKED__';
const PAGE_PLUGIN_NAME_RE = /^CBR_eroStatus_(\d+)$/i;

export function extractCbrSubjectChanges(list) {
    const subjects = [];
    for (let index = 0; index < list.length; index++) {
        if (list[index]?.code !== 355) continue;
        let script = list[index].parameters[0];
        while (list[index + 1]?.code === 655) script += '\n' + list[++index].parameters[0];
        for (const [, args] of script.matchAll(
            /\$gameSystem\.CBR_eroSta_change\s*\(\s*\[((?:[^"\]]|"(?:\\.|[^"\\])*")*)\]/g
        )) {
            for (const [literal] of args.matchAll(/"(?:\\.|[^"\\])*"/g)) {
                const subject = /^\d+_t=\d+_subject=(.*)$/.exec(parseJsonSafely(literal, ''))?.[1];
                if (subject) subjects.push(subject.replace(/@([@_=])/g, '$1'));
            }
        }
    }
    return subjects;
}

function toSafeArray(value) {
    return Array.isArray(value) ? value : [];
}

function isTextLabelParameterKey(rawKey) {
    if (typeof rawKey !== 'string') {
        return false;
    }

    const normalized = rawKey
        .replace(/[#＃_＿]/g, ' ')
        .replace(/\s+/g, ' ')
        .trim();

    if (!normalized) {
        return false;
    }

    return /(テキスト|text)\s*\d+/i.test(normalized);
}

export class CbrEroStatusMvTranslator extends BasePluginTranslator {
    constructor() {
        super();
        this._scanEntries = [];
        this._scanPromise = null;
        this._lastScanKey = '';
        this._eventSubjects = null;
    }

    detectPlugin() {
        if (!isRpgMakerMv()) {
            return false;
        }
        return super.detectPlugin();
    }

    getPluginName() {
        return 'CBR_eroStatus_main';
    }

    getPluginLabel() {
        return 'CBR eroStatus (MV)';
    }

    getCacheType() {
        return 'plugin_cbr_erostatus_mv';
    }

    findPagePluginEntries() {
        const plugins = toSafeArray(window.$plugins);
        const result = [];

        for (const plugin of plugins) {
            if (!plugin || typeof plugin.name !== 'string') {
                continue;
            }

            const match = PAGE_PLUGIN_NAME_RE.exec(plugin.name.trim());
            if (!match) {
                continue;
            }

            result.push({
                pageNo: Number(match[1]) || 0,
                name: plugin.name,
                parameters:
                    plugin.parameters && typeof plugin.parameters === 'object'
                        ? plugin.parameters
                        : {},
            });
        }

        result.sort((a, b) => a.pageNo - b.pageNo);
        return result;
    }

    isTranslatableSubjectTemplate(text) {
        if (!this.isUsableText(text)) {
            return false;
        }
        const stripped = String(text)
            .replace(/\\(?:[VNPCI]\[\d+\]|[{}\\G])/gi, '')
            .trim();
        return stripped !== '';
    }

    appendScanEntriesFromParameters(parameters, pageNo, output, scope) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        const pushEntry = (text, rowNo, sourceKey) => {
            if (!this.isTranslatableSubjectTemplate(text)) {
                return;
            }

            output.push({
                text,
                source: {
                    scope,
                    pageNo,
                    rowNo,
                    sourceKey,
                },
            });
        };

        for (let index = 1; index < 100; index++) {
            const key = `txtSubject_${index}`;
            const text = typeof parameters[key] === 'string' ? parameters[key] : '';
            pushEntry(text, index, key);
        }

        const keys = Object.keys(parameters);
        for (const key of keys) {
            if (!isTextLabelParameterKey(key)) {
                continue;
            }

            const value = typeof parameters[key] === 'string' ? parameters[key] : '';
            if (!this.isUsableText(value)) {
                continue;
            }

            const match = key.match(/(\d+)/);
            const rowNo = match ? Number(match[1]) || 0 : 0;
            pushEntry(value, rowNo, key);
        }
    }

    appendScanEntriesFromRuntimeState(output) {
        if (!Array.isArray(output)) {
            return;
        }

        const pages = toSafeArray(window.CBR_eroStatus);
        for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
            const page = pages[pageIdx];
            if (!page || !Array.isArray(page.t)) {
                continue;
            }

            for (let rowIdx = 0; rowIdx < page.t.length; rowIdx++) {
                const row = page.t[rowIdx];
                const text = row && typeof row.subject === 'string' ? row.subject : '';
                if (!this.isTranslatableSubjectTemplate(text)) {
                    continue;
                }

                output.push({
                    text,
                    source: {
                        scope: 'runtimeCBR_eroStatus',
                        pageIdx,
                        rowNo: rowIdx + 1,
                    },
                });
            }
        }
    }

    computeScanKey(entries) {
        const normalized = Array.isArray(entries)
            ? entries
                  .map((entry) => (typeof entry?.text === 'string' ? entry.text.trim() : ''))
                  .filter((text) => text !== '')
                  .sort()
            : [];

        return normalized.join('\n');
    }

    refreshScanEntries(force = false) {
        const entries = this.buildScanEntries();
        const nextScanKey = this.computeScanKey(entries);

        if (force || nextScanKey !== this._lastScanKey) {
            this._scanEntries = Array.isArray(entries) ? entries : [];
            this._lastScanKey = nextScanKey;
        }
    }

    ensureRuntimeHook() {
        if (window[RUNTIME_HOOK_GUARD]) {
            return;
        }

        if (
            !window.Window_EroStatus ||
            !window.Window_EroStatus.prototype ||
            typeof window.Window_EroStatus.prototype.update !== 'function'
        ) {
            return;
        }

        this.enablePluginTranslation();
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
                    id: `plugin_cbr_erostatus_mv_${byCacheKey.size}`,
                    value: text,
                    cacheKey,
                });
            }
        }

        return Array.from(byCacheKey.values());
    }

    resolveDynamicDrawSegment(text) {
        if (!this.isUsableText(text)) {
            return text;
        }

        const trimmed = String(text).trim();
        if (/^[+-]?\d+(?:\.\d+)?$/.test(trimmed)) {
            return text;
        }

        const runtime = this.getRuntime();
        if (!this.isRuntimeTranslationActive(runtime)) {
            return text;
        }

        return this.resolveRuntimeTranslation(
            text,
            runtime,
            [this.getCacheType(), 'variable_value', 'enemy_name', 'actor_name'],
            {
                requireRuntimeTranslationActive: true,
                missValue: text,
                harvestMissing: false,
            }
        );
    }

    translateSubjectValue(subject, runtime) {
        if (!this.isUsableText(subject)) {
            return subject;
        }

        if (!runtime || !this.isRuntimeTranslationActive(runtime)) {
            return subject;
        }

        // Pure escape templates like "\V[126]" or "\V[41]" have no static text to translate;
        // their expanded values are translated via VariableDisplayContext / resolveDynamicDrawSegment.
        const strippedTemplate = String(subject)
            .replace(/\\(?:[VNPCI]\[\d+\]|[{}\\G])/gi, '')
            .trim();
        if (!strippedTemplate) {
            return subject;
        }

        return this.resolveRuntimeTranslation(subject, runtime);
    }

    applyRuntimeSubjectTranslations() {
        const pages = toSafeArray(window.CBR_eroStatus);
        const runtime = this.getRuntime();
        const originals = [];
        if (!this.isRuntimeTranslationActive(runtime)) return originals;

        for (const page of pages) {
            if (!page || !Array.isArray(page.t)) {
                continue;
            }

            for (const item of page.t) {
                if (!item || typeof item !== 'object') {
                    continue;
                }

                const currentSubject = typeof item.subject === 'string' ? item.subject : '';
                if (!this.isUsableText(currentSubject)) {
                    continue;
                }

                const translated = this.translateSubjectValue(currentSubject, runtime);
                if (translated !== currentSubject) {
                    originals.push([item, currentSubject]);
                    item.subject = translated;
                }
            }
        }
        return originals;
    }

    enablePluginTranslation() {
        if (window[RUNTIME_HOOK_GUARD]) {
            return true;
        }

        if (
            !window.Window_EroStatus ||
            !window.Window_EroStatus.prototype ||
            typeof window.Window_EroStatus.prototype.update !== 'function'
        ) {
            return false;
        }

        const original = window.Window_EroStatus.prototype.update;
        const translator = this;

        window.Window_EroStatus.prototype.update = function () {
            if (this.CBR_complete?.()) {
                const input = window.Input;
                const switchingPage =
                    this.isOpenAndActive?.() &&
                    (input?.isRepeated('right') || input?.isRepeated('left'));
                if (!switchingPage) return original.apply(this, arguments);
            }

            const contents = this.contents;
            const ctx = contents?.context;
            let savedMeasureText = null;
            let savedDrawText = null;

            if (ctx && typeof ctx.measureText === 'function') {
                savedMeasureText = ctx.measureText;
                ctx.measureText = function (text) {
                    const resolved = translator.resolveDynamicDrawSegment(text);
                    return savedMeasureText.call(this, resolved);
                };
            }

            if (contents && typeof contents.drawText === 'function') {
                savedDrawText = contents.drawText;
                contents.drawText = function (text, x, y, maxWidth, lineHeight, align) {
                    const resolved = translator.resolveDynamicDrawSegment(text);
                    return savedDrawText.call(this, resolved, x, y, maxWidth, lineHeight, align);
                };
            }

            const originals = translator.applyRuntimeSubjectTranslations();
            try {
                return withVariableDisplayContext(() => original.apply(this, arguments));
            } finally {
                for (const [item, subject] of originals) item.subject = subject;
                if (ctx && savedMeasureText) {
                    ctx.measureText = savedMeasureText;
                }
                if (contents && savedDrawText) {
                    contents.drawText = savedDrawText;
                }
            }
        };

        window[RUNTIME_HOOK_GUARD] = true;
        return true;
    }

    async precomputeCounts() {
        if (!this.ensureDetection()) {
            return;
        }

        this.ensureRuntimeHook();

        if (this._eventSubjects) {
            this.refreshScanEntries(false);
            return;
        }

        if (this._scanPromise) {
            return this._scanPromise;
        }

        this._scanPromise = Promise.resolve()
            .then(async () => {
                const subjects = new Set();
                for (const list of await readOriginalPluginEventLists()) {
                    for (const text of extractCbrSubjectChanges(list))
                        if (this.isTranslatableSubjectTemplate(text)) subjects.add(text);
                }
                this._eventSubjects = subjects;
                this.refreshScanEntries(true);
            })
            .catch((error) => {
                console.warn('[CbrEroStatusMvTranslator] Scan failed', error);
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    buildScanEntries() {
        const entries = [];

        const pageEntries = this.findPagePluginEntries();
        for (const pageEntry of pageEntries) {
            this.appendScanEntriesFromParameters(
                pageEntry.parameters,
                pageEntry.pageNo,
                entries,
                'pluginEntryParameter'
            );

            if (window.PluginManager && typeof PluginManager.parameters === 'function') {
                const runtimeParameters = PluginManager.parameters(pageEntry.name);
                this.appendScanEntriesFromParameters(
                    runtimeParameters,
                    pageEntry.pageNo,
                    entries,
                    'runtimePluginManagerParameter'
                );
            }
        }

        this.appendScanEntriesFromRuntimeState(entries);
        for (const text of this._eventSubjects || [])
            entries.push({ text, source: { scope: 'subjectChange' } });

        return entries;
    }

    collectUntranslated({ runtime }) {
        if (!runtime) {
            return [];
        }

        this.ensureRuntimeHook();
        this.refreshScanEntries(false);

        const items = this.buildUniquePendingItems(runtime);
        return items.filter((item) => !runtime.hasUsableCacheValue(item.cacheKey));
    }

    getCachedCountsSync({ runtime }) {
        if (!runtime) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        this.ensureRuntimeHook();
        this.refreshScanEntries(false);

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
