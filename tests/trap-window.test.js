import { afterEach, expect, it, vi } from 'vitest';
import { TrapWindowTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TrapWindowTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('draws translated TrapWindow headers from canonical parameters and leaves trap rows alone', () => {
    const source = '罠の種類';
    const headers = ['設置タイル', source, '所持数'];
    const draw = vi.fn();
    class WindowBase {
        initialize() {}
    }
    class Window_TrapWindow extends WindowBase {
        constructor() {
            super();
            this.initialize();
            this.refresh();
        }
        setHederName() {
            for (const header of headers) this.setTextOut(header, 'header');
        }
        refresh() {
            this.setHederName();
            this.setTextOut(source, 'row');
        }
        setTextOut(...args) {
            draw(...args);
        }
    }
    class SceneMap {
        createTrapWindow() {
            this._trapWindow = new Window_TrapWindow();
        }
    }
    const entry = {
        name: 'TrapWindow',
        status: true,
        parameters: { トラップ名ヘッダ: source },
    };
    vi.stubGlobal('window', {
        Window_Base: WindowBase,
        Scene_Map: SceneMap,
        $plugins: [entry],
    });
    const translator = new TrapWindowTranslator();
    const key = 'plugin_trap_window:' + source;
    const translationCache = new Map([[key, 'Trap type']]);
    const isTranslationEnabled = vi.fn(() => true);
    const trackCacheKeyUsage = vi.fn();
    vi.spyOn(translator, 'getRuntime').mockReturnValue({
        isTranslationEnabled,
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (text) => translationCache.has(text),
        translationCache,
        trackCacheKeyUsage,
    });
    expect(translator.detectPlugin()).toBe(true);
    expect(translator.buildScanEntries().map(({ text }) => text)).toEqual(headers);
    expect(translator.enablePluginTranslation()).toBe(true);

    const scene = new SceneMap();
    scene.createTrapWindow();
    scene._trapWindow.refresh();
    expect(draw.mock.calls.filter(([text]) => text === 'Trap type')).toEqual([
        ['Trap type', 'header'],
        ['Trap type', 'header'],
    ]);
    expect(draw).toHaveBeenLastCalledWith(source, 'row');
    expect(trackCacheKeyUsage.mock.calls.filter(([text]) => text === key)).toHaveLength(2);
    expect(trackCacheKeyUsage).not.toHaveBeenCalledWith(
        'plugin_trap_window:Trap type',
        expect.anything()
    );
    isTranslationEnabled.mockReturnValue(false);
    draw.mockClear();
    scene._trapWindow.refresh();
    expect(draw).toHaveBeenCalledWith(source, 'header');
    entry.status = false;
    expect(translator.detectPlugin()).toBe(false);
});
