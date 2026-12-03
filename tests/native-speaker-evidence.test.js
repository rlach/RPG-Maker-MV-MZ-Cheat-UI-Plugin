import { expect, it } from 'vitest';
import {
    countNativeSpeakerMessages,
    countCachedNativeSpeakerMessages,
    hasNativeSpeakerCoverage,
    loadNativeSpeakerEvidence,
} from '../cheat-engine/www/cheat/js/translation-runtime/NativeSpeakerEvidence.js';

const message = (speaker, text = 'Dialogue') => [
    { code: 101, parameters: ['', 0, 0, 2, speaker] },
    { code: 401, parameters: [text] },
];
it('counts message blocks rather than lines, ignoring empty blocks and non-native name tags', () => {
    const list = [
        ...message('Alice'),
        { code: 401, parameters: ['Second line'] },
        ...message('', '\\N<Bob>Hello'),
        ...message('   '),
        ...message('Unused', ''),
        { code: 401, parameters: ['Orphan line'] },
    ];
    // The adjacent orphan line is still part of the last Show Text block.
    expect(countNativeSpeakerMessages([list])).toEqual({ total: 4, named: 2 });
    expect(countNativeSpeakerMessages([message('Unused', '   ')])).toEqual({ total: 0, named: 0 });
});
it.each([
    ['MZ', 33, 100, 33, true],
    ['MZ', 32, 100, 33, false],
    ['MZ', 66, 100, 66, true],
    ['MZ', 65, 100, 66, false],
    ['MZ', 1, 3, 33, true],
    ['MZ', 2, 3, 66, true],
    ['MZ', 0, 0, 33, false],
    ['MV', 100, 100, 33, false],
    ['MV', 100, 100, 66, false],
])(
    'requires inclusive native speaker coverage: %s %i/%i at %i',
    (engine, named, total, threshold, expected) => {
        expect(hasNativeSpeakerCoverage(engine, { total, named }, threshold)).toBe(expected);
    }
);
it('combines original maps, common events and troops without counting a map twice', async () => {
    const sources = {
        CommonEvents: [null, { list: message('Alice') }],
        Troops: [null, { pages: [{ list: message('') }] }],
        Map001: { events: [null, { pages: [{ list: message('Bob') }] }] },
    };
    const read = async (file) => sources[file];
    expect(await loadNativeSpeakerEvidence([1, 1], read)).toEqual({ total: 3, named: 2 });
    await expect(loadNativeSpeakerEvidence([2], read)).rejects.toThrow(
        'Invalid native speaker evidence: Map002'
    );
});

it('uses only active message and portrait cache entries as the threshold basis', async () => {
    const sources = {
        CommonEvents: [null, { list: message('Alice', 'Named') }],
        Troops: [],
        Map001: { events: [] },
    };
    const keys = [
        'message:ja-en-Named',
        'message_portrait:ja-en-Named',
        'message:ja-en-Other',
        'troop:ja-en-Other',
        'choice:ja-en-Other',
        'plugin_test:ja-en-Other',
        'message:ja-fr-Other',
    ];
    expect(
        await loadNativeSpeakerEvidence([1], async (file) => sources[file], {
            keys,
            languagePrefix: 'ja-en-',
        })
    ).toEqual({ total: 3, named: 2 });
    expect(
        countCachedNativeSpeakerMessages(['message:ja-en-Other'], 'ja-en-', new Set(['Named']))
    ).toEqual({ total: 1, named: 0 });
});

it('collects unique native speaker labels separately from message coverage', async () => {
    const names = new Set();
    const sources = {
        CommonEvents: [
            null,
            {
                list: [
                    ...message(' Alice '),
                    ...message('Alice'),
                    ...message('Bob'),
                    ...message(''),
                ],
            },
        ],
        Troops: [],
    };
    const evidence = await loadNativeSpeakerEvidence(
        [],
        async (file) => sources[file],
        null,
        names
    );
    expect(evidence).toEqual({ total: 4, named: 3 });
    expect([...names].sort()).toEqual(['Alice', 'Bob']);
});
