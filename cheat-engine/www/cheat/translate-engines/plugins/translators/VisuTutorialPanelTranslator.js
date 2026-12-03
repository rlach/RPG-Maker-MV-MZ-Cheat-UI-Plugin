import { VisuMenuCatalogTranslator } from '../VisuMenuCatalogTranslator.js';
/** VisuStella Tutorial Panel System (MZ): list categories, pages and assist captions. */
export class VisuTutorialPanelTranslator extends VisuMenuCatalogTranslator {
    get normalizeLabelPrefixes() {
        return true;
    }
    getPluginName() {
        return 'VisuMZ_2_TutorialPanelSys';
    }
    getCacheType() {
        return 'plugin_visu_tutorial_panel';
    }
    isTargetWindow() {
        return true;
    }
    isDisplayField(field) {
        return /^(?:Title|Name|Text|Label|Description|Vocab\w+|buttonAssist\w*):(?:str|json)$/.test(
            field
        );
    }
}
