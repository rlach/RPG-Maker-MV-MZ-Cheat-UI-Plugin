import { expect, it, vi } from 'vitest';
vi.mock('../cheat-engine/www/cheat/js/TranslateOnTheFlyState.js', () => ({
    TranslateOnTheFlyState: {},
}));
vi.mock('../cheat-engine/www/cheat/translate-engines/plugins/PluginTranslatorRegistry.js', () => ({
    PLUGIN_TRANSLATOR_REGISTRY: {},
}));
vi.mock(
    '../cheat-engine/www/cheat/translate-engines/batch-manager/TranslationBatchManagerFactory.js',
    () => ({ createTranslationBatchManager: vi.fn() })
);
import { translateOnTheFlyCoreMethods } from '../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyCoreMethods.js';
import { translateOnTheFlyCacheMethods } from '../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyCacheMethods.js';

it('rejects empty/whitespace source text at both cache writes and live Seen harvesting', () => {
    const runtime = {
        ...translateOnTheFlyCoreMethods,
        ...translateOnTheFlyCacheMethods,
        sourceLang: 'ja',
        targetLang: 'en',
        enabled: true,
        isTranslationEnabled: () => true,
        translationCache: new Map(),
        lastSeenByCacheKey: new Map(),
        persistCache: vi.fn(),
        notifyCacheRuntime: vi.fn(),
        rememberCacheBucketForKey: vi.fn(),
    };
    for (const text of ['', ' ', '\n\t', '　　']) {
        const key = runtime.getCacheKey(text, 'command');
        runtime.setCacheValue(key, 'Invalid translation');
        runtime.trackCacheKeyUsage(key);
    }
    expect(runtime.translationCache.size).toBe(0);
    expect(runtime.lastSeenByCacheKey.size).toBe(0);
    expect(runtime.persistCache).not.toHaveBeenCalled();
    const valid = runtime.getCacheKey('  New Game', 'command');
    runtime.setCacheValue(valid, 'Start', { persist: false, notify: false });
    runtime.trackCacheKeyUsage(valid);
    expect(runtime.translationCache.get(valid)).toBe('Start');
    expect(runtime.lastSeenByCacheKey.has(valid)).toBe(true);
    expect(runtime.getCacheKey('リコ', 'speaker')).toBe('actor_name:ja-en-リコ');
});
