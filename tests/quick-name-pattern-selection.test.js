import { afterEach, expect, it, vi } from 'vitest';
import { createQuickNamePatternSelection } from '../cheat-engine/www/cheat/js/translation-runtime/QuickNamePatternSelection.js';
import { generateNamePattern } from '../cheat-engine/www/cheat/js/translation-runtime/NamePatternReview.js';
import {
    createTranslationRuntimeStateDefaults,
    serializePersistedTranslationSettings,
    UI_SYNC_STATE_KEYS,
} from '../cheat-engine/www/cheat/js/translation-runtime/TranslationRuntimeDefaults.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/NamePatternReview.js', () => ({
    generateNamePattern: vi.fn(),
}));
afterEach(() => vi.clearAllMocks());
function setup(patterns = [String.raw`\\N<([^<>]+)>`], overrides = {}) {
    let current = true;
    const dialogueKeys = new Set([
        'message:ja-en-\\N<Alice>Hello',
        'message:ja-en-\\N<Bob>Goodbye',
    ]);
    const options = {
        candidates: patterns.map((pattern) => ({ pattern })),
        initialPattern: '',
        dialogueKeys,
        cacheKeys: [...dialogueKeys],
        languagePrefix: 'ja-en-',
        databaseNames: new Set(['Alice']),
        nativeNames: new Set(),
        engine: {},
        runtime: {},
        ensureCurrent: vi.fn(),
        isCurrent: () => current,
        onPreview: vi.fn(),
        onSelect: vi.fn(),
        onCancel: vi.fn(),
        notify: vi.fn(),
        ...overrides,
    };
    const picker = createQuickNamePatternSelection(options);
    picker.test();
    return {
        picker,
        options,
        close: () => {
            current = false;
        },
    };
}
it('keeps a single candidate and My own as separate pages with isolated previews', () => {
    const { picker, options } = setup();
    expect(picker.candidateCount).toBe(1);
    expect(picker.isOwn).toBe(false);
    expect(picker.canSelect).toBe(true);
    expect(options.onPreview.mock.lastCall[0].map((row) => row.name)).toEqual(['Bob']);
    expect(options.onPreview.mock.lastCall[1]).toMatchObject({
        patternCount: 2,
        databaseCoverage: 100,
    });
    picker.move(1);
    expect(picker.isOwn).toBe(true);
    expect(picker.canSelect).toBe(false);
    picker.edit(String.raw`\\N<([^<>]+)>`);
    expect(picker.canSelect).toBe(false);
    picker.test();
    expect(picker.canSelect).toBe(true);
    picker.move(1);
    expect(picker.isOwn).toBe(false);
    expect(picker.index).toBe(0);
    picker.move(-1);
    expect(picker.isOwn).toBe(true);
    expect(picker.canSelect).toBe(true);
    expect(options.onSelect).not.toHaveBeenCalled();
    expect(generateNamePattern).not.toHaveBeenCalled();
});
it('requires a tested current pattern, recomputes on commit and blocks double selection', async () => {
    const { picker, options } = setup();
    picker.move(1);
    picker.edit(String.raw`\\N<([^<>]+)>`);
    await picker.select();
    expect(options.onSelect).not.toHaveBeenCalled();
    picker.test();
    options.dialogueKeys.add('message:ja-en-\\N<Carol>Hi');
    await Promise.all([picker.select(), picker.select()]);
    expect(options.onSelect).toHaveBeenCalledOnce();
    expect([...options.onSelect.mock.calls[0][0].names.keys()]).toEqual(['Alice', 'Bob', 'Carol']);
});
it('supports zero candidates, syntax errors and capture groups with no names', () => {
    const { picker, options } = setup([]);
    expect(picker.isOwn).toBe(true);
    picker.edit('[');
    picker.test();
    expect(picker.error).toBeTruthy();
    expect(picker.canSelect).toBe(false);
    picker.edit('Hello');
    picker.test();
    expect(picker.error).toContain('capture group 1');
    expect(options.onSelect).not.toHaveBeenCalled();
});
it('uses the existing AI-generation request only on demand and previews its answer', async () => {
    const { picker, options } = setup([]);
    vi.mocked(generateNamePattern).mockResolvedValueOnce(String.raw`\\N<([^<>]+)>`);
    await picker.suggest();
    expect(generateNamePattern).toHaveBeenCalledWith(
        options.engine,
        options.cacheKeys,
        options.languagePrefix,
        options.runtime,
        expect.objectContaining({ examples: expect.any(Array) })
    );
    expect(picker.canSelect).toBe(true);
    expect(options.onSelect).not.toHaveBeenCalled();
});
it('retains malformed AI suggestions for editing without allowing selection', async () => {
    const { picker } = setup([]);
    vi.mocked(generateNamePattern).mockResolvedValueOnce('[');
    await picker.suggest();
    expect(picker.pattern).toBe('[');
    expect(picker.error).toBeTruthy();
    expect(picker.canSelect).toBe(false);
});
it('ignores late suggestions after cancellation and allows retry after a network error', async () => {
    const { picker, close } = setup([]);
    let resolve;
    vi.mocked(generateNamePattern).mockReturnValueOnce(
        new Promise((done) => {
            resolve = done;
        })
    );
    const request = picker.suggest();
    close();
    resolve('new pattern');
    await request;
    expect(picker.pattern).toBe('');
    const retry = setup([]);
    vi.mocked(generateNamePattern).mockRejectedValueOnce(Error('Server unavailable'));
    await retry.picker.suggest();
    expect(retry.picker.error).toBe('Server unavailable');
    expect(retry.picker.busy).toBe(false);
});
it('rejects a stale context without committing names', async () => {
    const { picker, options } = setup();
    options.ensureCurrent.mockImplementation(() => {
        throw Error('Settings changed');
    });
    await picker.select();
    expect(options.onSelect).not.toHaveBeenCalled();
    expect(picker.error).toBe('Settings changed');
});
it('defaults to human selection and persists the opt-in AI mode for shared UI state', () => {
    const state = createTranslationRuntimeStateDefaults();
    expect(state.quickStartUseAiNamePatternSelection).toBe(false);
    state.quickStartUseAiNamePatternSelection = true;
    expect(serializePersistedTranslationSettings(state).quickStartUseAiNamePatternSelection).toBe(
        true
    );
    expect(UI_SYNC_STATE_KEYS).toContain('quickStartUseAiNamePatternSelection');
});

it('starts on the AI-selected existing candidate even when it is not first', () => {
    const patterns = ['^([A-Z]+):', String.raw`\\N<([^<>]+)>`];
    const { picker } = setup(patterns, { recommendedPattern: patterns[1] });
    expect(picker.index).toBe(1);
    expect(picker.pattern).toBe(patterns[1]);
    expect(picker.isOwn).toBe(false);
});
it('starts on My own with the generated proposal and retains it for editing even if invalid', () => {
    const { picker } = setup(undefined, { initialPattern: '[', preferOwn: true });
    expect(picker.isOwn).toBe(true);
    expect(picker.pattern).toBe('[');
    expect(picker.error).toBeTruthy();
});
it('rerandomizes shared message hints without changing the regex or requesting AI', () => {
    const { picker, options } = setup([]);
    expect(picker.examples).toHaveLength(2);
    picker.edit('(Alice)');
    picker.test();
    picker.rerandomize();
    expect(picker.pattern).toBe('(Alice)');
    expect(picker.canSelect).toBe(true);
    expect(options.notify).toHaveBeenCalled();
    expect(generateNamePattern).not.toHaveBeenCalled();
});
