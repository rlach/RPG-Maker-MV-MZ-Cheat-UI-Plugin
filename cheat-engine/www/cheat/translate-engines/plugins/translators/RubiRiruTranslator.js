import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { rubyBaseTag } from './TranslatorHelpers.js';

/** Rubi_riru 1.04 (MV) draws the first field of \R[base,reading] as the main text. */
export const RUBI_RIRU_TAGS = [rubyBaseTag('Rubi_riru', 'R', 'rubyBaseFirst')];

export class RubiRiruTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'Rubi_riru';
    }
    getCacheType() {
        return 'plugin_rubi_riru';
    }
    enablePluginTranslation() {
        this.registerPluginCustomTags(RUBI_RIRU_TAGS);
        return true;
    }
}
