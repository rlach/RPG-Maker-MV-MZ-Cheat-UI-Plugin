import { afterEach, expect, it, vi } from 'vitest';
import { FtkrCustomSimpleActorStatusTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FtkrCustomSimpleActorStatusTranslator.js';
import { FtkrCssDetailedStatusTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FtkrCssDetailedStatusTranslator.js';
import { DsJobChangeTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DsJobChangeTranslator.js';
import { TorigoyaBalloonInBattleMvTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TorigoyaBalloonInBattleMvTranslator.js';
import { BattleEffectPopupTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/BattleEffectPopupTranslator.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
function sources(plugins, data = {}, scripts = {}) {
    const files = { 'js/plugins.js': `var $plugins = ${JSON.stringify(plugins)};` };
    for (const file of [
        'Actors',
        'Classes',
        'Enemies',
        'States',
        'Skills',
        'Items',
        'CommonEvents',
        'Troops',
        'MapInfos',
    ])
        files[`data/${file}.json`] = JSON.stringify(data[file] || []);
    for (const [file, value] of Object.entries(data))
        files[`data/${file}.json`] = JSON.stringify(value);
    for (const plugin of plugins)
        files[`js/plugins/${plugin.name}.js`] = scripts[plugin.name] || '';
    vi.stubGlobal('window', globalThis);
    // Runtime sources are deliberately already translated.
    vi.stubGlobal(
        '$plugins',
        plugins.map((plugin) => ({
            ...plugin,
            parameters: { 'Custom 0 Display Name': 'Translated runtime label' },
        }))
    );
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({ ok: url in files, text: async () => files[url] }))
    );
}
function prepare(translator) {
    const runtime = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        translationCache: new Map(),
        getCacheKey: (text, type) => `${type}:${text}`,
        hasUsableCacheValue(key) {
            return !!this.translationCache.get(key);
        },
        trackCacheKeyUsage: vi.fn(),
        engine: {},
    };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    vi.spyOn(translator, 'registerPluginCustomTags').mockImplementation(() => {});
    return runtime;
}
const plugin = (name, parameters = {}) => ({ name, status: true, parameters });

it('collects original FTKR parameters, note gauges and every event-assigned rank under one owner', async () => {
    sources(
        [
            plugin('FTKR_CustomSimpleActorStatus', { 'Custom 0 Display Name': '魅力' }),
            plugin('FTKR_CSS_DetailedStatus', {
                statusList: JSON.stringify([{ text: 'text(%1)', value: '詳細' }]),
            }),
        ],
        {
            Actors: [null, { nickname: '開発度　Ｅ', profile: '淫乱度　Ｅ' }],
            Classes: [null, { note: '<CSS_CUSTOM:0>\nNAME:経験\n</CSS_CUSTOM>' }],
            CommonEvents: [null, { list: [{ code: 325, parameters: [1, '淫乱度　Ｆ'] }] }],
            Troops: [null, { pages: [{ list: [{ code: 324, parameters: [1, '開発度　Ｄ'] }] }] }],
            MapInfos: [null, { id: 1 }],
            Map001: {
                events: [
                    null,
                    { pages: [{ list: [{ code: 325, parameters: [1, '淫乱度　Ｃ'] }] }] },
                ],
            },
        },
        {
            FTKR_CustomSimpleActorStatus:
                "Window_Base.ITEM_TYPES = ['', '一般']; Window_Base.ITEM_SCOPE = ['全体'];",
        }
    );
    const simple = new FtkrCustomSimpleActorStatusTranslator();
    const detailed = new FtkrCssDetailedStatusTranslator();
    const runtime = prepare(simple);
    prepare(detailed);
    await simple.precomputeCounts();
    await detailed.precomputeCounts();
    const texts = simple.collectUntranslated({ runtime }).map((item) => item.value);
    expect(texts).toEqual(
        expect.arrayContaining([
            '魅力',
            '経験',
            '一般',
            '全体',
            '開発度　Ｅ',
            '淫乱度　Ｅ',
            '淫乱度　Ｆ',
            '開発度　Ｄ',
            '淫乱度　Ｃ',
        ])
    );
    expect(texts).not.toContain('Translated runtime label');
    expect(detailed.collectUntranslated({ runtime }).map((item) => item.value)).toEqual(['詳細']);
    runtime.translationCache.set(
        'plugin_ftkr_custom_simple_actor_status:開発度　Ｅ',
        'Development E'
    );
    expect(simple.translateCssText('開発度　Ｅ', runtime)).toBe('Development E');
    expect(detailed.resolveCombinedRuntimeTranslation('開発度　Ｅ', runtime)).toBe('Development E');
    expect(detailed.resolveCombinedRuntimeTranslation('Development E', runtime)).toBe(
        'Development E'
    );
    expect(detailed.resolveCombinedRuntimeTranslation('Normal shoes', runtime)).toBe(
        'Normal shoes'
    );
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        'plugin_ftkr_custom_simple_actor_status:開発度　Ｅ',
        'plugin_ftkr_custom_simple_actor_status:開発度　Ｅ',
    ]);
    expect(
        simple.collectUntranslated({ runtime }).some((item) => item.value === '開発度　Ｅ')
    ).toBe(false);
    runtime.enabled = false;
    expect(simple.translateCssText('開発度　Ｅ', runtime)).toBe('開発度　Ｅ');
});

it('scans dsJobChange jobInfo and display captions without battler filenames or requirements', async () => {
    sources(
        [plugin('dsJobChange', { 'Command Name': '転職', 'Optimize Equip Text': '最強装備' })],
        {
            Classes: [
                null,
                {
                    note: '<battlerName:イチカ_村人><changeableActor:1><jobInfo:本来の姿。\n複数装備できる。>',
                },
            ],
        }
    );
    const translator = new DsJobChangeTranslator();
    const runtime = prepare(translator);
    await translator.precomputeCounts();
    expect(translator.collectUntranslated({ runtime }).map((item) => item.value)).toEqual([
        '転職',
        '最強装備',
        '本来の姿。\n複数装備できる。',
    ]);
    runtime.translationCache.set(
        'plugin_ds_job_change:本来の姿。\n複数装備できる。',
        'Original form.\nCan equip multiple knights.'
    );
    expect(translator.resolveText('本来の姿。\n複数装備できる。', runtime)).toBe(
        'Original form.\nCan equip multiple knights.'
    );
});

it('translates all MV balloon variants and substitutions before the registered sprite display route', async () => {
    sources([plugin('Torigoya_BalloonInBattle')], {
        Actors: [
            null,
            {
                note: '<Speech/Turn:行っくよーっ！, そこだ！><Speech/Skill[2]:くらえ\\1！><Speech/Custom[-]:はい\\,はい>',
            },
        ],
        Enemies: [null, { note: '<Speech/Damage:痛い！>' }],
    });
    class Balloon {
        setSpeech(text) {
            this.message = text;
            this.width = text?.length || 0;
        }
    }
    vi.stubGlobal('Torigoya', { BalloonInBattle: { Window_Balloon: Balloon } });
    const translator = new TorigoyaBalloonInBattleMvTranslator();
    const runtime = prepare(translator);
    await translator.precomputeCounts();
    expect(
        translator.collectUntranslated({ runtime }).map((item) => [item.type, item.value])
    ).toEqual([
        ['message', '行っくよーっ！'],
        ['message', 'そこだ！'],
        ['message', 'くらえ\\COT[0]！'],
        ['message', 'はい,はい'],
        ['message', '痛い！'],
    ]);
    runtime.translationCache.set('message:行っくよーっ！', 'Here I go!');
    runtime.translationCache.set('message:くらえ\\COT[0]！', 'Take this: \\COT[0]!');
    expect(translator.enablePluginTranslation()).toBe(true);
    const raw = { speech: '行っくよーっ！' };
    const balloon = new Balloon();
    const registeredUpdate = () => balloon.setSpeech(raw.speech);
    registeredUpdate();
    registeredUpdate();
    expect(balloon.message).toBe('Here I go!');
    expect(raw.speech).toBe('行っくよーっ！');
    balloon.setSpeech('くらえFire！');
    expect(balloon.message).toBe('Take this: Fire!');
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key]) => !key.includes('Here I go'))).toBe(
        true
    );
    runtime.enabled = false;
    registeredUpdate();
    expect(balloon.message).toBe(raw.speech);
});

it.each([false, true])(
    'handles BattleEffectPopup text while preserving picture filenames (picture=%s)',
    async (picture) => {
        sources([plugin('BattleEffectPopup', { 弱点: '弱点！', 画像使用: String(picture) })], {
            States: [null, { note: '<BEPメッセージ:毒！>' }],
            CommonEvents: [
                null,
                { list: [{ code: 356, parameters: ['BEP_USER_POPUP 追加！ 255,0,0,255'] }] },
            ],
        });
        class Battler {
            getMessagePopupText() {
                return this._message;
            }
        }
        vi.stubGlobal('Game_Battler', Battler);
        const translator = new BattleEffectPopupTranslator();
        const runtime = prepare(translator);
        await translator.precomputeCounts();
        expect(translator.collectUntranslated({ runtime }).map((item) => item.value)).toEqual(
            picture ? [] : ['弱点！', '毒！', '追加！']
        );
        runtime.translationCache.set('plugin_battle_effect_popup:弱点！', 'Weakness!');
        expect(translator.enablePluginTranslation()).toBe(true);
        const battler = new Battler();
        battler._message = '弱点！';
        expect(battler.getMessagePopupText()).toBe(picture ? '弱点！' : 'Weakness!');
        expect(battler._message).toBe('弱点！');
        runtime.enabled = false;
        expect(battler.getMessagePopupText()).toBe('弱点！');
    }
);

it('supports MZ structured popups, commands, state lists and buff parameter names without mutating PluginCommonBase accessors', async () => {
    const popup = (text, fileName = '') => JSON.stringify({ text, fileName, color: 'red' });
    sources(
        [
            plugin('BattleEffectPopup', {
                Weakness: popup('弱点！'),
                Buff: popup('%1強化'),
                Debuff: popup('%1弱体'),
                StateGuard: popup('状態無効'),
                StateList: JSON.stringify([popup('毒状態')]),
                Critical: popup('画像の文字', 'criticalImage'),
                ParamName: '["攻撃力"]',
            }),
        ],
        {
            CommonEvents: [
                null,
                {
                    list: [
                        {
                            code: 357,
                            parameters: [
                                'BattleEffectPopup',
                                'USER_POPUP',
                                '',
                                { value: popup('使用者') },
                            ],
                        },
                        {
                            code: 357,
                            parameters: [
                                'BattleEffectPopup',
                                'TARGET_POPUP',
                                '',
                                { value: popup('対象者') },
                            ],
                        },
                        {
                            code: 357,
                            parameters: [
                                'BattleEffectPopup',
                                'TARGET_POPUP',
                                '',
                                { value: popup('画像', 'targetImage') },
                            ],
                        },
                    ],
                },
            ],
        }
    );
    class Battler {
        getMessagePopup() {
            return this._messagePopup;
        }
    }
    vi.stubGlobal('Game_Battler', Battler);
    const translator = new BattleEffectPopupTranslator();
    const runtime = prepare(translator);
    await translator.precomputeCounts();
    const values = translator.collectUntranslated({ runtime }).map((item) => item.value);
    expect(values).toEqual(
        expect.arrayContaining([
            '弱点！',
            '\\COT[0]強化',
            '\\COT[0]弱体',
            '状態無効',
            '毒状態',
            '攻撃力',
            '使用者',
            '対象者',
        ])
    );
    for (const asset of ['criticalImage', 'targetImage', '画像の文字', '画像', 'red'])
        expect(values).not.toContain(asset);
    runtime.translationCache.set('plugin_battle_effect_popup:\\COT[0]強化', '\\COT[0] Up');
    runtime.translationCache.set('plugin_battle_effect_popup:攻撃力', 'Attack');
    expect(translator.enablePluginTranslation()).toBe(true);
    const original = {};
    for (const [key, value] of Object.entries({
        text: '%1強化',
        param: '攻撃力',
        color: 'red',
        flash: { alpha: 50 },
        se: { name: 'hit' },
        fileName: '',
    }))
        Object.defineProperty(original, key, { get: () => value });
    const battler = new Battler();
    battler._messagePopup = original;
    for (let redraw = 0; redraw < 2; redraw++) {
        const view = battler.getMessagePopup();
        expect(view.text).toBe('%1 Up');
        expect(view.param).toBe('Attack');
        expect(view.color).toBe('red');
        expect(view.flash).toBe(original.flash);
        expect(view.se).toBe(original.se);
    }
    expect(original.text).toBe('%1強化');
    expect(original.param).toBe('攻撃力');
    expect(battler._messagePopup).toBe(original);
    expect(
        runtime.trackCacheKeyUsage.mock.calls.some(
            ([key]) => key.includes('Attack') || key.includes(' Up')
        )
    ).toBe(false);
    runtime.enabled = false;
    expect(battler.getMessagePopup()).toBe(original);
    runtime.enabled = true;
    battler._messagePopup = { text: '弱点！', fileName: 'criticalImage' };
    expect(battler.getMessagePopup()).toBe(battler._messagePopup);
});
