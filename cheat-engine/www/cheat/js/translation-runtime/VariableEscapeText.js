import { isTranslationActive } from '../CommandTranslationManager.js';
/** Cached variables enter native escape conversion after its initial slash pass.
 * Normalize control tags only; preserve literal escaped slashes and ordinary paths.
 */
export function normalizeVariableEscapeText(text) {
    if (typeof text !== 'string') return text;
    return text.replace(/\\\\|\\([A-Za-z]+(?=\[)|G\b|[{}.!><^|$])/g, (tag, code) =>
        code ? '\x1b' + code : tag
    );
}

/** Resolve display-only actor/party references, including enemy-name level suffixes. */
export function resolveReferenceName(text, runtime) {
    if (typeof text !== 'string' || !isTranslationActive(runtime)) return text;
    const level = /^(.*?)(\s+Lv\.?\s*\d+)$/i.exec(text);
    for (const [source, suffix] of [[text, ''], ...(level ? [[level[1], level[2]]] : [])])
        for (const type of ['actor_name', 'enemy_name', 'command']) {
            const key = runtime.getCacheKey(source, type);
            if (!runtime.hasUsableCacheValue(key)) continue;
            runtime.trackCacheKeyUsage(key, { harvestMissing: false });
            return normalizeVariableEscapeText(runtime.translationCache.get(key)) + suffix;
        }
    return text;
}

/** Finish references introduced after the engine's fixed two variable passes.
 * Bound repeated expansion and retain unresolved cyclic references safely.
 */
export function resolveInsertedReferences(text, renderer, readVariable, currency) {
    if (typeof text !== 'string') return text;
    const escape = String.fromCharCode(27);
    const variables = new RegExp(escape + 'V\\[(\\d+)\\]', 'gi');
    const seen = new Set();
    for (let depth = 0; depth < 16 && text.search(variables) >= 0 && !seen.has(text); depth++) {
        seen.add(text);
        text = text.replace(variables, (_, id) =>
            normalizeVariableEscapeText(readVariable(Number(id)))
        );
    }
    return text
        .replace(new RegExp(escape + 'N\\[(\\d+)\\]', 'gi'), (tag, id) =>
            renderer.actorName ? renderer.actorName(Number(id)) : tag
        )
        .replace(new RegExp(escape + 'P\\[(\\d+)\\]', 'gi'), (tag, id) =>
            renderer.partyMemberName ? renderer.partyMemberName(Number(id)) : tag
        )
        .replace(new RegExp(escape + 'G\\b', 'gi'), (tag) => currency ?? tag);
}
