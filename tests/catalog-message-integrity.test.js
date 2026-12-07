import { afterEach, expect, it, vi } from 'vitest';
import { SourceTextCatalogTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/SourceTextCatalogTranslator.js';
class Catalog extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'Test';
    }
    getCacheType() {
        return 'plugin_test';
    }
}
afterEach(() => vi.unstubAllGlobals());
function fixture() {
    vi.stubGlobal('window', globalThis);
    const cache = new Map([['plugin_test:\\COT[0]で\\COT[1]', '\\COT[1] with \\COT[0]']]);
    const runtime = {
        engine: { addPluginTags: vi.fn() },
        sourceLang: 'ja',
        targetLang: 'en',
        isTranslationEnabled: () => true,
        getCacheKey: (s, t) => `${t}:${s}`,
        getMessageCacheKey: (s) => `message:${s}`,
        translationCache: cache,
        hasUsableCacheValue: (key) => cache.has(key),
        trackCacheKeyUsage: vi.fn(),
        setCacheValue: vi.fn((key, value) => cache.set(key, value)),
    };
    const t = new Catalog();
    t.entries.set('\\COT[0]で\\COT[1]', { text: '\\COT[0]で\\COT[1]', parts: ['', 'で', ''] });
    t.compileSourceEntries();
    return { t, runtime, cache };
}
it('never materializes arbitrary ruby dialogue from a matching UI template', () => {
    const { t, runtime } = fixture();
    for (const text of [
        'メア、くっつかないでよ…',
        'メアが\\rb[笑顔,えがお]で\\rb[巨乳,きょにゅう]を\\rb[腕,うで]に押し付けてくる',
    ])
        t.cacheMessageTranslation(text, { faceName: () => '' }, runtime);
    expect(runtime.setCacheValue).not.toHaveBeenCalled();
});
it('preserves existing message translations and flags foreign script when copying an exact plugin source', () => {
    const { t, runtime, cache } = fixture();
    t.entries.set('確認', { text: '確認' });
    cache.set('plugin_test:確認', 'Confirm 確認');
    t.cacheMessageTranslation('確認', { faceName: () => '' }, runtime);
    expect(
        runtime.setCacheValue.mock.calls[0][2].suspicions.some((x) => x.id === 'foreign-characters')
    ).toBe(true);
    cache.set('message:確認', 'Correct AI translation');
    runtime.setCacheValue.mockClear();
    t.cacheMessageTranslation('確認', { faceName: () => '' }, runtime);
    expect(runtime.setCacheValue).not.toHaveBeenCalled();
    expect(cache.get('message:確認')).toBe('Correct AI translation');
});
