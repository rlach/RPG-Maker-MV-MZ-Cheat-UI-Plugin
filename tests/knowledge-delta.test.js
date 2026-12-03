import { afterEach, expect, it, vi } from 'vitest';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
import { buildKbaseInstruction } from '../cheat-engine/www/cheat/js/KnowledgeBase.js';
import { mergeKnowledgeEntries } from '../cheat-engine/www/cheat/js/KnowledgeBaseRuntime.js';

vi.mock('../cheat-engine/www/cheat/js/KnowledgeBaseRuntime.js', () => ({
    ensureKnowledgeForLangPair() {},
    getKnowledgeEntries: () => [{ key: '既存名', translation: 'Known Name', info: '' }],
    mergeKnowledgeEntries: vi.fn(),
}));
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('asks for a delta with an explicit empty result instead of copying reference knowledge', () => {
    const prompt = buildKbaseInstruction();
    expect(prompt).toContain('APPEND-ONLY DELTA');
    expect(prompt).toContain('ONLY NEW');
    expect(prompt).toContain('Do NOT repeat any entry');
    expect(prompt).toContain('"kbase": []');
    expect(prompt).toContain('CURRENT source text');
});

it('keeps existing KB and actor-name translations when a model echoes or rewrites them', async () => {
    vi.stubGlobal('window', globalThis);
    const engine = new AIEngine({
        sourceLang: 'ja',
        targetLang: 'en',
        askLlmToAddToKnowledge: true,
        cleanTranslatedText: (value) => value,
        translationCache: new Map([['actor_name:ja-en-既存役者', 'Existing Actor']]),
    });
    engine.selectedModel = 'test';
    engine.askAiIfTextTranslated = false;
    vi.spyOn(engine.tagManager, 'buildNameHints').mockReturnValue('既存役者: Existing Actor');
    vi.spyOn(engine, 'requestChatCompletion').mockImplementation(async (payload) => {
        const content = payload.messages.findLast((message) => message.role === 'user').content;
        const key = Object.keys(JSON.parse(content.slice(content.indexOf('{'))))[0];
        expect(payload.messages[0].content).toContain('Known Name');
        expect(payload.messages[0].content).toContain('Existing Actor');
        return {
            text: JSON.stringify({
                [key]: 'Translated',
                kbase: [
                    { key: '既存名', translation: 'Rewritten Name' },
                    { key: '既存役者', translation: 'Rewritten Actor' },
                    { key: '新規名', translation: 'New Name' },
                ],
            }),
        };
    });
    const result = await engine.batchTranslate([
        { type: 'item_name', id: 1, value: '既存名と既存役者と新規名', cacheKey: 'source' },
    ]);
    expect(result.failures).toHaveLength(0);
    expect(mergeKnowledgeEntries).toHaveBeenCalledExactlyOnceWith([
        { key: '新規名', translation: 'New Name', info: '' },
    ]);
});
