import { afterEach, expect, it, vi } from 'vitest';
import { GfKatyHistoryTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/GfKatyHistoryTranslator.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('uses the same original history key for the history window and the truncated save memo', async () => {
    const source = '浴室で悪寒を感じた。隙間風のせいだろうか…。';
    const target = 'A chill ran through me in the bathroom. Was it a draft?';
    const drawText = (text) => text;
    class History {
        contents = Object.create({ drawText });

        drawItem() {
            return [this.contents.drawText('●'), this.contents.drawText(' ' + source)];
        }
    }
    class Saves {
        drawText = drawText;

        drawMemo(info) {
            return this.drawText(info.debug || info.memo.slice(0, 18) + '...');
        }

        drawDifficulty() {
            return this.drawText('シッカリ');
        }
    }
    vi.stubGlobal('window', {
        $plugins: [{ name: '099_Integration', status: true }],
        Window_History: History,
        Window_SavefileList: Saves,
    });
    const data = {
        'data/CommonEvents.json': [
            {
                list: [
                    { code: 356, parameters: ['overHistory ' + source] },
                    { code: 356, parameters: ['removeHistory ' + source.slice(0, 5)] },
                ],
            },
        ],
        'data/Troops.json': [],
        'data/MapInfos.json': [],
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => ({
            ok: path in data,
            text: async () => JSON.stringify(data[path]),
        }))
    );

    const translator = new GfKatyHistoryTranslator();
    const key = translator.getCacheType() + ':' + source;
    const cache = new Map([
        [key, target],
        [translator.getCacheType() + ':シッカリ', 'Thorough'],
    ]);
    const runtime = {
        engine: {},
        isTranslationEnabled: vi.fn(() => true),
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (candidate) => cache.has(candidate),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    expect(translator.enablePluginTranslation()).toBe(true);
    await translator.precomputeCounts();
    expect(translator.entries.has(source)).toBe(true);
    expect(translator.entries.has(source.slice(0, 5))).toBe(false);

    const row = new History();
    const save = new Saves();
    const info = { memo: source };
    expect(row.drawItem()).toEqual(['●', ' ' + target]);
    expect(save.drawMemo(info)).toBe(target);
    expect(save.drawMemo(info)).toBe(target);
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([seen]) => seen)).toEqual([key, key, key]);
    expect(save.drawDifficulty()).toBe('Thorough');
    expect(save.drawMemo({ ...info, debug: 'debug' })).toBe('debug');
    expect(info.memo).toBe(source);
    expect(Object.hasOwn(row.contents, 'drawText')).toBe(false);
    expect(save.drawText).toBe(drawText);
    runtime.isTranslationEnabled.mockReturnValue(false);
    expect(save.drawMemo(info)).toBe(source.slice(0, 18) + '...');
});
