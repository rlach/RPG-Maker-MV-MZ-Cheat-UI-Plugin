/** Bounded speaker-oriented examples; no cache or settings writes. */
const POOL_LIMIT = 1000;
const EXAMPLE_LIMIT = 10;
const EDGE_LIMIT = 256;

function edges(message) {
    const text = message.trim();
    if (!text) return [];
    const firstBreak = text.indexOf('\n');
    const lastBreak = text.lastIndexOf('\n');
    return [
        text.slice(0, firstBreak === -1 ? text.length : firstBreak).slice(0, EDGE_LIMIT),
        text.slice(lastBreak + 1).slice(-EDGE_LIMIT),
    ];
}
function fragments(lines) {
    const result = new Set();
    for (const line of lines) {
        const chars = Array.from(line);
        for (let index = 0; index + 5 <= chars.length; index++) {
            const fragment = chars.slice(index, index + 5).join('');
            if (/[\p{L}\p{N}\\<>]/u.test(fragment)) result.add(fragment);
        }
    }
    return result;
}

export function createNamePatternSample(keys, languagePrefix, random = Math.random) {
    const reservoir = [];
    let seen = 0;
    for (const key of keys) {
        const colon = key.indexOf(':');
        if (!['message', 'message_portrait'].includes(key.slice(0, colon))) continue;
        const payload = key.slice(colon + 1);
        if (!payload.startsWith(languagePrefix)) continue;
        const message = payload.slice(languagePrefix.length);
        if (!message.trim()) continue;
        seen++;
        if (reservoir.length < POOL_LIMIT) reservoir.push(message);
        else {
            const slot = Math.floor(random() * seen);
            if (slot < POOL_LIMIT) reservoir[slot] = message;
        }
    }
    // Deduplicate only the bounded reservoir rather than retaining every source
    // string from a potentially enormous cache in a second global Set.
    const pool = [...new Set(reservoir)];
    for (let index = pool.length - 1; index > 0; index--) {
        const other = Math.floor(random() * (index + 1));
        [pool[index], pool[other]] = [pool[other], pool[index]];
    }
    const analysedEdges = pool.map(edges);
    const counts = new Map();
    for (const lines of analysedEdges)
        for (const fragment of fragments(lines))
            counts.set(fragment, (counts.get(fragment) || 0) + 1);
    // Only keep the top ten, avoiding a sort of every distinct five-gram.
    const popular = [];
    for (const [fragment, count] of counts) {
        if (count < 2) continue;
        popular.push({ fragment, count });
        popular.sort((a, b) => b.count - a.count || a.fragment.localeCompare(b.fragment, 'en'));
        if (popular.length > EXAMPLE_LIMIT) popular.pop();
    }
    const chosen = new Set();
    for (const { fragment } of popular) {
        const matching = analysedEdges.flatMap((lines, index) =>
            !chosen.has(index) && lines.some((line) => line.includes(fragment)) ? [index] : []
        );
        if (matching.length) chosen.add(matching[Math.floor(random() * matching.length)]);
    }
    for (let index = 0; chosen.size < Math.min(EXAMPLE_LIMIT, pool.length); index++)
        chosen.add(index);
    const examples = [...chosen].map((index) => pool[index]);
    return {
        examples,
        messages: [...examples, ...pool.filter((_message, index) => !chosen.has(index))],
        poolSize: pool.length,
    };
}

/** Unambiguous message boundaries, identical to the translation request envelope. */
export function serializeNamePatternMessages(messages) {
    return JSON.stringify(Object.fromEntries(messages.map((text, index) => [`m${index}`, text])));
}

/** Prioritize the ten hints; JSON keys, escaping and separators count toward the budget. */
export function formatNamePatternSample(sample, { charLimit, batchItemsLimit }) {
    const limit = (value, fallback) =>
        Number.isFinite(Number(value)) && Number(value) > 0
            ? Math.max(1, Math.floor(Number(value)))
            : fallback;
    const chars = limit(charLimit, 1000),
        items = limit(batchItemsLimit, 20);
    const selected = [];
    let length = 2; // JSON object braces.
    for (const message of sample.messages) {
        if (selected.length >= items) break;
        const entry = `"m${selected.length}":${JSON.stringify(message)}`;
        const cost = entry.length + (selected.length ? 1 : 0);
        if (length + cost > chars) continue;
        selected.push(message);
        length += cost;
    }
    return selected.length ? serializeNamePatternMessages(selected) : '';
}
