import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';

/** YEP_BattleAniSpeedOpt v1.02 (MV). Labels only; numeric config values stay native. */
export class YepBattleAniSpeedOptTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'YEP_BattleAniSpeedOpt';
    }
    getCacheType() {
        return 'plugin_yep_battle_ani_speed';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters(this.getPluginAliases());
        for (const [field, text] of Object.entries(parameters))
            if (/^(?:Option Name|Speed [1-4])$/.test(field) && this.isUsableText(text))
                this.entries.set(text, { text });
    }
    enablePluginTranslation() {
        return enableScopedCatalogDrawing(this, ['Window_Options'], ['drawText', 'textWidth']);
    }
}
