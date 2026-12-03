import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { parseStructArraySafely, readOriginalPluginParameters } from './TranslatorHelpers.js';

/** MapTravelSelect v2.4 (MZ): destination names and travel confirmation UI. */
export class MapTravelSelectTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'MapTravelSelect';
    }
    getCacheType() {
        return 'plugin_map_travel_select';
    }
    getCatalogCacheTypes() {
        return [this.getCacheType(), 'map_name'];
    }
    shouldScanEventData() {
        return false;
    }
    isDisplayFragment() {
        return false;
    }
    collectSourceCatalog() {
        // All display text is parameter-owned, including the plugin defaults.
        return { entries: [] };
    }
    collectParameterTexts() {
        // Read immutable manifest values instead of runtime parameter objects.
    }
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters([this.getPluginName()]);
        for (const spot of parseStructArraySafely(parameters.spots)) {
            if (this.isUsableText(spot.name)) this.entries.set(spot.name, { text: spot.name });
        }
        for (const [field, fallback] of [
            ['yesText', 'はい'],
            ['noText', 'いいえ'],
        ]) {
            const text = String(parameters[field] || fallback);
            this.entries.set(text, { text });
        }
        const parts = String(parameters.confirmText || '%1へ行きますか？').split('%1');
        const text = parts.join('\\COT[0]');
        this.entries.set(text, parts.length > 1 ? { text, parts } : { text });
    }
    enablePluginTranslation() {
        const prototype = window.Scene_MapTravel?.prototype;
        if (!prototype?.createAllWindows) return false;
        const translator = this;
        const hookWindows = (scene) => {
            for (const field of ['_nameWindow', '_askWindow', '_yesNoWindow']) {
                const target = scene?.[field];
                if (!target) continue;
                translator.hookDrawing(target, 'drawText');
                translator.hookDrawing(target, 'drawTextEx');
            }
        };
        const create = prototype.createAllWindows;
        prototype.createAllWindows = function (...args) {
            const result = create.apply(this, args);
            hookWindows(this);
            return result;
        };
        const scene = window.SceneManager?._scene;
        if (scene instanceof window.Scene_MapTravel) hookWindows(scene);
        this.precomputeCounts().catch((error) =>
            console.error('[MapTravelSelectTranslator] Catalog scan failed', error)
        );
        return true;
    }
}
