import { afterEach, expect, it, vi } from 'vitest';
import { NightmareUiTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/NightmareUiTranslator.js';
import { extractJavaScriptTextCatalog } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';

afterEach(() => vi.unstubAllGlobals());
it('scans authored parameters and external quests and preserves display source identity', async () => {
    vi.stubGlobal('window', globalThis);
    const plugins = [
        { name: 'SkillStreet', status: true, parameters: {} },
        {
            name: 'ObjectiveDisplay',
            status: true,
            parameters: { ObjectiveList: '["{\\"id\\":\\"1\\",\\"text\\":\\"宿に帰ろう\\"}"]' },
        },
        { name: 'QuestAcceptScreen', status: true, parameters: {} },
        { name: 'CheatMenu', status: false, parameters: {} },
    ];
    const original = JSON.stringify(plugins);
    vi.stubGlobal('$plugins', plugins);
    vi.stubGlobal('fetch', async (url) => ({
        ok: true,
        text: async () => {
            if (url === 'data/CommonEvents.json') return '[null]';
            if (url === 'data/MapInfos.json') return '[null]';
            if (url === 'js/plugins.js') return `var $plugins=${original};`;
            if (url === 'data/Quests.json')
                return JSON.stringify([
                    null,
                    {
                        name: '討伐依頼',
                        description: '魔物を倒そう\n（クリア回数：\\V[27]）',
                        location: '平原',
                        clearCondition: '魔物を3体討伐',
                        type: 'sub',
                    },
                ]);
            return "this.drawText('スキルポイント：', 0, 0); this.drawText('はい',0,0); this.drawText('お守り' + count,0,0);";
        },
    }));
    const t = new NightmareUiTranslator();
    expect(t.detectPlugin()).toBe(true);
    await t.precomputeCounts();
    expect(t.entries.has('宿に帰ろう')).toBe(true);
    expect(t.entries.has('討伐依頼')).toBe(true);
    expect(t.entries.has('魔物を3体討伐')).toBe(true);
    expect(t.entries.has('（クリア回数：\\COT[0]）')).toBe(true);
    const cache = new Map([
        ['はい', 'Yes'],
        ['お守り\\COT[0]', 'Amulet \\COT[0]'],
    ]);
    const runtime = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        engine: { addPluginTags: vi.fn() },
        translationCache: cache,
        getCacheKey: (text) => text,
        hasUsableCacheValue: (key) => cache.has(key),
        trackCacheKeyUsage: vi.fn(),
    };
    t.getRuntime = () => runtime;
    class Bitmap {
        drawText(text) {
            return text;
        }
    }
    class Base {
        drawText(text) {
            return new Bitmap().drawText(text);
        }
    }
    vi.stubGlobal('Bitmap', Bitmap);
    vi.stubGlobal('Window_Base', Base);
    t.hookDrawing(Base.prototype, 'drawText');
    t.hookDrawing(Bitmap.prototype, 'drawText');
    const view = new Base();
    for (let i = 0; i < 2; i++) {
        expect(view.drawText('はい')).toBe('Yes');
        expect(view.drawText('お守り2')).toBe('Amulet 2');
    }
    expect(
        runtime.trackCacheKeyUsage.mock.calls.some(
            ([key]) => key.includes('Yes') || key.includes('Amulet')
        )
    ).toBe(false);
    runtime.enabled = false;
    expect(view.drawText('はい')).toBe('はい');
    expect(JSON.stringify(plugins)).toBe(original);
    expect(t.shouldScanEventData()).toBe(false);
});
it('extracts suite labels, save templates and chapters without collecting image paths', () => {
    const entries = extractJavaScriptTextCatalog(
        "const CHAPTER_TITLES={2:'黒魘の章 第２幕 凶兆'}; this.drawText('現在地：'+location,0,0); ImageManager.loadPicture('chapter_2');"
    ).entries;
    expect(entries.some((e) => e.text === '黒魘の章 第２幕 凶兆')).toBe(true);
    expect(entries.some((e) => e.text === '現在地：\\COT[0]')).toBe(true);
    expect(entries.some((e) => e.text === 'chapter_2')).toBe(false);
});
it('models crystal formatting before translation, keeping skill references as dynamic values', () => {
    const t = new NightmareUiTranslator();
    t.extractCatalog = extractJavaScriptTextCatalog;
    const catalog = t.collectSourceCatalog(
        "const desc=['<C>取得しますか？','◇内容：<Y>回避率1%上昇</Y>','スキル：<N:380>'];",
        'SkillStreet'
    );
    expect(catalog.entries.some((e) => e.text === '取得しますか？')).toBe(true);
    expect(catalog.entries.some((e) => e.text === '◇内容：\\c[14]回避率1%上昇\\c[0]')).toBe(true);
    expect(catalog.entries.some((e) => e.text === 'スキル：\\COT[0]')).toBe(true);
});
it('scans all locked travel destinations as commands and only CenterConfirm display arguments from events', async () => {
    vi.stubGlobal('window', globalThis);
    const plugins = [
        { name: 'SkillStreet', status: true, parameters: {} },
        {
            name: 'WorldMapSelect',
            status: true,
            parameters: {
                Destinations: JSON.stringify([
                    JSON.stringify({ name: 'ウィトラの塔', switchId: '419' }),
                ]),
            },
        },
    ];
    vi.stubGlobal('$plugins', plugins);
    const script =
        'CenterConfirm(this, "現実に戻りますか？", "transfer:1,2,3"); compare("logic identifier");';
    vi.stubGlobal('fetch', async (url) => ({
        ok: true,
        text: async () => {
            if (url === 'js/plugins.js') return `var $plugins=${JSON.stringify(plugins)};`;
            if (url === 'data/CommonEvents.json') return '[null]';
            if (url === 'data/MapInfos.json') return '[null,{"id":1}]';
            if (url === 'data/Map001.json')
                return JSON.stringify({
                    events: [null, { pages: [{ list: [{ code: 355, parameters: [script] }] }] }],
                });
            return 'const ignored=0;';
        },
    }));
    const t = new NightmareUiTranslator();
    await t.precomputeCounts();
    expect(t.getPendingSourceEntries()).toContainEqual({ type: 'command', value: 'ウィトラの塔' });
    expect(t.entries.has('現実に戻りますか？')).toBe(true);
    expect(t.entries.has('transfer:1,2,3')).toBe(false);
    expect(t.entries.has('logic identifier')).toBe(false);
});
it('does not use particle-only templates as arbitrary dialogue translations', () => {
    const t = new NightmareUiTranslator();
    t.extractCatalog = extractJavaScriptTextCatalog;
    const catalog = t.collectSourceCatalog(
        'this.drawText(a+"で"+b,0,0); this.drawText("お守り"+count,0,0);',
        'EquipViewOnly'
    );
    expect(catalog.entries.some((e) => e.text === '\\COT[0]で\\COT[1]')).toBe(false);
    expect(catalog.entries.some((e) => e.text === 'お守り\\COT[0]')).toBe(true);
});
it('scans battle skip, boss SP messages and all external informant topics before observation', async () => {
    vi.stubGlobal('window', globalThis);
    const format = 'スキルポイントを \\c[14]%1\\c[0] 獲得！';
    const plugins = [
        {
            name: 'BattleSkip',
            status: true,
            parameters: {
                ConfirmMessage: 'この戦闘をスキップしますか？',
                SkipCommandName: '戦闘スキップ',
            },
        },
        { name: 'EnemySpReward', status: true, parameters: { MessageFormat: format } },
        { name: 'InfoDealer', status: true, parameters: { ConfirmText: '{price}Ｇだ、払うか？' } },
    ];
    vi.stubGlobal('$plugins', plugins);
    const topics = [
        {
            id: 'asd_enemy',
            name: 'アスドリフトの森の魔物について',
            price: 100,
            conditionSwitch: 447,
            messages: ['アスドリフトの\\rb[森,もり]の情報\n気をつけろ'],
            acceptName: '森の依頼',
        },
    ];
    const original = JSON.stringify(topics);
    vi.stubGlobal('fetch', async (url) => ({
        ok: true,
        text: async () =>
            url === 'js/plugins.js'
                ? `var $plugins=${JSON.stringify(plugins)};`
                : url === 'data/InfoDealer.json'
                  ? original
                  : 'const noop=0;',
    }));
    const t = new NightmareUiTranslator();
    await t.precomputeCounts();
    expect(t.entries.has('この戦闘をスキップしますか？')).toBe(true);
    expect(t.getTextCacheTypes('戦闘スキップ')).toEqual(['command']);
    const name = topics[0].name;
    for (const text of [name, '（無料）' + name, '（購入済み）' + name, '（100Ｇ）' + name])
        expect(t.getPendingSourceEntries()).toContainEqual({ type: 'choice', value: text });
    expect(t.getPendingSourceEntries()).toContainEqual({
        type: 'message',
        value: topics[0].messages[0],
    });
    const reward = '\\.' + format.replace('%1', '1');
    const template = '\\.' + format.replace('%1', '\\COT[0]');
    const cache = new Map([
        [template, '\\.Obtained \\c[14]\\COT[0]\\c[0] Skill Points!'],
        ['（購入済み）' + name, '(Purchased) About the monsters of Asdrift Forest'],
    ]);
    const runtime = {
        engine: { addPluginTags: vi.fn() },
        isTranslationEnabled: () => true,
        getCacheKey: (s) => s,
        getMessageCacheKey: (s) => 'msg:' + s,
        translationCache: cache,
        hasUsableCacheValue: (key) => cache.has(key),
        trackCacheKeyUsage: vi.fn(),
        setCacheValue: vi.fn((key, value) => cache.set(key, value)),
    };
    t.cacheMessageTranslation(reward, { faceName: () => '' }, runtime);
    expect(cache.get('msg:' + reward)).toBe('\\.Obtained \\c[14]1\\c[0] Skill Points!');
    for (let i = 0; i < 2; i++)
        expect(t.resolveText('（購入済み）' + name, runtime)).toBe(
            '(Purchased) About the monsters of Asdrift Forest'
        );
    expect(JSON.stringify(topics)).toBe(original);
    expect(runtime.trackCacheKeyUsage.mock.calls.some(([key]) => key.includes('(Purchased)'))).toBe(
        false
    );
});
