import { afterEach, expect, it, vi } from 'vitest';
import { YushaNakamaTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/YushaNakamaTranslator.js';
import { extractJavaScriptTextCatalog } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';

afterEach(() => vi.unstubAllGlobals());

it('keeps message keys canonical and resolves composed map, record and minimap labels', () => {
    vi.stubGlobal('window', {});
    const translator = new YushaNakamaTranslator();
    translator.extractCatalog = extractJavaScriptTextCatalog;
    const entries = translator.collectSourceCatalog(
        'sysMsg("今は町へ戻れません。"); msgList(["続けますか？"]); $gameMessage.setChoices(["はい"]);'
    ).entries;
    expect(entries).toEqual(
        expect.arrayContaining([
            { text: '\\C[6]今は町へ戻れません。', parts: null, cacheType: 'message' },
            { text: '続けますか？', parts: null, cacheType: 'message' },
            { text: 'はい', parts: null, cacheType: 'choice' },
        ])
    );
    for (const [text, cacheType] of [
        ['迷宮1層', 'map_name'],
        ['洞窟', 'map_name'],
        ['宝箱'],
        ['序章'],
    ])
        translator.entries.set(text, { text, cacheType });
    const cache = new Map([
        ['map_name:迷宮1層（洞窟）', 'Labyrinth 1st Floor (洞窟)'],
        ['map_name:洞窟', 'Cave'],
        ['plugin_yusha_nakama:宝箱', 'Chests'],
        ['plugin_yusha_nakama:序章', 'Prologue'],
        ['plugin_yusha_nakama:今は町へ戻れません。', 'You cannot return to town right now.'],
    ]);
    vi.spyOn(translator, 'prepareDynamicValueTag').mockImplementation(() => {});
    const runtime = {
        isTranslationEnabled: () => true,
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    expect(translator.resolveText('迷宮1層（洞窟）', runtime)).toBe('Labyrinth 1st Floor (Cave)');
    expect(translator.resolveText('宝箱 1/5　★', runtime)).toBe('Chests 1/5　★');
    expect(translator.resolveText('序章　洞窟', runtime)).toBe('Prologue　Cave');
    expect(translator.resolveMessageText('\\C[6]今は町へ戻れません。', runtime)).toBe(
        '\\C[6]You cannot return to town right now.'
    );
    cache.set('message:二行目', 'Second line');
    expect(translator.resolveMessageText('未翻訳\n二行目', runtime)).toBe('未翻訳\nSecond line');
    const source = '次の♥「心」：次の章から';
    translator.entries.set(source, { text: source });
    cache.set('plugin_yusha_nakama:' + source, 'Next ♥ level: from the next chapter');
    expect(translator.resolveText('次の「心」：次の章から', runtime)).toBe(
        'Next level: from the next chapter'
    );
    const script = 'msgCmds(["リサ：「こんにちは」"]);';
    expect(translator.collectSourceCatalog(script, 'YN_H').entries).toContainEqual(
        expect.objectContaining({ text: '「こんにちは」', cacheType: 'message' })
    );
});

it('scans enabled suite files and draws only canonical source text across repeated redraws', async () => {
    const source = '物語を楽しむ';
    const translated = 'Enjoy the story';
    const bitmapDraw = vi.fn();
    class Bitmap {
        drawText(text) {
            bitmapDraw(text);
        }
    }
    class WindowBase {
        bitmap = new Bitmap();

        drawText(text) {
            this.bitmap.drawText(text);
        }

        drawTextEx(text) {
            this.bitmap.drawText(text);
        }
    }
    class WindowOptions extends WindowBase {
        commandSymbol(index) {
            return index ? 'alwaysDash' : 'ynDifficulty';
        }

        drawItem() {
            this.drawText(source);
        }
    }
    const plugins = [
        { name: 'YN_Story', status: true },
        { name: 'YN_Battle', status: false },
    ];
    vi.stubGlobal('window', {
        Bitmap,
        Window_Base: WindowBase,
        Window_Options: WindowOptions,
        $plugins: plugins,
        $dataCommonEvents: [],
        $dataMapInfos: [],
    });
    const fetch = vi.fn(async (path) => ({
        ok: true,
        text: async () => {
            if (['data/MapInfos.json', 'data/CommonEvents.json'].includes(path)) return '[]';
            if (path === 'js/plugins/YN_Story.js')
                return 'window.drawText(' + JSON.stringify(source) + ');';
            if (path === 'data/YN_HTouch.json')
                return JSON.stringify({
                    lines: {
                        character: {
                            action: [
                                '〔座る〕リサ［困り］：平気。／地の文：扉が閉じた。／音：bell',
                            ],
                        },
                    },
                    scenes: { scene: { character: ['《心》〔座る〕リサ：また会えた。'] } },
                });
            return '{}';
        },
    }));
    vi.stubGlobal('fetch', fetch);

    const translator = new YushaNakamaTranslator();
    expect(translator.detectPlugin()).toBe(true);
    await translator.precomputeCounts();
    expect(fetch).not.toHaveBeenCalledWith('js/plugins/YN_Battle.js');
    expect(translator.entries.has('平気。')).toBe(true);

    const enabled = vi.fn(() => true);
    const cacheKey = translator.getCacheType() + ':' + source;
    const cache = new Map([[cacheKey, translated]]);
    const trackCacheKeyUsage = vi.fn();
    const runtime = {
        engine: {},
        isTranslationEnabled: enabled,
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage,
    };
    vi.spyOn(translator, 'registerPluginCustomTags').mockImplementation(() => {});
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    expect(translator.enablePluginTranslation()).toBe(true);

    const suiteDraw = new Function(
        'target',
        'source',
        'target.drawTextEx(source);\n//# sourceURL=file:///game/js/plugins/YN_Story.js'
    );
    suiteDraw(new WindowBase(), source);
    suiteDraw(new WindowBase(), source);
    function flushTextState() {
        suiteDraw(new WindowBase(), source);
    }
    flushTextState();
    const options = new WindowOptions();
    options.drawItem(0);
    options.drawItem(1);
    expect(bitmapDraw.mock.calls).toEqual([
        [translated],
        [translated],
        [source],
        [translated],
        [source],
    ]);
    expect(trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        cacheKey,
        cacheKey,
        cacheKey,
    ]);
    expect(
        translator.collectUntranslated({ runtime }).map(({ type, value }) => [type, value])
    ).toEqual([
        ['message', '平気。'],
        ['message', '扉が閉じた。'],
        ['message', 'また会えた。'],
    ]);

    enabled.mockReturnValue(false);
    suiteDraw(new WindowBase(), source);
    expect(bitmapDraw).toHaveBeenLastCalledWith(source);
    expect(trackCacheKeyUsage).toHaveBeenCalledTimes(3);
    plugins[0].status = false;
    expect(translator.detectPlugin()).toBe(false);
});
