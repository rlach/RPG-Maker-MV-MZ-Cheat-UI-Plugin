import { afterEach, expect, it, vi } from 'vitest';
import { SeparateChoiceWindowTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SeparateChoiceWindowTranslator.js';
import { SceneOriginalConfigTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneOriginalConfigTranslator.js';

afterEach(() => { vi.unstubAllGlobals(); vi.restoreAllMocks(); });
const command = text => ({ code: 356, parameters: [text] });
function runtimeFor(translator, translations) {
    const runtime = {
        isTranslationEnabled: () => true,
        getCacheKey: (text, type) => `${type}:${text}`,
        hasUsableCacheValue: key => translations.has(key),
        translationCache: translations,
        trackCacheKeyUsage: vi.fn(),
    };
    translator.getRuntime = () => runtime;
    translator.registerPluginCustomTags = vi.fn();
    translator.precomputeCounts = vi.fn(async () => {});
    return runtime;
}
it('collects only native command captions from original common events and maps', async () => {
    vi.stubGlobal('window', { $dataCommonEvents: [{ list: [command('選択肢： Already translated')] }] });
    const files = {
        'CommonEvents': [null, { list: [command('選択肢： 城門へ'), command('選択肢背景番号 2')] }],
        'MapInfos': [null, { id: 1 }],
        'Map001': { events: [null, { pages: [{ list: [command('選択肢： 森へ extra'), command('選択肢： 城門へ'), command('選択肢表示'), {code:102,parameters:[['Ignored']]}] }] }] },
    };
    vi.stubGlobal('fetch', vi.fn(async path => ({ok:true,json:async()=>files[path.slice(5,-5)]})));
    const translator = new SeparateChoiceWindowTranslator();
    await translator.collectAdditionalTexts();
    expect([...translator.entries.keys()]).toEqual(['城門へ','森へ']);
    expect(translator.getCacheType()).toBe('plugin_separate_choice_window');
});
it('measures and draws translated choices while restoring source identity even after exceptions', () => {
    class Selectable { drawAllItems() { this.measured = this._list.map(c=>c.name.length); this.drawn=this._list.map(c=>c.name); if(this.fail) throw new Error('draw'); } }
    class Window_OriginalSepChoiceList extends Selectable {}
    vi.stubGlobal('window', {Window_Selectable:Selectable});
    const translator=new SeparateChoiceWindowTranslator();
    const runtime=runtimeFor(translator,new Map([['plugin_separate_choice_window:城門へ','Go to the gate']]));
    expect(translator.enablePluginTranslation()).toBe(true);
    const panel=new Window_OriginalSepChoiceList();
    panel._list=[{name:'城門へ',symbol:'choice',ext:4}];panel.choices=['城門へ'];
    const source=panel._list;
    for(let n=0;n<3;n++) panel.drawAllItems();
    expect(panel.drawn).toEqual(['Go to the gate']);expect(panel.measured).toEqual([14]);
    expect(panel._list).toBe(source);expect(panel.choices).toEqual(['城門へ']);
    expect(source).toEqual([{name:'城門へ',symbol:'choice',ext:4}]);
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key])=>key==='plugin_separate_choice_window:城門へ')).toBe(true);
    panel.fail=true;expect(()=>panel.drawAllItems()).toThrow('draw');expect(panel._list).toBe(source);
    panel.fail=false;runtime.isTranslationEnabled=()=>false;panel.drawAllItems();expect(panel.drawn).toEqual(['城門へ']);
    const other=new Selectable();other._list=source;other.drawAllItems();expect(other.drawn).toEqual(['城門へ']);
    expect(translator.registerPluginCustomTags.mock.calls[0][0].map(t=>[t.tagSymbol,t.reservedWidth])).toEqual([['S',0],['E',0]]);
});
it('collects configuration help rows without collecting symbols or changing the native database', async () => {
    const data={alwaysDash:{text1:'移動スピードに関する設定です。',text2:'ONにするとShiftキーを押さなくても常時',text3:'ダッシュします。'},skipStory:{text1:'説明',text2:'',text3:''}};
    const before=JSON.stringify(data);
    vi.stubGlobal('fetch',vi.fn(async()=>({ok:true,json:async()=>data})));
    const translator=new SceneOriginalConfigTranslator();await translator.collectAdditionalTexts();
    expect([...translator.entries.keys()]).toEqual([data.alwaysDash.text1,data.alwaysDash.text2,data.alwaysDash.text3,'説明']);
    expect(JSON.stringify(data)).toBe(before);
});
it('translates help only inside the plugin windows and preserves untranslated sources across redraws', () => {
    class Base { drawText(text) {this.drawn=text;return text;} }
    class Window_OptinTips extends Base {}
    vi.stubGlobal('window',{Window_Base:Base});
    const translator=new SceneOriginalConfigTranslator();
    const runtime=runtimeFor(translator,new Map([['plugin_scene_original_config:説明','Help text']]));
    translator.entries.set('説明',{text:'説明'});
    expect(translator.enablePluginTranslation()).toBe(true);
    const panel=new Window_OptinTips();panel.drawText('説明');panel.drawText('説明');expect(panel.drawn).toBe('Help text');
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key])=>key==='plugin_scene_original_config:説明')).toBe(true);
    const unrelated=new Base();unrelated.drawText('説明');expect(unrelated.drawn).toBe('説明');
    runtime.isTranslationEnabled=()=>false;panel.drawText('説明');expect(panel.drawn).toBe('説明');
});
