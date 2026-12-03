import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { hookCatalogWindowNames } from '../ScopedCatalogDrawing.js';

/** Scene_Original_Config 1.0 (MV, Wataridori, 2018-03-06).
 * All option-help rows come from original Text_Config.json. Symbols, values,
 * config persistence and the decorative tips image remain native.
 */
export class SceneOriginalConfigTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'Scene_Original_Config';
    }
    getCacheType() {
        return 'plugin_scene_original_config';
    }
    shouldScanEventData() {
        return false;
    }
    async collectAdditionalTexts() {
        const response = await fetch('data/Text_Config.json');
        if (!response.ok) throw new Error(`Cannot read original option help: ${response.status}`);
        for (const rows of Object.values(await response.json())) {
            for (const field of ['text1', 'text2', 'text3']) {
                const text = rows?.[field];
                if (this.isUsableText(text)) this.entries.set(text, { text });
            }
        }
    }
    enablePluginTranslation() {
        if (!hookCatalogWindowNames(this, ['Window_OptinTips', 'Window_Options'])) return false;
        this.precomputeCounts().catch((error) =>
            console.error('[SceneOriginalConfigTranslator] Source scan failed', error)
        );
        return true;
    }
}
