import { afterEach, expect, it, vi } from 'vitest';
import { SceneFormationMvTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneFormationMvTranslator.js';
import { AutoBattleTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AutoBattleTranslator.js';
import { installSaveMapNameDisplay } from '../cheat-engine/www/cheat/js/translation-runtime/SaveMapNameDisplay.js';
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
function runtime() {
    return {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        isNonOtfTranslationProcessActive: () => false,
        engine: {},
        translationCache: new Map(),
        getCacheKey: (text, type) => `${type}:${text}`,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
}
async function setup(Translator, name, parameters) {
    const plugin = { name, status: true, parameters };
    class Base {
        drawText(text) {
            return text;
        }
    }
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('Window_Base', Base);
    vi.stubGlobal('$plugins', [
        { ...plugin, parameters: { 'Formation Scene Battle Name': 'Already translated' } },
    ]);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({
            ok: true,
            text: async () =>
                url === 'js/plugins.js' ? 'var $plugins=' + JSON.stringify([plugin]) + ';' : '',
        }))
    );
    const translator = new Translator();
    await translator.precomputeCounts();
    const value = runtime();
    translator.getRuntime = () => value;
    translator.tagEngine = value.engine;
    return { translator, value, Base };
}
it('collects and draws both private formation headings from original parameters only', async () => {
    const { translator, value, Base } = await setup(SceneFormationMvTranslator, 'SceneFormation', {
        'Formation Scene Battle Name': '戦闘メンバー',
        'Formation Scene Stand Name': '待機メンバー',
    });
    class Window_FormationName extends Base {}
    class Unrelated extends Base {}
    value.translationCache.set('plugin_scene_formation:戦闘メンバー', 'Battle members');
    value.translationCache.set('plugin_scene_formation:待機メンバー', 'Reserve members');
    expect(translator.enablePluginTranslation()).toBe(true);
    const heading = new Window_FormationName();
    for (let frame = 0; frame < 2; frame++) {
        expect(heading.drawText('戦闘メンバー')).toBe('Battle members');
        expect(heading.drawText('待機メンバー')).toBe('Reserve members');
    }
    expect(new Unrelated().drawText('戦闘メンバー')).toBe('戦闘メンバー');
    expect(translator.entries.has('Already translated')).toBe(false);
    expect(translator.detectPlugin()).toBe(true);
    window.$plugins[0].status = false;
    expect(new SceneFormationMvTranslator().detectPlugin()).toBe(false);
    value.enabled = false;
    expect(heading.drawText('戦闘メンバー')).toBe('戦闘メンバー');
});
it('protects the configured shortcut in both auto-battle messages without changing command keys', async () => {
    const { translator, value, Base } = await setup(AutoBattleTranslator, 'AutoBattle', {
        'Auto Battle Key': 'shift',
    });
    class Window_AutoBattle extends Base {}
    value.translationCache.set(
        'plugin_auto_battle:\\COT[0]でオートバトル開始',
        'Press \\COT[0] for auto battle'
    );
    value.translationCache.set(
        'plugin_auto_battle:現在オートバトル中 \\COT[0]で解除',
        'Auto battle active; \\COT[0] to cancel'
    );
    expect(translator.enablePluginTranslation()).toBe(true);
    const popup = new Window_AutoBattle();
    expect(popup.drawText('shiftでオートバトル開始')).toBe('Press shift for auto battle');
    expect(popup.drawText('現在オートバトル中 shiftで解除')).toBe(
        'Auto battle active; shift to cancel'
    );
    expect(translator.entries.has('shift')).toBe(false);
    expect(value.trackCacheKeyUsage.mock.calls.some(([key]) => key.includes('Press shift'))).toBe(
        false
    );
    value.enabled = false;
    expect(popup.drawText('shiftでオートバトル開始')).toBe('shiftでオートバトル開始');
});
it('draws translated save map names using a presentation copy and preserves validation metadata', () => {
    class List {
        drawContents(info) {
            this.drawn = info;
            return info.mapname ?? info.mapName ?? info.title;
        }
    }
    vi.stubGlobal('window', { Window_SavefileList: List });
    const value = runtime();
    value.translationCache.set('map_name:モンスレイブ島', 'Monslave Island');
    installSaveMapNameDisplay(value);
    installSaveMapNameDisplay(value);
    const info = {
        mapname: 'モンスレイブ島',
        title: 'Original game title',
        globalId: 'MV',
        characters: [['Actor1', 0]],
    };
    const list = new List();
    expect(list.drawContents(info)).toBe('Monslave Island');
    expect(info.mapname).toBe('モンスレイブ島');
    expect(list.drawn.title).toBe(info.title);
    expect(list.drawn.characters).toBe(info.characters);
    expect(list.drawContents({ mapName: info.mapname })).toBe('Monslave Island');
    expect(list.drawContents({ title: info.title })).toBe(info.title);
    value.enabled = false;
    expect(list.drawContents(info)).toBe(info.mapname);
    expect(list.drawn).toBe(info);
});
