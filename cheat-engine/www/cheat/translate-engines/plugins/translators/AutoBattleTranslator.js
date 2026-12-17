import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';
/** AutoBattle v1.03 (MV): idle/active shortcut captions. Key identifiers stay original. */
export class AutoBattleTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'AutoBattle';
    }
    collectSourceCatalog() {
        return { entries: [] };
    }
    getCacheType() {
        return 'plugin_auto_battle';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    isDisplayFragment() {
        return false;
    }
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters([this.getPluginName()]);
        for (const [field, fallback] of [
            ['Auto Battle Usable Message', '現在オートバトル中 _keyで解除'],
            ['Auto Battle Message', '_keyでオートバトル開始'],
        ]) {
            const raw = parameters[field] || fallback;
            const marker = raw.indexOf('_key');
            const parts = marker < 0 ? [raw] : [raw.slice(0, marker), raw.slice(marker + 4)];
            // Store a masked dynamic placeholder while matching the rendered key.
            const text = parts.join('\\COT[0]');
            this.entries.set(text, { text, parts });
        }
    }
    enablePluginTranslation() {
        return enableScopedCatalogDrawing(this, ['Window_AutoBattle']);
    }
}
