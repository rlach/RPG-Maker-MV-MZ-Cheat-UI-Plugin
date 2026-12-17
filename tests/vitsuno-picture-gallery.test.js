import { afterEach, expect, it, vi } from 'vitest';
import { VitsunoPictureGalleryTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VitsunoPictureGalleryTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('scans gallery descriptions and translates help without changing saved gallery data', async () => {
    const saved = { text: '場面の説明', fileName: 'thumbnail' };
    const plugin = {
        name: 'Vitsuno_PictureGallery',
        status: true,
        parameters: { 'On Menu': '1', 'Command Name': '回想' },
    };
    const commands = [
        'PictureGallery_varID[2] SetText 40 場面の説明',
        'PictureGallery SetText 3 別の場面 extra',
        'PictureGallery_varID[3] SetText 3 19',
        'PictureGallery SetFile 3 画像名',
    ].map((text) => ({ code: 356, parameters: [text] }));
    const files = {
        'js/plugins.js': 'var $plugins = ' + JSON.stringify([plugin]),
        'data/CommonEvents.json': JSON.stringify([null, { list: commands }]),
        'data/MapInfos.json': '[]',
        'data/Troops.json': '[]',
    };
    vi.stubGlobal('fetch', async (path) => ({
        ok: path in files,
        text: async () => files[path],
    }));
    class Window_PictureGalleryList {
        updateHelp() {
            this._helpWindow.setText(saved.text);
        }
    }
    const TextManager = {};
    Object.defineProperty(TextManager, 'picGallery', {
        configurable: true,
        get: () => '回想',
    });
    vi.stubGlobal('window', { Window_PictureGalleryList, TextManager, $plugins: [plugin] });

    const translator = new VitsunoPictureGalleryTranslator();
    const type = translator.getCacheType();
    const cache = new Map([
        [type + ':場面の説明', 'Scene description'],
        [type + ':回想', 'Gallery'],
    ]);
    let enabled = true;
    const runtime = {
        engine: {},
        isTranslationEnabled: () => enabled,
        getCacheKey: (text, kind) => kind + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    translator.getRuntime = () => runtime;
    expect(translator.enablePluginTranslation()).toBe(true);
    await translator.precomputeCounts();
    expect([...translator.entries.keys()]).toEqual(['回想', '場面の説明', '別の場面']);
    expect(translator.collectUntranslated({ runtime }).map(({ value }) => value)).toEqual([
        '別の場面',
    ]);

    const gallery = new Window_PictureGalleryList();
    const setText = vi.fn();
    gallery._helpWindow = Object.create({ setText });
    gallery.updateHelp();
    expect(setText).toHaveBeenLastCalledWith('Scene description');
    expect(Object.hasOwn(gallery._helpWindow, 'setText')).toBe(false);
    expect(saved).toEqual({ text: '場面の説明', fileName: 'thumbnail' });
    expect(TextManager.picGallery).toBe('Gallery');
    expect(runtime.trackCacheKeyUsage).toHaveBeenCalledWith(
        type + ':場面の説明',
        expect.any(Object)
    );
    enabled = false;
    gallery.updateHelp();
    expect(setText).toHaveBeenLastCalledWith('場面の説明');
    expect(TextManager.picGallery).toBe('回想');
});
