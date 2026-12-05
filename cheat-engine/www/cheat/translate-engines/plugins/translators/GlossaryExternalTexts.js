/** SceneGlossary author extension: immutable @start/@end text resources.
 * Normalize native ESC tags back to authored slashes for stable cache identity. */
export const EXTERNAL_GLOSSARY_TABLES = {
    HELPTEXT: 'GlossaryHelpText',
    WPTEXT: 'GlossaryWeaponText',
    AMTEXT: 'GlossaryArmorText',
    WDTEXT: 'GlossaryWordText',
    SPTEXT: 'GlossarySPText',
};
export const externalGlossaryPattern = () =>
    // eslint-disable-next-line no-control-regex -- Native RPG Maker ESC marker.
    /(?:\\|\x1b)(HELPTEXT|WPTEXT|AMTEXT|WDTEXT|SPTEXT)\[(\d+)\]/gi;
export const hasExternalGlossaryReference = (text) =>
    typeof text === 'string' && externalGlossaryPattern().test(text);
export function parseExternalGlossaryText(source) {
    const result = new Map();
    const clean = source.replace(/\/\*[\s\S]*?\*\//g, '').replace(/\/\/[^\n]*/g, '');
    let id = null;
    for (const line of clean.split('\n')) {
        if (id === null) {
            const start = /@start\s+(\d+)/i.exec(line);
            if (start && Number(start[1]) > 0) {
                id = start[1];
                if (!result.has(id)) result.set(id, '');
            }
        } else if (/@end/i.test(line)) id = null;
        else
            result.set(
                id,
                result.get(id) + line.replace(/\r$/, '').replaceAll('\x1b', '\\') + '\n'
            );
    }
    return result;
}
