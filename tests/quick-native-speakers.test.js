import {
    reviewNamePatternCandidates,
    generateNamePattern,
} from '../cheat-engine/www/cheat/js/translation-runtime/NamePatternReview.js';
import { afterEach, expect, it, vi } from 'vitest';
import {
    quickTranslate,
    getQuickTranslationState,
} from '../cheat-engine/www/cheat/js/translation-runtime/QuickTranslation.js';
import { createTranslationBatchManager } from '../cheat-engine/www/cheat/translate-engines/batch-manager/TranslationBatchManagerFactory.js';
import { previewNamePatternRepair } from '../cheat-engine/www/cheat/js/NamePatternCacheRepair.js';

vi.mock('../cheat-engine/www/cheat/js/translation-runtime/NamePatternReview.js', () => ({
    reviewNamePatternCandidates: vi.fn(async (_engine, candidates) => candidates[0] || null),
    generateNamePattern: vi.fn(async () => null),
}));
vi.mock(
    '../cheat-engine/www/cheat/translate-engines/batch-manager/TranslationBatchManagerFactory.js',
    () => ({ createTranslationBatchManager: vi.fn() })
);
vi.mock('../cheat-engine/www/cheat/js/NamePatternCacheRepair.js', () => ({
    previewNamePatternRepair: vi.fn(() => ({ changes: [] })),
    applyNamePatternRepair: vi.fn(),
}));
afterEach(() => {
    vi.clearAllMocks();
    vi.unstubAllGlobals();
});

function setup(engine, named, total, mixed = false) {
    vi.stubGlobal('window', { Utils: { RPGMAKER_NAME: engine } });
    const list = [];
    for (let index = 0; index < total; index++)
        list.push(
            { code: 101, parameters: ['', 0, 0, 2, index < named ? 'Native Speaker' : ''] },
            { code: 401, parameters: ['Dialogue ' + index] }
        );
    const files = {
        'data/CommonEvents.json': [null, { list }],
        'data/Troops.json': [null],
        'data/Map001.json': { events: [] },
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({ ok: true, json: async () => files[url] }))
    );
    const manager = {};
    const runtime = {
        quickStartUseAiNamePatternSelection: true,
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache: new Map(),
        batchManager: manager,
        engine: {
            scanForUnknownTagsAsync: vi.fn(async () => []),
            tagManager: { getRegisteredDetectionPatterns: () => new Set() },
        },
        isEngineFullyConfigured: () => true,
        checkIfDataIsLoaded: () => false,
        beginNonOtfTranslationProcess: () => true,
        endNonOtfTranslationProcess: vi.fn(),
        isBatchQueueAbortRequested: () => false,
        getObjectTranslationTypeDefs: () => [{ id: 'names' }, { id: 'mapEvents' }],
        getValidMapInfos: () => [{ id: 1 }],
        getCacheKey: (text, type) => `${type}:ja-en-${text}`,
        saveSettings: vi.fn(),
        notifyCacheRuntime: vi.fn(),
        persistCache: vi.fn(),
        applyCachedTranslationsToData: vi.fn(),
        addAiCustomTag: vi.fn(),
        getTranslationSuspicionStore: () => ({ summarize: () => ({ total: 0, issues: [] }) }),
    };
    const run = vi.fn(async (_requests, { dryRun }) => {
        if (dryRun) {
            for (let index = 0; index < total; index++)
                runtime.translationCache.set('message:ja-en-Dialogue ' + index, '');
            if (mixed) runtime.translationCache.set('message:ja-en-\\N<Alice>Hello', '');
        }
        return { successes: [], failures: [] };
    });
    vi.mocked(createTranslationBatchManager).mockReturnValue({ runBatchedTranslation: run });
    return { runtime, manager, run };
}

it.each([
    ['MZ', 1, 2, true],
    ['MZ', 2, 3, true],
    ['MZ', 1, 3, true],
    ['MZ', 32, 100, false],
    ['MZ', 33, 100, true],
    ['MZ', 66, 100, true],
    ['MZ', 0, 0, false],
    ['MV', 2, 2, false],
])('handles native names in %s (%i/%i messages)', async (engine, named, total, proceed) => {
    const { runtime, manager, run } = setup(engine, named, total);
    await quickTranslate(runtime);
    expect(run).toHaveBeenCalledTimes(proceed ? 2 : 1);
    const state = getQuickTranslationState();
    expect(state.error).toBe(!proceed);
    expect(state.active).toBe(false);
    expect(previewNamePatternRepair).not.toHaveBeenCalled();
    expect(runtime.saveSettings).not.toHaveBeenCalled();
    expect(runtime.batchManager).toBe(manager);
    expect(runtime.endNonOtfTranslationProcess).toHaveBeenCalledTimes(1);
    expect(runtime.engine.scanForUnknownTagsAsync).toHaveBeenCalledTimes(1);
    expect(reviewNamePatternCandidates).not.toHaveBeenCalled();
    if (engine === 'MZ' && total && named / total >= 0.66)
        expect(generateNamePattern).not.toHaveBeenCalled();
    if (proceed) expect(state.message).toContain('Quick translation finished');
    else expect(state.message).toContain('No reliable name pattern');
    if (!proceed && engine === 'MZ') {
        expect(state.message).toContain(`${named}/${total} message and portrait cache entries`);
        expect(state.message).toContain('at least 33%');
    }
});

it('still finds and uses a regex pattern in a mixed MZ game', async () => {
    const { runtime, run } = setup('MZ', 1, 2, true);
    await quickTranslate(runtime);
    expect(run).toHaveBeenCalledTimes(2);
    expect(runtime.namePatternForEnforcing).toBeTruthy();
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(true);
    expect(previewNamePatternRepair).toHaveBeenCalledWith(runtime, runtime.namePatternForEnforcing);
    expect(runtime.saveSettings).toHaveBeenCalledTimes(1);
});

it('does not harvest rejected regex names or continue translating with a rejected saved pattern', async () => {
    const { runtime, run } = setup('MV', 0, 1, true);
    runtime.namePatternForEnforcing = String.raw`\\n\<([^<>]+)\>`;
    vi.mocked(reviewNamePatternCandidates).mockResolvedValueOnce(null);
    await quickTranslate(runtime);
    expect(run).toHaveBeenCalledTimes(1);
    expect(getQuickTranslationState().error).toBe(true);
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(false);
    expect(runtime.namePatternForEnforcing).toBe('');
    expect(previewNamePatternRepair).not.toHaveBeenCalled();
});

it('reviews generated regex names before harvesting and continuing after built-in candidates are rejected', async () => {
    const { runtime, run } = setup('MV', 0, 1, true);
    vi.mocked(reviewNamePatternCandidates).mockResolvedValueOnce(null);
    const regex = String.raw`\\N<([^<>]+)>`;
    vi.mocked(generateNamePattern).mockResolvedValueOnce(regex);
    await quickTranslate(runtime);
    expect(reviewNamePatternCandidates).toHaveBeenCalledTimes(2);
    expect(generateNamePattern).toHaveBeenCalledWith(
        runtime.engine,
        expect.any(Array),
        'ja-en-',
        runtime,
        expect.objectContaining({ examples: expect.any(Array) })
    );
    expect(runtime.namePatternForEnforcing).toBe(regex);
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(true);
    expect(run).toHaveBeenCalledTimes(2);
    expect(getQuickTranslationState().error).toBe(false);
});

it.each(['[', String.raw`\\N<[^<>]+>`])(
    'retains the generated unusable regex %s without harvesting names',
    async (regex) => {
        const { runtime, run } = setup('MV', 0, 1, true);
        vi.mocked(reviewNamePatternCandidates).mockResolvedValueOnce(null);
        vi.mocked(generateNamePattern).mockResolvedValueOnce(regex);
        await quickTranslate(runtime);
        expect(runtime.namePatternForEnforcing).toBe(regex);
        expect(runtime.notifyCacheRuntime).toHaveBeenCalledWith(
            'quick-translation-generated-name-pattern'
        );
        expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(false);
        expect(run).toHaveBeenCalledTimes(1);
        expect(getQuickTranslationState().error).toBe(true);
        expect(getQuickTranslationState().message).toContain('remains in the regex field');
    }
);

it('retains a syntactically valid generated regex when its name sample is rejected', async () => {
    const { runtime, run } = setup('MV', 0, 1, true);
    vi.mocked(reviewNamePatternCandidates).mockResolvedValueOnce(null).mockResolvedValueOnce(null);
    const regex = String.raw`\\N<([^<>]+)>`;
    vi.mocked(generateNamePattern).mockResolvedValueOnce(regex);
    await quickTranslate(runtime);
    expect(runtime.namePatternForEnforcing).toBe(regex);
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(false);
    expect(run).toHaveBeenCalledTimes(1);
    expect(getQuickTranslationState().error).toBe(true);
});

it.each(['MZ', 'MV'])(
    'continues past name warnings in %s without rescanning or accepting a rejected regex',
    async (engine) => {
        const { runtime, run, manager } = setup(engine, 1, 4);
        vi.mocked(generateNamePattern).mockResolvedValueOnce('[');
        await quickTranslate(runtime);
        const resume = getQuickTranslationState().continueAnyway;
        expect(resume).toBeTypeOf('function');
        expect(run).toHaveBeenCalledTimes(1);
        expect(runtime.namePatternForEnforcing).toBe('[');
        await Promise.all([resume(), resume()]);
        expect(run).toHaveBeenCalledTimes(2);
        expect(run.mock.calls[1][1].dryRun).toBe(false);
        expect(runtime.engine.scanForUnknownTagsAsync).toHaveBeenCalledTimes(1);
        expect(generateNamePattern).toHaveBeenCalledTimes(1);
        expect(previewNamePatternRepair).not.toHaveBeenCalled();
        expect(getQuickTranslationState().message).toContain('Quick translation finished');
        expect(getQuickTranslationState().continueAnyway).toBeNull();
        expect(getQuickTranslationState().active).toBe(false);
        expect(runtime.batchManager).toBe(manager);
        expect(runtime.endNonOtfTranslationProcess).toHaveBeenCalledTimes(2);
        await resume();
        expect(run).toHaveBeenCalledTimes(2);
    }
);

it('rejects a saved continuation after language settings change', async () => {
    const { runtime, run } = setup('MZ', 1, 4);
    await quickTranslate(runtime);
    runtime.targetLang = 'fr';
    await getQuickTranslationState().continueAnyway();
    expect(run).toHaveBeenCalledTimes(1);
    expect(getQuickTranslationState().message).toContain('Translation settings changed');
    expect(getQuickTranslationState().continueAnyway).toBeNull();
});

it('offers no override for engine configuration failures', async () => {
    const { runtime } = setup('MZ', 1, 4);
    runtime.isEngineFullyConfigured = () => false;
    await quickTranslate(runtime);
    expect(getQuickTranslationState().continueAnyway).toBeNull();
});

it('retains the continuation while another translation owns the runtime', async () => {
    const { runtime, run, manager } = setup('MV', 0, 2);
    await quickTranslate(runtime);
    const resume = getQuickTranslationState().continueAnyway;
    runtime.beginNonOtfTranslationProcess = () => false;
    await resume();
    expect(getQuickTranslationState().continueAnyway).toBe(resume);
    expect(runtime.batchManager).toBe(manager);
    expect(runtime.endNonOtfTranslationProcess).toHaveBeenCalledTimes(1);
    runtime.beginNonOtfTranslationProcess = () => true;
    await resume();
    expect(run).toHaveBeenCalledTimes(2);
    expect(getQuickTranslationState().continueAnyway).toBeNull();
});

it.each([false, true])(
    'keeps accepted name samples visible after translation ends (failure: %s)',
    async (fail) => {
        const { runtime } = setup('MV', 0, 1, true);
        let observed;
        runtime.applyCachedTranslationsToData = () => {
            observed = structuredClone(getQuickTranslationState().nameSamples);
            if (fail) throw Error('translation failed');
        };
        await quickTranslate(runtime);
        expect(observed).toEqual([{ name: 'Alice', count: 1, group: 'Most common' }]);
        expect(getQuickTranslationState().active).toBe(false);
        expect(getQuickTranslationState().nameSamples).toEqual(observed);
        expect(getQuickTranslationState().suspicions).toEqual(
            fail ? null : { total: 0, issues: [] }
        );
    }
);

it('skips regex evaluation and AI calls at 66 percent even with a previously saved broad regex', async () => {
    const { runtime, run } = setup('MZ', 2, 2, true);
    runtime.namePatternForEnforcing = '^(.+)\\n';
    await quickTranslate(runtime);
    expect(reviewNamePatternCandidates).not.toHaveBeenCalled();
    expect(generateNamePattern).not.toHaveBeenCalled();
    expect(runtime.namePatternForEnforcing).toBe('');
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(false);
    expect(previewNamePatternRepair).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(2);
    expect(getQuickTranslationState().error).toBe(false);
});

it('continues above 33 percent even if generated regex validation fails', async () => {
    const { runtime, run } = setup('MZ', 1, 2);
    vi.mocked(generateNamePattern).mockResolvedValueOnce('[');
    await quickTranslate(runtime);
    expect(generateNamePattern).toHaveBeenCalledOnce();
    expect(runtime.namePatternForEnforcing).toBe('[');
    expect(run).toHaveBeenCalledTimes(2);
    expect(getQuickTranslationState().error).toBe(false);
    expect(getQuickTranslationState().continueAnyway).toBeNull();
});

it('retains the selected pattern summary after Quick Start', async () => {
    const { runtime } = setup('MV', 0, 1, true);
    window.$dataActors = [
        null,
        { name: 'Translated Alice', _translateOriginal: { name: 'Alice' } },
        { name: 'John' },
        { name: 'John' },
    ];
    let summary, samples;
    runtime.applyCachedTranslationsToData = () => {
        summary = structuredClone(getQuickTranslationState().nameSummary);
        samples = structuredClone(getQuickTranslationState().nameSamples);
    };
    await quickTranslate(runtime);
    expect(summary).toMatchObject({
        patternCount: 1,
        databaseCount: 2,
        nativeCount: 0,
        databaseCoverage: 50,
    });
    expect(samples).toEqual([]);
    expect(getQuickTranslationState().nameSummary).toEqual(summary);
});

it('counts native names when the regex phase is skipped', async () => {
    const { runtime } = setup('MZ', 2, 2);
    let summary;
    runtime.applyCachedTranslationsToData = () => {
        summary = structuredClone(getQuickTranslationState().nameSummary);
    };
    await quickTranslate(runtime);
    expect(summary).toMatchObject({
        patternCount: null,
        databaseCount: 0,
        nativeCount: 1,
        databaseCoverage: null,
    });
    expect(getQuickTranslationState().nameSummary).toBeNull();
});

it('defaults to human review, previews without harvesting, and resumes once after selection', async () => {
    const { runtime, run, manager } = setup('MV', 0, 1, true);
    delete runtime.quickStartUseAiNamePatternSelection;
    await quickTranslate(runtime);
    const state = getQuickTranslationState(),
        picker = state.patternSelection;
    expect(picker).toBeTruthy();
    expect(picker.canSelect).toBe(true);
    expect(reviewNamePatternCandidates).toHaveBeenCalledOnce();
    expect(generateNamePattern).not.toHaveBeenCalled();
    expect(state.active).toBe(false);
    expect(runtime.batchManager).toBe(manager);
    expect(runtime.endNonOtfTranslationProcess).toHaveBeenCalledTimes(1);
    expect(run).toHaveBeenCalledTimes(1);
    expect(runtime.saveSettings).not.toHaveBeenCalled();
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(false);
    expect(state.nameSummary.patternCount).toBe(1);
    await quickTranslate(runtime);
    expect(run).toHaveBeenCalledTimes(1);
    runtime.translationCache.set('message:ja-en-\\N<New arrival>Hello', '');
    await Promise.all([picker.select(), picker.select()]);
    expect(run).toHaveBeenCalledTimes(2);
    expect(runtime.translationCache.has('actor_name:ja-en-New arrival')).toBe(true);
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(true);
    expect(runtime.namePatternForEnforcing).toBe(picker.pattern);
    expect(runtime.engine.scanForUnknownTagsAsync).toHaveBeenCalledOnce();
    expect(runtime.endNonOtfTranslationProcess).toHaveBeenCalledTimes(2);
    expect(state.patternSelection).toBeNull();
    expect(state.selectedPattern).toBe(picker.pattern);
    expect(state.nameSummary.patternCount).toBe(2);
});

it('keeps manual selection available while another job owns the runtime', async () => {
    const { runtime, run } = setup('MV', 0, 1, true);
    runtime.quickStartUseAiNamePatternSelection = false;
    await quickTranslate(runtime);
    const picker = getQuickTranslationState().patternSelection;
    runtime.beginNonOtfTranslationProcess = () => false;
    await picker.select();
    expect(getQuickTranslationState().patternSelection).toBe(picker);
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(false);
    runtime.beginNonOtfTranslationProcess = () => true;
    await picker.select();
    expect(run).toHaveBeenCalledTimes(2);
});

it('shows My own when no candidate works and cancellation leaves settings and cache untouched', async () => {
    const { runtime, run } = setup('MV', 0, 1);
    runtime.quickStartUseAiNamePatternSelection = false;
    await quickTranslate(runtime);
    const picker = getQuickTranslationState().patternSelection;
    expect(picker.isOwn).toBe(true);
    expect(picker.candidateCount).toBe(0);
    picker.edit('[');
    picker.test();
    expect(picker.error).toBeTruthy();
    picker.cancel();
    expect(getQuickTranslationState().patternSelection).toBeNull();
    expect(runtime.saveSettings).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
    expect(generateNamePattern).toHaveBeenCalledOnce();
});

it('retains the MZ 66 percent bypass in default human mode', async () => {
    const { runtime, run } = setup('MZ', 2, 2);
    delete runtime.quickStartUseAiNamePatternSelection;
    await quickTranslate(runtime);
    expect(run).toHaveBeenCalledTimes(2);
    expect(getQuickTranslationState().patternSelection).toBeNull();
    expect(reviewNamePatternCandidates).not.toHaveBeenCalled();
    expect(generateNamePattern).not.toHaveBeenCalled();
});

it('shares pending pattern controls and preview events with the separate window', async () => {
    const { runtime, run } = setup('MV', 0, 1, true);
    runtime.quickStartUseAiNamePatternSelection = false;
    await quickTranslate(runtime);
    const root = window,
        state = getQuickTranslationState();
    const { subscribeRootWindowEvent } =
        await import('../cheat-engine/www/cheat/js/RootWindowState.js');
    const changed = vi.fn();
    const unsubscribe = subscribeRootWindowEvent('quick-translation', changed);
    vi.stubGlobal('window', { __CHEAT_EXTERNAL_WINDOW__: true, opener: root });
    expect(getQuickTranslationState()).toBe(state);
    getQuickTranslationState().patternSelection.move(1);
    expect(state.patternSelection.isOwn).toBe(true);
    expect(changed).toHaveBeenCalled();
    state.patternSelection.move(-1);
    await getQuickTranslationState().patternSelection.select();
    expect(run).toHaveBeenCalledTimes(2);
    expect(state.patternSelection).toBeNull();
    unsubscribe();
});

it('lets the user explicitly continue without a pattern without harvesting rejected names', async () => {
    const { runtime, run } = setup('MV', 0, 1, true);
    runtime.quickStartUseAiNamePatternSelection = false;
    runtime.namePatternForEnforcing = 'saved pattern';
    await quickTranslate(runtime);
    await getQuickTranslationState().patternSelection.skip();
    expect(runtime.namePatternForEnforcing).toBe('');
    expect(run).toHaveBeenCalledTimes(2);
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(false);
    expect(previewNamePatternRepair).not.toHaveBeenCalled();
});

it('preselects the candidate chosen by AI without committing it in human mode', async () => {
    const { runtime, run } = setup('MV', 0, 1, true);
    runtime.quickStartUseAiNamePatternSelection = false;
    runtime.namePatternForEnforcing = '(Alice)';
    vi.mocked(reviewNamePatternCandidates).mockImplementationOnce(async (_engine, candidates) =>
        candidates.at(-1)
    );
    await quickTranslate(runtime);
    const state = getQuickTranslationState(),
        picker = state.patternSelection;
    const proposed = reviewNamePatternCandidates.mock.calls[0][1].at(-1);
    expect(picker.pattern).toBe(proposed.pattern);
    expect(picker.recommendedPattern).toBe(proposed.pattern);
    expect(picker.isOwn).toBe(false);
    expect(picker.index).toBeGreaterThan(0);
    expect(run).toHaveBeenCalledTimes(1);
    expect(runtime.saveSettings).not.toHaveBeenCalled();
    expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(false);
    picker.cancel();
});

it('shows a generated AI regex on My own and waits for human approval', async () => {
    const { runtime, run } = setup('MV', 0, 1, true);
    runtime.quickStartUseAiNamePatternSelection = false;
    vi.mocked(reviewNamePatternCandidates).mockResolvedValueOnce(null);
    vi.mocked(generateNamePattern).mockResolvedValueOnce('(Alice)');
    await quickTranslate(runtime);
    const picker = getQuickTranslationState().patternSelection;
    expect(reviewNamePatternCandidates).toHaveBeenCalledTimes(2);
    expect(picker.isOwn).toBe(true);
    expect(picker.pattern).toBe('(Alice)');
    expect(picker.canSelect).toBe(true);
    expect(runtime.saveSettings).not.toHaveBeenCalled();
    expect(run).toHaveBeenCalledTimes(1);
    await picker.select();
    expect(runtime.namePatternForEnforcing).toBe('(Alice)');
    expect(run).toHaveBeenCalledTimes(2);
});

it('keeps an invalid generated proposal editable without saving or auto-accepting it', async () => {
    const { runtime } = setup('MV', 0, 1);
    runtime.quickStartUseAiNamePatternSelection = false;
    vi.mocked(generateNamePattern).mockResolvedValueOnce('[');
    await quickTranslate(runtime);
    const picker = getQuickTranslationState().patternSelection;
    expect(picker.isOwn).toBe(true);
    expect(picker.pattern).toBe('[');
    expect(picker.canSelect).toBe(false);
    expect(runtime.saveSettings).not.toHaveBeenCalled();
    picker.cancel();
});


it.each([
 ['YEP_MessageCore',String.raw`\N<Alice>Hello`,String.raw`\\n\<([^<>]+)\>`,false],
 ['Lunatlazur_ActorNameWindow',String.raw`\N<Alice>Hello`,String.raw`\\n\<([^<>]+)\>`,true],
 ['MPP_MessageEX',String.raw`\NW[Alice]Hello`,String.raw`\\nw\[([^\[\]]+)\]`,false],
 ['MPP_MessageEX',String.raw`\NW[Alice]Hello`,String.raw`\\nw\[([^\[\]]+)\]`,true],
])('automatically commits %s speaker escapes without AI or a chooser (trust=%s)',async(plugin,text,pattern,trust)=>{
 const {runtime,run}=setup('MV',0,1);
 window.$plugins=[{name:plugin,status:true}];runtime.quickStartUseAiNamePatternSelection=trust;
 runtime.translationCache.set('message:ja-en-'+text,'');
 await quickTranslate(runtime);
 expect(runtime.namePatternForEnforcing).toBe(pattern);
 expect(runtime.translationCache.has('actor_name:ja-en-Alice')).toBe(true);
 expect(reviewNamePatternCandidates).not.toHaveBeenCalled();expect(generateNamePattern).not.toHaveBeenCalled();
 expect(getQuickTranslationState().patternSelection).toBe(null);
 expect(run).toHaveBeenCalledTimes(2);
});

it.each([true, false])('uses the taskbar setting when Quick Start needs a pattern (%s)', async (enabled) => {
    const { runtime } = setup('MZ', 0, 4);
    runtime.quickStartUseAiNamePatternSelection = false;
    runtime.flashTaskbarOnTranslationComplete = enabled;
    const requestAttention = vi.fn();
    window.nw = { Window: { get: () => ({ requestAttention }) } };
    window.document = { hasFocus: () => false };
    await quickTranslate(runtime);
    expect(getQuickTranslationState().patternSelection).toBeTruthy();
    expect(requestAttention.mock.calls).toEqual(enabled ? [[true]] : []);
});
