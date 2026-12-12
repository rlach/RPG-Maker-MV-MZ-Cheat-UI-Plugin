import { ensureImageTranslationRuntime } from '../ImageTranslationRuntime.js';
import { getRootWindow } from '../RootWindowState.js';
import { normalizeImageResourceUrl } from '../ScreenDumpCollector.js';
import { onTranslateCacheRuntimeChanged } from '../TranslateCacheRuntime.js';

export function installSpineImageTranslation(runtime, root = getRootWindow()) {
    const pixi = root.PIXI;
    const Loader = pixi?.Loader || pixi?.loaders?.Loader;
    if (!Loader?.addPixiMiddleware) return;
    const painted = new WeakMap();

    const updateAtlas = (texture, url) => {
        if (!texture?.source || typeof texture.update !== 'function') return;
        const image = normalizeImageResourceUrl(url);
        if (!image?.logicalRelativePath?.startsWith('spines/')) return;

        try {
            const previous = painted.get(texture);
            const worker = runtime.enableImageReplacement ? ensureImageTranslationRuntime() : null;
            const replacement = worker?.findReplacement(runtime, 'img/', image.logicalRelativePath);
            const source = previous?.source || texture.source;
            if (!replacement) {
                if (previous) {
                    texture.source = source;
                    texture.update();
                    painted.delete(texture);
                }
                return;
            }

            const { record, mode, store } = replacement;
            const translations = JSON.stringify(
                record.boxes.map((box) => worker.resolveImageTranslation(store, box))
            );
            if (
                previous?.record === record &&
                previous.translations === translations &&
                previous.mode === mode &&
                previous.outlineWidth === store.settings.outlineWidth
            )
                return;
            const width = source.naturalWidth || source.width;
            const height = source.naturalHeight || source.height;
            if (width !== record.width || height !== record.height) return;

            const canvas = root.document.createElement('canvas');
            canvas.width = width;
            canvas.height = height;
            const context = canvas.getContext('2d');
            context.drawImage(source, 0, 0);
            worker.paintReplacement(context, replacement);

            // Spine frames share this BaseTexture, including frames parsed before the hook.
            texture.source = canvas;
            texture.update();
            painted.set(texture, {
                source,
                record,
                translations,
                mode,
                outlineWidth: store.settings.outlineWidth,
            });
        } catch (error) {
            console.warn('[ImageTranslation] Cannot paint Spine atlas', error);
        }
    };

    const updateLoadedAtlases = () => {
        for (const texture of new Set(Object.values(pixi.utils?.BaseTextureCache || {})))
            updateAtlas(texture, texture.imageUrl);
    };
    Loader.addPixiMiddleware(() => (resource, next) => {
        if (!resource.error) updateAtlas(resource.texture?.baseTexture, resource.url);
        next();
    });
    updateLoadedAtlases();
    onTranslateCacheRuntimeChanged(({ reason }) => {
        if (
            reason === 'settings-image-cache-toggle' ||
            reason === 'settings-language' ||
            reason === 'cache-loaded' ||
            reason === 'updated' ||
            reason === 'image-cache-cleared' ||
            reason === 'save-edit' ||
            reason === 'start-edit-switch' ||
            reason === 'panel-deactivated' ||
            reason === 'panel-before-destroy' ||
            reason?.startsWith('cache-manager-')
        )
            updateLoadedAtlases();
    });
}
