import {afterEach,expect,it,vi} from 'vitest';
import {CherryMenuStatusTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/CherryMenuStatusTranslator.js';
import {NuunSaveScreenTranslator} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/NuunSaveScreenTranslator.js';
import {isVariableDisplayContext} from '../cheat-engine/www/cheat/js/translation-runtime/VariableDisplayContext.js';
afterEach(()=>{vi.restoreAllMocks();vi.unstubAllGlobals();});
it('scopes direct Cherry variable reads and bitmap labels to display, restoring wrappers on errors',()=>{
vi.stubGlobal('window',globalThis);
const rt={enabled:true};
const read=()=>isVariableDisplayContext()&&rt.enabled?'Calm':'落ち着いている';
class Status {constructor(){this.contents={drawText:text=>text};}drawText(text){return text;}exDrawActorSimpleStatus(){return [this.drawText(read()),this.contents.drawText('淫欲値')];}}
vi.stubGlobal('Window_StatusBase',Status);
const t=new CherryMenuStatusTranslator();t.getRuntime=()=>rt;
vi.spyOn(t,'precomputeCounts').mockResolvedValue();
vi.spyOn(t,'resolveText').mockImplementation(text=>rt.enabled&&text==='淫欲値'?'Lust':text);
expect(t.enablePluginTranslation()).toBe(true);
const status=new Status();const native=status.contents.drawText;
expect(status.exDrawActorSimpleStatus()).toEqual(['Calm','Lust']);
expect(status.exDrawActorSimpleStatus()).toEqual(['Calm','Lust']);
expect(status.contents.drawText).toBe(native);expect(read()).toBe('落ち着いている');
rt.enabled=false;expect(status.exDrawActorSimpleStatus()).toEqual(['落ち着いている','淫欲値']);
status.drawText=()=>{throw new Error('render');};
expect(()=>status.exDrawActorSimpleStatus()).toThrow('render');expect(isVariableDisplayContext()).toBe(false);expect(status.contents.drawText).toBe(native);
});
it('translates legacy NUUN safe saved fields and fallback labels without changing save objects',()=>{
vi.stubGlobal('window',globalThis);
const t=new NuunSaveScreenTranslator();const rt={enabled:true,isTranslationEnabled(){return this.enabled;},isVariableSafeForTranslation:id=>id===28,getCacheKey:(text,type)=>`${type}:${text}`,translationCache:new Map([['variable_value:未経験/処女','Inexperienced / Virgin'],['plugin_nuun_save_screen:イベント回収数','Events collected']]),hasUsableCacheValue(key){return this.translationCache.has(key);},trackCacheKeyUsage:vi.fn()};
t.getRuntime=()=>rt;vi.spyOn(t,'findPluginEntry').mockReturnValue({parameters:{'06_VariableId':'28','05_VariableId':'29'}});
const proto={drawText:text=>text,drawAnyName(info){return this.drawText(info.AnyName||'イベント回収数');},drawOriginal_2(info){return [info.SaV06,info.SaV05];}};
t._hookDrawAnyName(proto);t._hookFirstDrawTextOfMethod(proto,'drawAnyName');t._hookLegacySavedVariables(proto);
const info={SaV06:'未経験/処女',SaV05:'未経験/処女'};const saved=JSON.stringify(info);
expect(proto.drawAnyName(info)).toBe('Events collected');
expect(proto.drawAnyName({...info,AnyName:'イベント回収数'})).toBe('Events collected');
expect(rt.trackCacheKeyUsage.mock.calls.some(([key])=>key.includes('Events collected'))).toBe(false);expect(proto.drawOriginal_2(info)).toEqual(['Inexperienced / Virgin','未経験/処女']);expect(JSON.stringify(info)).toBe(saved);
rt.enabled=false;expect(proto.drawOriginal_2(info)).toEqual(['未経験/処女','未経験/処女']);
});
