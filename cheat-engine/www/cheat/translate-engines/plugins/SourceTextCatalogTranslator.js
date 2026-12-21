import { isIdentifierFragment } from './DisplaySourceText.js';
import { escapeCatalogPattern } from './translators/JavaScriptTextCatalog.js';
import {
    getCatalogDrawingContext,
    withCatalogDrawing,
    resolveOtherCatalogSource,
    resolveNormalizedCatalogSource,
    resolveDecoratedLabels,
} from './CatalogDrawingContext.js';
import { preserveNativeBitmapText } from './BitmapTextCompatibility.js';
import { BasePluginTranslator } from './BasePluginTranslator.js';
import { parseJsonSafely, walkNestedJsonLike } from './translators/TranslatorHelpers.js';
import { TAG_TYPE, TAG_STYLE, TAG_BRACKET } from '../ai-engine/constants.js';
import { detectTranslationSuspicions } from '../ai-engine/TranslationSuspicions.js';

const DYNAMIC_VALUE_TAG = {
    description: 'Dynamic source text value',
    tagSymbol: 'COT',
    type: TAG_TYPE.WITH_CUSTOM_PARAMETER,
    style: TAG_STYLE.ESCAPE,
    bracket: TAG_BRACKET.SQUARE,
    maskValue: true,
    requiredConsistency: true,
};

/** Shared source-catalog scanner and presentation hooks for custom plugin families. */
export class SourceTextCatalogTranslator extends BasePluginTranslator {
    constructor() {
        super();
        this.entries = new Map();
        this.templates = [];
        this.drawing = 0;
    }

    getSourcePluginNames() {
        return this.getPluginAliases();
    }

    async precomputeCounts() {
        if (this.scanPromise) return this.scanPromise;
        this.scanPromise = this.buildCatalog().catch((error) => {
            this.scanPromise = null;
            throw error;
        });
        return this.scanPromise;
    }

    async buildCatalog() {
        const { extractJavaScriptTextCatalog } =
            await import('./translators/JavaScriptTextCatalog.js');
        this.extractCatalog = extractJavaScriptTextCatalog;
        await Promise.all(
            this.getSourcePluginNames().map(async (name) => {
                const plugin = this.findPluginEntry(name);
                if (!plugin?.status) return;
                const response = await fetch(`js/plugins/${plugin.name}.js`);
                if (!response.ok) throw new Error(`Cannot read ${plugin.name}: ${response.status}`);
                const catalog = this.collectSourceCatalog(await response.text(), name);
                for (const entry of catalog.entries)
                    if (!this.entries.has(entry.text))
                        this.entries.set(entry.text, { ...entry, plugin: name });
                this.collectParameterTexts(plugin.parameters);
            })
        );
        // Detection can precede database initialization. Read source files in
        // that case instead of permanently caching an empty event scan.
        if (this.shouldScanEventData()) {
            // Keep registry initialization independent of the object-translation
            // UI/batch-manager module graph. Loading map data is scan-time work.
            const { loadMapDataById } =
                await import('../../js/translation-runtime/ObjectTranslationModalMethods.js');
            const [commonEvents, mapInfos] = await Promise.all(
                [
                    ['CommonEvents', window.$dataCommonEvents],
                    ['MapInfos', window.$dataMapInfos],
                ].map(async ([name, existing]) => {
                    if (Array.isArray(existing)) return existing;
                    const response = await fetch(`data/${name}.json`);
                    if (!response.ok) throw new Error(`Cannot read ${name}: ${response.status}`);
                    const data = parseJsonSafely(await response.text());
                    if (!Array.isArray(data)) throw new Error(`Invalid ${name} data`);
                    return data;
                })
            );
            for (const event of commonEvents) this.collectCommandTexts(event?.list);
            for (const mapInfo of mapInfos) {
                if (!mapInfo?.id) continue;
                const map = await loadMapDataById(mapInfo.id);
                if (!map) continue;
                this.collectMapTexts(mapInfo, map);
                for (const event of map.events || [])
                    for (const page of event?.pages || []) this.collectCommandTexts(page.list);
            }
        }
        await this.collectAdditionalTexts();
        this.compileSourceEntries();
    }

    compileSourceEntries() {
        this.templates = [...this.entries.values()]
            .filter((entry) => entry.parts)
            .map((entry) => ({
                ...entry,
                pattern: new RegExp(
                    '^' + entry.parts.map(escapeCatalogPattern).join('([\\s\\S]*?)') + '$'
                ),
                fixedLength: entry.parts.join('').length,
            }))
            .sort((a, b) => b.fixedLength - a.fixedLength);
        const fragments = [...this.entries.keys()].filter((text) => this.isDisplayFragment(text));
        fragments.sort((a, b) => b.length - a.length);
        this.fragmentPattern = fragments.length
            ? new RegExp(fragments.map(escapeCatalogPattern).join('|'), 'g')
            : null;
    }

    collectMapTexts(mapInfo, map) {
        for (const text of [mapInfo.name, map.displayName]) {
            if (this.isUsableText(text)) this.entries.set(text, { text });
        }
    }

    isDisplayFragment(text) {
        return !text.includes('\n') && !text.includes('\\COT[') && text.length >= 2;
    }

    shouldScanEventData() {
        return true;
    }

    collectParameterTexts(parameters) {
        walkNestedJsonLike(parameters, (value, { path }) => {
            if (typeof value !== 'string' || !value.trim()) return;
            const field = [...path].reverse().find((part) => !/^\d+$/.test(part)) || '';
            if (
                !/^(?:choices|speakerName|name|text|message|title|label|description|helpText|commandName)$/i.test(
                    field
                )
            )
                return;
            if (parseJsonSafely(value, value) !== value) return;
            this.entries.set(value, { text: value });
        });
    }

    collectSourceCatalog(source) {
        return this.extractCatalog(source);
    }

    async collectAdditionalTexts() {
        // Optional source tables beyond plugin parameters and event scripts.
    }

    collectCommandTexts(list = []) {
        for (let index = 0; index < (list || []).length; index++) {
            const command = list[index];
            if (
                command.code === 357 &&
                this.getSourcePluginNames().includes(command.parameters[0]?.split('/').pop())
            ) {
                this.collectParameterTexts(command.parameters[3]);
            }
            if (command.code === 355) {
                let script = command.parameters[0];
                while (list[index + 1]?.code === 655) script += '\n' + list[++index].parameters[0];
                if (!/["'`]/.test(script) || /^\s*CBR-/.test(script)) continue;
                try {
                    const catalog = this.extractCatalog(script);
                    for (const entry of catalog.entries)
                        if (!this.entries.has(entry.text)) this.entries.set(entry.text, entry);
                } catch (error) {
                    // Some shipped event branches contain incomplete scripts.
                    // One invalid branch must not suppress all other UI strings.
                    console.warn(`[${this.getPluginName()}] Cannot parse event script`, {
                        script,
                        error,
                    });
                }
            }
        }
    }

    getPendingSourceEntries() {
        return [...this.entries].map(([value, entry]) => ({
            type: entry.cacheType || this.getCacheType(),
            value,
        }));
    }

    buildPendingItems(runtime) {
        return this.getPendingSourceEntries().map((entry, index) => ({
            ...entry,
            id: `cage_${index}`,
            cacheKey: runtime.getCacheKey(entry.value, entry.type),
        }));
    }

    getPendingItemCacheTypes(item) {
        return this.getTextCacheTypes(item.value);
    }

    getCatalogCacheTypes() {
        return [this.getCacheType()];
    }
    getTextCacheTypes(text) {
        const type = this.entries.get(text)?.cacheType;
        return type ? [type] : this.getCatalogCacheTypes();
    }

    resolveEscapeConvertedText(converted, runtime) {
        const escape = String.fromCharCode(27);
        const source = converted.split(escape).join('\\');
        const resolved = this.resolveText(source, runtime);
        const translated =
            resolved === source ? resolveDecoratedLabels(this, source, runtime) : resolved;
        return translated === source ? converted : translated.split('\\').join(escape);
    }

    collectUntranslated({ runtime }) {
        this.prepareDynamicValueTag(runtime);
        return this.buildPendingItems(runtime).filter(
            (item) =>
                !this.getPendingItemCacheTypes(item).some((type) =>
                    runtime.hasUsableCacheValue(runtime.getCacheKey(item.value, type))
                )
        );
    }

    getCachedCountsSync({ runtime }) {
        const total = this.entries.size;
        const left = this.collectUntranslated({ runtime }).length;
        return { total, left, totalStrings: total, leftStrings: left };
    }

    resolveText(text, runtime, depth = 0, allowFragments = true) {
        if (!this.isUsableText(text) || !this.isRuntimeTranslationActive(runtime)) return text;
        this.prepareDynamicValueTag(runtime);
        if (allowFragments) {
            const complete = resolveOtherCatalogSource(this, text, runtime, depth);
            if (complete !== text) return complete;
        }
        if (this.entries.has(text))
            return this.resolveRuntimeTranslation(text, runtime, this.getTextCacheTypes(text));
        if (depth < 2)
            for (const entry of this.templates) {
                const match = entry.pattern.exec(text);
                if (!match) continue;
                const translated = this.resolveRuntimeTranslation(
                    entry.text,
                    runtime,
                    this.getTextCacheTypes(entry.text)
                );
                if (translated === entry.text) continue;
                return translated.replace(/\\COT\[(\d+)\]/g, (_, index) =>
                    this.resolveText(match[Number(index) + 1] ?? '', runtime, depth + 1)
                );
            }
        if (allowFragments) {
            const complete = resolveOtherCatalogSource(this, text, runtime, depth, true);
            if (complete !== text) return complete;
        }
        if (allowFragments) {
            const normalized = resolveNormalizedCatalogSource(this, text, runtime, depth);
            if (normalized !== text) return normalized;
        }
        if (allowFragments && this.fragmentPattern)
            return text.replace(this.fragmentPattern, (source, index) => {
                if (isIdentifierFragment(text, index, source)) return source;
                return this.resolveRuntimeTranslation(
                    source,
                    runtime,
                    this.getTextCacheTypes(source)
                );
            });
        return text;
    }

    hookDrawing(prototype, name) {
        if (
            prototype === window.Bitmap?.prototype &&
            name === 'drawText' &&
            preserveNativeBitmapText(window.$plugins)
        )
            return;

        const original = prototype[name];
        const translator = this;
        prototype[name] = function (text, ...args) {
            if (translator.drawing) return original.call(this, text, ...args);
            return withCatalogDrawing(translator, text, (translated) => {
                translator.drawing++;
                try {
                    return original.call(this, translated, ...args);
                } finally {
                    translator.drawing--;
                }
            });
        };
    }

    prepareDynamicValueTag(runtime) {
        if (this.tagEngine === runtime.engine) return;
        this.registerPluginCustomTags([DYNAMIC_VALUE_TAG]);
        this.tagEngine = runtime.engine;
    }

    isCatalogMessageSource(text) {
        return (
            this.entries.has(text) ||
            this.templates.some(
                (entry) =>
                    ['message', 'message_portrait'].includes(entry.cacheType) &&
                    entry.pattern.test(text)
            )
        );
    }

    cacheMessageTranslation(text, message, runtime = this.getRuntime()) {
        // A display template is not evidence that an arbitrary dialogue belongs
        // to this plugin. Never manufacture message cache values from fragments.
        if (!this.isCatalogMessageSource(text)) return;
        const key = runtime.getMessageCacheKey(text, { hasPortrait: !!message.faceName() });
        if (runtime.hasUsableCacheValue(key)) return;
        const translated = this.resolveText(text, runtime, 0, false);
        if (translated !== text) {
            const suspicions = detectTranslationSuspicions(
                text,
                translated,
                runtime.engine?.tagManager,
                {
                    sourceLang: runtime.sourceLang,
                    targetLang: runtime.targetLang,
                }
            );
            runtime.setCacheValue(key, translated, {
                persist: false,
                notify: false,
                ...(suspicions.length ? { suspicions } : {}),
            });
        }
    }

    enablePluginTranslation() {
        if (
            typeof window.Window_Base?.prototype.drawText !== 'function' ||
            typeof window.Window_Base?.prototype.drawTextEx !== 'function' ||
            typeof window.Bitmap?.prototype.drawText !== 'function' ||
            typeof window.Game_Message?.prototype.add !== 'function' ||
            typeof window.Window_Message?.prototype.startMessage !== 'function'
        )
            return false;
        this.prepareDynamicValueTag(this.getRuntime());
        getCatalogDrawingContext().catalogs.add(this);
        // Core drawTextEx uses Bitmap.drawText for individual glyphs. The shared
        // drawing guard prevents translating those glyphs a second time.
        this.hookDrawing(window.Window_Base.prototype, 'drawText');
        this.hookDrawing(window.Window_Base.prototype, 'drawTextEx');
        this.hookDrawing(window.Bitmap.prototype, 'drawText');
        const translator = this;
        for (const method of ['flushTextState', 'processNormalCharacter']) {
            const original = window.Window_Base.prototype[method];
            if (typeof original !== 'function') continue;
            window.Window_Base.prototype[method] = function (...args) {
                // Message rendering also flushes glyph buffers asynchronously,
                // outside drawTextEx. They already belong to the translated text.
                translator.drawing++;
                try {
                    return original.apply(this, args);
                } finally {
                    translator.drawing--;
                }
            };
        }
        const add = window.Game_Message.prototype.add;
        window.Game_Message.prototype.add = function (text) {
            // Feed the standard pipeline without turning translations into sources.
            translator.cacheMessageTranslation(text, this);
            return add.apply(this, arguments);
        };
        const start = window.Window_Message.prototype.startMessage;
        window.Window_Message.prototype.startMessage = function (...args) {
            const message = window.$gameMessage;
            const sourceTexts = message._texts;
            if (translator.isComposedMessage?.(sourceTexts)) {
                const runtime = translator.getRuntime();
                if (translator.isRuntimeTranslationActive(runtime))
                    message._texts = sourceTexts.map((line) =>
                        line.trim() ? translator.resolveText(line, runtime, 0, false) : line
                    );
            } else {
                const source = sourceTexts.join('\n');
                const translated = translator.isCatalogMessageSource(source)
                    ? translator.resolveText(source, translator.getRuntime(), 0, false)
                    : source;
                if (translated !== source) message._texts = translated.split('\n');
            }
            try {
                return start.apply(this, args);
            } finally {
                message._texts = sourceTexts;
            }
        };
        this.precomputeCounts().catch((error) =>
            console.error(`[${this.getPluginName()}] Catalog scan failed`, error)
        );
        return true;
    }
}
