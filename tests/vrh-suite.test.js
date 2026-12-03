import { afterEach, expect, it, vi } from 'vitest';
import { VrhSuiteTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VrhSuiteTranslator.js';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });
async function setup() {
    const plugins = [
        { name: 'VRH_EventGallery', status: true, parameters: {} },
        { name: 'VRH_FastTravel', status: true, parameters: {} },
        { name: 'VRH_CGGallery', status: false, parameters: {} },
        { name: 'VRH_MessageUtility', status: true, parameters: { skipLabel: '早送り' } },
    ];
    const files = {
        'js/plugins.js': 'var $plugins=' + JSON.stringify(plugins) + ';',
        'js/plugins/VRH_EventGallery.js': 'const entries=[{name:"秋山優◯里",switchId:110}];function help(entry){win.setText("未解禁です。");win.setText(`${entry.name}のイベントを再生しますか？`);win.addCommand("再生する","replay");}',
        'js/plugins/VRH_FastTravel.js': 'const destinations=[{name:"自宅",mapId:1,picture:"家画像.png"}];function help(destination){win.setText("移動先を選択してください。");win.setText(`${destination.name}へ移動しますか？`);win.addCommand("移動する","travel");}',
        'js/plugins/VRH_MessageUtility.js': 'function draw(){bitmap.drawText("Unlocked",0,0);ImageManager.loadPicture("秘密画像");}',
    };
    vi.stubGlobal('window', { $plugins: plugins.map(plugin => ({ ...plugin, parameters: { skipLabel: 'Translated runtime output' } })) });
    vi.stubGlobal('fetch', vi.fn(async url => {
        if (!(url in files)) throw Error('Unexpected source: ' + url);
        return { ok: true, text: async () => files[url] };
    }));
    const translator = new VrhSuiteTranslator();
    await translator.precomputeCounts();
    const runtime = { enabled: true, engine: {}, isTranslationEnabled() { return this.enabled; },
        getCacheKey: (text, type) => `${type}:${text}`, translationCache: new Map(),
        hasUsableCacheValue(key) { return this.translationCache.has(key); }, trackCacheKeyUsage: vi.fn() };
    translator.getRuntime = () => runtime; translator.tagEngine = runtime.engine;
    return { translator, runtime };
}

it('requires an enabled suite alias and scans only original enabled sources', async () => {
    const { translator } = await setup();
    expect(translator.detectPlugin()).toBe(true);
    for (const text of ['秋山優◯里', '未解禁です。', '自宅', '移動先を選択してください。', '早送り', 'Unlocked'])
        expect(translator.entries.has(text)).toBe(true);
    for (const text of ['replay', 'travel', '家画像.png', '秘密画像', 'Translated runtime output'])
        expect(translator.entries.has(text)).toBe(false);
    expect(fetch.mock.calls.some(([url]) => String(url).includes('VRH_CGGallery.js'))).toBe(false);
    window.$plugins = [{ name: 'VRH_FastTravel', status: false }];
    expect(new VrhSuiteTranslator().detectPlugin()).toBe(false);
    window.$plugins[0].status = true;
    expect(new VrhSuiteTranslator().detectPlugin()).toBe(true);
});

it('translates gallery/travel drawing and confirmations without changing unlock or destination data', async () => {
    const { translator, runtime } = await setup();
    for (const [source, value] of [['秋山優◯里', 'Akiyama'], ['未解禁です。', 'Not unlocked.'], ['自宅', 'Home'],
        ['\\COT[0]へ移動しますか？', 'Travel to \\COT[0]?'], ['\\COT[0]のイベントを再生しますか？', 'Replay \\COT[0]’s event?']])
        runtime.translationCache.set(`plugin_vrh_suite:${source}`, value);
    const model = { name: '自宅', symbol: 'destination', mapId: 1, x: 4, switchId: 110, enabled: false };
    const before = JSON.stringify(model);
    const drawing = { drawText(text) { return text; } };
    translator.hookDrawing(drawing, 'drawText');
    expect(drawing.drawText(model.name)).toBe('Home');
    expect(drawing.drawText('未解禁です。')).toBe('Not unlocked.');
    expect(drawing.drawText('自宅へ移動しますか？')).toBe('Travel to Home?');
    expect(drawing.drawText('秋山優◯里のイベントを再生しますか？')).toBe('Replay Akiyama’s event?');
    const seen = runtime.trackCacheKeyUsage.mock.calls.length;
    for (let i = 0; i < 3; i++) drawing.drawText('Travel to Home?');
    expect(runtime.trackCacheKeyUsage.mock.calls).toHaveLength(seen);
    await translator.precomputeCounts(); expect(translator.entries.has('Travel to Home?')).toBe(false);
    runtime.enabled = false;
    expect(drawing.drawText(model.name)).toBe('自宅');
    expect(JSON.stringify(model)).toBe(before);
});
