import { BasePluginTranslator } from '../BasePluginTranslator.js';

/** Amuseum SaveFileExtras v1.07 (MV). Location is stored verbatim in save metadata.
 * Translate only a presentation copy passed to drawLocation, using standard MT
 * map_name keys. Saved locations, map names, title, level and gold remain original.
 */
export class SaveFileExtrasTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'SaveFileExtras';
    }
    getPluginLabel() {
        return 'Save File Extras';
    }
    collectUntranslated() {
        return [];
    }
    enablePluginTranslation() {
        const prototype = window.Window_SavefileList?.prototype;
        if (!prototype?.drawLocation) return false;
        const original = prototype.drawLocation;
        const translator = this;
        prototype.drawLocation = function (info, ...args) {
            const location = translator.resolveRuntimeTranslation(
                info?.location,
                translator.getRuntime(),
                'map_name',
                {
                    requireRuntimeTranslationActive: true,
                }
            );
            return original.call(
                this,
                info && location !== info.location ? { ...info, location } : info,
                ...args
            );
        };
        return true;
    }
}
