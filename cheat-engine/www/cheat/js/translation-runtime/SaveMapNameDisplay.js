import { isTranslationActive } from '../CommandTranslationManager.js';
/** Translate historical map-name metadata only in the save-row presentation copy. */
export function installSaveMapNameDisplay(runtime) {
    const prototype = window.Window_SavefileList?.prototype;
    if (!prototype?.drawContents) return;
    const original = prototype._translateOriginalMapNameContents || prototype.drawContents;
    prototype._translateOriginalMapNameContents = original;
    prototype.drawContents = function (info, ...args) {
        if (!info || !isTranslationActive(runtime)) return original.call(this, info, ...args);
        let display = info;
        for (const field of ['mapname', 'mapName']) {
            if (typeof info[field] !== 'string' || !info[field].trim()) continue;
            const key = runtime.getCacheKey(info[field], 'map_name');
            if (!runtime.hasUsableCacheValue(key)) continue;
            runtime.trackCacheKeyUsage(key, { harvestMissing: false });
            if (display === info) display = { ...info };
            display[field] = runtime.translationCache.get(key);
        }
        return original.call(this, display, ...args);
    };
}
