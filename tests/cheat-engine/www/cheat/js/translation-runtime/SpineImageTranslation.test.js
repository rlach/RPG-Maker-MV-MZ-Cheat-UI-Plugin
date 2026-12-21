import { expect, it, vi } from 'vitest';
import { installSpineImageTranslation } from '../../../../../../cheat-engine/www/cheat/js/translation-runtime/SpineImageTranslation.js';
import { ensureImageTranslationRuntime } from '../../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js';
vi.mock('../../../../../../cheat-engine/www/cheat/js/RootWindowState.js', () => ({ getRootWindow: vi.fn(), subscribeRootWindowEvent: vi.fn() }));
vi.mock('../../../../../../cheat-engine/www/cheat/js/ImageExporterRuntime.js', () => ({ onImageExporterRuntimeUpdated: vi.fn() }));
import { onTranslateCacheRuntimeChanged } from '../../../../../../cheat-engine/www/cheat/js/TranslateCacheRuntime.js';

vi.mock('../../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js', () => ({
    ensureImageTranslationRuntime: vi.fn(),
    IMAGE_TRANSLATION_EVENT: "image-translation",
}));
vi.mock('../../../../../../cheat-engine/www/cheat/js/TranslateCacheRuntime.js', () => ({
    onTranslateCacheRuntimeChanged: vi.fn(),
}));

it('updates shared atlas textures loaded before and after the hook and restores original pixels', () => {
    const source = { naturalWidth: 4096, naturalHeight: 4096 };
    const imageUrl = 'img/spines/UI/tut.png';
    const texture = { source, imageUrl, update: vi.fn() };
    const atlasCache = { [imageUrl]: texture, alias: texture };
    const setupMiddleware = vi.fn();
    const context = { drawImage: vi.fn() };
    const root = {
        PIXI: {
            loaders: { Loader: { addPixiMiddleware: setupMiddleware } },
            utils: { BaseTextureCache: atlasCache },
        },
        document: { createElement: () => ({ getContext: () => context }) },
    };
    const runtime = { enableImageReplacement: true, targetLang: 'en' };
    const replacement = { record: { width: 4096, height: 4096, boxes: [] }, mode: 'outline', store: { settings: {} } };
    const worker = { store: () => replacement.store, modifiedImagePath: () => null, findReplacement: vi.fn(() => replacement), paintReplacement: vi.fn() };
    vi.mocked(ensureImageTranslationRuntime).mockReturnValue(worker);

    installSpineImageTranslation(runtime, root);
    expect(worker.findReplacement).toHaveBeenCalledWith(runtime, 'img/', 'spines/UI/tut');
    expect(context.drawImage).toHaveBeenCalledWith(source, 0, 0);
    expect(worker.paintReplacement).toHaveBeenCalledOnce();
    expect(texture.source).not.toBe(source);
    expect(texture.source).toMatchObject({ width: 4096, height: 4096 });

    const next = vi.fn();
    const middleware = setupMiddleware.mock.calls[0][0]();
    const later = { source, imageUrl, update: vi.fn() };
    atlasCache.later = later;
    middleware({ texture: { baseTexture: later }, url: imageUrl }, next);
    expect(worker.paintReplacement).toHaveBeenCalledTimes(2);
    expect(next).toHaveBeenCalledOnce();

    runtime.enableImageReplacement = false;
    onTranslateCacheRuntimeChanged.mock.calls[0][0]({ reason: 'settings-image-cache-toggle' });
    expect(texture.source).toBe(source);
    expect(later.source).toBe(source);
    expect(texture.update).toHaveBeenCalledTimes(2);
});

it('paints and restores PIXI 5 WebP resources from Nore sheets', () => {
    const source={naturalWidth:80,naturalHeight:90};
    const url='img/ero/ero13_02_3.webp';
    const texture={resource:{source,url,createBitmap:true},update:vi.fn()};
    const registerPlugin=vi.fn();
    const root={PIXI:{Loader:{registerPlugin},utils:{BaseTextureCache:{[url]:texture}}},document:{createElement:()=>({getContext:()=>({drawImage:vi.fn()})})}};
    const worker={store:()=>({settings:{}}),modifiedImagePath:()=>null,findReplacement:vi.fn(()=>({record:{width:80,height:90,boxes:[]},store:{settings:{}}})),paintReplacement:vi.fn()};
    vi.mocked(ensureImageTranslationRuntime).mockReturnValue(worker);
    const runtime={enableImageReplacement:true};
    installSpineImageTranslation(runtime,root);
    expect(worker.findReplacement).toHaveBeenCalledWith(runtime,'img/','ero/ero13_02_3');
    expect(texture.resource.source).not.toBe(source);
    expect(texture.resource.createBitmap).toBe(false);
    runtime.enableImageReplacement=false;
    const next=vi.fn();
    registerPlugin.mock.calls[0][0].use({url,texture:{baseTexture:texture}},next);
    expect(next).toHaveBeenCalledOnce();
    expect(texture.resource.source).toBe(source);
    expect(texture.resource.createBitmap).toBe(true);
});


it('uses a physical atlas mod before applying any optional overlay', async () => {
    const source = { naturalWidth: 32, naturalHeight: 32 };
    const url = 'img/spines/menu.png';
    const texture = { source, imageUrl: url, update: vi.fn() };
    const drawImage = vi.fn();
    const setupMiddleware = vi.fn();
    const store = { settings: {} };
    let replacement = null;
    let mod = 'modified.png';
    const worker = {
        store: () => store,
        modifiedImagePath: () => mod,
        preview: vi.fn(() => 'data:image/png;base64,modified'),
        findReplacement: () => replacement,
        paintReplacement: vi.fn(),
    };
    vi.mocked(ensureImageTranslationRuntime).mockReturnValue(worker);
    const root = {
        PIXI: { loaders: { Loader: { addPixiMiddleware: setupMiddleware } }, utils: { BaseTextureCache: { [url]: texture } } },
        document: { createElement: () => ({ getContext: () => ({ drawImage }) }) },
        Image: class {
            naturalWidth = 32;
            naturalHeight = 32;
            set src(value) { this.url = value; this.onload(); }
        },
    };
    const runtime = { enableImageReplacement: true };
    installSpineImageTranslation(runtime, root);
    expect(drawImage.mock.lastCall[0].url).toBe('data:image/png;base64,modified');
    expect(worker.paintReplacement).not.toHaveBeenCalled();
    replacement = { record: { width: 32, height: 32, boxes: [] }, store, mode: 'outline' };
    const next = vi.fn();
    setupMiddleware.mock.calls[0][0]()({ texture: { baseTexture: texture }, url }, next);
    expect(worker.paintReplacement).toHaveBeenCalledOnce();
    expect(drawImage.mock.lastCall[0].url).toBe('data:image/png;base64,modified');
    mod = null;
    replacement = null;
    setupMiddleware.mock.calls[0][0]()({ texture: { baseTexture: texture }, url }, next);
    expect(texture.source).toBe(source);
});
