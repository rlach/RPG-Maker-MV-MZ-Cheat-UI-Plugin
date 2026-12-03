import { afterEach, expect, it, vi } from 'vitest';
import { EventLabelTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/EventLabelTranslator.js';
afterEach(() => {vi.restoreAllMocks(); vi.unstubAllGlobals();});
const plugin = parameters => ({name:'EventLabel',status:true,parameters});
const command = text => ({code:357,parameters:['EventLabel','SHOW_LABEL','Label',{text,fontSize:'16',eventId:'0'}]});

it('reads default-name flags from the detected plugin and respects EV names and LB overrides', () => {
    vi.stubGlobal('window', {$plugins:[plugin({showDefault:'true',hideNameEv:'true'})]});
    const translator = new EventLabelTranslator();
    const entries = [];
    for (const [id,event] of [
        {name:'ノーマルエピソード',note:''}, {name:'EV001',note:''},
        {name:'Hidden',note:'<LB_No>'}, {name:'EV002',note:'<LB: Explicit label>'}
    ].entries()) translator.collectEventNoteEntries(event,77,id,entries);
    expect(entries.map(entry => entry.text)).toEqual(['ノーマルエピソード',' Explicit label']);
    window.$plugins[0].status = false;
    expect(translator.detectPlugin()).toBe(false);
});

it('scans original files before live map globals exist and includes commands in common events, troops and map pages', async () => {
    const original = [plugin({showDefault:'true',hideNameEv:'true'})];
    vi.stubGlobal('window', {$plugins:[plugin({showDefault:'false'})]});
    const files = {
        'data/MapInfos.json':[null,{id:77}],
        'data/CommonEvents.json':[null,{list:[command('Common label')]}],
        'data/Troops.json':[null,{pages:[{list:[command('Troop label')]}]}],
        'data/Map077.json':{events:[null,{name:'ノーマルエピソード',note:'',pages:[{list:[command('Map label')]}]}]}
    };
    vi.stubGlobal('fetch', async url => ({ok:true,text:async () => 'var $plugins = '+JSON.stringify(original)+';',json:async () => files[url]}));
    const translator = new EventLabelTranslator();
    await translator.precomputeCounts();
    expect(translator._scanEntries.map(entry => entry.text)).toEqual(['Common label','Troop label','ノーマルエピソード','Map label']);
    expect(window.$dataMapInfos).toBeUndefined();
    expect(window.$plugins[0].parameters.showDefault).toBe('false');
});

it('resolves cached labels on repeated sprite reads without changing source text, size, visibility or game logic', () => {
    class GameEvent {
        constructor() {this._labelText='ノーマルエピソード';this.visible=true;}
        getEventLabel() {return this.visible ? {text:this._labelText,size:16} : null;}
    }
    vi.stubGlobal('window',globalThis); vi.stubGlobal('Game_Event',GameEvent);
    const cache = new Map([['plugin_event_label:ノーマルエピソード','Normal Episode']]);
    const runtime = {enabled:true,isTranslationEnabled() {return this.enabled;},
        getCacheKey:(text,type) => type+':'+text,translationCache:cache,
        hasUsableCacheValue:key => cache.has(key),trackCacheKeyUsage:vi.fn()};
    const translator = new EventLabelTranslator();translator.getRuntime = () => runtime;
    expect(translator.enablePluginTranslation()).toBe(true);
    const event = new GameEvent();
    for (let i=0;i<3;i++) expect(event.getEventLabel()).toEqual({text:'Normal Episode',size:16});
    expect(event._labelText).toBe('ノーマルエピソード');
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key]) => key==='plugin_event_label:ノーマルエピソード')).toBe(true);
    event.visible=false; expect(event.getEventLabel()).toBeNull();
    event.visible=true; runtime.enabled=false;
    expect(event.getEventLabel()).toEqual({text:'ノーマルエピソード',size:16});
    event._labelText='Runtime label'; runtime.enabled=true;
    expect(event.getEventLabel().text).toBe('Runtime label');
    expect(runtime.trackCacheKeyUsage).toHaveBeenLastCalledWith('plugin_event_label:Runtime label',{harvestMissing:true});
});
