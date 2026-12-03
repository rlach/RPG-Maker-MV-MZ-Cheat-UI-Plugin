import { afterEach, expect, it, vi } from 'vitest';
import { EvilcatUiTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/EvilcatUiTranslator.js';
import { SourceTextCatalogTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/SourceTextCatalogTranslator.js';
import { extractJavaScriptTextCatalog } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';
import { applyTextLayoutProviders } from '../cheat-engine/www/cheat/js/translation-runtime/TextLayoutProviders.js';
import BaseTranslationEngine from '../cheat-engine/www/cheat/translate-engines/BaseTranslationEngine.js';
import { translateOnTheFlyMessageMethods as methods } from '../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyMessageMethods.js';

afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('requires enabled members of the Evilcat suite, not unrelated CustomMenu plugins', () => {
    vi.stubGlobal('window', {$plugins:[{name:'CustomMenu',status:true}]});
    const translator=new EvilcatUiTranslator();
    expect(translator.detectPlugin()).toBe(false);
    window.$plugins=['CustomConversation','CustomSaveSetttings','CustomTitleScreen'].map(name=>({name,status:true}));
    expect(translator.detectPlugin()).toBe(true);
    window.$plugins[0].status=false;
    expect(translator.detectPlugin()).toBe(false);
});

it('collects prompts, speed status returns and mail templates without command symbols', () => {
    const source=`Window_NameEdit.prototype.refresh=function(){this.drawText('お名前を入力してください。',100,30);};
    Window_Options.prototype.statusText=function(){return '普通';};
    Window_Message.prototype.updateSpeakerName=function(){this._nameBoxWindow.setName('メール送信者 : '+this._tname);};
    Window_Command.prototype.makeCommandList=function(){this.addCommand('現在の時刻をスキップしますか？','skipTime');};`;
    const entries=extractJavaScriptTextCatalog(source).entries;
    expect(entries.map(e=>e.text)).toEqual(expect.arrayContaining(['お名前を入力してください。','普通','現在の時刻をスキップしますか？']));
    expect(entries).toContainEqual({text:'メール送信者 : \\COT[0]',parts:['メール送信者 : ','']});
    expect(entries.map(e=>e.text)).not.toContain('skipTime');
});

it('uses authored balloon widths per original message, including repeated messages in smaller balloons', () => {
    vi.stubGlobal('window',{});
    vi.spyOn(SourceTextCatalogTranslator.prototype,'enablePluginTranslation').mockReturnValue(true);
    const translator=new EvilcatUiTranslator();
    const message=(index,text)=>[{code:101,parameters:['textballoon2',index,2,2,'600,200']},{code:401,parameters:[text]}];
    const list=[...message(20,'大きい吹き出し'),...message(0,'短い'),...message(20,'繰り返し'),...message(12,'繰り返し')];
    const original=JSON.stringify(list);
    translator.collectCommandTexts(list);translator.enablePluginTranslation();
    const font={baseFontSize:24,measureGlyph:()=>12,resizeFont:s=>s};
    const resolve=sourceText=>applyTextLayoutProviders({width:710,inset:164,font},{type:'message_portrait',sourceText},window);
    expect(resolve('大きい吹き出し')).toMatchObject({width:686,inset:0,maxRows:3});
    expect(resolve('短い')).toMatchObject({width:266,inset:0,maxRows:2});
    expect(resolve('繰り返し').width).toBe(266);
    expect(applyTextLayoutProviders({width:500,inset:0,font},{type:'description'},window).width).toBe(500);
    expect(JSON.stringify(list)).toBe(original);
});

it('passes original source to cache-time wrapping and displays the cached line breaks unchanged', () => {
    const runtime={...methods,maxLineWidth:55,cleanTranslatedText:s=>s,enableTextWrapping:true,
        getAutomaticTextLayout:vi.fn((type,{sourceText})=>({width:sourceText==='短い'?60:200,font:{baseFontSize:10,measureGlyph:()=>10,resizeFont:s=>s}}))};
    const engine=new BaseTranslationEngine(runtime);
    const cached=engine.postprocessTranslatedItem({type:'message_portrait',value:'短い'},'Hello world again');
    expect(runtime.getAutomaticTextLayout).toHaveBeenCalledWith('message_portrait',{sourceText:'短い'});
    expect(cached).toBe('Hello\nworld\nagain');
    vi.stubGlobal('$gameMessage',{_texts:[]});vi.stubGlobal('window',{$gameMessage});
    runtime.wrapText=()=>{throw Error('Display must never wrap');};
    runtime.replaceMessageText(cached);
    expect($gameMessage._texts.join('\n')).toBe(cached);
});


it('keeps only original speed labels in the catalog through repeated translated redraws', async () => {
    vi.stubGlobal('window', {$plugins:[{name:'CustomSaveSetttings',status:true,parameters:{}}]});
    vi.stubGlobal('fetch',async()=>({ok:true,text:async()=>"function statusText(){return '普通';}"}));
    const translator=new EvilcatUiTranslator();translator.shouldScanEventData=()=>false;
    await translator.buildCatalog();
    const runtime={engine:{},enabled:true,isTranslationEnabled(){return this.enabled;},translationCache:new Map([['plugin_evilcat_ui:普通','Normal']]),
        getCacheKey:(text,type)=>type+':'+text,hasUsableCacheValue(key){return this.translationCache.has(key);},trackCacheKeyUsage:vi.fn()};
    translator.tagEngine=runtime.engine;
    expect(translator.resolveText('普通',runtime)).toBe('Normal');
    expect(translator.resolveText('Normal',runtime)).toBe('Normal');
    expect(translator.resolveText('普通',runtime)).toBe('Normal');
    expect([...translator.entries.keys()]).toEqual(['普通']);
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key])=>key==='plugin_evilcat_ui:普通')).toBe(true);
    runtime.enabled=false;
    expect(translator.resolveText('普通',runtime)).toBe('普通');
});
