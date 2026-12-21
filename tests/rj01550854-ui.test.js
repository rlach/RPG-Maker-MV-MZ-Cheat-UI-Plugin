import { afterEach, expect, it, vi } from 'vitest';
import { QuestSystemTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/QuestSystemTranslator.js';
import { TatsuBlackJackTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TatsuBlackJackTranslator.js';
import { TatsuPokerGamesTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TatsuPokerGamesTranslator.js';
import { TatsuHighAndLowTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TatsuHighAndLowTranslator.js';
import { TatsuEightLineSlotTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TatsuEightLineSlotTranslator.js';
import { LlActorChoicesTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/LlActorChoicesTranslator.js';
import { collectEventCommandEntries } from '../cheat-engine/www/cheat/js/EventCommandTraversal.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
function setup(translator, parameters = {}, source = '') {
    const name = translator.getPluginName();
    const plugin = { name, status: true, parameters };
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('$plugins', [
        { ...plugin, parameters: { Text: '{"DifficultyText":"Translated runtime text"}' } },
    ]);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({
            ok: true,
            text: async () =>
                url === 'js/plugins.js' ? `var $plugins = ${JSON.stringify([plugin])};` : source,
        }))
    );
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
    class Bitmap {
        drawText(text) {
            return text;
        }
    }
    class Base {
        textWidth(text) {
            return text.length;
        }
        drawText(text) {
            return new Bitmap().drawText(text);
        }
        drawTextEx(text) {
            return this.drawText(this.createTextState(text).text);
        }
        createTextState(text) {
            return { text };
        }
    }
    vi.stubGlobal('Window_Base', Base);
    vi.stubGlobal('Bitmap', Bitmap);
    vi.stubGlobal(
        'Game_Message',
        class {
            add() {}
        }
    );
    vi.stubGlobal(
        'Window_Message',
        class {
            startMessage() {}
        }
    );
    return { runtime, Base, plugin };
}

it('keeps QuestSystem scans original and prevents nested English/glyph/command harvesting', async () => {
    vi.stubGlobal('$dataMapInfos', []);
    vi.stubGlobal('$dataCommonEvents', [null, { list: [
        { code: 357, parameters: ['QuestSystem', 'ChangeDetail', '', { Detail: '更新後' }] },
    ] }]);
    const translator = new QuestSystemTranslator();
    const { runtime, Base, plugin } = setup(translator, {
        Text: JSON.stringify({
            DifficultyText: '【難易度】：',
            AllCommandText: '全て',
            NothingQuestText: 'クエストなし',
        }),
        QuestDatas: JSON.stringify([
            JSON.stringify({
                Title: '救出',
                Requester: '受付',
                DetailNote: JSON.stringify('一行目\n二行目'),
                HiddenDetailNote: JSON.stringify('隠れた詳細'),
                Rewards: JSON.stringify([JSON.stringify({ Text: '報酬' })]),
            }),
        ]),
    });
    await translator.precomputeCounts();
    const pending = translator.collectUntranslated({ runtime });
    expect(pending.map((item) => item.value)).toEqual(
        expect.arrayContaining([
            '【難易度】：',
            '救出',
            '更新後',
            '受付',
            '一行目\n二行目',
            '隠れた詳細',
            '報酬',
        ])
    );
    expect(pending.some((item) => item.value === 'Translated runtime text')).toBe(false);
    expect(pending.filter((item) => item.value === '全て').map((item) => item.type)).toEqual([
        'command',
    ]);
    runtime.translationCache.set('plugin_quest_system:【難易度】：', '[Difficulty]:');
    runtime.translationCache.set('plugin_quest_system:受付', 'Receptionist');
    runtime.translationCache.set('plugin_quest_system:一行目\n二行目', 'First\nSecond');
    expect(translator.enablePluginTranslation()).toBe(true);
    class PrivateQuestDetail extends Base {}
    const win = new PrivateQuestDetail();
    for (let i = 0; i < 2; i++) {
        expect(win.drawTextEx('【難易度】：')).toBe('[Difficulty]:');
        expect(win.drawText('受付')).toBe('Receptionist');
        expect(win.createTextState('一行目\n二行目').text).toBe('First\nSecond');
        win.drawText('Receptionist');
        win.drawText('');
        win.drawText('  ');
    }
    expect(
        runtime.trackCacheKeyUsage.mock.calls
            .map(([key]) => key)
            .every((key) => key.startsWith('plugin_quest_system:'))
    ).toBe(true);
    expect(
        runtime.trackCacheKeyUsage.mock.calls
            .map(([key]) => key)
            .some((key) => /Receptionist|Difficulty|First/.test(key))
    ).toBe(false);
    expect(JSON.parse(plugin.parameters.Text).DifficultyText).toBe('【難易度】：');
    runtime.enabled = false;
    expect(win.drawTextEx('【難易度】：')).toBe('【難易度】：');
    expect(translator.collectUntranslated({ runtime }).some((item) => item.value === '受付')).toBe(
        false
    );
});

it.each([
    TatsuBlackJackTranslator,
    TatsuPokerGamesTranslator,
    TatsuHighAndLowTranslator,
    TatsuEightLineSlotTranslator,
])(
    'scans casino captions and formatted winnings, preserving game parameters (%s)',
    async (Class) => {
        const translator = new Class();
        const { runtime, Base, plugin } = setup(
            translator,
            {
                notCoinMessage: 'コインが足りません',
                winMessage1: 'コイン%d枚獲得です!!',
                yesLanguage: 'はい',
                backgroundImage: '日本語画像',
                coinVariable: '12',
                roleStruct: JSON.stringify([
                    JSON.stringify({ roleName: 'フルハウス', payout: '50' }),
                ]),
            },
            'const label = "ロイヤルストレートフラッシュ"; win.drawText("BET枚数を選んでください");'
        );
        await translator.precomputeCounts();
        const pending = translator.collectUntranslated({ runtime });
        expect(pending.map((item) => item.value)).toEqual(
            expect.arrayContaining([
                'コインが足りません',
                'コイン\\COT[0]枚獲得です!!',
                'フルハウス',
                'はい',
                'ロイヤルストレートフラッシュ',
            ])
        );
        expect(pending.some((item) => ['日本語画像', '12', '50'].includes(item.value))).toBe(false);
        runtime.translationCache.set(
            `${translator.getCacheType()}:コインが足りません`,
            'Not enough coins'
        );
        runtime.translationCache.set(
            `${translator.getCacheType()}:コイン\\COT[0]枚獲得です!!`,
            'Won \\COT[0] coins!'
        );
        expect(translator.enablePluginTranslation()).toBe(true);
        const win = new Base();
        expect(win.textWidth('コインが足りません')).toBe('Not enough coins'.length);
        expect(win.drawText('コインが足りません')).toBe('Not enough coins');
        expect(win.drawText('コイン300枚獲得です!!')).toBe('Won 300 coins!');
        expect(plugin.parameters.coinVariable).toBe('12');
        expect(
            runtime.trackCacheKeyUsage.mock.calls.some(([key]) => /Not enough|Won/.test(key))
        ).toBe(false);
        runtime.enabled = false;
        expect(win.drawText('コインが足りません')).toBe('コインが足りません');
    }
);

it('collects LL actor-choice dialogue/speaker in standard namespaces and observes the registered callback', () => {
    const translator = new LlActorChoicesTranslator();
    const { runtime } = setup(translator);
    const args = {
        messageText: '\\F[5]は～い！だれと別れるの？',
        messageFaceName: 'リコ',
        messageSpeakerName: 'リコ',
        variableNumber: '2',
        selectActorLists: '',
    };
    const command = { code: 357, parameters: ['LL_ActorChoices', 'showActorChoices', '', args] };
    const entries = collectEventCommandEntries([command], {
        traversalExtensions: [translator.getEventCommandTraversalExtension()],
    });
    expect(entries.map((item) => [item.type, item.value])).toEqual([
        ['message_portrait', args.messageText],
        ['speaker', 'リコ'],
    ]);
    runtime.getPreferredMessageCacheEntry = vi.fn(() => ({ value: 'Who will you part with?' }));
    const callback = vi.fn();
    const commands = { 'LL_ActorChoices:showActorChoices': callback };
    vi.stubGlobal('PluginManager', { _commands: commands });
    expect(translator.enablePluginTranslation()).toBe(true);
    const interpreter = {};
    commands['LL_ActorChoices:showActorChoices'].call(interpreter, args);
    expect(callback).toHaveBeenCalledWith(args);
    expect(callback.mock.contexts[0]).toBe(interpreter);
    expect(args.messageText).toBe('\\F[5]は～い！だれと別れるの？');
    expect(runtime.getPreferredMessageCacheEntry).toHaveBeenCalledWith(args.messageText, {
        hasPortrait: true,
    });
    expect(runtime.trackCacheKeyUsage).toHaveBeenCalledWith('actor_name:リコ', expect.any(Object));
    runtime.getPreferredMessageCacheEntry.mockClear();
    runtime.trackCacheKeyUsage.mockClear();
    callback.mockReturnValueOnce(false);
    commands['LL_ActorChoices:showActorChoices'](args);
    expect(runtime.getPreferredMessageCacheEntry).not.toHaveBeenCalled();
    expect(runtime.trackCacheKeyUsage).not.toHaveBeenCalled();
    runtime.enabled = false;
    runtime.getPreferredMessageCacheEntry.mockClear();
    commands['LL_ActorChoices:showActorChoices'](args);
    expect(runtime.getPreferredMessageCacheEntry).not.toHaveBeenCalled();
});
