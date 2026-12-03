import { afterEach, expect, it, vi } from 'vitest';
import {
    SceneGlossaryTranslator,
    normalizeGlossaryUiText,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneGlossaryTranslator.js';
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
it('collects collection-rate templates from original parameters before any glossary is opened', async () => {
    vi.stubGlobal('window', globalThis);
    const source = '収集率 \\c[2]%1\\c[0] ％';
    const params = {
        GlossaryInfo: JSON.stringify([
            JSON.stringify({
                CommandName: '図鑑',
                CompleteMessage: source.replaceAll('\\', '\\\\'),
            }),
        ]),
    };
    vi.stubGlobal('$plugins', [
        { name: 'SceneGlossary', status: true, parameters: { GlossaryInfo: '[]' } },
    ]);
    vi.stubGlobal('PluginManager', { parameters: () => ({ GlossaryInfo: '[]' }) });
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
            ok: true,
            text: async () =>
                `var $plugins = ${JSON.stringify([{ name: 'SceneGlossary', status: true, parameters: params }])};`,
        }))
    );
    class Glossary {
        getDescription() {
            return '';
        }
    }
    const rendered = source.replaceAll('\\', '\x1b');
    class Party {
        getGlossaryCompleteMessage() {
            return rendered;
        }
    }
    vi.stubGlobal('Window_Glossary', Glossary);
    vi.stubGlobal('Game_Party', Party);
    const t = new SceneGlossaryTranslator();
    const r = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        getCacheKey: (s, type) => type + ':' + s,
        translationCache: new Map(),
        trackCacheKeyUsage: vi.fn(),
        hasUsableCacheValue: (k) => r.translationCache.has(k),
    };
    vi.spyOn(t, 'getRuntime').mockReturnValue(r);
    vi.spyOn(t, 'registerPluginCustomTags').mockImplementation(() => {});
    await t.precomputeCounts();
    expect(t.collectUntranslated({ runtime: r }).some((item) => item.value === source)).toBe(true);
    expect(t.enablePluginTranslation()).toBe(true);
    r.translationCache.set('plugin_scene_glossary:' + source, 'Collection rate \\c[2]%1\\c[0] %');
    const party = new Party();
    for (let i = 0; i < 3; i++)
        expect(party.getGlossaryCompleteMessage().replace('%1', '007')).toBe(
            'Collection rate \\c[2]007\\c[0] %'
        );
    expect(
        r.trackCacheKeyUsage.mock.calls.every(([key]) => key === 'plugin_scene_glossary:' + source)
    ).toBe(true);
    expect(t.collectUntranslated({ runtime: r }).some((item) => item.value === source)).toBe(false);
    r.enabled = false;
    expect(party.getGlossaryCompleteMessage()).toBe(rendered);
    expect(params.GlossaryInfo).toContain('収集率');
    expect(normalizeGlossaryUiText(rendered)).toBe(source);
    expect(normalizeGlossaryUiText(source)).toBe(source);
});

it('also scans legacy top-level collection-rate settings without depending on mutable runtime parameters', () => {
    vi.stubGlobal('window', {});
    const t = new SceneGlossaryTranslator();
    const entries = t.buildScanEntries({ CompleteMessage: '収集率 \\c[2]%1\\c[0] ％' });
    expect(entries).toContainEqual(
        expect.objectContaining({
            text: '収集率 \\c[2]%1\\c[0] ％',
            cacheType: 'plugin_scene_glossary',
        })
    );
});
