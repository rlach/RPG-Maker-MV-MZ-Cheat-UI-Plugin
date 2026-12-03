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
    const translated = translator.resolveText(text, translator.getRuntime());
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
