import { ParameterSourceCatalogTranslator } from '../ParameterSourceCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';

/** MPP_EquipStatusEX: MZ installed build and legacy MV (2018, RJ345246).
 * MV stores xparams/sparams as JSON structs and resistance formats as separate
 * parameters. Resolve original labels at equip drawing; leave terms/config native.
 */
export class MppEquipStatusExTranslator extends ParameterSourceCatalogTranslator {
    getPluginName() {
        return 'MPP_EquipStatusEX';
    }
    getPluginLabel() {
        return 'MPP Equip Status EX';
    }
    getCacheType() {
        return 'plugin_mpp_equipstatusex';
    }
    getCatalogCacheTypes() {
        return [...super.getCatalogCacheTypes(), 'plugin_ftkr_custom_simple_actor_status'];
    }
    getParameterTextPattern() {
        return /^(?:Terms |(?:xparams|sparams)(?:\/|$)|(?:Element Rate|Debuff Rate|State Rate|State Resist)$)/;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        super.collectParameterTexts(await readOriginalPluginParameters(this.getPluginAliases()));
    }
    enablePluginTranslation() {
        return enableScopedCatalogDrawing(
            this,
            ['Window_EquipStatus'],
            ['drawText', 'drawTextEx', 'textWidth']
        );
    }
}
