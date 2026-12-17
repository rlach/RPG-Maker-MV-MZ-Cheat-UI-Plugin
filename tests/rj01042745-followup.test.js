import {afterEach,expect,it,vi} from 'vitest';
import {addNewSeenKey} from '../cheat-engine/www/cheat/js/CacheManagerRefreshPolicy.js';
import {prepareForcedBattleVictory} from '../cheat-engine/www/cheat/js/ForcedBattleVictory.js';
import {PluginDisplayVariables} from '../cheat-engine/www/cheat/translate-engines/plugins/PluginDisplayVariables.js';
import {SceneGlossaryTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneGlossaryTranslator.js';
import {EmpBtMesNonViewTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/EmpBtMesNonViewTranslator.js';
import {FtkrCustomSimpleActorStatusTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FtkrCustomSimpleActorStatusTranslator.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js',()=>({loadMapDataById:vi.fn()}));
afterEach(()=>{vi.unstubAllGlobals();vi.restoreAllMocks();});
function runtime(t){const r={engine:{},enabled:true,isTranslationEnabled(){return this.enabled;},translationCache:new Map(),getCacheKey:(text,type)=>type+':'+text,hasUsableCacheValue(key){return !!this.translationCache.get(key);},trackCacheKeyUsage:vi.fn()};t.getRuntime=()=>r;t.tagEngine=r.engine;t.registerPluginCustomTags=vi.fn();return r;}
it('counts each newly seen key once, excluding keys already shown before refresh',()=>{
 const known=new Set(['plugin_dtext:ja-en-existing']);expect(addNewSeenKey(known,'plugin_dtext:ja-en-existing')).toBe(false);expect(addNewSeenKey(known,'plugin_dtext:ja-en-new')).toBe(true);expect(addNewSeenKey(known,'plugin_dtext:ja-en-new')).toBe(false);expect(addNewSeenKey(known,'armor_name:ja-en-new')).toBe(true);
 const refreshed=new Set(known);expect(addNewSeenKey(refreshed,'armor_name:ja-en-new')).toBe(false);
});
it('loads battle-log source templates at activation without opening Mass Translation',async()=>{
 class Log{constructor(){this.queue=[];}push(method,text){this.queue.push([method,text]);}update(){const [method,text]=this.queue.shift();this[method](text);}addText(text){this.rendered=text;}}
 vi.stubGlobal('window',globalThis);vi.stubGlobal('Window_BattleLog',Log);vi.stubGlobal('$plugins',[{name:'EmpBtMesNonView',status:true}]);
 const files={CommonEvents:[null,{list:[{code:355,parameters:['BattleManager._logWindow.push("addText",enemy.name()+"があらわれた！");']}]}],Troops:[],MapInfos:[]};vi.stubGlobal('fetch',async path=>({ok:true,text:async()=>JSON.stringify(files[path.slice(5,-5)])}));
 const t=new EmpBtMesNonViewTranslator(),r=runtime(t);t._pluginDetected=true;r.translationCache.set('message:\\COT[0]があらわれた！','\\COT[0] appeared!');expect(t.enablePluginTranslation()).toBe(true);await t.scanPromise;
 const log=new Log();log.push('addText','Sahuagin Aがあらわれた！');log.update();expect(log.rendered).toBe('Sahuagin A appeared!');expect(r.trackCacheKeyUsage.mock.calls.map(([key])=>key)).toEqual(['message:\\COT[0]があらわれた！']);
 r.enabled=false;log.push('addText','Sahuagin Bがあらわれた！');log.update();expect(log.rendered).toBe('Sahuagin Bがあらわれた！');
});
it('resolves concatenated quest footer rows against the cached line keys, preserving source and newlines',async()=>{
 vi.stubGlobal('window',globalThis);vi.stubGlobal('$plugins',[]);const escape=String.fromCharCode(27);
 const files={CommonEvents:[null,{list:[{code:122,parameters:[519,519,0,4,"'　\\x1bi[29]メインクエスト達成率 '+$gameVariables.value(45)+'％\\n'"]},{code:122,parameters:[519,519,1,4,"'　\\x1bi[30]　サブクエスト達成率 '+$gameVariables.value(45)+'％\\n'"]}]}],Troops:[],MapInfos:[]};vi.stubGlobal('fetch',async path=>({ok:true,text:async()=>JSON.stringify(files[path.slice(5,-5)])}));
 const t=new PluginDisplayVariables(new SceneGlossaryTranslator()),r=runtime(t);t.displayVariables.add(519);await t.buildCatalog();
 r.translationCache.set('plugin_scene_glossary:　\\i[29]メインクエスト達成率 \\COT[0]％','　\\I[29]Main quest completion \\COT[0]%\n');r.translationCache.set('plugin_scene_glossary:　\\i[30]　サブクエスト達成率 \\COT[0]％','　\\I[30]Sub quest completion \\COT[0]%\n');
 const original='　'+escape+'i[29]メインクエスト達成率 0％\n　'+escape+'i[30]　サブクエスト達成率 11％\n';vi.stubGlobal('$gameVariables',{value:()=>original});
 expect(t.withDisplay(()=>$gameVariables.value(519))).toBe('　'+escape+'I[29]Main quest completion 0%\n　'+escape+'I[30]Sub quest completion 11%\n');expect($gameVariables.value(519)).toBe(original);
 expect(r.trackCacheKeyUsage.mock.calls.every(([key])=>!key.includes('completion'))).toBe(true);
});
it('reuses the existing DText header cache in the glossary display context',()=>{
 vi.stubGlobal('window',globalThis);vi.stubGlobal('$plugins',[{name:'DTextPicture',status:true}]);const t=new PluginDisplayVariables(new SceneGlossaryTranslator()),r=runtime(t);t.entries.set('進行中のクエスト',{text:'進行中のクエスト'});r.translationCache.set('plugin_dtext:進行中のクエスト','Active Quest');expect(t.resolveText('進行中のクエスト',r)).toBe('Active Quest');
});
it('translates ESC-normalized battle gauges before measuring and drawing, without requiring the parent status path',()=>{
 vi.stubGlobal('window',globalThis);vi.stubGlobal('$plugins',[]);class Base{drawCssActorCustom(){}drawCssActorMessage(){}drawCssActorStatusBase(){}drawText(){}drawTextEx(){}drawCssActorGauge(actor,x,y,width,gauge){this.measured=gauge.name;this.rendered=gauge.name;}}
 vi.stubGlobal('Window_Base',Base);const t=new FtkrCustomSimpleActorStatusTranslator(),r=runtime(t);t._scanEntries=[{text:'\\c[16]性欲'},{text:'\\c[16]衣装'}];r.translationCache.set('plugin_ftkr_custom_simple_actor_status:\\c[16]性欲','\\C[16]Libido');r.translationCache.set('plugin_ftkr_custom_simple_actor_status:\\c[16]衣装','\\C[16]Outfit');expect(t.enablePluginTranslation()).toBe(true);
 const panel=new Base(),gauge={name:String.fromCharCode(27)+'c[16]性欲',current:'v[156]'};panel.drawCssActorGauge({},0,0,200,gauge);expect(panel.rendered).toBe('\\C[16]Libido');expect(panel.measured).toBe(panel.rendered);expect(gauge.name).toBe(String.fromCharCode(27)+'c[16]性欲');r.enabled=false;panel.drawCssActorGauge({},0,0,200,gauge);expect(panel.rendered).toBe(gauge.name);
});
function battle(phase='input',mz=false){const scene={};for(const field of ['_partyCommandWindow','_actorCommandWindow','_skillWindow','_itemWindow','_actorWindow','_enemyWindow'])scene[field]={active:true,deactivate(){this.active=false;},close:vi.fn(),hide:vi.fn()};
 const manager={_phase:phase,...(mz?{_inputting:phase==='input'}:{}),isInputting(){return mz?this._inputting:this._phase==='input';},clearActor:vi.fn(),pending:false,rewards:0,processVictory(){this.pending=true;},update(){if(this.pending && this._phase!=='input'){this.pending=false;this.rewards++;this._phase='battleEnd';}}};
 // Native MV Scene_Battle gates manager updates on active input windows.
 scene.updateBattleProcess=()=>{if(!Object.values(scene).some(panel=>panel?.active))manager.update();};return{scene,manager};}
it.each([false,true])('finishes an asynchronous victory after one activation and disables invalid target confirmation (MZ=%s)',mz=>{
 const {scene,manager}=battle('input',mz);prepareForcedBattleVictory(scene,manager);manager.processVictory();expect(manager.clearActor).toHaveBeenCalledOnce();expect(scene._enemyWindow.active).toBe(false);expect(scene._enemyWindow.hide).toHaveBeenCalledOnce();scene.updateBattleProcess();expect(manager._phase).toBe('battleEnd');expect(manager.rewards).toBe(1);scene.updateBattleProcess();expect(manager.rewards).toBe(1);
});
it('preserves pre-input startup behavior and works when optional input windows are absent',()=>{
 const manager={_phase:'start',isInputting:()=>false,clearActor:vi.fn()};prepareForcedBattleVictory({},manager);expect(manager._phase).toBe('start');expect(manager.clearActor).not.toHaveBeenCalled();
});
it('releases native MZ actor input without requiring the MV clearActor method', () => {
    const { scene, manager } = battle('input', true);
    delete manager.clearActor;
    const actor = { setActionState: vi.fn() };
    manager._currentActor = actor;
    manager.cancelActorInput = function () {
        this._currentActor?.setActionState('undecided');
    };

    prepareForcedBattleVictory(scene, manager);
    manager.processVictory();
    scene.updateBattleProcess();

    expect(actor.setActionState).toHaveBeenCalledWith('undecided');
    expect(manager._currentActor).toBeNull();
    expect(manager.isInputting()).toBe(false);
    expect(manager.rewards).toBe(1);
});
it('follows a displayed quest stack back to the original variable pushed into its array',async()=>{
 vi.stubGlobal('window',globalThis);vi.stubGlobal('$plugins',[{name:'DTextPicture',status:true}]);const files={CommonEvents:[null,{list:[{code:122,parameters:[1496,1496,0,4,'$gameVariables.value(1497)[$gameVariables.value(1497).length-1]']},{code:355,parameters:['$gameVariables.value(1497).push($gameVariables.value(58));']},{code:122,parameters:[58,58,0,4,JSON.stringify('進行中のクエスト')]}]}],Troops:[],MapInfos:[]};vi.stubGlobal('fetch',async path=>({ok:true,text:async()=>JSON.stringify(files[path.slice(5,-5)])}));
 const t=new PluginDisplayVariables(new SceneGlossaryTranslator()),r=runtime(t);t.displayVariables.add(1496);await t.buildCatalog();expect(t.displayVariables.has(58)).toBe(true);expect(t.entries.has('進行中のクエスト')).toBe(true);r.translationCache.set('plugin_dtext:進行中のクエスト','Active Quest');vi.stubGlobal('$gameVariables',{value:()=> '進行中のクエスト'});expect(t.withDisplay(()=>$gameVariables.value(1496))).toBe('Active Quest');expect($gameVariables.value(1496)).toBe('進行中のクエスト');
});
