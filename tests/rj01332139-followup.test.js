import { SvrUiTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SvrUiTranslator.js';
import { SourceTextCatalogTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/SourceTextCatalogTranslator.js';
import { afterEach, expect, it, vi } from 'vitest';
import { VisuCommonEventMenuTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuCommonEventMenuTranslator.js';
import { DynamicDatabaseTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DynamicDatabaseTranslator.js';
import { TorigoyaNotifyMessageTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TorigoyaNotifyMessageTranslator.js';
import { createDisplayReferenceCatalogEntry } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TranslatorHelpers.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js',()=>({loadMapDataById:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
function runtime(t) {
 const r={engine:{},enabled:true,isTranslationEnabled(){return this.enabled;},translationCache:new Map(),getCacheKey:(s,type)=>type+':'+s,hasUsableCacheValue(k){return this.translationCache.has(k);},trackCacheKeyUsage:vi.fn()};
 t.getRuntime=()=>r;t.tagEngine=r.engine;return r;
}
it('reads inline aliases and extra panels, while leaving conditions and picture names alone',async()=>{
 vi.stubGlobal('window',{});
 const lines=['<Name: 温泉 - 最大Lv到達 ->','<Help>森の危険を排除せよ。</Help>','<Sub>敵を討伐\\v[3411]回</Sub>','<Extra Description 2>出現条件：\\V[2701]</Extra Description 2>','<JS Visible>条件コード</JS Visible>','<Picture: quest/monster_011>'];
 const events=[null,{name:'依頼',list:lines.map(s=>({code:108,parameters:[s]}))}];const before=JSON.stringify(events);
 vi.stubGlobal('fetch',async()=>({ok:true,text:async()=>JSON.stringify(events)}));
 const t=new VisuCommonEventMenuTranslator();await t.buildCatalog();
 expect(t.entries.has('森の危険を排除せよ。')).toBe(true);
 expect(t.entries.has('出現条件：\\COT[0]')).toBe(true);
 expect(t.entries.has('敵を討伐\\COT[0]回')).toBe(true);
 expect([...t.entries.keys()].some(s=>s.includes('条件コード')||s.includes('monster_011'))).toBe(false);
 expect(JSON.stringify(events)).toBe(before);
 const r=runtime(t);r.translationCache.set('plugin_visu_common_event_menu:敵を討伐\\COT[0]回','Defeat enemies: \\COT[0] times');
 expect(t.resolveText('敵を討伐3回',r)).toBe('Defeat enemies: 3 times');
});
it('masks nested item/variable references as whole slots and matches the expanded lobby sentence',()=>{
 const raw=String.raw`宿泊客からの要望：\item[\vc[550+v498]]（\v[499]日目まで）`;
 const entry=createDisplayReferenceCatalogEntry(raw);
 expect(entry).toEqual({text:'宿泊客からの要望：\\COT[0]（\\COT[1]日目まで）',parts:['宿泊客からの要望：','（','日目まで）']});
 expect(entry.text).not.toContain('vc[');
});
it('scans immutable database templates instead of expanded names and keeps quantities out of seen keys',async()=>{
 const live={id:1,name:'Spirit Wood×36'};vi.stubGlobal('window',{$dataItems:[null,live]});
 const source=String.raw`\i[4568]\v[100]×\v[101]`;
 vi.stubGlobal('fetch',async url=>({ok:true,json:async()=>url==='data/Items.json'?[null,{id:1,name:source,description:'素材'}]:[null],text:async()=>JSON.stringify([null])}));
 const t=new DynamicDatabaseTranslator();const r=runtime(t);await t.precomputeCounts();
 expect(t._scanEntries.some(e=>e.text===source)).toBe(true);
 expect(t._scanEntries.some(e=>e.text.includes('Spirit Wood'))).toBe(false);
 r.translationCache.set('item_name:'+source,source);
 t.resolveDatabaseFieldTranslation(r,live,'name');live.name='Spirit Wood×59';t.resolveDatabaseFieldTranslation(r,live,'name');
 expect(r.trackCacheKeyUsage.mock.calls.every(([key])=>!key.includes('Spirit Wood'))).toBe(true);
 expect(t.getOriginalFieldValue(live,'name')).toBe(source);
 expect(live.name).toBe('Spirit Wood×59');
});
it('reuses database name cache types in notification pending entries',()=>{
 const t=new TorigoyaNotifyMessageTranslator();const r=runtime(t);
 t._scanEntries=[{text:'霊木',cacheType:'item_name'}];
 expect(t.buildUniquePendingItems(r)).toEqual([expect.objectContaining({type:'item_name',cacheKey:'item_name:霊木'})]);
 t.dynamicTexts.entries.set('霊木',{text:'霊木',cacheType:'item_name'});
 t.dynamicTexts.tagEngine=r.engine;
 r.translationCache.set('item_name:霊木','Spirit Wood');
 expect(t.translateRuntimeText('霊木',r)).toBe('Spirit Wood');
 expect(r.trackCacheKeyUsage.mock.calls.every(([key])=>key==='item_name:霊木')).toBe(true);
});


it('translates referenced biographies and expansion descriptions before native escape expansion',()=>{
 class WindowBase {convertEscapeCharacters(text){return text.replace(/\\N\[1\]/gi,'Inu');}}
 vi.stubGlobal('window',{Window_Base:WindowBase});
 vi.spyOn(SourceTextCatalogTranslator.prototype,'enablePluginTranslation').mockReturnValue(true);
 const t=new VisuCommonEventMenuTranslator();const r=runtime(t);
 const profile=String.raw`宿の経営を補佐する、\N[1]の実姉。`;
 const description='温泉での効果が増加します';
 t.profileReferences=new Map([['actor_profile:101',{text:profile,type:'actor_profile'}],['item_desc:703',{text:description,type:'item_description'}]]);
 r.translationCache.set('actor_profile:'+profile,String.raw`Inu's sister helps run the inn.`);
 r.translationCache.set('item_description:'+description,'Improves the hot spring effect.');
 t.enablePluginTranslation();const view=new WindowBase();
 expect(view.convertEscapeCharacters(String.raw`\actor_profile[101]`)).toBe("Inu's sister helps run the inn.");
 expect(view.convertEscapeCharacters(String.raw`\item_desc[703]`)).toBe('Improves the hot spring effect.');
 r.enabled=false;
 expect(view.convertEscapeCharacters(String.raw`\actor_profile[101]`)).toBe('宿の経営を補佐する、Inuの実姉。');
 expect(t.profileReferences.get('actor_profile:101').text).toBe(profile);
 expect(createDisplayReferenceCatalogEntry(String.raw`得意武器：\*actor_wepon_good[101]`).text).toBe('得意武器：\\COT[0]');
});


it('collects captions from the authored character event panel builder without evaluating it', async()=>{
 const commands=[{code:355,parameters:['let text = "発生するイベント：<br>";']},{code:655,parameters:['$gameVariables.setValue(2200 + i, text); throw Error("must not execute");']}];
 const events=[null,{list:commands},{list:[{code:355,parameters:['const internal = "内部の条件";']}]}];
 const before=JSON.stringify(events);
 vi.stubGlobal('fetch',async()=>({ok:true,text:async()=>JSON.stringify(events)}));
 const t=new SvrUiTranslator();await t.collectCharacterEventCaptions();
 expect(t.entries.has('発生するイベント：')).toBe(true);
 expect(t.entries.has('内部の条件')).toBe(false);
 expect(JSON.stringify(events)).toBe(before);
});
