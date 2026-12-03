import { afterEach, expect, it, vi } from 'vitest';
import failures from './fixtures/hz-tag-failures.json';
import { TagManager } from '../cheat-engine/www/cheat/translate-engines/ai-engine/TagManager.js';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
import { SCENE_GLOSSARY_PLUGIN_TAGS } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneGlossaryTranslator.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function prepare(failure) {
    const manager = new TagManager(null);
    manager.setCustomTagConfigs([
        ...SCENE_GLOSSARY_PLUGIN_TAGS,
        ...['F', 'FF'].map((tagSymbol) => ({
            description: tagSymbol,
            tagSymbol,
            type: 'withCustomParameter',
            bracket: '[',
            maskValue: true,
            requiredConsistency: true,
        })),
    ]);
    const packed = manager.preprocessTags(failure.originalValue);
    // Tag ids depend on the game's complete registry; map this captured request
    // onto the smaller test registry without changing any token count or value.
    const before = [...failure.preprocessedValue.matchAll(/⟪TAG:([a-z0-9]{2})/g)];
    const after = [...packed.preprocessedText.matchAll(/⟪TAG:([a-z0-9]{2})/g)];
    expect(before).toHaveLength(after.length);
    const ids = new Map(before.map((match, index) => [match[1], after[index][1]]));
    const output = failure.translatedValue.replace(
        /⟪TAG:([a-z0-9]{2})/g,
        (_, id) => '⟪TAG:' + ids.get(id)
    );
    return { manager, packed, output };
}

it.each(failures)(
    'diagnoses the captured HZ failure $key without separate console warnings',
    (failure) => {
        const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
        const { manager, packed, output } = prepare(failure);
        expect(
            manager.postprocessTags(packed.preprocessedText, packed.tagCounts, packed.caseMap).valid
        ).toBe(true);
        const result = manager.postprocessTags(output, packed.tagCounts, packed.caseMap);
        expect(result.valid).toBe(false);
        expect(result.errorReason).toBe('Tag count mismatch');
        const delta = failure.key === 'i0t' ? 2 : -1;
        expect(result.actualCounts.simpleN - result.expectedCounts.simpleN).toBe(delta);
        expect(result.actualCounts.longRun3000 - result.expectedCounts.longRun3000).toBe(delta);
        expect(result.differences.longRun3000).toEqual({
            expected: result.expectedCounts.longRun3000,
            got: result.actualCounts.longRun3000,
        });
        expect(warn).not.toHaveBeenCalled();
    }
);

it('logs the original, response and exact validation details in the same batch entry', async () => {
    vi.stubGlobal('window', globalThis);
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const engine = new AIEngine({
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache: new Map(),
    });
    engine.selectedModel = 'test';
    engine.askAiIfTextTranslated = false;
    vi.spyOn(engine.tagManager, 'buildNameHints').mockReturnValue('');
    vi.spyOn(engine, 'requestChatCompletion').mockImplementation(async (payload) => {
        const content = payload.messages.findLast((message) => message.role === 'user').content;
        const key = Object.keys(JSON.parse(content.slice(content.indexOf('{'))))[0];
        return { text: JSON.stringify({ [key]: 'First line only' }) };
    });
    const result = await engine.batchTranslate([
        { type: 'message', id: 1, value: '一行目\n　二行目', cacheKey: 'source' },
    ]);
    expect(result.failures).toHaveLength(1);
    const logs = warn.mock.calls.filter(([label]) => label === '[AIEngine] Batch item failures:');
    expect(logs).toHaveLength(1);
    expect(logs[0][1][0]).toMatchObject({
        originalValue: '一行目\n　二行目',
        translatedValue: 'First line only',
        reason: 'Tag count mismatch',
        tagValidation: {
            differences: { longRun3000: { expected: 1, got: 0 } },
            expectedLongRunLengthsByTagKey: { longRun3000: [1] },
            actualLongRunLengthsByTagKey: { longRun3000: [] },
        },
    });
    expect(warn.mock.calls.some(([label]) => label === '[TagManager] Tag count mismatch:')).toBe(
        false
    );
});

it('adds the actual newline consistency rule even with a legacy/custom prompt', () => {
    const manager = new TagManager(null);
    manager.setSimpleNConfig({
        requiredConsistency: true,
        extraPromptForLlm: 'Put newlines where they typically appear',
    });
    const packed = manager.preprocessTags('First\n　Second');
    const prompt = manager.getAdditionalTagPromptInfos([packed.preprocessedText]).join('\n');
    expect(prompt).toContain('exactly the same number');
    expect(prompt).toContain('EACH JSON value');
    expect(prompt).toContain('overrides suggestions');
});
