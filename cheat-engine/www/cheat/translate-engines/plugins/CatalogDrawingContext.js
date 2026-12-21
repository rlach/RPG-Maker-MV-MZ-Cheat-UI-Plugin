import { displayLabelRuns } from './DisplaySourceText.js';
import { ensureRootWindowStateValue } from '../../js/RootWindowState.js';

/** Resolve complete catalog sources before any nested renderer replaces fragments. */
export function getCatalogDrawingContext() {
    return ensureRootWindowStateValue('__CHEAT_CATALOG_DRAWING__', () => ({
        depth: 0,
        catalogs: new Set(),
        normalizers: new Map(),
    }));
}
export function withCatalogDrawing(translator, text, draw) {
    const state = getCatalogDrawingContext();
    if (state.depth) return draw(text);
    const runtime = translator.getRuntime();
    const resolved = translator.resolveText(text, runtime);
    const translated =
        resolved === text ? resolveDecoratedLabels(translator, text, runtime) : resolved;
    state.depth++;
    try {
        return draw(translated);
    } finally {
        state.depth--;
    }
}
export function resolveOtherCatalogSource(translator, text, runtime, depth, templates = false) {
    // Catalog resolution also runs in headless scan/validation contexts.
    if (typeof window === 'undefined') return text;
    for (const other of getCatalogDrawingContext().catalogs) {
        if (other === translator) continue;
        const known = templates
            ? other.templates.some((entry) => entry.pattern.test(text))
            : other.entries.has(text);
        if (!known) continue;
        const translated = other.resolveText(text, runtime, depth, false);
        if (translated !== text) return translated;
    }
    return text;
}

export function registerCatalogTextNormalizer(name, normalize) {
    getCatalogDrawingContext().normalizers.set(name, normalize);
}
export function resolveNormalizedCatalogSource(translator, text, runtime, depth) {
    if (typeof window === 'undefined') return text;
    for (const normalize of getCatalogDrawingContext().normalizers.values()) {
        const normalized = normalize(text);
        if (!normalized) continue;
        let translated = translator.resolveText(normalized.text, runtime, depth, false);
        if (translated === normalized.text)
            translated = resolveOtherCatalogSource(translator, normalized.text, runtime, depth);
        if (translated === normalized.text)
            translated = resolveOtherCatalogSource(
                translator,
                normalized.text,
                runtime,
                depth,
                true
            );
        if (translated !== normalized.text) return normalized.restore(translated);
    }
    return text;
}

export function resolveDecoratedLabels(translator, text, runtime) {
    if (
        typeof text !== 'string' ||
        (!/[\\:：+（）()\n<>]/.test(text) && !text.includes(String.fromCharCode(27))) ||
        typeof window === 'undefined'
    )
        return text;
    const state = getCatalogDrawingContext();
    if (!state.menuLabels || !translator.isRuntimeTranslationActive(runtime)) return text;
    const canonical = text.split(String.fromCharCode(27)).join('\\');
    const prefix = /^(?:\\[CI]\[\d+\]|[:：]\s*)+/iu.exec(canonical);
    if (prefix) {
        const body = text.slice(prefix[0].length);
        const translated = resolveLabel(body);
        if (translated !== body) return text.slice(0, prefix[0].length) + translated;
    }
    function resolveLabel(source) {
        for (const catalog of state.catalogs) {
            if (!catalog.entries.has(source)) continue;
            const translated = catalog.resolveText(source, runtime, 0, false);
            if (translated !== source) return translated;
        }
        return source;
    }
    let output = '';
    let start = 0;
    for (const match of displayLabelRuns(canonical)) {
        const source = match[1];
        if (!source || source === text) continue;
        const translated = resolveLabel(source);
        if (translated === source) continue;
        output += text.slice(start, match.index) + translated;
        start = match.index + source.length;
    }
    return start ? output + text.slice(start) : text;
}
