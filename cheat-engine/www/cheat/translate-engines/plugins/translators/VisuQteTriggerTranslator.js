import { TAG_TYPE, TAG_STYLE, TAG_BRACKET } from '../../ai-engine/constants.js';
import { VisuMenuCatalogTranslator } from '../VisuMenuCatalogTranslator.js';

/** VisuStella QTE Trigger System MZ: instructions and assist vocabulary.
 * Event trigger mechanics, timing areas and input symbols remain native.
 */
export class VisuQteTriggerTranslator extends VisuMenuCatalogTranslator {
    getPluginName() {
        return 'VisuMZ_2_QTE_TriggerSys';
    }
    getCacheType() {
        return 'plugin_visu_qte_trigger';
    }
    isTargetWindow() {
        return true;
    }
    isDisplayField(field) {
        return /(?:TextMsg|Text|Label|Message|Help|Vocab\w*|buttonAssist\w*):(?:str|json)$/.test(
            field
        );
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        this.registerPluginCustomTags(
            [
                'OK',
                'Cancel',
                'Shift',
                'PageUp',
                'PageDown',
                'Up',
                'Down',
                'Left',
                'Right',
                'Control',
                'Alt',
                'Tab',
            ].map((button) => ({
                tagSymbol: button + ' Button',
                description: 'VisuStella input button icon',
                type: TAG_TYPE.WITHOUT_PARAMETER,
                style: TAG_STYLE.XML,
                bracket: TAG_BRACKET.NONE,
                requiredConsistency: true,
            }))
        );
        return true;
    }
}
