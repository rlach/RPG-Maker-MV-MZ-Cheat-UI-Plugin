import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
import { VisuElementStatusCoreTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuElementStatusCoreTranslator.js';
import { VisuMenuCatalogTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/VisuMenuCatalogTranslator.js';
import { afterEach, expect, it, vi } from 'vitest';
import { SourceTextCatalogTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/SourceTextCatalogTranslator.js';
import { getCatalogDrawingContext } from '../cheat-engine/www/cheat/translate-engines/plugins/CatalogDrawingContext.js';
import { BasePluginTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/BasePluginTranslator.js';
import { AutoSkillDescriptionTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AutoSkillDescriptionTranslator.js';
import { SetMessageFontSizeTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SetMessageFontSizeTranslator.js';
import { VisuQteTriggerTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuQteTriggerTranslator.js';
import { GetInformationTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/GetInformationTranslator.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js',()=>({loadMapDataById:vi.fn()}));
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
function setup(t,values={}) {
 const r={engine:{},enabled:true,isTranslationEnabled(){return this.enabled;},translationCache:new Map(Object.entries(values)),getCacheKey:(s,type)=>type+':'+s,hasUsableCacheValue(k){return this.translationCache.has(k);},trackCacheKeyUsage:vi.fn()};
 t.getRuntime=()=>r;t.tagEngine=r.engine;t.getCacheType=()=> 'catalog';return r;
}
it('chooses enabled duplicate configuration and detects the primary font prefix plugin',()=>{
 vi.stubGlobal('window',{$plugins:[{name:'AbilitySystem',status:false,parameters:{CostText:'wrong'}},{name:'AbilitySystem',status:true,parameters:{CostText:'スキルセット数：'}},{name:'SetMessageFontSize',status:true}]});
 expect(new BasePluginTranslator().findPluginEntry('AbilitySystem').parameters.CostText).toBe('スキルセット数：');
 expect(new SetMessageFontSizeTranslator().detectPlugin()).toBe(true);
});
it('resolves full cached sentences before nested word translators and preserves original seen keys',()=>{
 class View {drawText(text){return text;}}
 vi.stubGlobal('window',{Window_Base:View});
 const full=new SourceTextCatalogTranslator(),word=new SourceTextCatalogTranslator();
 const r=setup(full,{'catalog:戦闘参加メンバー':'Battle members','catalog:戦闘':'Battle'});word.getRuntime=()=>r;word.tagEngine=r.engine;word.getCacheType=()=> 'catalog';
 full.entries.set('戦闘参加メンバー',{text:'戦闘参加メンバー'});word.entries.set('戦闘',{text:'戦闘'});word.fragmentPattern=/戦闘/g;
 getCatalogDrawingContext().catalogs.add(full);getCatalogDrawingContext().catalogs.add(word);
 full.hookDrawing(View.prototype,'drawText');word.hookDrawing(View.prototype,'drawText');
 const view=new View();
 expect(view.drawText('戦闘参加メンバー')).toBe('Battle members');
 expect(view.drawText('戦闘参加メンバー')).toBe('Battle members');
 expect([...full.entries.keys()]).toEqual(['戦闘参加メンバー']);
 expect(r.trackCacheKeyUsage.mock.calls.some(([k])=>k==='catalog:戦闘')).toBe(false);
 r.enabled=false;expect(view.drawText('戦闘参加メンバー')).toBe('戦闘参加メンバー');
});
it('compiles generated descriptions with original parameter vocabulary and restores the live function',async()=>{
 const param=vi.fn(()=> 'Attack');const root={TextManager:{param},DataManager:{extractMetadata(){}},RYBA_CreateSkillDescriptionForCommand(skill){return '敵全体に'+root.TextManager.param(2)+'×3のダメージ';}};
 vi.stubGlobal('window',root);
 const source={Skills:[null,{id:5}],States:[],Items:[],System:{terms:{params:['HP','MP','攻撃力']}}};
 vi.stubGlobal('fetch',async url=>({ok:true,json:async()=>structuredClone(source[url.match(/data\/(.*)\.json/)[1]])}));
 const t=new AutoSkillDescriptionTranslator();await t.collectAdditionalTexts();
 expect(t.descriptions.get(5)).toBe('敵全体に攻撃力×3のダメージ');
 expect(root.TextManager.param).toBe(param);
 root.RYBA_CreateSkillDescriptionForCommand=()=>{throw Error('failure');};await expect(t.collectAdditionalTexts()).rejects.toThrow('failure');expect(root.TextManager.param).toBe(param);
});
it('collects the complete QTE timing instruction without timing formulas',()=>{
 const t=new VisuQteTriggerTranslator();t.collectParameterTexts({'Vocab:struct':JSON.stringify({'TimingBarTextMsg:json':JSON.stringify('左クリックでカーソルが停止します。')}),'CursorSpeed:eval':'内部速度'});
 expect([...t.entries.keys()]).toEqual(['左クリックでカーソルが停止します。']);
 vi.stubGlobal('window',{});vi.spyOn(VisuMenuCatalogTranslator.prototype,'enablePluginTranslation').mockReturnValue(true);
 const engine=new AIEngine({sourceLang:'ja',targetLang:'en'});
 t.registerPluginCustomTags=tags=>engine.addPluginTags(t.getPluginName(),tags);
 t.enablePluginTranslation();
 const encoded=engine.tagManager.preprocessTags('<OK Button> 左クリック');
 expect(encoded.preprocessedText).not.toContain('<OK Button>');
 const decoded=engine.tagManager.postprocessTags(encoded.preprocessedText,encoded.tagCounts,encoded.caseMap);
 expect(decoded.valid).toBe(true);expect(decoded.text.toLowerCase()).toBe('<ok button> 左クリック');
});
it('scans wrapped ShowInfo commands as dynamic templates before variables and names are expanded',async()=>{
 vi.stubGlobal('window',{});const t=new GetInformationTranslator();
 const raw=String.raw`ShowInfo \\Item[\\v[4503]]が\\v[4502]上昇しました。`;
 const list=[{code:357,parameters:['EventCommandByCode','execute','',{code:'356',parameters:JSON.stringify([raw])}]}];const before=JSON.stringify(list);const entries=[];
 t.collectShowInfoCommandsFromList(list,{},entries);await t.commandTexts.buildCatalog();
 expect(entries[0].text).toBe('\\COT[0]が\\COT[1]上昇しました。');
 const r=setup(t.commandTexts,{'catalog:\\COT[0]が\\COT[1]上昇しました。':'\\COT[0] increased by \\COT[1].'});
 const result=t.resolveShowInfoRuntimeTranslation([null,'Satisfactionが5上昇しました。','custom'],r);
 expect(result.template).toBe('Satisfaction increased by 5.');expect(JSON.stringify(list)).toBe(before);
});


it('looks up complete expanded lobby text through the injected font prefix before fragment replacement',()=>{
 vi.stubGlobal('window',{Game_Message:class {add(){}},$gameMessage:{_texts:[]}});
 const t=new SourceTextCatalogTranslator();const r=setup(t,{'catalog:今日は何をしようかな…？':'What should I do today...?'});
 r.replaceMessageText=vi.fn();const font=new SetMessageFontSizeTranslator();font.getRuntime=()=>r;font.enablePluginTranslation();
 t.entries.set('今日は何をしようかな…？',{text:'今日は何をしようかな…？'});
 const esc=String.fromCharCode(27);
 expect(t.resolveEscapeConvertedText(esc+'FS[30]今日は何をしようかな…？',r)).toBe(esc+'FS[30]What should I do today...?');
});


it('presents the complete translated biography before paragraph splitting and restores save fields on errors',()=>{
 const actor={_biography:'天然で穏やか。\n\n狩りや戦闘で集中する。'};
 let t;
 class Status {refresh(fail){
   expect(this._actor._biography).toBe('Gentle.\n\nConcentrates during combat.');
   expect(t.getPendingSourceEntries().some(e=>e.value.includes('Concentrates'))).toBe(false);
   if(fail)throw Error('draw failed');
   return this._actor._biography.split('\n\n');
 }}
 vi.stubGlobal('window',{Window_StatusData:Status,Window_StatusCategory:class {},$gameActors:{_data:[actor]}});
 vi.spyOn(VisuMenuCatalogTranslator.prototype,'enablePluginTranslation').mockReturnValue(true);
 t=new VisuElementStatusCoreTranslator();setup(t,{['catalog:'+actor._biography]:'Gentle.\n\nConcentrates during combat.'});
 const source=actor._biography;t.enablePluginTranslation();const view=new Status();view._actor=actor;
 expect(view.refresh()).toEqual(['Gentle.','Concentrates during combat.']);expect(actor._biography).toBe(source);
 expect(()=>view.refresh(true)).toThrow('draw failed');expect(actor._biography).toBe(source);
});
