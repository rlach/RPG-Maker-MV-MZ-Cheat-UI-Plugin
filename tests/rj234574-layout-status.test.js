import { afterEach, expect, it, vi } from 'vitest';
import { GraphicalDesignModeTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/GraphicalDesignModeTranslator.js';
import { ExpandStatusSceneTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/ExpandStatusSceneTranslator.js';
import { SourceTextCatalogTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/SourceTextCatalogTranslator.js';
import { resolveTextLayout } from '../cheat-engine/www/cheat/js/translation-runtime/TextLayoutGeometry.js';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
afterEach(() => { vi.restoreAllMocks(); vi.unstubAllGlobals(); });

it('uses authored independent message/help geometry on title and after switching scenes', () => {
    class Bitmap {
        measureTextWidth() { return this.fontSize / 2; }
    }
    class WindowBase {
        constructor() { this.width = 816; this.height = 108; this.padding = 18; this.contents = {}; }
        resetFontSettings() { this.contents.fontSize = Number(this._customFontSize || 28); }
        standardPadding() { return Number(this._customPadding || 18); }
        contentsWidth() { return this.width - 2 * this.padding; }
        contentsHeight() { return this.height - 2 * this.padding; }
        textPadding() { return 6; }
        lineHeight() { return Number(this._customLineHeight || 36); }
        makeFontBigger() { this.contents.fontSize += 12; }
        makeFontSmaller() { this.contents.fontSize -= 12; }
    }
    class WindowMessage extends WindowBase {
        windowWidth() { return 816; }
        newLineX() { return 0; }
    }
    class SceneItem {}
    const title = {};
    const properties = (width, padding) => ({width, height:108, _customFontSize:'20', _customPadding:padding, _customLineHeight:36});
    const root = {
        Bitmap, Window_Base:WindowBase, Window_Message:WindowMessage, Window_Help:WindowBase,
        Utils:{RPGMAKER_NAME:'MV'}, Graphics:{boxWidth:816}, $gameSystem:{},
        $gameMessage:{faceName:() => ''}, Scene_Item:SceneItem, SceneManager:{_scene:title},
        $dataContainerProperties:{
            Scene_Map:{WindowLayer:{'0,Window_Message':properties(816,16)}},
            Scene_Item:{WindowLayer:{'0,Window_Help':properties(816,18)}}
        }
    };
    vi.stubGlobal('window', root);
    vi.spyOn(SourceTextCatalogTranslator.prototype, 'enablePluginTranslation').mockReturnValue(true);
    expect(new GraphicalDesignModeTranslator().enablePluginTranslation()).toBe(true);
    const check = () => {
        expect(resolveTextLayout({}, 'description', root)).toMatchObject({maxChars:77,maxRows:2});
        expect(resolveTextLayout({}, 'message', root)).toMatchObject({maxChars:78});
        expect(resolveTextLayout({}, 'message_portrait', root)).toMatchObject({maxChars:61});
    };
    check();
    const scene = new SceneItem(); scene._helpWindow = new WindowBase();
    root.SceneManager._scene = scene; check();
    expect(scene._helpWindow.contents.fontSize).toBeUndefined();
    expect(scene._helpWindow.width).toBe(816);
    root.SceneManager._scene = title; check();
});

it('flags the final cached description height even when the box prompt is disabled', () => {
    const engine = new AIEngine({descriptionMaxRows:2, addBoxWidthInfoToLlmPrompt:false});
    expect(engine.getDescriptionOverflowSuspicions('skill_description', 'a\nb\nc')[0].id).toBe('newlines-outside-box');
    expect(engine.getDescriptionOverflowSuspicions('skill_description', 'a\nb')).toEqual([]);
    expect(engine.getDescriptionOverflowSuspicions('message', 'a\nb\nc')).toEqual([]);
});

it('translates status captions before per-glyph rendering without changing actor notes or collecting output', () => {
    const translator = new ExpandStatusSceneTranslator();
    const runtime = {engine:{}, enabled:true, isTranslationEnabled() {return this.enabled;},
        translationCache:new Map([['plugin_expand_status_scene:名前','Name']]),
        getCacheKey:(text,type) => type+':'+text, hasUsableCacheValue(key) {return this.translationCache.has(key);}, trackCacheKeyUsage:vi.fn()};
    translator.getRuntime = () => runtime; translator.tagEngine = runtime.engine;
    translator.entries.set('名前',{text:'名前'});
    translator.precomputeCounts = async () => {};
    class PrivateStatus {
        createBasicText_ESS(text) { return [...text]; }
        getActorNote() { return 'Original note'; }
    }
    class Scene {
        constructor() {this._statusWindow = new PrivateStatus();}
        refreshActor() {return this._statusWindow.createBasicText_ESS('名前');}
    }
    vi.stubGlobal('window',{Scene_Status:Scene});
    expect(translator.enablePluginTranslation()).toBe(true);
    const scene = new Scene();
    expect(scene.refreshActor()).toEqual([... 'Name']);
    expect(scene.refreshActor()).toEqual([... 'Name']);
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key]) => key.endsWith(':名前'))).toBe(true);
    expect(translator.entries.has('Name')).toBe(false);
    expect(scene._statusWindow.getActorNote()).toBe('Original note');
    runtime.enabled = false;
    expect(scene.refreshActor()).toEqual([... '名前']);
});


it('collects only authored status captions and actor note payloads for MT', async () => {
    const manifest = [{name:'ExpandStatusScene',status:true,parameters:{
        名前:'名前',二つ名:'通称',職業:'役職',背景画像:'DoNotCollect',
        '「魔法力」の省略名':'特攻','「HP」の最大値':'6000'
    }}];
    vi.stubGlobal('fetch', async url => ({ok:true,text:async () => url === 'js/plugins.js'
        ? 'var $plugins = '+JSON.stringify(manifest)+';'
        : JSON.stringify([null,{note:'<technical:id><tsumio>Authored note</tsumio>'}])}));
    const translator = new ExpandStatusSceneTranslator();
    await translator.collectAdditionalTexts();
    expect([...translator.entries.keys()]).toEqual(['名前','通称','役職','特攻','Authored note']);
    expect(translator.collectSourceCatalog().entries).toContainEqual({text:'ページ切り替え'});
});
