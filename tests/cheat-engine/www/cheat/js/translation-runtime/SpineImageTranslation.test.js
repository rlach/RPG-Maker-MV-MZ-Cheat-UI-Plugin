import { expect, it, vi } from 'vitest';
import { installSpineImageTranslation } from '../../../../../../cheat-engine/www/cheat/js/translation-runtime/SpineImageTranslation.js';
import { ensureImageTranslationRuntime } from '../../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js';
import { onTranslateCacheRuntimeChanged } from '../../../../../../cheat-engine/www/cheat/js/TranslateCacheRuntime.js';

vi.mock('../../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js', () => ({
    ensureImageTranslationRuntime: vi.fn(),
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
    const worker = { findReplacement: vi.fn(() => replacement), paintReplacement: vi.fn() };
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
