import { afterEach, expect, it, vi } from 'vitest';
import { FastTravelSystemTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FastTravelSystemTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('collects authored travel names and translates labels, measurements and confirmation at draw time', async () => {
    const source = `
        const DEFAULT_NODES = { north: { name: "北口" } };
        function confirm() {
            this.drawText(\`\${this._locationName}に移動しますか？\`);
            this.addCommand("はい", "yes");
            this.addCommand("いいえ", "no");
        }
    `;
    const plugin = { name: 'FastTravelSystem', status: true, parameters: {} };
    const authored = {
        ...plugin,
        parameters: {
            NodeList: JSON.stringify([
                JSON.stringify({ key: 'north', name: '北口' }),
                JSON.stringify({ key: 'east', name: '東口' }),
            ]),
        },
    };
    const draw = vi.fn((text) => text);
    const measure = vi.fn((text) => text.length);
    class Bitmap {}
    Bitmap.prototype.drawText = draw;
    Bitmap.prototype.measureTextWidth = measure;
    class Scene_FastTravel {
        createNodeLabels() {
            const bitmap = new Bitmap();
            return [bitmap.measureTextWidth('北口'), bitmap.drawText('北口')];
        }
    }
    class Window_Base {
        drawText(text) {
            return text;
        }
    }
    class Window_FastTravelConfirm extends Window_Base {}
    vi.stubGlobal('window', { Bitmap, Scene_FastTravel, Window_Base, $plugins: [plugin] });
    vi.stubGlobal('fetch', async (path) => ({
        ok: true,
        text: async () =>
            path === 'js/plugins.js' ? 'var $plugins = ' + JSON.stringify([authored]) : source,
    }));

    const translator = new FastTravelSystemTranslator();
    const template = '\\COT[0]に移動しますか？';
    const cache = new Map([
        ['map_name:北口', 'North Gate'],
        [translator.getCacheType() + ':' + template, 'Travel to \\COT[0]?'],
        [translator.getCacheType() + ':はい', 'Yes'],
    ]);
    translator.getRuntime = () => ({
        engine: {},
        isTranslationEnabled: () => true,
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    });

    expect(translator.enablePluginTranslation()).toBe(true);
    await translator.precomputeCounts();
    expect([...translator.entries.keys()]).toEqual(
        expect.arrayContaining(['北口', '東口', template, 'はい', 'いいえ'])
    );
    expect(
        translator
            .collectUntranslated({ runtime: translator.getRuntime() })
            .map(({ value }) => value)
    ).toEqual(expect.arrayContaining(['東口', 'いいえ']));
    expect(new Scene_FastTravel().createNodeLabels()).toEqual([10, 'North Gate']);
    expect(Bitmap.prototype.drawText).toBe(draw);
    expect(Bitmap.prototype.measureTextWidth).toBe(measure);
    const confirm = new Window_FastTravelConfirm();
    expect(confirm.drawText('北口に移動しますか？')).toBe('Travel to North Gate?');
    expect(confirm.drawText('はい')).toBe('Yes');
    expect(new Window_Base().drawText('はい')).toBe('はい');
});
