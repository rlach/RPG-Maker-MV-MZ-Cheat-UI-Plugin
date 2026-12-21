import { QuestSystemTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/QuestSystemTranslator.js';
import {afterEach,expect,it,vi} from 'vitest';
import {readOriginalUiPlugins} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/MyGameTextCatalog.js';
import {readOriginalPluginParameters} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TranslatorHelpers.js';
import {KaniUiTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/KaniUiTranslator.js';
import {SceneGlossaryTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneGlossaryTranslator.js';
import {parseExternalGlossaryText} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/GlossaryExternalTexts.js';
import {extractJavaScriptTextCatalog} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js',()=>({loadMapDataById:vi.fn(async()=>({displayName:'桜屋敷'}))}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
it('collects and translates evaluated picture labels without rewriting the scripts or harvesting their output as new keys', () => {
    const t = new KaniUiTranslator();
    t.extractCatalog = extractJavaScriptTextCatalog;
    t.scriptLabels = new Set();
    t.addScriptDisplayText(String.raw`caseLabel: { "桜くち\n???"; }`);
    const text = String.raw`\I[96]脇差  \js<\v[135] != 0 ? "\c[24]強化済\c[0]" : "未強化">`;
    t.collectInlinePictureScripts([{ list: [
        { code: 357, parameters: ['picture/DTextPicture', 'dText', '', { text }] },
    ] }]);
    t.compileSourceEntries();
    const values = new Map([['桜くち', 'Sakura'], ['強化済', 'Upgraded'], ['未強化', 'Not upgraded']]);
    const runtime = {
        isTranslationEnabled: () => true,
        getCacheKey: (source) => source,
        hasUsableCacheValue: (key) => values.has(key),
        translationCache: values,
        trackCacheKeyUsage: vi.fn(),
    };
    t.getRuntime = () => runtime;
    expect(t.translateScriptOutput('桜くち\n???\n\x1bc[24]強化済\x1bc[0] / 未強化')).toBe(
        'Sakura\n???\n\x1bc[24]Upgraded\x1bc[0] / Not upgraded'
    );
    expect([...t.scriptLabels]).toEqual([...values.keys()]);
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([...values.keys()]);
});
it('reads enabled plugin parameters in subfolders while preserving full manifest paths',async()=>{
const plugins=[{name:'System_menu/QuestSystem',status:true,parameters:{Text:'original'}},{name:'QuestSystem',status:false,parameters:{Text:'disabled'}}];
vi.stubGlobal('fetch',async()=>({ok:true,text:async()=>`var $plugins=${JSON.stringify(plugins)};`}));
expect(await readOriginalUiPlugins(['QuestSystem'])).toEqual([plugins[0]]);
expect(await readOriginalPluginParameters(['QuestSystem'])).toEqual({Text:'original'});
});
it('collects only KANI display database fields and ADT values, keeping map cache identity',async()=>{
vi.stubGlobal('window',{});
const tables={'Purpose':[null,{val:1000,purposeText:'目安箱の依頼をこなそう'}],'SystemTexts':{_comment:'not visible',SaveList_Chapter1:'【一章】'},MapInfos:[null,{id:3}],Items:[null,{note:'<mat1:A32*1><ADT:腕力＋1><SG説明:reference>'}],Weapons:[],Armors:[]};
vi.stubGlobal('fetch',async url=>({ok:true,text:async()=>JSON.stringify(tables[url.slice(5,-5)])}));
const t=new KaniUiTranslator();vi.spyOn(t,'findPluginEntry').mockReturnValue({status:true});await t.collectAdditionalTexts();t.compileSourceEntries();
expect([...t.entries.keys()]).toEqual(expect.arrayContaining(['目安箱の依頼をこなそう','【一章】','腕力＋1','桜屋敷']));
expect([...t.entries.keys()]).not.toContain('not visible');expect([...t.entries.keys()].some(text=>text.includes('mat1'))).toBe(false);
expect(t.entries.get('桜屋敷').cacheType).toBe('map_name');
});
it('parses external glossary resources without comments or control-code identity drift',()=>{
const result=parseExternalGlossaryText('/* @start 1\nignored\n@end */\n@start 501\n\\AC操作方法 // comment\n\x1bDATA[description]\n@end\n');
expect([...result.keys()]).toEqual(['501']);expect(result.get('501')).toBe('\\AC操作方法 \n\\DATA[description]\n');
});
it('expands translated external templates before native DATA and never harvests whole notes or reference IDs',()=>{
const template='\\DATA[description]\n武器物語\n';
const raw='\\WPTEXT[11]';const note=`<cate:1><SG説明:${raw}>`;
class Glossary {
getMetaContents(){return this._itemData.meta.SG説明.replaceAll('\\','\x1b');}
getDescription(){return this.getMetaContents().replace(/\x1bWPTEXT\[11\]/gi,template.replaceAll('\\','\x1b')).replace(/\x1bDATA\[description\]/gi,this._itemData.description);}
}
vi.stubGlobal('window',{Window_Glossary:Glossary});
const cache=new Map([[`plugin_scene_glossary:${template}`,'\\DATA[description]\nWeapon story\n'],[`item_note:${note}`,'<SG説明:[11]>']]);
const rt={enabled:true,isTranslationEnabled(){return this.enabled;},translationCache:cache,getCacheKey:(text,type)=>`${type}:${text}`,hasUsableCacheValue:key=>cache.has(key),trackCacheKeyUsage:vi.fn()};
const t=new SceneGlossaryTranslator();t.getRuntime=()=>rt;t.registerPluginCustomTags=vi.fn();t.externalGlossaryTexts=new Map([['WPTEXT',new Map([['11',template]])]]);
expect(t.enablePluginTranslation()).toBe(true);
const view=new Glossary();view._itemData={note,meta:{SG説明:raw},description:'Restores HP'};
for(let i=0;i<2;i++)expect(view.getDescription(0)).toBe('Restores HP\nWeapon story\n');
expect(view._itemData.note).toBe(note);expect(view._itemData.meta.SG説明).toBe(raw);
expect(rt.trackCacheKeyUsage.mock.calls.some(([key,options])=>key.startsWith('item_note:')&&options?.harvestMissing!==false)).toBe(false);
expect(rt.trackCacheKeyUsage.mock.calls.some(([key])=>key.includes('Weapon story')||key===`plugin_scene_glossary:${raw}`)).toBe(false);
rt.enabled=false;expect(view.getDescription(0)).toBe('Restores HP\n武器物語\n');
});
it('keeps changed quest details and rewards separate from the initial description', () => {
    const translator = new QuestSystemTranslator();
    const update = (command,args,plugin='System_menu/QuestSystem') => ({code:357,parameters:[plugin,command,'',args]});
    translator.collectCommandTexts([
        update('ChangeDetail',{DetailNote:JSON.stringify('  更新\n\\c[2]店'),Detail:'unused'}),
        update('ChangeDetail',{Detail:'旧形式'}),
        update('ChangeRewards',{Rewards:JSON.stringify([JSON.stringify({Text:'報酬'})])}),
        update('ChangeDetail',{Detail:'ignored'},'Other'),
    ]);
    expect([...translator.entries.keys()]).toEqual(['  更新\n\\c[2]店','旧形式','報酬']);
});
it('resolves upgrade lines using original labels and preserves changing values', () => {
    const translator = new KaniUiTranslator();
    const cost = '[所持強化ポイント]：\\c[24]\\V[127]\\c[0]　/　消費ポイント：\\c[17]';
    const values = new Map([['【現在の力Lv】：','Power:'],[cost,'Held \\V[127] / Cost: \\c[17]']]);
    const runtime = { isTranslationEnabled:()=>true, getCacheKey:key=>key, hasUsableCacheValue:key=>values.has(key),translationCache:values,trackCacheKeyUsage:vi.fn() };
    for(const text of values.keys()) translator.entries.set(text,{text});
    for(const [label,display] of values){
        const suffix = (label===cost?'':'\\c[2]')+'12\\c[0]';
        expect(translator.isCatalogMessageSource(label+suffix)).toBe(true);
        expect(translator.resolveText(label+suffix,runtime,0,false)).toBe(display+suffix);
        expect(translator.isCatalogMessageSource(display+suffix)).toBe(false);
    }
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([key])=>key)).toEqual([...values.keys()]);
});
