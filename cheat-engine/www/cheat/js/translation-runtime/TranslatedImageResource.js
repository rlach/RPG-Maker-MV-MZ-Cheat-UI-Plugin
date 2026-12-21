const paintedBitmaps = new WeakSet();
const hookedBitmapPrototypes = new WeakSet();

export function usePaintedBitmapForComposition(Bitmap, bitmap) {
    const prototype = Bitmap.prototype;
    if (typeof prototype.bltImage !== 'function' || typeof prototype.blt !== 'function') return;
    paintedBitmaps.add(bitmap);
    if (hookedBitmapPrototypes.has(prototype)) return;

    const bltImage = prototype.bltImage;
    prototype.bltImage = function (source, ...args) {
        // MV bltImage reads the decoded image. blt reads the canvas with the translation.
        return paintedBitmaps.has(source)
            ? this.blt(source, ...args)
            : bltImage.call(this, source, ...args);
    };
    hookedBitmapPrototypes.add(prototype);
}

export function createTranslatedImagePathResolver({
    ttl = 1000,
    maxEntries = 2048,
    extensions,
} = {}) {
    const cache = new Map();
    let fs;
    let path;
    return (directory, basename) => {
        const key = `${directory}\u0000${basename}`;
        const now = Date.now();
        const cached = cache.get(key);
        if (cached && now - cached.time < ttl) return cached.value;
        fs ??= globalThis.require('fs');
        path ??= globalThis.require('path');
        const value = findTranslatedImagePath(fs, path, directory, basename, extensions);
        if (cache.size >= maxEntries) cache.delete(cache.keys().next().value);
        cache.set(key, { time: now, value });
        return value;
    };
}

export function findTranslatedImagePath(
    fs,
    path,
    directory,
    basename,
    extensions = ['.png', '.webp', '.rpgmvp']
) {
    for (const extension of extensions) {
        const candidate = path.resolve(directory, `${basename}${extension}`);
        if (fs.existsSync(candidate)) return candidate;
    }
    return null;
}

export function decodedCacheImageUrl(bytes, runtime = globalThis) {
    const source = bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength);
    const decrypter = runtime.Decrypter;
    const utils = runtime.Utils;
    const decoder = typeof decrypter?.decryptArrayBuffer === 'function' ? decrypter : utils;
    if (typeof decoder?.decryptArrayBuffer !== 'function') {
        throw new Error('Image decryption API is unavailable');
    }
    const decoded = decoder.decryptArrayBuffer(source);
    return `data:image/png;base64,${runtime.require('buffer').Buffer.from(decoded).toString('base64')}`;
}

// Retain decoded URLs so ImageManager can reuse its normal bitmap/hue cache.
export function createEncryptedImageLoader() {
    const urls = new Map();
    return (filename, manager, hue, smooth) => {
        let url = urls.get(filename);
        if (!url) {
            const bytes = globalThis.require('fs').readFileSync(filename);
            url = decodedCacheImageUrl(bytes);
            urls.set(filename, url);
        }
        const bitmap =
            typeof manager.loadNormalBitmap === 'function'
                ? manager.loadNormalBitmap(url, hue || 0)
                : manager.loadBitmapFromUrl(url);
        bitmap.smooth = smooth;
        return bitmap;
    };
}
