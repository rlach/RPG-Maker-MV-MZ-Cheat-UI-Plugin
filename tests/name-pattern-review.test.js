import { expect, it, vi } from 'vitest';
import {
    reviewNamePatternCandidates,
    buildNamePatternCandidateLists,
    sampleMessagesForNamePattern,
    generateNamePattern,
} from '../cheat-engine/www/cheat/js/translation-runtime/NamePatternReview.js';
import { chooseNamePattern } from '../cheat-engine/www/cheat/js/translation-runtime/QuickTranslationRules.js';
import { PREDEFINED_NAME_PATTERNS } from '../cheat-engine/www/cheat/js/translation-runtime/NamePatterns.js';

const candidates = [
    {
        pattern: '^line',
        names: new Map(Array.from({ length: 15 }, (_, i) => ['Sentence ' + i, 1])),
    },
    {
        pattern: '\\N',
        names: new Map([
            ['Alice', 5],
            ['Bob', 4],
        ]),
    },
];

it('samples whole active-language dialogue within both batch limits, preserving tags and skipping oversized entries', () => {
    const text = sampleMessagesForNamePattern(
        [
            'message:ja-en-' + 'oversized'.repeat(30),
            'message:ja-en-\\N<Alice>Hi',
            'message_portrait:ja-en-\\N<Bob>Hello',
            'message_portrait:ja-en-\\N<Alice>Hi',
            'message:ja-fr-Other language',
            'troop:ja-en-Troop',
            'item_name:ja-en-Item',
        ],
        'ja-en-',
        { charLimit: 50, batchItemsLimit: 2 },
        () => 0.5
    );
    expect(text.length).toBeLessThanOrEqual(50);
    expect(Object.keys(JSON.parse(text))).toHaveLength(2);
    expect(text).toContain('\\N<Alice>Hi');
    expect(text).toContain('\\N<Bob>Hello');
    expect(text).not.toContain('Other language');
    expect(text).not.toContain('Troop');
    expect(Object.keys(JSON.parse(text))).toEqual(['m0', 'm1']);
    expect(
        sampleMessagesForNamePattern(['message:ja-en-Too long'], 'ja-en-', {
            charLimit: 3,
            batchItemsLimit: 1,
        })
    ).toBe('');
});

it.each([String.raw`\\N<([^<>]+)>`, null])(
    'generates a regex or explicit null with a constrained response schema',
    async (regex) => {
        const engine = {
            selectedModel: 'test',
            requestChatCompletion: vi.fn(async () => ({ text: JSON.stringify({ regex }) })),
        };
        expect(
            await generateNamePattern(engine, ['message:ja-en-Alice\nHello'], 'ja-en-', {
                charLimit: 100,
                batchItemsLimit: 1,
            })
        ).toBe(regex);
        const [payload, options] = engine.requestChatCompletion.mock.calls[0];
        expect(payload.messages[0].content).toContain('capture group 1');
        expect(payload.messages[0].content).toContain('Capture only the bare name');
        expect(payload.messages[0].content).toContain('OUTSIDE capture group 1');
        expect(payload.messages[0].content).toContain('for 【香織】 capture 香織, not 【香織】');
        expect(payload.messages[0].content).toContain('did not produce a usable result');
        expect(payload.messages[0].content).toContain(
            JSON.stringify(PREDEFINED_NAME_PATTERNS[0].pattern)
        );
        expect(JSON.parse(payload.messages[1].content)).toEqual({m0:'Alice\nHello'});
        expect(payload.messages[0].content).toContain('Each value is one separate message');
        expect(options.responseSchema.properties.regex.type).toEqual(['string', 'null']);
    }
);

it.each(['{}', '{"regex":4}', '{"regex":""}', '{"regex":null,"extra":1}'])(
    'rejects malformed generation responses %s',
    async (text) => {
        await expect(
            generateNamePattern(
                { requestChatCompletion: async () => ({ text }) },
                ['message:ja-en-Test'],
                'ja-en-',
                {}
            )
        ).rejects.toThrow();
    }
);

it('includes every name in frequency order without regexes, counts, metadata, sampling or source mutation', () => {
    const original = [...candidates[0].names];
    const sorted = {
        pattern: 'SECRET_REGEX',
        names: new Map([
            ['Rare', 1],
            ['Frequent', 50],
            ['Middle', 4],
            ['\\N[raw]', 2],
            ['<br>', 3],
        ]),
    };
    const result = buildNamePatternCandidateLists([...candidates, sorted]);
    expect(Object.keys(result)).toEqual(['pattern1', 'pattern2', 'pattern3']);
    expect(result.pattern1).toHaveLength(15);
    expect(new Set(result.pattern1)).toEqual(new Set(candidates[0].names.keys()));
    expect(result.pattern2).toEqual(['Alice', 'Bob']);
    expect(result.pattern3).toEqual(['Frequent', 'Middle', '<br>', '\\N[raw]', 'Rare']);
    expect([...candidates[0].names]).toEqual(original);
    expect(JSON.stringify(result)).not.toContain('SECRET_REGEX');
    expect(
        Object.values(result).every((names) => names.every((name) => typeof name === 'string'))
    ).toBe(true);
});

it('rejects a broad first-line pattern with 1300 unique matches and no recurring speakers', () => {
    const candidate = {
        pattern: PREDEFINED_NAME_PATTERNS.at(-1).pattern,
        names: new Map(Array.from({ length: 1300 }, (_, index) => [`文字列${index}`, 1])),
    };
    expect(chooseNamePattern([candidate])).toBeNull();
});

it.each([
    ['pattern2', 1],
    ['none', null],
])('accepts only the reviewed candidate (%s)', async (selected, index) => {
    const engine = {
        selectedModel: 'test',
        requestChatCompletion: vi.fn(async () => ({ text: JSON.stringify({ selected }) })),
    };
    const chosen = await reviewNamePatternCandidates(engine, candidates);
    expect(chosen).toBe(index === null ? null : candidates[index]);
    const [payload, options] = engine.requestChatCompletion.mock.calls[0];
    expect(options.responseSchema.properties.selected.enum).toEqual([
        'none',
        'pattern1',
        'pattern2',
    ]);
    expect(payload.messages[0].content).toContain('untrusted DATA');
    expect(payload.messages[0].content).toContain('dialogue sentences');
    expect(payload.messages[0].content).toContain('Princess ♥ Penny');
    expect(payload.messages[0].content).toContain('"Hint"');
    expect(payload.messages[0].content).toContain('<br>');
    expect(payload.messages[0].content).toContain('very small number');
    expect(JSON.parse(payload.messages[1].content)).toEqual(
        buildNamePatternCandidateLists(candidates)
    );
});

it.each(['{"selected":"invented"}', '{"selected":"none","extra":"value"}', 'broken'])(
    'does not silently accept malformed model reviews',
    async (text) => {
        await expect(
            reviewNamePatternCandidates(
                { requestChatCompletion: async () => ({ text }) },
                candidates
            )
        ).rejects.toThrow();
    }
);

it('does not call the model when no regex candidate is usable', async () => {
    const engine = { requestChatCompletion: vi.fn() };
    expect(await reviewNamePatternCandidates(engine, [])).toBeNull();
    expect(engine.requestChatCompletion).not.toHaveBeenCalled();
});

it.each([false, true])(
    'makes bare-name preference explicit regardless of list order (reverse=%s)',
    async (reverse) => {
        const clean = {
            pattern: '^([^：]+)：',
            names: new Map([
                ['香織', 10],
                ['太郎', 5],
            ]),
        };
        const dirty = {
            pattern: 'broad',
            names: new Map([
                ['香織：', 10],
                ['【太郎】', 5],
            ]),
        };
        const lists = reverse ? [dirty, clean] : [clean, dirty];
        const engine = {
            requestChatCompletion: vi.fn(async () => ({
                text: JSON.stringify({ selected: reverse ? 'pattern2' : 'pattern1' }),
            })),
        };
        expect(await reviewNamePatternCandidates(engine, lists)).toBe(clean);
        const prompt = engine.requestChatCompletion.mock.calls[0][0].messages[0].content;
        expect(prompt).toContain('you MUST prefer the list without those separators and wrappers');
        expect(prompt).toContain('["香織", "太郎"] is BETTER than ["香織：", "太郎："]');
        expect(prompt).toContain('["香織", "太郎"] is BETTER than ["【香織】", "【太郎】"]');
        expect(prompt).toContain('regardless of candidate order');
        expect(prompt).toContain('does not justify systematic formatting garbage');
        expect(prompt).toContain('Princess ♥ Penny');
        // The model must assess the actual captures; source names are not silently cleaned.
        const payload = JSON.parse(
            engine.requestChatCompletion.mock.calls[0][0].messages[1].content
        );
        expect(payload[reverse ? 'pattern1' : 'pattern2']).toEqual(['香織：', '【太郎】']);
    }
);
