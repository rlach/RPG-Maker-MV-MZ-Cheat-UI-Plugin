import { afterEach, expect, it, vi } from 'vitest';
import { HitozumaClickerTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/HitozumaClickerTranslator.js';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});
it('scans original suite tables, reactions and damage expressions and translates only presentation', async () => {
    vi.stubGlobal('window', globalThis);
    const plugins = [
        { name: 'HitozumaDifficulty', status: true, parameters: {} },
        { name: 'AppShopScene', status: true, parameters: {} },
        { name: 'ClickerUpgrade', status: true, parameters: {} },
    ];
    vi.stubGlobal('$plugins', plugins);
    const reaction = '……人を、呼びますよ。……本当に、呼びますから';
    const lists = [
        {
            code: 355,
            parameters: [
                'window.$bossData={1000:{name:"西園寺麗子",idleText:' +
                    JSON.stringify(reaction) +
                    '}};',
            ],
        },
        {
            code: 122,
            parameters: [
                37,
                37,
                0,
                4,
                '$gameVariables.value(28)+"に "+$gameVariables.value(21)+" ダメージ"',
            ],
        },
        { code: 122, parameters: [28, 28, 0, 4, '"小林 凛"'] },
        { code: 122, parameters: [99, 99, 0, 4, '"private logic identifier"'] },
    ];
    const original = JSON.stringify(lists);
    vi.stubGlobal('fetch', async (url) => ({
        ok: true,
        text: async () => {
            if (url === 'js/plugins.js') return `var $plugins=${JSON.stringify(plugins)};`;
            if (url === 'data/CommonEvents.json') return JSON.stringify([null, { list: lists }]);
            if (url === 'data/Troops.json' || url === 'data/MapInfos.json') return '[null]';
            return 'const NAMES=["やさしい","ふつう","むずかしい"]; const DESC=["標準のバランス。"]; this.drawText("強化ストア",0,0); this.drawText("あと "+remaining,0,0); ImageManager.loadPicture("osw/nameplate_1000");';
        },
    }));
    const t = new HitozumaClickerTranslator();
    await t.precomputeCounts();
    for (const text of [
        'ふつう',
        '標準のバランス。',
        '強化ストア',
        reaction,
        '\\COT[0]に \\COT[1] ダメージ',
    ])
        expect(t.entries.has(text)).toBe(true);
    expect(t.entries.has('private logic identifier')).toBe(false);
    expect(t.entries.has('osw/nameplate_1000')).toBe(false);
    const cache = new Map([
        ['強化ストア', 'Upgrade Store'],
        ['ふつう', 'Normal'],
        [reaction, 'I will call someone.'],
        ['小林 凛', 'Rin Kobayashi'],
        ['\\COT[0]に \\COT[1] ダメージ', '\\COT[0] takes \\COT[1] damage'],
        ['あと \\COT[0]', '\\COT[0] remaining'],
    ]);
    const runtime = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        engine: { addPluginTags: vi.fn() },
        getCacheKey: (s) => s,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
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
        drawTextEx(text) {
            return this.drawText(text);
        }
        textWidth(text) {
            return text.length;
        }
    }
    class Message {
        add(text) {
            this.text = text;
        }
        faceName() {
            return '';
        }
    }
    class MessageWindow extends Base {
        startMessage() {
            return '';
        }
    }
    class Picture {
        constructor(text) {
            this.text = text;
        }
        getDText() {
            return this.text;
        }
    }
    vi.stubGlobal('Window_Base', Base);
    vi.stubGlobal('Bitmap', Bitmap);
    vi.stubGlobal('Game_Message', Message);
    vi.stubGlobal('Window_Message', MessageWindow);
    vi.stubGlobal('Game_Picture', Picture);
    expect(t.enablePluginTranslation()).toBe(true);
    const view = new Base(),
        picture = new Picture('小林 凛に 68 ダメージ\n小林 凛に 68 ダメージ');
    for (let i = 0; i < 2; i++) {
        expect(view.drawText('強化ストア')).toBe('Upgrade Store');
        expect(view.drawText('あと 370')).toBe('370 remaining');
        expect(picture.getDText()).toBe(
            'Rin Kobayashi takes 68 damage\nRin Kobayashi takes 68 damage'
        );
    }
    expect(new Picture(reaction.slice(0, 10) + '\n' + reaction.slice(10)).getDText()).toBe(
        'I will call someone.'
    );
    expect(picture.text).toContain('小林 凛');
    expect(JSON.stringify(lists)).toBe(original);
    expect(
        runtime.trackCacheKeyUsage.mock.calls.some(
            ([key]) => key.includes('takes') || key.includes('Upgrade Store')
        )
    ).toBe(false);
    runtime.enabled = false;
    expect(view.drawText('強化ストア')).toBe('強化ストア');
    expect(picture.getDText()).toBe(picture.text);
    plugins.forEach((p) => (p.status = false));
    expect(new HitozumaClickerTranslator().detectPlugin()).toBe(false);
});
it('preserves untranslated wrapping and ESC controls without modifying picture data', () => {
    vi.stubGlobal('window', globalThis);
    const t = new HitozumaClickerTranslator();
    const source = '呼びますから';
    t.entries.set(source, { text: source });
    t.entries.set('\\C[2]危険\\C[0]', { text: '\\C[2]危険\\C[0]' });
    t.compileSourceEntries();
    const cache = new Map([['\\C[2]危険\\C[0]', '\\C[2]Danger\\C[0]']]);
    t.getRuntime = () => ({
        isTranslationEnabled: () => true,
        engine: { addPluginTags: vi.fn() },
        getCacheKey: (s) => s,
        hasUsableCacheValue: (k) => cache.has(k),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    });
    expect(t.resolvePictureText('呼びま\nすから')).toBe('呼びま\nすから');
    expect(t.resolvePictureText('\x1bC[2]危険\x1bC[0]')).toBe('\x1bC[2]Danger\x1bC[0]');
});
