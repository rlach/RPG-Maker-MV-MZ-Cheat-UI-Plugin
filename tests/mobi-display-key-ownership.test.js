import { afterEach, expect, it, vi } from 'vitest';
import { DTextPictureTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DTextPictureTranslator.js';
import { EventUiTextTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/EventUiTextTranslator.js';
import { YEPCoreEngineScriptTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/YEPCoreEngineScriptTranslator.js';
import { PluginDisplayVariables } from '../cheat-engine/www/cheat/translate-engines/plugins/PluginDisplayVariables.js';
import { SceneGlossaryTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneGlossaryTranslator.js';
import { extractJavaScriptTextCatalog } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';
vi.mock(
    '../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js',
    () => ({ loadMapDataById: vi.fn() })
);
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});
function fixture() {
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('$plugins', [
        { name: 'DTextPicture', status: true },
        { name: 'YEP_CoreEngine', status: true },
    ]);
    const r = {
        engine: { addPluginTags: vi.fn() },
        isTranslationEnabled: () => true,
        translationCache: new Map(),
        getCacheKey: (s, t) => t + ':' + s,
        hasUsableCacheValue(k) {
            return !!this.translationCache.get(k);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    const monologue = '「あたしの上で必死に腰振るマスター、なんだか\n可愛かったな……」';
    const commands = [
        { code: 122, parameters: [194, 194, 0, 4, JSON.stringify(monologue)] },
        { code: 356, parameters: ['D_TEXT \\V[194] 20'] },
        {
            code: 122,
            parameters: [
                519,
                519,
                0,
                4,
                "'　\\x1bi[29]メインクエスト達成率 '+$gameVariables.value(45)+'％\\n'",
            ],
        },
        {
            code: 122,
            parameters: [
                519,
                519,
                1,
                4,
                "'　\\x1bi[30]　サブクエスト達成率 '+$gameVariables.value(46)+'％\\n'",
            ],
        },
    ];
    const original = JSON.stringify(commands);
    vi.stubGlobal('fetch', async (path) => ({
        ok: true,
        text: async () =>
            JSON.stringify(path.includes('CommonEvents') ? [null, { list: commands }] : []),
    }));
    return { r, monologue, commands, original };
}
function bind(t, r) {
    t.getRuntime = () => r;
    t.registerPluginCustomTags = vi.fn();
    t.tagEngine = r.engine;
    if (t.displayTexts) {
        t.displayTexts.getRuntime = () => r;
        t.displayTexts.tagEngine = r.engine;
    }
}
it('has one complete DText monologue key across scanners and redraws, never line fragments or reference wrappers', async () => {
    const { r, monologue, commands, original } = fixture();
    const d = new DTextPictureTranslator();
    bind(d, r);
    d._scanEntries = await d.buildScanEntries();
    const e = new EventUiTextTranslator();
    bind(e, r);
    e.extractCatalog = extractJavaScriptTextCatalog;
    e.collectCommandTexts(commands);
    await e.collectAdditionalTexts();
    e.compileSourceEntries();
    const matches = [...d.buildUniquePendingItems(r), ...e.buildPendingItems(r)].filter((x) =>
        x.value.includes('あたしの上で必死')
    );
    expect(matches).toHaveLength(2);
    expect(new Set(matches.map((x) => x.cacheKey)).size).toBe(1);
    expect(matches.every((x) => x.value === monologue && x.type === 'plugin_dtext')).toBe(true);
    expect(d.buildUniquePendingItems(r).some((x) => x.value === '\\V[194]')).toBe(false);
    expect(new YEPCoreEngineScriptTranslator().detectPlugin()).toBe(false);
    class Screen {
        setDTextPicture(text) {
            this.rendered = text.replace(/\\V\[(\d+)\]/gi, (_, id) =>
                $gameVariables.value(Number(id))
            );
        }
    }
    class Picture {
        updateDTextVariable() {
            this.rendered = this.dTextInfo.originalValue.replace(/\\V\[(\d+)\]/gi, (_, id) =>
                $gameVariables.value(Number(id))
            );
        }
    }
    vi.stubGlobal('Game_Screen', Screen);
    vi.stubGlobal('Game_Picture', Picture);
    vi.stubGlobal('$gameVariables', { value: () => monologue });
    const read = $gameVariables.value;
    r.translationCache.set('plugin_dtext:' + monologue, 'One complete translated monologue.');
    d.installLegacySetDTextPictureHook();
    d.installDTextRealTimeRefreshHook();
    const s = new Screen();
    s.setDTextPicture('\\V[194]', 20);
    expect(s.rendered).toBe('One complete translated monologue.');
    const p = new Picture();
    p.dTextInfo = { originalValue: '\\V[194]\n' };
    for (let i = 0; i < 3; i++) p.updateDTextVariable();
    expect(p.rendered).toBe('One complete translated monologue.\n');
    expect(p.dTextInfo.originalValue).toBe('\\V[194]\n');
    expect(new Set(r.trackCacheKeyUsage.mock.calls.map(([key]) => key))).toEqual(
        new Set(['plugin_dtext:' + monologue])
    );
    expect($gameVariables.value).toBe(read);
    expect(JSON.stringify(commands)).toBe(original);
});
it('uses fixed glossary templates for every progress combination and never harvests numeric values or failed fallback namespaces', async () => {
    const { r } = fixture();
    const t = new PluginDisplayVariables(new SceneGlossaryTranslator());
    bind(t, r);
    t.displayVariables.add(519);
    await t.buildCatalog();
    const main = '　\\i[29]メインクエスト達成率 \\COT[0]％',
        sub = '　\\i[30]　サブクエスト達成率 \\COT[0]％';
    r.translationCache.set(
        'plugin_scene_glossary:' + main,
        '　\\I[29]Main Quest Completion \\COT[0]%'
    );
    r.translationCache.set(
        'plugin_scene_glossary:' + sub,
        '　\\I[30]Sub Quest Completion \\COT[0]%'
    );
    for (const a of [0, 8, 33, 41])
        for (const b of [11, 33, 77]) {
            const source = `　\x1bi[29]メインクエスト達成率 ${a}％\n　\x1bi[30]　サブクエスト達成率 ${b}％\n`;
            vi.stubGlobal('$gameVariables', { value: () => source });
            expect(t.withDisplay(() => $gameVariables.value(519))).toBe(
                `　\x1bI[29]Main Quest Completion ${a}%\n　\x1bI[30]Sub Quest Completion ${b}%\n`
            );
            expect($gameVariables.value(519)).toBe(source);
        }
    expect(new Set(r.trackCacheKeyUsage.mock.calls.map(([key]) => key))).toEqual(
        new Set(['plugin_scene_glossary:' + main, 'plugin_scene_glossary:' + sub])
    );
    expect(new DTextPictureTranslator().isUsableText('41%')).toBe(false);
    expect(new EventUiTextTranslator().isUsableText('41%\\n')).toBe(false);
});
it('reads event source files instead of already-translated live commands and only tracks the cache namespace actually used', async () => {
    const { r, monologue, commands } = fixture();
    vi.stubGlobal('$dataCommonEvents', [
        { list: [{ code: 122, parameters: [194, 194, 0, 4, '"Already translated live value"'] }] },
    ]);
    const e = new EventUiTextTranslator();
    bind(e, r);
    await e.buildCatalog();
    expect(e.entries.has(monologue)).toBe(true);
    expect(e.entries.has('Already translated live value')).toBe(false);
    r.translationCache.set('plugin_dtext:' + monologue, 'Translated once.');
    const other = new PluginDisplayVariables(new SceneGlossaryTranslator());
    bind(other, r);
    other.entries.set(monologue, { text: monologue });
    other.compileSourceEntries();
    expect(other.resolveText(monologue, r)).toBe('Translated once.');
    expect(r.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        'plugin_dtext:' + monologue,
    ]);
    r.trackCacheKeyUsage.mockClear();
    r.translationCache.clear();
    other.resolveRuntimeTranslation('Missing text', r, [
        'plugin_scene_glossary',
        'plugin_dtext',
        'variable_value',
    ]);
    expect(r.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        'plugin_scene_glossary:Missing text',
    ]);
    expect(commands[0].parameters[4]).toContain('あたし');
});
