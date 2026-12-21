import { onImageExporterRuntimeUpdated } from '../ImageExporterRuntime.js';
import {
    ensureImageTranslationRuntime,
    IMAGE_TRANSLATION_EVENT,
} from '../ImageTranslationRuntime.js';
import { getRootWindow, subscribeRootWindowEvent } from '../RootWindowState.js';
import { normalizeImageResourceUrl } from '../ScreenDumpCollector.js';
import { onTranslateCacheRuntimeChanged } from '../TranslateCacheRuntime.js';

export function installSpineImageTranslation(runtime, root = getRootWindow()) {
    const pixi = root.PIXI;
    const Loader = pixi?.Loader || pixi?.loaders?.Loader;
    if (!Loader?.addPixiMiddleware && !Loader?.registerPlugin) return;
    const painted = new WeakMap();
    const pending = new WeakMap();

    const updateAtlas = (texture, url) => {
        const resource = texture?.resource || texture;
        if (!resource?.source || typeof texture.update !== 'function') return;
        const image = normalizeImageResourceUrl(url);
        if (!image?.logicalRelativePath) return;

        try {
            const previous = painted.get(texture);
            const worker = runtime.enableImageReplacement ? ensureImageTranslationRuntime() : null;
            const replacement = worker?.findReplacement(runtime, 'img/', image.logicalRelativePath);
            const store = worker?.store(runtime);
            const mod = worker?.modifiedImagePath(store, image.logicalRelativePath, true);
            const source = previous?.source || resource.source;
            const token = {};
            pending.set(texture, token);
            if (!replacement && !mod) {
                if (previous) {
                    resource.source = source;
                    if (previous.createBitmap !== undefined)
                        resource.createBitmap = previous.createBitmap;
                    texture.update();
                    painted.delete(texture);
                }
                return;
            }
            const record = replacement?.record;
            const translations = JSON.stringify(
                record?.boxes.map((box) => worker.resolveImageTranslation(store, box))
            );
            const mode = replacement?.mode;
            if (
                previous &&
                previous.mod === mod &&
                previous.record === record &&
                previous.translations === translations &&
                previous.mode === mode &&
                previous.outlineWidth === store.settings.outlineWidth
            )
                return;
            const paint = (base) => {
                if (pending.get(texture) !== token) return;
                const width = base.naturalWidth || base.width;
                const height = base.naturalHeight || base.height;
                const canvas = root.document.createElement('canvas');
                canvas.width = width;
                canvas.height = height;
                const context = canvas.getContext('2d');
                context.drawImage(base, 0, 0);
                if (replacement && width === record.width && height === record.height)
                    worker.paintReplacement(context, replacement);
                const createBitmap = previous?.createBitmap ?? resource.createBitmap;
                if (createBitmap !== undefined) resource.createBitmap = false;
                resource.source = canvas;
                texture.update();
                painted.set(texture, {
                    source,
                    mod,
                    base,
                    createBitmap,
                    record,
                    translations,
                    mode,
                    outlineWidth: store.settings.outlineWidth,
                });
            };
            if (!mod) {
                paint(source);
            } else if (previous?.mod === mod) {
                paint(previous.base);
            } else {
                return new Promise((resolve) => {
                    const bitmap = new root.Image();
                    bitmap.onload = () => {
                        try {
                            paint(bitmap);
                        } catch (error) {
                            console.warn('[ImageTranslation] Cannot paint Spine atlas', error);
                        }
                        resolve();
                    };
                    bitmap.onerror = () => resolve();
                    bitmap.src = worker.preview(store, image.logicalRelativePath);
                });
            }
        } catch (error) {
            console.warn('[ImageTranslation] Cannot paint Spine atlas', error);
        }
    };

    const updateLoadedAtlases = () => {
        for (const texture of new Set(Object.values(pixi.utils?.BaseTextureCache || {})))
            updateAtlas(
                texture,
                texture.resource
                    ? texture.resource.url || texture.resource.source?.src
                    : texture.imageUrl
            );
    };
    const use = (resource, next) => {
        const result = !resource.error && updateAtlas(resource.texture?.baseTexture, resource.url);
        if (result) result.then(next, next);
        else next();
    };
    if (Loader.registerPlugin) Loader.registerPlugin({ use });
    else Loader.addPixiMiddleware(() => use);
    updateLoadedAtlases();
    subscribeRootWindowEvent(IMAGE_TRANSLATION_EVENT, ({ cacheChanged, settingsChanged }) => {
        if (cacheChanged !== undefined || settingsChanged) updateLoadedAtlases();
    });
    onImageExporterRuntimeUpdated(({ reason }) => {
        if (['image-sent', 'image-removed', 'completed'].includes(reason)) {
            // File content may have changed without changing its path.
            for (const texture of new Set(Object.values(pixi.utils?.BaseTextureCache || {}))) {
                const previous = painted.get(texture);
                if (previous?.mod) previous.mod = null;
            }
            updateLoadedAtlases();
        }
    });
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
