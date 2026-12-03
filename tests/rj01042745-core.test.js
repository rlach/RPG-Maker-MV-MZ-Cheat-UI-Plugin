import {afterEach,expect,it,vi} from 'vitest';
import {collectEventScriptDisplaySources} from '../cheat-engine/www/cheat/translate-engines/plugins/EventScriptDisplaySources.js';
import {PluginDisplayVariables} from '../cheat-engine/www/cheat/translate-engines/plugins/PluginDisplayVariables.js';
import {SourceTextCatalogTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/SourceTextCatalogTranslator.js';
import {DTextPictureTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DTextPictureTranslator.js';
import {DynamicDatabaseTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DynamicDatabaseTranslator.js';
import {GetInformationTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/GetInformationTranslator.js';
import {TsumioBattleResultTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TsumioBattleResultTranslator.js';
import {EmpBtMesNonViewTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/EmpBtMesNonViewTranslator.js';
import {shouldDeferSeenRefresh} from '../cheat-engine/www/cheat/js/CacheManagerRefreshPolicy.js';
import {translateOnTheFlyCacheMethods} from '../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyCacheMethods.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js',()=>({loadMapDataById:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
function setup(t){
 const r={engine:{},enabled:true,isTranslationEnabled(){return this.enabled;},translationCache:new Map(),getCacheKey:(text,type)=>type+':'+text,hasUsableCacheValue(key){return this.translationCache.has(key);},trackCacheKeyUsage:vi.fn()};
 t.getRuntime=()=>r;t.registerPluginCustomTags=vi.fn();t.tagEngine=r.engine;
 if(t.displayTexts){t.displayTexts.getRuntime=()=>r;t.displayTexts.tagEngine=r.engine;}
 return r;
}
it('parses literal and variable-forwarded profiles, complete dynamic battle messages and no arbitrary calls',()=>{
 const commands=[{code:122,parameters:[57,57,0,4,JSON.stringify(' Profile\nSecond line')]},{code:355,parameters:['$gameActors.actor(2).setProfile($gameVariables.value(57));']},{code:355,parameters:['BattleManager._logWindow.push("addText", $gameTroop.members()[0].name()+"があらわれた！");']},{code:355,parameters:['unrelated.setProfile("Ignored"); $gameActors.actor(3).setProfile(unsafe());']}];
 const before=JSON.stringify(commands);const found=collectEventScriptDisplaySources(commands);
 expect(found.profiles).toEqual([' Profile\nSecond line']);expect(found.logs).toContainEqual({text:'\\COT[0]があらわれた！',parts:['','があらわれた！']});expect(JSON.stringify(commands)).toBe(before);
});
it('keeps script battle messages in message cache and substitutes the dynamic enemy without harvesting it',()=>{
 vi.stubGlobal('window',globalThis);class Log{addText(text){this.text=text;}}vi.stubGlobal('Window_BattleLog',Log);
 const t=new EmpBtMesNonViewTranslator(),r=setup(t);t.entries.set('\\COT[0]があらわれた！',{text:'\\COT[0]があらわれた！'});t.templates=[{text:'\\COT[0]があらわれた！',pattern:/^([\s\S]*?)があらわれた！$/}];
 r.translationCache.set('message:\\COT[0]があらわれた！','\\COT[0] appeared!');expect(t.enablePluginTranslation()).toBe(true);
 const log=new Log();log.addText('Sahuagin Aがあらわれた！');expect(log.text).toBe('Sahuagin A appeared!');expect(r.trackCacheKeyUsage.mock.calls.map(([key])=>key)).toEqual(['message:\\COT[0]があらわれた！']);
 r.enabled=false;log.addText('Sahuagin Aがあらわれた！');expect(log.text).toBe('Sahuagin Aがあらわれた！');
});
it('localizes variables only during rendering, restoring the reader even after an exception',()=>{
 vi.stubGlobal('window',globalThis);const vars={value:id=>id===58?'ミーツァと一日冒険者':'Other'};vi.stubGlobal('$gameVariables',vars);
 const owner=new SourceTextCatalogTranslator(),t=new PluginDisplayVariables(owner),r=setup(t);t.displayVariables.add(58);
 t.nameSources.set('ミーツァと一日冒険者',{text:'\\i[366]ミーツァと一日冒険者',cacheType:'item_name'});
 r.translationCache.set('item_name:\\i[366]ミーツァと一日冒険者','\\I[366]A Day as an Adventurer with Meetsa');
 const read=vars.value;expect(t.withDisplay(()=>vars.value(58))).toBe('A Day as an Adventurer with Meetsa');expect(vars.value).toBe(read);expect(vars.value(58)).toBe('ミーツァと一日冒険者');
 expect(()=>t.withDisplay(()=>{throw Error('draw');})).toThrow('draw');expect(vars.value).toBe(read);
 expect(r.trackCacheKeyUsage.mock.calls.every(([key])=>!key.includes('Adventurer'))).toBe(true);
});
it('retains the original MV DText real-time template while displaying translated text',()=>{
 vi.stubGlobal('window',globalThis);class Screen{setDTextPicture(value){this.dTextValue=(this.dTextValue||'')+value+'\n';this.dTextOriginal=(this.dTextOriginal||'')+value+'\n';}}
 class Picture{updateDTextVariable(){this.dTextInfo.value=this.dTextInfo.originalValue;}}
 vi.stubGlobal('Game_Screen',Screen);vi.stubGlobal('Game_Picture',Picture);
 const t=new DTextPictureTranslator(),r=setup(t);r.translationCache.set('plugin_dtext:外見','Appearance');t.installLegacySetDTextPictureHook();t.installDTextRealTimeRefreshHook();
 const screen=new Screen();screen.setDTextPicture('外見',20);expect(screen.dTextValue).toBe('Appearance\n');expect(screen.dTextOriginal).toBe('外見\n');
 const p=new Picture();p.dTextInfo={originalValue:screen.dTextOriginal};for(let n=0;n<3;n++)p.updateDTextVariable();expect(p.dTextInfo.originalValue).toBe('外見\n');expect(p.dTextInfo.value).toBe('Appearance\n');
 expect(r.trackCacheKeyUsage.mock.calls.every(([key])=>key==='plugin_dtext:外見')).toBe(true);
});
it('uses the same dynamic outfit translation in FTKR while keeping actor and equipment data original',()=>{
 vi.stubGlobal('window',globalThis);class Base{drawItemName(item){this.name=item.name;}drawCssActorEquip(actor){this.name=actor.equips()[0].name;}}
 vi.stubGlobal('Window_Base',Base);const armor={id:21,name:'モビィの服'};vi.stubGlobal('$dataArmors',[null]);$dataArmors[21]=armor;vi.stubGlobal('$gameVariables',{value:()=> 'モビィの服'});
 const t=new DynamicDatabaseTranslator(),r=setup(t);t.sourceRecords.set('armor:21',{name:'\\v[972]'});t.displayTexts.entries.set('モビィの服',{text:'モビィの服',cacheType:'armor_name'});r.translationCache.set('armor_name:モビィの服',"Mobi's Clothes");
 const actor={equips:()=>[armor]};expect(t.enablePluginTranslation()).toBe(true);const panel=new Base();panel.drawCssActorEquip(actor);expect(panel.name).toBe("Mobi's Clothes");expect(actor.equips()[0]).toBe(armor);expect(armor.name).toBe('モビィの服');
 r.enabled=false;panel.drawCssActorEquip(actor);expect(panel.name).toBe('モビィの服');
});
it('translates whole item descriptions before notifications split them into rows',()=>{
 vi.stubGlobal('window',globalThis);const item={id:1,name:'Already translated',description:'Original stale text'};vi.stubGlobal('$dataItems',[null,item]);
 const t=new GetInformationTranslator(),r=setup(t);const source={name:'券',description:'六日目の昼に使える券。\n説明二行目'};t.databaseSources.set('item:1',source);r.translationCache.set('item_name:券','Ticket');r.translationCache.set('item_description:'+source.description,'A ticket for the sixth day.\nSecond line');
 const shown=t.presentObject(item,r);expect(shown.name).toBe('Ticket');expect(shown.description.split('\n')[0]).toBe('A ticket for the sixth day.');expect(item.description).toBe('Original stale text');expect(r.trackCacheKeyUsage.mock.calls.every(([key])=>!key.includes('Already translated'))).toBe(true);
});
it('translates the battle-result bonus prefix without harvesting percentages',()=>{
 vi.stubGlobal('window',globalThis);const t=new TsumioBattleResultTranslator(),r=setup(t);t._scanEntries=[{text:'取得経験値',source:{field:'expDesc'}}];r.translationCache.set('plugin_tsumio_battle_result:取得経験値','EXP earned');
 expect(t.translateObservedText('取得経験値　(Bonus25%)',r)).toBe('EXP earned　(Bonus25%)');expect(r.trackCacheKeyUsage.mock.calls.map(([key])=>key)).toEqual(['plugin_tsumio_battle_result:取得経験値']);
});
it('defers UI seen events only, while retaining automatic dialogue and translation updates',()=>{
 for(const type of ['plugin_dtext','armor_name','variable_value','message_suffix'])expect(shouldDeferSeenRefresh({reason:'seen-updated',key:type+':ja-en-key'})).toBe(true);
 for(const type of ['message','message_portrait'])expect(shouldDeferSeenRefresh({reason:'seen-updated',key:type+':ja-en-key'})).toBe(false);
 expect(shouldDeferSeenRefresh({reason:'cache-set',key:'plugin_dtext:ja-en-key'})).toBe(false);
});
it('announces a newly harvested key through seen once instead of a separate cache-set refresh',()=>{
 const r={...translateOnTheFlyCacheMethods,shouldTrackRealtimeCacheUsage:()=>true,parseCompositeCacheKey:()=>({textKey:'Label'}),translationCache:new Map(),lastSeenByCacheKey:new Map(),notifyCacheRuntime:vi.fn(),setCacheValue:vi.fn()};
 r.trackCacheKeyUsage('plugin_dtext:ja-en-Label');expect(r.setCacheValue).toHaveBeenCalledWith('plugin_dtext:ja-en-Label','',{notify:false});expect(r.notifyCacheRuntime).toHaveBeenCalledWith('seen-updated','plugin_dtext:ja-en-Label');
});
import {BBCustomSaveWindowTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/BBCustomSaveWindowTranslator.js';
import {FtkrCustomSimpleActorStatusTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FtkrCustomSimpleActorStatusTranslator.js';
import {extractJavaScriptTextCatalog} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';

it('keeps configuration save info intact while localizing its saved text at drawing',()=>{
 vi.stubGlobal('window',globalThis);class List{drawContents(info){this.rendered=info.value4;}}
 vi.stubGlobal('Window_SavefileList',List);const t=new BBCustomSaveWindowTranslator(),r=setup(t);t.displayTexts.entries.set('非処女',{text:'非処女'});r.translationCache.set('plugin_bb_custom_save_window:非処女','Non-virgin');t._hookDrawContentsContext();
 const info={value4:'非処女',mapname:'港'};const panel=new List();panel.drawContents(info);expect(panel.rendered).toBe('Non-virgin');expect(info.value4).toBe('非処女');expect(panel._bbCustomSaveWindowTranslatorDrawContext).toBeUndefined();
 r.enabled=false;panel.drawContents(info);expect(panel.rendered).toBe('非処女');
});
it('resolves a whole dynamic actor profile before FTKR splits its lines',()=>{
 vi.stubGlobal('window',globalThis);class Base{drawCssActorCustom(){}drawCssActorGauge(){}drawCssActorMessage(){}drawCssActorStatusBase(){}drawText(){}drawTextEx(){}drawCssProfile(actor){this.rows=actor.profile().split('\n');}}
 vi.stubGlobal('Window_Base',Base);const source='　街の冒険者。\n次の行。';const actor={profile:()=>source};const t=new FtkrCustomSimpleActorStatusTranslator(),r=setup(t);t._scanEntries=[{text:source,cacheType:'actor_profile'}];r.translationCache.set('actor_profile:'+source,'A town adventurer.\nNext row.');expect(t.enablePluginTranslation()).toBe(true);
 const panel=new Base();panel.drawCssProfile(actor);expect(panel.rows).toEqual(['A town adventurer.','Next row.']);expect(actor.profile()).toBe(source);
 const translatedActor={profile:()=> 'A town adventurer.\nNext row.'};r.trackCacheKeyUsage.mockClear();panel.drawCssProfile(translatedActor);expect(r.trackCacheKeyUsage).not.toHaveBeenCalled();
});
it('collects a variable-backed quest completion expression and matches its native escape representation',async()=>{
 vi.stubGlobal('window',globalThis);const t=new PluginDisplayVariables(new SourceTextCatalogTranslator()),r=setup(t);t.displayVariables.add(519);t.assignments=[[519,519,0,4,"'\\x1bi[29]メインクエスト達成率 ' + $gameVariables.value(45) + '％'"]];
 const entry=extractJavaScriptTextCatalog('const display = '+t.assignments[0][4]).entries.find(e=>e.parts);const canonical={...entry,text:entry.text.replaceAll(String.fromCharCode(27),'\\'),parts:entry.parts.map(p=>p.replaceAll(String.fromCharCode(27),'\\'))};t.entries.set(canonical.text,canonical);t.templates=[{...canonical,pattern:/^\\i\[29\]メインクエスト達成率 ([\s\S]*?)％$/}];
 r.translationCache.set(t.getCacheType()+':'+canonical.text,'\\i[29]Main quest completion \\COT[0]%');
 expect(t.resolveText('\\i[29]メインクエスト達成率 11％',r)).toBe('\\i[29]Main quest completion 11%');
});
it('preserves native ESC tags on a miss and returns renderer-ready tags from translated variables',()=>{
 vi.stubGlobal('window',globalThis);const escape=String.fromCharCode(27);const vars={value:()=>escape+'i[29]外見'};vi.stubGlobal('$gameVariables',vars);
 const t=new PluginDisplayVariables(new SourceTextCatalogTranslator()),r=setup(t);t.displayVariables.add(58);t.entries.set('\\i[29]外見',{text:'\\i[29]外見'});
 expect(t.withDisplay(()=>vars.value(58))).toBe(escape+'i[29]外見');r.translationCache.set(t.getCacheType()+':\\i[29]外見','\\i[29]Appearance');expect(t.withDisplay(()=>vars.value(58))).toBe(escape+'i[29]Appearance');expect(vars.value(58)).toBe(escape+'i[29]外見');
});
it('matches the canonical cached name of an icon-prefixed DynamicDatabase item',()=>{
 vi.stubGlobal('window',globalThis);vi.stubGlobal('$plugins',[{name:'DynamicDatabase',status:true}]);const item={id:316,name:'Live value'};vi.stubGlobal('$dataItems',[]);$dataItems[316]=item;const t=new GetInformationTranslator(),r=setup(t);t.databaseSources.set('item:316',{name:String.raw`\\i[366]ミーツァと一日冒険者`});r.translationCache.set(String.raw`item_name:\i[366]ミーツァと一日冒険者`,String.raw`\i[366]A Day as an Adventurer with Meetsa`);
 expect(t.presentObject(item,r).name).toBe(String.raw`\i[366]A Day as an Adventurer with Meetsa`);expect(item.name).toBe('Live value');expect(r.trackCacheKeyUsage.mock.calls.every(([key])=>!key.includes('Live value'))).toBe(true);
});
