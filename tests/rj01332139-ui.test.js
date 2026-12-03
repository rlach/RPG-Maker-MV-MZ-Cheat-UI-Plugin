import { afterEach, expect, it, vi } from 'vitest';
import { AutoSkillDescriptionTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AutoSkillDescriptionTranslator.js';
import { VisuCommonEventMenuTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuCommonEventMenuTranslator.js';
import { VisuMessagePresentationTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuMessagePresentationTranslator.js';
import { VisuOptionsCoreTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuOptionsCoreTranslator.js';
import { VisuCoreInterfaceTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuCoreInterfaceTranslator.js';
import { VisuElementStatusCoreTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuElementStatusCoreTranslator.js';
import { SvrUiTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SvrUiTranslator.js';
import { SourceTextCatalogTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/SourceTextCatalogTranslator.js';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js', () => ({loadMapDataById:vi.fn()}));
afterEach(() => {vi.restoreAllMocks();vi.unstubAllGlobals();});
function runtime(translator) {
 const value = {engine:{},enabled:true,isTranslationEnabled() {return this.enabled;},translationCache:new Map(),
 getCacheKey:(text,type) => type+':'+text,hasUsableCacheValue(key) {return this.translationCache.has(key);},trackCacheKeyUsage:vi.fn()};
 translator.getRuntime = () => value;translator.tagEngine=value.engine;return value;
}

it('collects generated skill descriptions with original vocabulary and restores database globals even on errors', async () => {
 const oldSkills = [{id:1,name:'Already translated',description:'Original DB description'}];
 const oldSystem={terms:{params:['Already translated']}};
 const root = { $dataSkills:oldSkills,$dataSystem:oldSystem,$dataStates:[], $dataItems:[],
 DataManager:{extractMetadata(item) {item.meta={};}},
 RYBA_CreateSkillDescriptionForCommand(skill) {return root.$dataSystem.terms.params[0]+' '+skill.description;}};
 vi.stubGlobal('window',root);
 const source={Skills:[{id:1,stypeId:1,description:'を回復'}],States:[],Items:[],System:{terms:{params:['HP']}}};
 vi.stubGlobal('fetch',async url=>({ok:true,json:async()=>structuredClone(source[url.match(/data\/(.*)\.json/)[1]])}));
 const translator=new AutoSkillDescriptionTranslator();const value=runtime(translator);
 await translator.precomputeCounts();
 expect([...translator.entries.keys()]).toEqual(['HP を回復']);
 expect(root.$dataSkills).toBe(oldSkills);expect(root.$dataSystem).toBe(oldSystem);
 class Help {setItem(item) {this.item=item;return item.autoItemDescriptionText;}}
 root.Window_Help=Help;
 value.translationCache.set('skill_description:HP を回復','Restore HP\nSecond cached line');
 expect(translator.enablePluginTranslation()).toBe(true);
 const item={id:1,stypeId:1,name:'Skill',autoItemDescriptionText:'Generated Japanese'};
 const help=new Help();
 expect(help.setItem(item)).toBe('Restore HP\nSecond cached line');expect(item.autoItemDescriptionText).toBe('Generated Japanese');
 expect(help.item.name).toBe('Skill');
 value.enabled=false;expect(help.setItem(item)).toBe('Generated Japanese');
 root.RYBA_CreateSkillDescriptionForCommand=()=>{throw new Error('compiler failure');};
 await expect(new AutoSkillDescriptionTranslator().collectAdditionalTexts()).rejects.toThrow('compiler failure');
 expect(root.$dataSkills).toBe(oldSkills);expect(root.$dataSystem).toBe(oldSystem);
});

it('collects common-event menu names and help without translating event conditions or stored data', async () => {
 vi.stubGlobal('window',{});
 const list=[{code:108,parameters:['<Name: 最強装備：パーティ全員>']},
 {code:108,parameters:['<Help Description>']},{code:408,parameters:['パーティ全員を変更する。']},
 {code:408,parameters:['</Help Description>']},{code:108,parameters:['<Show Switch: 17>']}];
 const events=[null,{list}];const before=JSON.stringify(events);
 vi.stubGlobal('fetch',async()=>({ok:true,text:async()=>JSON.stringify(events)}));
 const translator=new VisuCommonEventMenuTranslator();await translator.buildCatalog();
 expect(translator.entries.has('最強装備：パーティ全員')).toBe(true);
 expect(translator.entries.has('パーティ全員を変更する。')).toBe(true);
 expect([...translator.entries.keys()].some(s=>s.includes('Show Switch'))).toBe(false);
 expect(JSON.stringify(events)).toBe(before);
});

it('assembles literal variable additions and matches rendered day/guest labels without changing variables', async () => {
 vi.stubGlobal('window',{});
 const translator=new VisuMessagePresentationTranslator();translator.shouldScanEventData=()=>false;
 const list=[{code:357,parameters:['VisuMZ_1_SaveCore','SaveDescription','',{'Text:str':'\\v[190] 日目 / \\v[91]'}]},
 {code:122,parameters:[91,91,0,4,JSON.stringify('今日は何をしよう？')]},
 {code:122,parameters:[91,91,1,4,JSON.stringify('\nゲストからの要望')]}];
 const original=JSON.stringify(list);
 translator.collectCommandTexts(list);await translator.buildCatalog();const value=runtime(translator);
 const composite='今日は何をしよう？\nゲストからの要望';
 expect(translator.entries.has(composite)).toBe(true);
 value.translationCache.set('plugin_visu_message_presentation:'+composite,'What should I do?\nGuest request');
 const template=[...translator.entries.values()].find(e=>e.parts?.includes(' 日目 / '));
 value.translationCache.set('plugin_visu_message_presentation:'+template.text,'Day \\COT[0] / \\COT[1]');
 expect(translator.resolveText('182 日目 / Inn',value)).toBe('Day 182 / Inn');
 expect(translator.resolveText(composite,value)).toBe('What should I do?\nGuest request');
 expect(JSON.stringify(list)).toBe(original);
});

it('uses visible option labels, recognizes party vocabulary and masks positional placeholders in draw functions', () => {
 const options=new VisuOptionsCoreTranslator();
 options.collectParameterTexts({'TextStr:str':'\\C[16]ゲームの説明'});
 expect([...options.entries.keys()]).toEqual(['ゲームの説明']);
 const core=new VisuCoreInterfaceTranslator();
 core.collectParameterTexts({'DrawJS:func':'this.drawText("敵視%1%", 0, 0);'});
 expect([...core.entries.values()]).toContainEqual({text:'敵視\\COT[0]%',parts:['敵視','%']});
 expect(core.getPluginAliases()).toContain('VisuMZ_2_PartySystem');
});

it('collects persisted biographies separately from the already translated actor profile', () => {
 const actor={__profile:'Translated DB profile',_biography:'基本的には真面目\n優しい性格。'};
 vi.stubGlobal('window',{$gameActors:{_data:[null,actor]}});
 const translator=new VisuElementStatusCoreTranslator();
 expect(translator.getPendingSourceEntries().map(e=>e.value)).toContain(actor._biography);
 expect(translator.entries.has('Translated DB profile')).toBe(false);
 expect(actor._biography).toBe('基本的には真面目\n優しい性格。');
});

it('collects normalized random dialogue in message cache and keeps technical underscore tags intact', async () => {
 const params={RandomTextList:JSON.stringify([JSON.stringify({ID:'1',Texts:JSON.stringify(['依頼を達成するのも大切だけど、\n宿も忘れずに。  ']),Condition:'Never translate this condition'})])};
 const root={$plugins:[{name:'Svr_RandomText',status:true,parameters:params}]};vi.stubGlobal('window',root);
 vi.stubGlobal('fetch',async()=>({ok:true,text:async()=> 'var $plugins = '+JSON.stringify(root.$plugins)+';'}));
 const translator=new SvrUiTranslator();await translator.collectAdditionalTexts();
 expect([...translator.entries.values()]).toEqual([{text:'依頼を達成するのも大切だけど、\n宿も忘れずに。',cacheType:'message'}]);
 const engine=new AIEngine({sourceLang:'ja',targetLang:'en'});
 vi.spyOn(SourceTextCatalogTranslator.prototype,'enablePluginTranslation').mockReturnValue(true);
 translator.registerPluginCustomTags=tags=>engine.addPluginTags('Svr_RandomText',tags);
 expect(translator.enablePluginTranslation()).toBe(true);
 const original=String.raw`\armor_desc[1801] \item_desc[701]`;
 const encoded=engine.tagManager.preprocessTags(original);
 expect(encoded.preprocessedText).not.toContain('armor_desc');
 const decoded=engine.tagManager.postprocessTags(encoded.preprocessedText,encoded.tagCounts,encoded.caseMap);
 expect(decoded.valid).toBe(true);expect(decoded.text.toLowerCase()).toBe(original.toLowerCase());
});
