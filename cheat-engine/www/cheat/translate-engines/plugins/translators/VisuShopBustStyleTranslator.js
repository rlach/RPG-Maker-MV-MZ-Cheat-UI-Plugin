import { readOriginalPluginEventLists } from './TranslatorHelpers.js';
import { VisuMenuCatalogTranslator } from '../VisuMenuCatalogTranslator.js';

/** VisuStella Shop Bust Style UI v1.00 (MZ, d_586735). Shop, hospital and recruit board messages. */
export class VisuShopBustStyleTranslator extends VisuMenuCatalogTranslator {
    get formatMessages() {
        return true;
    }
    getPluginName() {
        return 'VisuMZ_3_ShopBustStyleUI';
    }
    getCacheType() {
        return 'plugin_visu_shop_bust_style';
    }
    async collectAdditionalTexts() {
        await super.collectAdditionalTexts();
        for (const list of await readOriginalPluginEventLists()) {
            for (const cmd of list || []) {
                if (cmd.code !== 357 || cmd.parameters[0] !== this.getPluginName()) continue;
                const args = cmd.parameters[3];
                if (args?.['messages:struct']) this.collectParameterTexts(args);
            }
        }
    }
    isTargetWindow(instance) {
        return /Shop|Hospital|RecruitBoard/.test(instance.constructor.name);
    }
    isDisplayField(field) {
        return /_Msg:json$/.test(field);
    }
}
