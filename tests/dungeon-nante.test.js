import { afterEach, expect, it, vi } from 'vitest';
import {
    getCatalogDrawingContext,
    withCatalogDrawing,
} from '../cheat-engine/www/cheat/translate-engines/plugins/CatalogDrawingContext.js';
import { VisuCommonEventMenuTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuCommonEventMenuTranslator.js';
import { VisuMessagePresentationTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuMessagePresentationTranslator.js';
import { VisuShopBustStyleTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuShopBustStyleTranslator.js';
import { PandaConvertDataNameTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/PandaConvertDataNameTranslator.js';
import { RecollectionModeMZTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/RecollectionModeMZTranslator.js';
import { VisuTutorialPanelTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuTutorialPanelTranslator.js';
import { SvrUiTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SvrUiTranslator.js';
import { MiniInformationWindowTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/MiniInformationWindowTranslator.js';
afterEach(() => vi.unstubAllGlobals());
function setup(t, plugins = []) {
    const r = {
        enabled: true,
        isTranslationEnabled: () => false,
        translationCache: new Map(),
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    vi.stubGlobal('window', {
        $plugins: plugins.map((name) => ({ name, status: true, parameters: {} })),
    });
    t.getRuntime = () => r;
    return r;
}
it('preserves both native and converted controls containing an OL item', () => {
    const t = new VisuCommonEventMenuTranslator(),
        r = setup(t);
    t.entries.set('OL', { text: 'OL', cacheType: 'item_name' });
    t.compileSourceEntries();
    r.translationCache.set('item_name:OL', 'Office Lady');
    for (const slash of ['\\', '\x1b']) {
        const source = slash + 'COLOR[0] ' + slash + 'PICPLACEHOLDER[pic_1]';
        expect(t.resolveEscapeConvertedText(source, r)).toBe(source);
    }
    expect(r.trackCacheKeyUsage).not.toHaveBeenCalled();
    expect(t.resolveText('OL', r)).toBe('Office Lady');
});
it('never harvests a converted recollection title and still translates authored titles', () => {
    const t = new RecollectionModeMZTranslator(),
        r = setup(t);
    t._scanPrepared = true;
    t._scanEntries = [{ text: '共通' }];
    r.translationCache.set(t.getCacheType() + ':共通', 'Common');
    const proto = { convertEscapeCharactersRecollectionModeMZ: (s) => s.replace('\\N[1]', 'Tia') };
    t._installRecListDrawItemHook(proto);
    expect(proto.convertEscapeCharactersRecollectionModeMZ('\\N[1] Main Event5')).toBe(
        'Tia Main Event5'
    );
    expect(proto.convertEscapeCharactersRecollectionModeMZ('Tia Main Event5')).toBe(
        'Tia Main Event5'
    );
    expect(r.trackCacheKeyUsage).not.toHaveBeenCalled();
    expect(proto.convertEscapeCharactersRecollectionModeMZ('共通')).toBe('Common');
    expect(proto.convertEscapeCharactersRecollectionModeMZ('Common')).toBe('Common');
    expect(r.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        t.getCacheType() + ':共通',
    ]);
    r.enabled = false;
    expect(proto.convertEscapeCharactersRecollectionModeMZ('共通')).toBe('共通');
});
it('resolves prefixed tutorial, navigation and weapon labels across drawing hooks', () => {
    const t = new VisuTutorialPanelTranslator(),
        r = setup(t);
    const state = getCatalogDrawingContext();
    state.menuLabels = true;
    state.catalogs.add(t);
    const svr = new SvrUiTranslator();
    svr.getRuntime = () => r;
    state.catalogs.add(svr);
    t.collectParameterTexts({ 'Title:str': '\\I[229]基本操作', 'VocabView:str': '見る' });
    svr.addCaption('威力');
    svr.addCaption('強化回数: %1');
    svr.compileSourceEntries();
    for (const [catalog, source, value] of [
        [t, '基本操作', 'Basics'],
        [t, '見る', 'View'],
        [svr, '威力', 'Power'],
        [svr, '強化回数: \\COT[0]', 'Count: \\COT[0]'],
    ])
        r.translationCache.set(catalog.getCacheType() + ':' + source, value);
    expect(withCatalogDrawing(svr, '\\I[229]基本操作', (s) => s)).toBe('\\I[229]Basics');
    expect(withCatalogDrawing(svr, ':見る', (s) => s)).toBe(':View');
    expect(withCatalogDrawing(t, '（威力+2）', (s) => s)).toBe('（Power+2）');
    expect(withCatalogDrawing(t, '強化回数: ∞', (s) => s)).toBe('Count: ∞');
});
it('uses authored external notes and item metadata without changing game data', async () => {
    const t = new PandaConvertDataNameTranslator();
    setup(t, ['SoR_DataNoteExtension_MZ', 'PANDA_ConvertDataName']);
    const data = {
        Actors: [null, { id: 1 }],
        Items: [null, { id: 2, note: '<message1:あり>' }],
        Classes: [],
    };
    window.DataManager = {
        ExtendedNoteFiles: ['Actors0001_note'],
        ExtractExtendedNotesJson: () => ({
            val: '<Profile: 剣士。\\n友人。>\n<message1:行くわよ！>'.replace('\\n', '\n'),
        }),
    };
    vi.stubGlobal('fetch', async (f) => ({
        ok: true,
        text: async () =>
            f === 'js/plugins.js'
                ? 'var $plugins = ' + JSON.stringify(window.$plugins) + ';'
                : JSON.stringify(data[f.slice(5, -5)]),
    }));
    await t.buildCatalog();
    expect([...t.entries.keys()]).toEqual(
        expect.arrayContaining(['剣士。\n友人。', '行くわよ！', 'あり'])
    );
    expect(data.Actors[1]).toEqual({ id: 1 });
});
it('keeps random message commands outside the source and preserves both lines', () => {
    const t = new VisuMessagePresentationTranslator(),
        r = setup(t);
    t.collectCommandTexts([
        { code: 108, parameters: ['<Fast><Random>\\CommonEvent[1]昨日<BR>今日|明日'] },
    ]);
    r.getPreferredMessageCacheEntry = vi.fn(() => ({ value: 'Yesterday\nToday' }));
    expect(t.resolveRandomMessage('\\fs[23]\\>\\CommonEvent[1]昨日<BR>今日\\<\\^', r)).toBe(
        '\\fs[23]\\>\\CommonEvent[1]Yesterday<BR>Today\\<\\^'
    );
    expect(r.getPreferredMessageCacheEntry).toHaveBeenCalledWith('昨日\n今日', {});
});
it('collects only shop message fields and detects the MZ mini window alias', () => {
    const t = new VisuShopBustStyleTranslator();
    setup(t, ['MiniInformationWindowMZ']);
    t.collectParameterTexts({
        'commandBuy_Msg:json': '"いらっしゃい！"',
        'commandBuy_Bust:str': 'portrait',
    });
    expect([...t.entries.keys()]).toEqual(['いらっしゃい！']);
    const mini = new MiniInformationWindowTranslator();
    expect(mini.detectPlugin()).toBe(true);
    window.$plugins[0].status = false;
    expect(mini.detectPlugin()).toBe(false);
});

it('scans only display literals from event validation scripts and preserves conditional controls', () => {
    const t = new SvrUiTranslator(),
        r = setup(t, ['Svr_CommonEventValidator']);
    const script = String.raw`$gameVariables.setValue(1580 + %id, "\\C[4]発生場所：\\C[0]<BR>\\cc[v66==%3]{なし}{\\item[%3]}");`;
    t.collectEventCaption({
        code: 357,
        parameters: [
            'Svr_CommonEventValidator',
            'setDefaultEventSettings',
            '',
            { defaultPreScript: script },
        ],
    });
    expect([...t.entries.keys()]).toEqual(['発生場所', 'なし']);
    t.compileSourceEntries();
    r.translationCache.set('plugin_svr_ui:発生場所', 'Location');
    expect(t.resolveText('\\C[4]発生場所：\\C[0]', r)).toBe('\\C[4]Location：\\C[0]');
});

it('translates MZ shop effect lines and leaves the original effects intact', () => {
    const t = new MiniInformationWindowTranslator();
    const r = setup(t, ['MiniInformationWindowMZ']);
    const effect = { code: 11, value1: 0.25, value2: 0 };
    const line = t.buildRecoverHpEffectText(effect, t.getPluginSettings());
    expect(line).toContain('HP回復:');
    r.translationCache.set(t.getCacheType() + ':' + line, line.replace('回復', ' Restore'));
    expect(t.translateDataLine(line, r)).toBe(line.replace('回復', ' Restore'));
    expect(effect.value1).toBe(0.25);
});
it('collects external dungeon labels without sending conditions or picture IDs', async () => {
    const t = new VisuCommonEventMenuTranslator();
    const r = setup(t, ['SoR_DataNoteExtension_MZ']);
    window.DataManager = {
        ExtendedNoteFiles: ['CommonEventsAnnotation1001_note'],
        ExtractExtendedNotesJson: () => ({
            val: '<Name: \\item[801]><Help>\\cc[v105>=1]{\\picture_display[hcg/101, 47]}{\\picture_display[lock, 47]}</Help>\n<Sub>\\C[4]フロア数　　　：\\C[0]\\item_price[801] F</Sub>',
        }),
    };
    vi.stubGlobal('fetch', async (f) => ({
        ok: true,
        text: async () =>
            f === 'js/plugins.js'
                ? 'var $plugins = ' + JSON.stringify(window.$plugins) + ';'
                : JSON.stringify([null, { id: 1001, name: 'Internal', list: [] }]),
    }));
    await t.buildCatalog();
    expect(t.entries.has('フロア数')).toBe(true);
    expect(
        [...t.entries.keys()].some(
            (s) => s.includes('hcg') || s.includes('picture_display') || s.includes('v105')
        )
    ).toBe(false);
    r.translationCache.set(t.getCacheType() + ':フロア数', 'Floors');
    expect(t.resolveText('\\C[4]フロア数：\\C[0]7 F', r)).toBe('\\C[4]Floors：\\C[0]7 F');
});
