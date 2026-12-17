import { afterEach, expect, it, vi } from 'vitest';
import { SceneFormationMvTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneFormationMvTranslator.js';
import { AutoBattleTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AutoBattleTranslator.js';
import { TmGreedShopTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TmGreedShopTranslator.js';
import { TmSecondNameTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TmSecondNameTranslator.js';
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
it('hydrates the auto-battle catalog when its drawing hook starts', async () => {
    const { translator, value, Base } = await setup(AutoBattleTranslator, 'AutoBattle', {});
    translator.entries.clear();
    vi.spyOn(translator, 'precomputeCounts').mockImplementation(async () => {
        await translator.collectAdditionalTexts();
        translator.compileSourceEntries();
    });
    expect(translator.enablePluginTranslation()).toBe(true);
    await translator.precomputeCounts.mock.results[0].value;
    const source = '\\COT[0]でオートバトル開始';
    value.translationCache.set(
        value.getCacheKey(source, translator.getCacheType()),
        'Press \\COT[0]'
    );
    class Window_AutoBattle extends Base {}
    expect(new Window_AutoBattle().drawText('shiftでオートバトル開始')).toBe('Press shift');
});

it('draws only the shop heading through the plugin cache and restores the bitmap draw method', async () => {
    const source = '必要なもの';
    const { translator, value, Base } = await setup(TmGreedShopTranslator, 'TMGreedShop', {
        needText: source,
    });
    Base.prototype.drawGreedNeedText = function () {
        return this.contents.drawText(source);
    };
    const key = value.getCacheKey(source, translator.getCacheType());
    expect(
        translator.collectUntranslated({ runtime: value }).map(({ cacheKey }) => cacheKey)
    ).toEqual([key]);
    value.translationCache.set(key, 'Required Materials');
    expect(translator.enablePluginTranslation()).toBe(true);
    const shop = new Base();
    const drawText = (text) => text;
    shop.contents = Object.create({ drawText });
    expect(shop.drawGreedNeedText()).toBe('Required Materials');
    expect(shop.drawGreedNeedText()).toBe('Required Materials');
    expect(value.trackCacheKeyUsage.mock.calls.map(([seen]) => seen)).toEqual([key, key]);
    expect(translator.collectUntranslated({ runtime: value })).toEqual([]);
    expect(shop.contents.drawText).toBe(drawText);
    value.enabled = false;
    expect(shop.drawGreedNeedText()).toBe(source);
});

it('translates the Self PR count and equipped title in their private windows', async () => {
    const entries = { equipText: '【アピールポイント】', infoWindowNumberText: '集めた数' };
    const { translator, value, Base } = await setup(
        TmSecondNameTranslator,
        'TMSecondName',
        entries
    );
    class Window_SecondName extends Base {}
    class Window_SecondNameInfo extends Base {}
    value.translationCache.set(
        value.getCacheKey(entries.equipText, translator.getCacheType()),
        '【Appeal Point】'
    );
    value.translationCache.set(
        value.getCacheKey(entries.infoWindowNumberText, translator.getCacheType()),
        'Collected'
    );
    expect(translator.enablePluginTranslation()).toBe(true);
    expect(new Window_SecondName().drawText(entries.equipText)).toBe('【Appeal Point】');
    expect(new Window_SecondNameInfo().drawText(entries.infoWindowNumberText)).toBe('Collected');
    expect(new Base().drawText(entries.equipText)).toBe(entries.equipText);
    expect(translator.collectUntranslated({ runtime: value })).toEqual([]);
    value.enabled = false;
    expect(new Window_SecondNameInfo().drawText(entries.infoWindowNumberText)).toBe(
        entries.infoWindowNumberText
    );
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
