/**
 * Safely parse JSON with fallback support.
 * If value is not a string, returns value when non-nullish, otherwise fallback.
 * @param {*} value
 * @param {*} fallback
 * @returns {*}
 */
export function parseJsonSafely(value, fallback = null) {
    if (typeof value !== 'string') {
        return value ?? fallback;
    }

    const normalized = value.trim();
    if (!normalized) {
        return fallback;
    }

    try {
        return JSON.parse(normalized);
    } catch {
        return fallback;
    }
}

export function normalizeText(value) {
    return String(value || '').trim();
}

/** Read source JSON rather than mutable, potentially localized runtime objects. */
export async function readOriginalPluginJson(file) {
    let response;
    try {
        response = await fetch(`data/${file}.json`);
    } catch (error) {
        const { isMissingLocalMap } =
            await import('../../../js/translation-runtime/ObjectTranslationModalMethods.js');
        if (/^Map\d+$/.test(file) && isMissingLocalMap(`${file}.json`)) return null;
        throw error;
    }
    if (response.status === 404 && /^Map\d+$/.test(file)) return null;
    if (!response.ok) throw new Error(`Cannot read plugin source data: ${file}`);
    const data = parseJsonSafely(await response.text());
    if (!data || typeof data !== 'object') throw new Error(`Invalid plugin source data: ${file}`);
    return data;
}

/** Original event lists, including troop pages and every map. */
export async function readOriginalPluginEventLists(visitEvent = null) {
    const [common, troops, maps] = await Promise.all(
        ['CommonEvents', 'Troops', 'MapInfos'].map(readOriginalPluginJson)
    );
    const lists = [
        ...common.flatMap((event) => (event ? [event.list] : [])),
        ...troops.flatMap((troop) => (troop?.pages || []).map((page) => page.list)),
    ];
    for (const info of maps) {
        if (!info?.id) continue;
        const map = await readOriginalPluginJson(`Map${String(info.id).padStart(3, '0')}`);
        for (const event of map?.events || []) {
            if (event) visitEvent?.(event);
            for (const page of event?.pages || []) lists.push(page.list);
        }
    }
    return lists;
}

/** CSV table parser preserving quoted newlines, delimiters and escaped quotes. */
export function parseCsvTable(text, separator = ',') {
    const rows = [];
    let row = [];
    let field = '';
    let quoted = false;
    for (let index = 0; index < text.length; index++) {
        const char = text[index];
        if (char === '"') {
            if (quoted && text[index + 1] === '"') {
                field += '"';
                index++;
            } else quoted = !quoted;
        } else if (!quoted && char === separator) {
            row.push(field);
            field = '';
        } else if (!quoted && (char === '\n' || char === '\r')) {
            if (char === '\r' && text[index + 1] === '\n') index++;
            row.push(field);
            rows.push(row);
            row = [];
            field = '';
        } else field += char;
    }
    if (field || row.length) {
        row.push(field);
        rows.push(row);
    }
    return rows;
}

/**
 * Parse a plugin struct-array style value into an array of plain objects.
 * Supports already-parsed arrays and stringified JSON arrays.
 * @param {*} value
 * @returns {object[]}
 */
export function parseStructArraySafely(value) {
    const parsed = parseJsonSafely(value, []);
    if (!Array.isArray(parsed)) {
        return [];
    }

    const result = [];
    for (const item of parsed) {
        const normalized = parseJsonSafely(item, item);
        if (normalized && typeof normalized === 'object' && !Array.isArray(normalized)) {
            result.push(normalized);
        }
    }

    return result;
}

/**
 * Walk nested JSON-like plugin parameter values.
 * If a string value is valid JSON, the parsed value is visited recursively.
 * @param {*} value
 * @param {(current: any, context: { path: string[] }) => void} visitor
 * @param {string[]} path
 */
export function walkNestedJsonLike(value, visitor, path = []) {
    visitor(value, { path });

    if (typeof value === 'string') {
        const parsed = parseJsonSafely(value, value);
        if (parsed !== value) {
            walkNestedJsonLike(parsed, visitor, path);
        }
        return;
    }

    if (Array.isArray(value)) {
        for (let index = 0; index < value.length; index++) {
            walkNestedJsonLike(value[index], visitor, path.concat(String(index)));
        }
        return;
    }

    if (value && typeof value === 'object') {
        for (const [key, fieldValue] of Object.entries(value)) {
            walkNestedJsonLike(fieldValue, visitor, path.concat(key));
        }
    }
}
/** Convert RPG Maker positional display placeholders into catalog slots. */
export function createPositionalFormatCatalogEntry(text, placeholders = /%\d+/) {
    const parts = text.split(placeholders);
    if (parts.length === 1) return { text };
    return {
        text: parts
            .map((part, index) => part + (index < parts.length - 1 ? `\\COT[${index}]` : ''))
            .join(''),
        parts,
    };
}

/** Read enabled plugin parameters from the authored manifest, not localized objects. */
export async function readOriginalPluginParameters(names) {
    const response = await fetch('js/plugins.js');
    if (!response.ok) throw new Error(`Cannot read original plugin manifest: ${response.status}`);
    const { readJavaScriptLiteralData } = await import('./JavaScriptTextCatalog.js');
    const plugins = readJavaScriptLiteralData(await response.text(), ['$plugins']).bindings
        .$plugins;
    return (
        plugins?.find(
            (plugin) =>
                plugin?.status &&
                (names.includes(plugin.name) || names.includes(plugin.name.split('/').pop()))
        )?.parameters || {}
    );
}

/** Mask complete display references, including nested variable/formula brackets. */
export function createDisplayReferenceCatalogEntry(text) {
    const parts = [];
    let end = 0;
    for (const match of text.matchAll(
        /\\\*?(?:v|vc|n|p|item(?:_desc|name)?|weapon(?:_desc)?|armor(?:_desc)?|enemy|actor_\w+)\[/gi
    )) {
        if (match.index < end) continue;
        let depth = 1,
            cursor = match.index + match[0].length;
        for (; cursor < text.length && depth; cursor++) {
            if (text[cursor] === '[') depth++;
            if (text[cursor] === ']') depth--;
        }
        if (depth) continue;
        parts.push(text.slice(end, match.index));
        end = cursor;
    }
    if (!parts.length) return { text };
    parts.push(text.slice(end));
    return {
        text: parts
            .map((part, index) => part + (index < parts.length - 1 ? `\\COT[${index}]` : ''))
            .join(''),
        parts,
    };
}
