import { expect, it } from 'vitest';
import {
    createNamePatternSample,
    formatNamePatternSample,
} from '../cheat-engine/www/cheat/js/translation-runtime/NamePatternSamples.js';
function rng(seed) {
    return () => {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        return seed / 4294967296;
    };
}
const key = (text, type = 'message') => `${type}:ja-en-${text}`;

it('takes at most 1000 messages for analysis, excludes other namespaces/languages and deduplicates examples', () => {
    const keys = Array.from({ length: 4000 }, (_, i) => key(`Speaker ${i}\nDialogue ${i}`));
    keys.push('message:ja-fr-Other', 'troop:ja-en-Other', 'item_name:ja-en-Other');
    const sample = createNamePatternSample(keys, 'ja-en-', rng(123));
    expect(sample.poolSize).toBe(1000);
    expect(sample.messages).toHaveLength(1000);
    expect(sample.examples).toHaveLength(10);
    expect(new Set(sample.examples).size).toBe(10);
    expect(sample.messages.some((message) => message === 'Other')).toBe(false);
    const duplicate = createNamePatternSample(
        [key('Same'), key('Same', 'message_portrait')],
        'ja-en-'
    );
    expect(duplicate.examples).toEqual(['Same']);
});

it('prioritizes repeated edge fragments over repetitions inside the message body', () => {
    const unique = (i) => String.fromCodePoint(0x4e00 + i).repeat(8);
    const named = Array.from(
        { length: 10 },
        (_, i) => `SPEAKER_LABEL: ${unique(i)}\nbody\n${unique(i + 10)}`
    );
    const narration = Array.from(
        { length: 70 },
        (_, i) => `${unique(i + 30)}\nMIDDLE REPEATED PHRASE\n${unique(i + 110)}`
    );
    const sample = createNamePatternSample(
        [...named, ...narration].map((text) => key(text)),
        'ja-en-',
        rng(7)
    );
    expect(sample.examples).toHaveLength(10);
    expect(sample.examples.filter((message) => message.startsWith('SPEAKER_LABEL:')).length).toBe(
        10
    );
});

it('fills beyond ten examples up to both configured request budgets without cutting messages or tags', () => {
    const messages = Array.from({ length: 30 }, (_, i) => `\\N<Speaker ${i}>\nDialogue ${i}`);
    const sample = createNamePatternSample(
        messages.map((text) => key(text)),
        'ja-en-',
        rng(12)
    );
    const content = formatNamePatternSample(sample, { charLimit: 10000, batchItemsLimit: 23 });
    expect(Object.keys(JSON.parse(content))).toHaveLength(23);
    for (const text of sample.examples) expect(Object.values(JSON.parse(content))).toContain(text);
    const limited = formatNamePatternSample(sample, { charLimit: 140, batchItemsLimit: 30 });
    expect(limited.length).toBeLessThanOrEqual(140);
    for (const block of Object.values(JSON.parse(limited)))
        expect(messages).toContain(block);
});

it('handles empty caches, short lines, blank edges and a different randomization reproducibly', () => {
    expect(createNamePatternSample([], 'ja-en-').examples).toEqual([]);
    const keys = Array.from({ length: 20 }, (_, i) => key(`\n ${i}\n`));
    const first = createNamePatternSample(keys, 'ja-en-', rng(1));
    expect(first).toEqual(createNamePatternSample(keys, 'ja-en-', rng(1)));
    expect(first.examples).not.toEqual(createNamePatternSample(keys, 'ja-en-', rng(2)).examples);
    expect(first.examples.every((text) => text.startsWith('\n '))).toBe(true);
});


it('round-trips message boundaries and escaped punctuation within the actual JSON character budget', () => {
    const messages = ['Alice\nHello\n2: this is still the first message', '【Bob】\n"Quote" \\N[1]'];
    const full = formatNamePatternSample({messages}, {charLimit:1000,batchItemsLimit:2});
    expect(JSON.parse(full)).toEqual({m0:messages[0],m1:messages[1]});
    expect(full).not.toContain('\n');
    const limited = formatNamePatternSample({messages}, {charLimit:full.length-1,batchItemsLimit:2});
    expect(Object.values(JSON.parse(limited))).toHaveLength(1);
    expect(limited.length).toBeLessThan(full.length);
});
