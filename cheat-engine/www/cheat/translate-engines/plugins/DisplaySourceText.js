/** Canonical display text, before native escape expansion or line drawing. */
export function normalizeDisplaySourceText(value) {
    return String(value ?? '')
        .replaceAll('\x1b', '\\')
        .replace(/\r\n/g, '\n')
        .replace(/\\n(?!\[|<|[A-Za-z0-9_])/g, '\n');
}

/** Numeric runtime values and reference-only wrappers are not translation sources. */
export function hasDisplayTextContent(value) {
    const visible = normalizeDisplaySourceText(value)
        .replace(/\\[A-Za-z]+\[[^\]]*\]/g, '')
        .replace(/\\[{}.!|><^]/g, '')
        .trim();
    return !!visible && !/^[\d\s.,+\-/:％%]+(?:ml|l|kg|g|cm|m)?$/i.test(visible);
}

/** The parser exposes lines for renderers; display variables own the whole block. */
export function completeDisplayCatalogEntries(entries) {
    const blocks = entries.filter((entry) => !entry.parts && entry.text.includes('\n'));
    return entries.filter(
        (entry) =>
            !blocks.some((block) => block !== entry && block.text.split('\n').includes(entry.text))
    );
}

export function isIdentifierFragment(text, index, fragment) {
    return (
        /^[A-Za-z0-9_]+$/.test(fragment) &&
        (/[A-Za-z0-9_\\]/.test(text[index - 1] || '') ||
            text.charCodeAt(index - 1) === 27 ||
            /[A-Za-z0-9_]/.test(text[index + fragment.length] || ''))
    );
}

export function displayLabelRuns(text) {
    return text.matchAll(
        /\\[a-zA-Z_]+(?:\[(?:[^[\]\n]|\[[^\]]*\])*\])?|<[^>\n]*>|%(?:id|\d+)|([\p{L}\p{M}][\p{L}\p{M}！？，。、「」…・ー]*(?: +[\p{L}\p{M}]+)*)/gu
    );
}
