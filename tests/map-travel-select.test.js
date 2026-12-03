import { afterEach, expect, it, vi } from 'vitest';
import { MapTravelSelectTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/MapTravelSelectTranslator.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
async function setup(parameters = {}) {
    const spot = {
        name: 'はじまりの森',
        transferMapId: '11',
        switchId: '12',
        icon: 'WMmori',
        lines: '["WMmori_line2"]',
    };
    const plugin = {
        name: 'MapTravelSelect',
        status: true,
        parameters: { spots: JSON.stringify([JSON.stringify(spot)]), ...parameters },
    };
    class DrawWindow {
        drawText(text) {
            return text;
        }
        drawTextEx(text) {
            return this.drawText(text);
        }
    }
    class Scene {
        createAllWindows() {
            this._nameWindow = new DrawWindow();
            this._askWindow = new DrawWindow();
            this._yesNoWindow = new DrawWindow();
        }
    }
    vi.stubGlobal('window', {
        $plugins: [{ ...plugin, parameters: { spots: '[{"name":"Forest"}]' } }],
        Scene_MapTravel: Scene,
    });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({
            ok: true,
            text: async () => {
                if (url === 'js/plugins.js')
                    return 'var $plugins=' + JSON.stringify([plugin]) + ';';
                if (url === 'js/plugins/MapTravelSelect.js') return '// source';
                throw Error('Unexpected source: ' + url);
            },
        }))
    );
    const translator = new MapTravelSelectTranslator();
    await translator.precomputeCounts();
    const runtime = {
        enabled: true,
        engine: {},
        isTranslationEnabled() {
            return this.enabled;
        },
        getCacheKey: (text, type) => `${type}:${text}`,
        translationCache: new Map(),
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    translator.getRuntime = () => runtime;
    translator.tagEngine = runtime.engine;
    return { translator, runtime, spot, Scene };
}

it('collects original spots, confirmation template and choice labels, excluding resources and runtime translations', async () => {
    const { translator, runtime } = await setup();
    const values = translator.collectUntranslated({ runtime }).map((item) => item.value);
    expect(values).toEqual(
        expect.arrayContaining(['はじまりの森', '\\COT[0]へ行きますか？', 'はい', 'いいえ'])
    );
    for (const excluded of ['WMmori', 'WMmori_line2', 'Forest', '11', '12'])
        expect(values).not.toContain(excluded);
    expect(translator.detectPlugin()).toBe(true);
    window.$plugins[0].status = false;
    expect(new MapTravelSelectTranslator().detectPlugin()).toBe(false);
});

it('renders names, confirmation and choices while preserving destination data and symbols', async () => {
    const { translator, runtime, spot, Scene } = await setup();
    const original = structuredClone(spot);
    runtime.translationCache.set('map_name:はじまりの森', 'Starting Forest');
    runtime.translationCache.set(
        'plugin_map_travel_select:\\COT[0]へ行きますか？',
        'Travel to \\COT[0]?'
    );
    runtime.translationCache.set('plugin_map_travel_select:はい', 'Yes');
    runtime.translationCache.set('plugin_map_travel_select:いいえ', 'No');
    expect(translator.enablePluginTranslation()).toBe(true);
    const scene = new Scene();
    scene.createAllWindows();
    for (let redraw = 0; redraw < 2; redraw++) {
        expect(scene._nameWindow.drawText(spot.name)).toBe('Starting Forest');
        expect(scene._askWindow.drawTextEx(spot.name + 'へ行きますか？')).toBe(
            'Travel to Starting Forest?'
        );
        expect(scene._yesNoWindow.drawText('はい')).toBe('Yes');
        expect(scene._yesNoWindow.drawText('いいえ')).toBe('No');
        expect(scene._nameWindow.drawText('Starting Forest')).toBe('Starting Forest');
    }
    expect(spot).toEqual(original);
    expect(
        runtime.trackCacheKeyUsage.mock.calls.some(([key]) => key.includes('Starting Forest'))
    ).toBe(false);
    expect(translator.entries.has('Starting Forest')).toBe(false);
    expect(translator.collectUntranslated({ runtime })).toEqual([]);
    runtime.enabled = false;
    expect(scene._nameWindow.drawText(spot.name)).toBe(spot.name);
    expect(scene._askWindow.drawTextEx(spot.name + 'へ行きますか？')).toBe(
        spot.name + 'へ行きますか？'
    );
    expect(scene._yesNoWindow.drawText('はい')).toBe('はい');
});

it('collects configured text and attaches to an already-open map scene', async () => {
    const { translator, runtime, Scene } = await setup({
        confirmText: '%1へ移動する？',
        yesText: '移動',
        noText: '戻る',
    });
    expect(translator.entries.has('\\COT[0]へ移動する？')).toBe(true);
    expect(translator.entries.has('移動')).toBe(true);
    expect(translator.entries.has('戻る')).toBe(true);
    const scene = new Scene();
    scene.createAllWindows();
    window.SceneManager = { _scene: scene };
    runtime.translationCache.set('plugin_map_travel_select:はじまりの森', 'Forest');
    translator.enablePluginTranslation();
    expect(scene._nameWindow.drawText('はじまりの森')).toBe('Forest');
});
