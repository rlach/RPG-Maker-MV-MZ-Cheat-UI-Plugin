import { afterEach, expect, it, vi } from 'vitest';
import { SoloPortraitMenuTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SoloPortraitMenuTranslator.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
async function setup(parameters = { locationLabel: '現在地', playtimeLabel: '時間' }) {
    const plugin = { name: 'SoloPortraitMenu', status: true, parameters };
    class Info {
        drawText(text) {
            return text;
        }
    }
    class Status extends Info {}
    class Equip extends Info {}
    vi.stubGlobal('window', {
        $plugins: [{ ...plugin, parameters: { locationLabel: 'Location', playtimeLabel: 'Time' } }],
        Window_SoloInfo: Info,
        Window_SoloStatus: Status,
        Window_SoloEquip: Equip,
    });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({
            ok: true,
            text: async () => {
                if (url === 'js/plugins.js')
                    return 'var $plugins=' + JSON.stringify([plugin]) + ';';
                if (url === 'js/plugins/SoloPortraitMenu.js')
                    return 'function draw(){this.drawText("NEXT " + nextText,0,0);ImageManager.loadPicture("YuriMenu");}';
                throw Error('Unexpected source: ' + url);
            },
        }))
    );
    const translator = new SoloPortraitMenuTranslator();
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
    return { translator, runtime, Info, Status, Equip };
}

it('collects original configured labels before display and excludes portraits and translated output', async () => {
    const { translator, runtime } = await setup();
    const values = translator.collectUntranslated({ runtime }).map((item) => item.value);
    expect(values).toContain('現在地');
    expect(values).toContain('時間');
    expect(values).not.toContain('Location');
    expect(values).not.toContain('Time');
    expect(values).not.toContain('YuriMenu');
    expect(translator.detectPlugin()).toBe(true);
    window.$plugins[0].status = false;
    expect(new SoloPortraitMenuTranslator().detectPlugin()).toBe(false);
});

it('uses plugin defaults when labels are omitted', async () => {
    const { translator } = await setup({});
    expect(translator.entries.has('現在地')).toBe(true);
    expect(translator.entries.has('時間')).toBe(true);
});

it('translates labels on repeated redraws without harvesting values or changing source parameters', async () => {
    const { translator, runtime, Info, Status } = await setup();
    runtime.translationCache.set('plugin_solo_portrait_menu:現在地', 'Location');
    runtime.translationCache.set('plugin_solo_portrait_menu:時間', 'Time');
    runtime.translationCache.set('plugin_solo_portrait_menu:NEXT \\COT[0]', 'Next level: \\COT[0]');
    expect(translator.enablePluginTranslation()).toBe(true);
    expect(new Status().drawText('NEXT 125')).toBe('Next level: 125');
    runtime.trackCacheKeyUsage.mockClear();
    const info = new Info();
    for (let redraw = 0; redraw < 2; redraw++) {
        expect(info.drawText('現在地')).toBe('Location');
        expect(info.drawText('時間')).toBe('Time');
        expect(info.drawText('00:03:06')).toBe('00:03:06');
        expect(info.drawText('Lumina Village')).toBe('Lumina Village');
        expect(info.drawText('Location')).toBe('Location');
    }
    expect(
        runtime.trackCacheKeyUsage.mock.calls.every(([key]) =>
            ['plugin_solo_portrait_menu:現在地', 'plugin_solo_portrait_menu:時間'].includes(key)
        )
    ).toBe(true);
    expect(translator.entries.has('Location')).toBe(false);
    runtime.enabled = false;
    expect(info.drawText('現在地')).toBe('現在地');
    expect(info.drawText('時間')).toBe('時間');
    expect(info.drawText('00:03:06')).toBe('00:03:06');
});
