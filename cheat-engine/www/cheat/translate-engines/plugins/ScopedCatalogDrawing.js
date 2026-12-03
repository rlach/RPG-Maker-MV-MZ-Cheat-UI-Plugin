import { getCatalogDrawingContext } from './CatalogDrawingContext.js';

/** Scope shared catalog drawing and measurement to plugin-local window constructors. */
export function hookCatalogWindowNames(translator, names, methods = ['drawText']) {
    const prototype = window.Window_Base?.prototype;
    if (!prototype?.drawText) return false;
    getCatalogDrawingContext().catalogs.add(translator);
    for (const method of methods) {
        if (typeof prototype[method] !== 'function') continue;
        const original = prototype[method];
        const drawing = Object.create(prototype);
        translator.hookDrawing(drawing, method);
        prototype[method] = function (text, ...args) {
            return (
                typeof names === 'function' ? names(this) : names.includes(this.constructor?.name)
            )
                ? drawing[method].call(this, text, ...args)
                : original.call(this, text, ...args);
        };
    }
    return true;
}

/** Install scoped drawing and hydrate original sources before the first menu redraw. */
export function enableScopedCatalogDrawing(translator, scope, methods) {
    if (!hookCatalogWindowNames(translator, scope, methods)) return false;
    translator
        .precomputeCounts()
        .catch((error) =>
            console.error(`[${translator.getPluginName()}] Source hydration failed`, error)
        );
    return true;
}
