import { afterEach, expect, it, vi } from 'vitest';
import { WataridoriCustomUiTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/WataridoriCustomUiTranslator.js';
import { KmsExtendStatusSceneTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/KmsExtendStatusSceneTranslator.js';
import {
    readUiSourceMetadata,
    collectWataridoriTable,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/WataridoriUiSources.js';
import { SourceTextCatalogTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/SourceTextCatalogTranslator.js';
import { hookCatalogWindowNames } from '../cheat-engine/www/cheat/translate-engines/plugins/ScopedCatalogDrawing.js';
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});
function runtime(t) {
    const r = {
        engine: {},
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        translationCache: new Map(),
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue(key) {
            return !!this.translationCache.get(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    t.getRuntime = () => r;
    t.tagEngine = r.engine;
    t.registerPluginCustomTags = vi.fn();
    return r;
}
function fixture() {
    const plugins = [
        'Wataridori_Core',
        'Scene_Original_Item',
        'Scene_Original_Zukan',
        'Scene_Original_Tyougou',
        'Scene_Original_Diary',
        'Scene_Original_Story',
        'Scene_Original_Menu',
    ].map((name) => ({ name, status: true, parameters: {} }));
    plugins.push({ name: 'Scene_Original_Shop', status: false, parameters: {} });
    const files = {
        'js/plugins/Wataridori_Core.js':
            'function Window_SceneName() {} Window_SceneName.prototype.refresh=function(){this.drawText("アイテム画面",0,0,100);};',
        'js/plugins/Scene_Original_Item.js':
            '(function(){function Window_ItemInfo(){} Window_ItemInfo.prototype.drawTextEx=function(text){return this.convertEscapeCharacters(text);};function Window_HorzCommandSelect(){} Window_HorzCommandSelect.prototype.refresh=function(){this.drawText("このアイテムを使用しますか？",0,0,300);};})();',
        'js/plugins/Scene_Original_Zukan.js':
            'function Window_Zukan_Item(){} Window_Zukan_Item.prototype.refresh=function(){this.drawText("□基本情報",0,0,100);this.textWidth("おおおおおおおお");}; DataManager._databaseFiles.push({name:"$dataText_Zukan",src:"Text_Zukan.json"});DataManager._databaseFiles.push({name:"$dataText_ZukanItem",src:"Text_ZukanItem.json"});',
        'js/plugins/Scene_Original_Tyougou.js':
            'function Window_Speak(){} DataManager._databaseFiles.push({name:"$dataText_Tyougou",src:"Text_Tyougou.json"});',
        'js/plugins/Scene_Original_Diary.js':
            'function Window_Diary(){} DataManager._databaseFiles.push({name:"$dataText_Diary",src:"Text_Diary.json"});',
        'js/plugins/Scene_Original_Story.js':
            'function Window_Story_Infomation(){} DataManager._databaseFiles.push({name:"$dataText_Story",src:"Text_Story.json"});',
        'js/plugins/Scene_Original_Menu.js':
            'function Window_Story(){} DataManager._databaseFiles.push({name:"$dataText_NextPurpose",src:"Text_NextPurpose.json"});',
        'data/Actors.json': [null, { id: 1, name: 'レティシア' }, { id: 2, name: 'ルナ' }],
        'data/Text_Zukan.json': {
            people: {
                retexisia: {
                    id: 1,
                    command: 'レティシア',
                    data1: '名前：レティシア',
                    discription1: '若いエルフ。',
                    next: 'technical target',
                    image: '画像_日本',
                },
            },
        },
        'data/Text_ZukanItem.json': { people: { retexisia: true } },
        'data/Text_Tyougou.json': {
            cakes: {
                pom: {
                    name: 'ポムタルト',
                    number: 14,
                    key: 'recipe-key',
                    character_name: 'ルナ',
                    face_name: '顔_日本',
                    speak: '「何を作ろう？」',
                },
            },
        },
        'data/Text_Diary.json': [
            null,
            {
                title: '旅行の記録',
                date: '風の季節',
                weather: '晴れ',
                author: 'ルナ',
                diary: '　今日から旅へ。\n次の行。',
                asset: '画像_日本',
            },
        ],
        'data/Text_Story.json': {
            main: {
                story0B_1: {
                    command: '物語の始まり',
                    data1: '「物語の始まり」',
                    discription1: '昔の話。',
                    cgEventId: '12',
                    next: 'technical title',
                },
            },
        },
        'data/Text_NextPurpose.json': [
            null,
            { actorName: 'レティシア', facename: '顔_日本', text: '「城門に行こう。」' },
        ],
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => {
            if (!(path in files)) throw Error('Unexpected read: ' + path);
            const text =
                typeof files[path] === 'string' ? files[path] : JSON.stringify(files[path]);
            return { ok: true, text: async () => text, json: async () => JSON.parse(text) };
        })
    );
    return { plugins, files };
}
it('collects the complete enabled author suite from original scripts/tables with standard speech/name namespaces', async () => {
    const { plugins, files } = fixture();
    const snapshot = JSON.stringify(files);
    vi.stubGlobal('window', {
        $plugins: plugins,
        $dataText_Diary: [{ diary: 'Already translated' }],
    });
    const t = new WataridoriCustomUiTranslator();
    await t.precomputeCounts();
    expect(t.entries.has('アイテム画面')).toBe(true);
    expect(t.entries.has('このアイテムを使用しますか？')).toBe(true);
    expect(t.entries.has('　今日から旅へ。\n次の行。')).toBe(true);
    expect(t.entries.has('若いエルフ。')).toBe(true);
    expect(t.entries.has('昔の話。')).toBe(true);
    expect(t.entries.get('「何を作ろう？」').cacheType).toBe('message');
    expect(t.entries.get('「城門に行こう。」').cacheType).toBe('message');
    expect(t.entries.get('ルナ').cacheType).toBe('actor_name');
    expect(t.entries.get('ポムタルト').cacheType).toBe('item_name');
    expect(t.entries.get('レティシア').cacheType).toBe('actor_name');
    for (const forbidden of [
        'recipe-key',
        '顔_日本',
        '画像_日本',
        'technical title',
        'technical target',
        'Already translated',
        'おおおおおおおお',
    ])
        expect(t.entries.has(forbidden)).toBe(false);
    expect(t.windowNames).toContain('Window_ItemInfo');
    expect(t.windowNames).toContain('Window_Diary');
    expect(t.tables.has('MattsRSAkey')).toBe(false);
    expect(JSON.stringify(files)).toBe(snapshot);
    const r = runtime(t);
    r.translationCache.set('message:「何を作ろう？」', 'What shall we make?');
    expect(
        t.collectUntranslated({ runtime: r }).some((item) => item.value === '「何を作ろう？」')
    ).toBe(false);
    expect(
        t.collectUntranslated({ runtime: r }).find((item) => item.value === '「城門に行こう。」')
            .type
    ).toBe('message');
});
it('translates inherited drawing, closure-local escape conversion and own drawTextEx without output feedback', async () => {
    const { plugins } = fixture();
    class Base {
        drawText(text) {
            this.rendered = text;
            return text;
        }
        textWidth(text) {
            return text.length;
        }
        convertEscapeCharacters(text) {
            return text;
        }
        drawTextEx(text) {
            return this.drawText(this.convertEscapeCharacters(text));
        }
    }
    class Window_ItemInfo extends Base {
        drawTextEx(text) {
            return this.drawText(this.convertEscapeCharacters(text));
        }
    }
    class Window_HorzCommandSelect extends Base {}
    class Window_Other extends Base {}
    vi.stubGlobal('window', { $plugins: plugins, Window_Base: Base, Window_ItemInfo });
    const t = new WataridoriCustomUiTranslator(),
        r = runtime(t);
    expect(t.enablePluginTranslation()).toBe(true);
    await t.scanPromise;
    const source = 'このアイテムを使用しますか？';
    r.translationCache.set('plugin_wataridori_ui:' + source, 'Use this item?');
    const item = new Window_ItemInfo(),
        confirm = new Window_HorzCommandSelect();
    for (let n = 0; n < 3; n++) expect(item.drawTextEx(source)).toBe('Use this item?');
    expect(confirm.drawText(source)).toBe('Use this item?');
    expect(confirm.textWidth(source)).toBe(14);
    // The closure-local class has an own drawTextEx that bypasses the base implementation.
    confirm.drawTextEx = function (text) {
        return this.convertEscapeCharacters(text);
    };
    expect(confirm.drawTextEx(source)).toBe('Use this item?');
    expect(new Window_Other().drawText(source)).toBe(source);
    expect(
        r.trackCacheKeyUsage.mock.calls.every(([key]) => key === 'plugin_wataridori_ui:' + source)
    ).toBe(true);
    r.enabled = false;
    expect(item.drawTextEx(source)).toBe(source);
    expect(confirm.drawText(source)).toBe(source);
});
it('keeps encyclopedia discovery symbols and original command names while drawing their actor-name cache values', async () => {
    const { plugins, files } = fixture();
    class Base {
        drawText(text) {
            this.rendered = text;
        }
    }
    class Window_Zukan_Item extends Base {
        constructor() {
            super();
            this._list = [
                {
                    name: files['data/Text_Zukan.json'].people.retexisia.command,
                    symbol: 'retexisia',
                },
            ];
        }
        drawItem() {
            this.drawText(this._list[0].name);
        }
    }
    vi.stubGlobal('window', { $plugins: plugins, Window_Base: Base, Window_Zukan_Item });
    const t = new WataridoriCustomUiTranslator(),
        r = runtime(t);
    t.enablePluginTranslation();
    await t.scanPromise;
    r.translationCache.set('actor_name:レティシア', 'Leticia');
    const panel = new Window_Zukan_Item();
    panel.drawItem();
    panel.drawItem();
    expect(panel.rendered).toBe('Leticia');
    expect(panel._list).toEqual([{ name: 'レティシア', symbol: 'retexisia' }]);
    expect(files['data/Text_ZukanItem.json'].people.retexisia).toBe(true);
    expect(r.trackCacheKeyUsage.mock.calls.every(([key]) => key === 'actor_name:レティシア')).toBe(
        true
    );
});
it('discovers declared text tables only, leaving crypto files and ordinary message windows out of the custom scope', () => {
    const metadata = readUiSourceMetadata(
        'function Window_Diary(){} Window_Base.prototype.x=1; Window_Message.prototype.x=1; DataManager._databaseFiles.push({name:"$dataText_Diary",src:"Text_Diary.json"}); DataManager._databaseFiles.push({name:"$key",src:"MattsRSAkey.json"});'
    );
    expect(metadata).toEqual({ windows: ['Window_Diary'], tables: ['Text_Diary'] });
    const entries = new Map();
    collectWataridoriTable(
        'Text_Diary',
        [
            {
                title: 'English original',
                diary: 'An authored English entry.',
                image: 'image-file',
                id: 'technical-id',
            },
        ],
        entries
    );
    expect(entries.has('An authored English entry.')).toBe(true);
    expect(entries.has('image-file')).toBe(false);
    expect(entries.has('technical-id')).toBe(false);
});
it('supports standard KMS status captions and reads the optional tips table only when declared by the source', async () => {
    const plugin = {
        name: 'KMS_ExtendStatusScene',
        status: true,
        parameters: { 'Caption for status': '統計', 'Display states': '3-10' },
    };
    vi.stubGlobal('window', { $plugins: [plugin] });
    const files = {
        'js/plugins/KMS_ExtendStatusScene.js':
            'Window_Status.prototype.refresh=function(){this.drawText("冒険のヒント",0,0,100);};DataManager._databaseFiles.push({name:"$dataText_Tips",src:"Text_Tips.json"});',
        'data/Text_Tips.json': JSON.stringify({ 1: { text1: '夜は休もう', text2: '朝に出発' } }),
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => {
            if (!(path in files)) throw Error(path);
            return { ok: true, text: async () => files[path] };
        })
    );
    const t = new KmsExtendStatusSceneTranslator();
    await t.precomputeCounts();
    expect(t.entries.has('統計')).toBe(true);
    expect(t.entries.has('朝に出発')).toBe(true);
    expect(t.entries.has('3-10')).toBe(false);
    const standard = new KmsExtendStatusSceneTranslator();
    files['js/plugins/KMS_ExtendStatusScene.js'] =
        'Window_Status.prototype.refresh=function(){this.drawText("状態",0,0,100);};';
    fetch.mockClear();
    await standard.precomputeCounts();
    expect(fetch.mock.calls.map(([url]) => url)).toEqual(['js/plugins/KMS_ExtendStatusScene.js']);
});
it('requires an enabled matching plugin and does not treat the generic status plugin as the author suite', () => {
    vi.stubGlobal('window', {
        $plugins: [
            { name: 'Wataridori_Core', status: false },
            { name: 'KMS_ExtendStatusScene', status: true },
        ],
    });
    expect(new WataridoriCustomUiTranslator().detectPlugin()).toBe(false);
    expect(new KmsExtendStatusSceneTranslator().detectPlugin()).toBe(true);
});
it('resolves another scoped catalog before nested renderers can retranslate the resulting English label', () => {
    class Base {
        drawText(text) {
            return text;
        }
    }
    class Window_ItemInfo extends Base {}
    vi.stubGlobal('window', { Window_Base: Base });
    const a = new SourceTextCatalogTranslator(),
        b = new SourceTextCatalogTranslator(),
        ra = runtime(a),
        rb = runtime(b);
    a.entries.set('効果', { text: '効果' });
    b.entries.set('Effects', { text: 'Effects' });
    ra.translationCache.set(a.getCacheType() + ':効果', 'Effects');
    rb.translationCache = ra.translationCache;
    rb.translationCache.set(b.getCacheType() + ':Effects', 'Wrong second translation');
    hookCatalogWindowNames(a, ['Window_ItemInfo']);
    hookCatalogWindowNames(b, ['Window_ItemInfo']);
    expect(new Window_ItemInfo().drawText('効果')).toBe('Effects');
    expect(
        [...ra.trackCacheKeyUsage.mock.calls, ...rb.trackCacheKeyUsage.mock.calls].map(
            ([key]) => key
        )
    ).toEqual([a.getCacheType() + ':効果']);
});
