import { afterEach, expect, it, vi } from 'vitest';
import { TsumioMenuSystemTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TsumioMenuSystemTranslator.js';
import { YepItemCoreTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/YepItemCoreTranslator.js';
import { YepBattleAniSpeedOptTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/YepBattleAniSpeedOptTranslator.js';
const classes = [TsumioMenuSystemTranslator, YepItemCoreTranslator, YepBattleAniSpeedOptTranslator];
afterEach(() => vi.unstubAllGlobals());
function fixture(extra = {}) {
    const plugins = [
        {
            name: 'TsumioMenuSystem',
            status: true,
            parameters: {
                現在地を表す文字列: '現在地',
                ヘルプ用テキスト: '["メニューの説明"]',
                オプション2の内容: '\\V[14]/27人',
                オプション1の内容: '\\V[7]',
                メイン背景の画像: '背景_日本',
            },
        },
        {
            name: 'YEP_ItemCore',
            status: true,
            parameters: {
                'Recovery Format': '%1 回復',
                'Add State': '+State',
                'Use Command': '%1 を使う',
                'Starting ID': '3000',
            },
        },
        {
            name: 'YEP_BattleAniSpeedOpt',
            status: true,
            parameters: {
                'Option Name': '戦闘アニメーション',
                'Speed 1': '高速3',
                'Speed 2': '高速2',
                'Speed 3': '高速1',
                'Speed 4': '標準',
                'Default Speed': '4',
            },
        },
    ];
    const files = {
        'js/plugins.js': 'var $plugins = ' + JSON.stringify(plugins) + ';',
        'js/plugins/TsumioMenuSystem.js':
            'var param=getParamString(["現在地を表す文字列"]);Debug.log("デバッグ日本語");function draw(){this.drawText("回");}',
        'js/plugins/YEP_ItemCore.js': 'Window_ItemStatus.prototype.drawItemInfo=function(){};',
        'js/plugins/YEP_BattleAniSpeedOpt.js':
            'Window_Options.prototype.battleAnimationSpeedText=function(value){return Yanfly.Param.BattleAniOptVocab[value];};',
        'data/CommonEvents.json': [
            null,
            {
                list: [
                    { code: 356, parameters: ['TMS setTips1 NEXT： 橋を渡ろう'] },
                    { code: 356, parameters: ['TMS setTips2 TIPS： \\I[830]話しかけよう'] },
                    { code: 356, parameters: ['Other setTips1 unrelated'] },
                    { code: 355, parameters: ['this.drawText("無関係な文章")'] },
                ],
            },
        ],
        'data/Troops.json': [],
        'data/MapInfos.json': [null, { id: 1 }],
        'data/Map001.json': {
            events: [
                null,
                {
                    pages: [
                        { list: [{ code: 356, parameters: ['TMS setChapterName 旅の始まり'] }] },
                    ],
                },
            ],
        },
        'data/Items.json': [null, { id: 1, name: '薬草', description: 'HP回復' }],
        'data/Weapons.json': [null, { id: 1, name: 'フェザーソード', description: '扱いやすい剣' }],
        'data/Armors.json': [null, { id: 1, name: 'レザーヘルム', description: '頭を守る' }],
    };
    vi.stubGlobal('window', { $plugins: plugins, ...extra });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => {
            if (!(path in files)) throw Error(path);
            return {
                ok: true,
                text: async () =>
                    typeof files[path] === 'string' ? files[path] : JSON.stringify(files[path]),
            };
        })
    );
    return { plugins, files };
}
function runtime(t) {
    const r = {
        engine: { addPluginTags: vi.fn() },
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        translationCache: new Map(),
        getCacheKey: (s, type) => type + ':' + s,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    window.__TranslationRuntime = r;
    t.getRuntime = () => r;
    return r;
}
class Base {
    drawText(text) {
        return text;
    }
    textWidth(text) {
        return text.length;
    }
    convertEscapeCharacters(text) {
        return text.replace(/\\V\[14\]/g, '1');
    }
    drawTextEx(text) {
        return this.drawText(this.convertEscapeCharacters(text));
    }
    drawItemName(item) {
        return this.drawText(item.name);
    }
}
it('scans only original owned TMS parameters and commands, preserving native trailing spaces and controls', async () => {
    const { files } = fixture();
    const snapshot = JSON.stringify(files);
    window.$gameSystem = { translated: 'NEXT: already translated' };
    const t = new TsumioMenuSystemTranslator();
    await t.precomputeCounts();
    expect(t.entries.has('NEXT： 橋を渡ろう ')).toBe(true);
    expect(t.entries.has('TIPS： \\I[830]話しかけよう ')).toBe(true);
    expect(t.entries.has('旅の始まり ')).toBe(true);
    expect(t.entries.has('メニューの説明')).toBe(true);
    expect(t.entries.has('\\COT[0]/27人')).toBe(true);
    for (const source of [
        '背景_日本',
        '現在地を表す文字列',
        'デバッグ日本語',
        '無関係な文章',
        'NEXT: already translated',
        '\\V[7]',
    ])
        expect(t.entries.has(source)).toBe(false);
    expect(JSON.stringify(files)).toBe(snapshot);
});
it('translates anonymous TMS renderers and expanded counters without changing saved tips or harvesting output', async () => {
    fixture({ Window_Base: Base });
    const t = new TsumioMenuSystemTranslator(),
        r = runtime(t);
    t.enablePluginTranslation();
    await t.scanPromise;
    const panel = new Base();
    panel.drawTipsText = function (text) {
        return this.drawTextEx(text);
    };
    panel.drawInfoText = function (text) {
        return this.drawTextEx(text);
    };
    const saved = { tips: 'NEXT： 橋を渡ろう ' };
    r.translationCache.set('plugin_tsumio_menu_system:' + saved.tips, 'NEXT: Cross the bridge ');
    r.translationCache.set('plugin_tsumio_menu_system:\\COT[0]/27人', '\\COT[0]/27 people');
    for (let i = 0; i < 3; i++)
        expect(panel.drawTipsText(saved.tips)).toBe('NEXT: Cross the bridge ');
    expect(panel.drawInfoText('1/27人')).toBe('1/27 people');
    r.translationCache.set('plugin_tsumio_menu_system:\\COT[0] 回', '\\COT[0] times');
    expect(panel.drawInfoText('7 回')).toBe('7 times');
    expect(saved.tips).toBe('NEXT： 橋を渡ろう ');
    expect(new Base().drawText(saved.tips)).toBe(saved.tips);
    expect(
        r.trackCacheKeyUsage.mock.calls.every(([key]) => !key.includes('Cross the bridge'))
    ).toBe(true);
    r.enabled = false;
    expect(panel.drawTipsText(saved.tips)).toBe(saved.tips);
});
it('uses standard weapon/armor caches for independent item copies at drawing without changing IDs or fields', async () => {
    class Window_ItemList extends Base {}
    class Window_Help extends Base {
        setItem(item) {
            this.text = item.description;
            return this.drawTextEx(this.text);
        }
    }
    fixture({ Window_Base: Base });
    const t = new YepItemCoreTranslator(),
        r = runtime(t);
    t.enablePluginTranslation();
    await t.scanPromise;
    const item = {
        id: 3001,
        baseItemId: 1,
        name: 'フェザーソード',
        description: '扱いやすい剣',
        params: [0, 0, 15],
    };
    const snapshot = JSON.stringify(item);
    r.translationCache.set('weapon_name:フェザーソード', 'Feather Sword');
    r.translationCache.set('weapon_description:扱いやすい剣', 'An easy to handle sword');
    r.translationCache.set('plugin_yep_item_core:\\COT[0] 回復', 'Restores \\COT[0]');
    const panel = new Window_ItemList(),
        help = new Window_Help();
    for (let i = 0; i < 3; i++) {
        expect(panel.drawItemName(item)).toBe('Feather Sword');
        expect(help.setItem(item)).toBe('An easy to handle sword');
    }
    expect(JSON.stringify(item)).toBe(snapshot);
    expect(t.collectUntranslated({ runtime: r }).some((entry) => entry.value === item.name)).toBe(
        false
    );
    expect(t.entries.get(item.name).cacheType).toBe('weapon_name');
    expect(r.trackCacheKeyUsage.mock.calls.every(([key]) => !key.includes('Feather Sword'))).toBe(
        true
    );
    r.enabled = false;
    expect(panel.drawItemName(item)).toBe(item.name);
    expect(help.setItem(item)).toBe(item.description);
});
it('translates formatted recovery labels and four animation values without altering option config', async () => {
    class Window_ItemStatus extends Base {}
    class Window_Options extends Base {
        constructor() {
            super();
            this.speed = 4;
        }
        statusText() {
            return ['', '高速3', '高速2', '高速1', '標準'][this.speed];
        }
        drawItem() {
            return this.drawText(this.statusText());
        }
    }
    fixture({ Window_Base: Base });
    const itemT = new YepItemCoreTranslator(),
        ir = runtime(itemT);
    itemT.enablePluginTranslation();
    await itemT.scanPromise;
    ir.translationCache.set('plugin_yep_item_core:\\COT[0] 回復', 'Restores \\COT[0]');
    expect(new Window_ItemStatus().drawText('Max HP 回復')).toBe('Restores Max HP');
    const t = new YepBattleAniSpeedOptTranslator(),
        r = runtime(t);
    t.enablePluginTranslation();
    await t.scanPromise;
    const panel = new Window_Options();
    for (const [i, s] of ['高速3', '高速2', '高速1', '標準'].entries()) {
        r.translationCache.set('plugin_yep_battle_ani_speed:' + s, 'Speed ' + (i + 1));
        panel.speed = i + 1;
        const callback = panel.drawItem.bind(panel);
        expect(callback()).toBe('Speed ' + (i + 1));
        expect(panel.speed).toBe(i + 1);
    }
    expect(t.entries.has('4')).toBe(false);
    r.enabled = false;
    expect(panel.drawItem()).toBe('標準');
});
it('requires the matching enabled plugins', () => {
    fixture();
    for (const C of classes) {
        const t = new C();
        expect(t.detectPlugin()).toBe(true);
        window.$plugins.find((p) => p.name === t.getPluginName()).status = false;
        expect(new C().detectPlugin()).toBe(false);
    }
});
