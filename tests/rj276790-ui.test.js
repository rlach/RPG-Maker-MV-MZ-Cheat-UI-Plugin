import { afterEach, expect, it, vi } from 'vitest';
import { YepQuestJournalTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/YepQuestJournalTranslator.js';
import { YepPartySystemTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/YepPartySystemTranslator.js';
import { AltMenuScreenCustomTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AltMenuScreenCustomTranslator.js';
import { AddPartyLoserTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AddPartyLoserTranslator.js';
import {
    applyTranslationsToCommands,
    collectUntranslatedCommands,
} from '../cheat-engine/www/cheat/js/CommandTranslationManager.js';
afterEach(() => vi.unstubAllGlobals());
function fixture(extra = {}) {
    const plugins = [
        {
            name: 'YEP_QuestJournal',
            status: true,
            parameters: {
                'Quest List Window': JSON.stringify({
                    'Type Order': JSON.stringify(['\\c[6]メイン']),
                    'Type Text Format': '%1%2 (%3)',
                    'List Open Symbol': '-',
                    'List Closed Symbol': '+',
                }),
                'Quest 1': JSON.stringify({
                    Title: '猫魔族の退治',
                    Type: 'メイン',
                    'Objectives List': JSON.stringify(['パブの主人に報告する']),
                }),
            },
        },
        {
            name: 'YEP_PartySystem',
            status: true,
            parameters: {
                'Empty Text': '- 空き -',
                'Remove Command': '離脱',
                'Actor Parameters': '能力値',
                'Actor Equipment': '装備',
                'Max Battle Members': '4',
            },
        },
        { name: 'AltMenuScreen_custom', status: true, parameters: {} },
        {
            name: 'AddPartyloser',
            status: true,
            parameters: {
                text1: 'は仲間になりたそうだ。',
                text2: 'は仲間になった！',
                textallow: '仲間にする',
                textforbid: 'またの機会に',
                animation: '390',
            },
        },
    ];
    const files = {
        'js/plugins.js': 'var $plugins=' + JSON.stringify(plugins) + ';',
        'js/plugins/AltMenuScreen_custom.js':
            'Window_MenuStatus.prototype.drawExperience=function(){this.drawText("次Lvまで",0,0,200);};',
        'js/plugins/YEP_PartySystem.js': 'Window_PartySelect.prototype.drawEmpty=function(){};',
        'js/plugins/AddPartyloser.js':
            'Game_Enemy.prototype.displayloser=function(name){$gameMessage.add("\\\\.なんと"+name+"が起き上がりこちらをみている。\\n仲間にしますか？");};',
    };
    vi.stubGlobal('window', { $plugins: plugins, ...extra });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => {
            if (!(path in files)) throw Error(path);
            return { ok: true, text: async () => files[path] };
        })
    );
    return plugins;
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
        getMessageCacheKey: (s) => 'message:' + s,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
        setCacheValue(key, value, options) {
            this.translationCache.set(key, value);
            this.lastOptions = options;
        },
    };
    window.__TranslationRuntime = r;
    t.getRuntime = () => r;
    if (t.displayCatalog) t.displayCatalog.getRuntime = () => r;
    return r;
}
class Base {
    drawText(s) {
        return s;
    }
    drawTextEx(s) {
        return this.drawText(this.convertEscapeCharacters(s));
    }
    convertEscapeCharacters(s) {
        return s;
    }
    textWidth(s) {
        return s.length;
    }
}
it('finds formatted quest tabs in MT before observation and avoids expanded-count seen keys', async () => {
    class Window_QuestList extends Base {
        makeCommandList() {
            this._list = [{ name: '-\\c[6]メイン (1)', symbol: 'type', ext: 'メイン' }];
        }
        addQuestCommand() {}
    }
    fixture({ Window_Base: Base, Window_QuestList });
    const t = new YepQuestJournalTranslator(),
        r = runtime(t);
    await t.precomputeCounts();
    const heading = '-\\c[6]メイン (\\COT[0])';
    expect(t._scanEntries.some((e) => e.text === heading)).toBe(true);
    expect(t.collectUntranslated({ runtime: r }).some((e) => e.value === heading)).toBe(true);
    t.enablePluginTranslation();
    r.translationCache.set('command:' + heading, '-\\c[6]Main (\\COT[0])');
    const p = new Window_QuestList();
    for (let i = 0; i < 3; i++) {
        p.makeCommandList();
        expect(p._list[0].name).toBe('-\\c[6]Main (1)');
        expect(p._list[0].ext).toBe('メイン');
    }
    expect(r.trackCacheKeyUsage.mock.calls.every(([key]) => key === 'command:' + heading)).toBe(
        true
    );
    expect(t.collectUntranslated({ runtime: r }).some((e) => e.value === heading)).toBe(false);
});
it('translates map quest titles and objective text at the custom conversion boundary', async () => {
    class Window_QuestList extends Base {
        addQuestCommand() {}
        makeCommandList() {}
    }
    class Window_MapActiveQuest extends Base {
        drawQuestTextEx(text) {
            return this.convertEscapeCharacters(text);
        }
    }
    fixture({ Window_Base: Base, Window_QuestList });
    const t = new YepQuestJournalTranslator(),
        r = runtime(t);
    await t.precomputeCounts();
    t.enablePluginTranslation();
    r.translationCache.set('command:猫魔族の退治', 'Defeat the Cat Tribe');
    r.translationCache.set(
        'plugin_yep_quest_journal:パブの主人に報告する',
        'Report to the pub owner'
    );
    const p = new Window_MapActiveQuest();
    expect(p.drawTextEx('猫魔族の退治')).toBe('Defeat the Cat Tribe');
    expect(p.drawQuestTextEx('□ パブの主人に報告する')).toBe('□ Report to the pub owner');
});

it('keeps changing quest counters and translated type headings out of generic command harvesting', () => {
    class QuestCommandWindow extends Base {
        addCommand(name, symbol, enabled, ext) {
            this._list.push({ name, symbol, enabled, ext });
        }
        addQuestCommand() {}
    }
    const format = '\\i[192]進行中 (%1)';
    class Window_QuestCategories extends QuestCommandWindow {
        settings() {
            return format;
        }
        makeCommandList() {
            this._list = [];
            this.addCommand(
                this.settings('Available Text').replace('%1', this.count),
                'category',
                true,
                'available'
            );
        }
    }
    class Window_QuestList extends QuestCommandWindow {
        makeCommandList() {
            this._list = [];
            this.addCommand(`- \\C[6]Villager Request (${this.count})`, 'type', true, '村人依頼');
        }
    }
    fixture({ Window_Base: Base, Window_QuestCategories, Window_QuestList });
    const translator = new YepQuestJournalTranslator();
    const r = runtime(translator);
    r.getCanonicalSystemCommandName = (text) => text;
    r.translationCache.set('command:' + format, '\\i[192]In Progress (%1)');
    expect(translator.enablePluginTranslation()).toBe(true);

    const categories = new Window_QuestCategories();
    const quests = new Window_QuestList();
    for (const count of [1, 2, '1,002']) {
        for (const window of [categories, quests]) {
            window.count = count;
            window.makeCommandList();
            applyTranslationsToCommands(window._list, r);
            expect(collectUntranslatedCommands(window._list, r)).toEqual([]);
        }
        expect(categories._list[0].name).toBe(`\\i[192]In Progress (${count})`);
        expect(quests._list[0].name).toBe(`- \\C[6]Villager Request (${count})`);
        expect(quests._list[0].ext).toBe('村人依頼');
    }
    expect(r.trackCacheKeyUsage.mock.calls).toEqual(Array(3).fill(['command:' + format]));
});
it('translates party bitmap-only empty slots and headings while preserving native terms', async () => {
    class Window_PartySelect extends Base {
        constructor() {
            super();
            this.contents = { drawText: (s) => s };
        }
        drawEmpty() {
            return this.contents.drawText('- 空き -');
        }
    }
    class Window_PartyDetail extends Base {
        constructor() {
            super();
            this.contents = { drawText: (s) => s };
        }
        clear() {
            return this.contents.drawText('- 空き -');
        }
    }
    fixture({ Window_Base: Base, Window_PartySelect, Window_PartyDetail });
    const t = new YepPartySystemTranslator(),
        r = runtime(t);
    t.enablePluginTranslation();
    await t.scanPromise;
    for (const [s, v] of [
        ['- 空き -', '- Empty -'],
        ['能力値', 'Parameters'],
        ['装備', 'Equipment'],
        ['離脱', 'Leave'],
    ])
        r.translationCache.set(t.getCacheType() + ':' + s, v);
    const p = new Window_PartySelect(),
        native = p.contents.drawText;
    for (let i = 0; i < 2; i++) expect(p.drawEmpty()).toBe('- Empty -');
    expect(p.contents.drawText).toBe(native);
    expect(new Window_PartyDetail().drawText('能力値')).toBe('Parameters');
    expect(new Window_PartyDetail().clear()).toBe('- Empty -');
    r.enabled = false;
    expect(p.drawEmpty()).toBe('- 空き -');
});
it('uses standard message and choice caches for recruitment and preserves native message source', async () => {
    class Message {
        constructor() {
            this._texts = [];
        }
        add(s) {
            this._texts.push(s);
        }
        faceName() {
            return '';
        }
    }
    class Window_Message extends Base {}
    class Window_ChoiceList extends Base {}
    fixture({ Window_Base: Base, Game_Message: Message });
    const t = new AddPartyLoserTranslator(),
        r = runtime(t);
    t.enablePluginTranslation();
    await t.scanPromise;
    const template = [...t.entries.keys()].find((s) => s.includes('起き上がり'));
    expect(t.entries.get(template).cacheType).toBe('message');
    expect(t.entries.get('仲間にする').cacheType).toBe('choice');
    r.translationCache.set('message:' + template, '\\.Amazingly, \\COT[0] got up!\nRecruit them?');
    r.translationCache.set('choice:仲間にする', 'Recruit');
    r.translationCache.set('message:\\COT[0]は仲間になった！', '\\COT[0] joined!');
    const source = '\\.なんとKoboldが起き上がりこちらをみている。\n仲間にしますか？';
    const msg = new Message();
    msg.add(source);
    expect(msg._texts).toEqual([source]);
    expect(r.translationCache.get('message:' + source)).toBe(
        '\\.Amazingly, Kobold got up!\nRecruit them?'
    );
    expect(r.lastOptions).toEqual({ persist: false, notify: false });
    expect(new Window_ChoiceList().drawTextEx('仲間にする')).toBe('Recruit');
    expect(new Window_Message().drawTextEx('Koboldは仲間になった！')).toBe('Kobold joined!');
    expect(r.trackCacheKeyUsage.mock.calls.every(([key]) => !key.includes('Kobold'))).toBe(true);
});
it('collects and draws the source-owned experience caption', async () => {
    class Window_MenuStatus extends Base {}
    fixture({ Window_Base: Base });
    const t = new AltMenuScreenCustomTranslator(),
        r = runtime(t);
    t.enablePluginTranslation();
    await t.scanPromise;
    expect(t.entries.has('次Lvまで')).toBe(true);
    r.translationCache.set(t.getCacheType() + ':次Lvまで', 'Next Level');
    expect(new Window_MenuStatus().drawText('次Lvまで')).toBe('Next Level');
    r.enabled = false;
    expect(new Window_MenuStatus().drawText('次Lvまで')).toBe('次Lvまで');
});
