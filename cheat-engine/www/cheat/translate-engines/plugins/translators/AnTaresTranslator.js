import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { hookCatalogWindowNames } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';

/** AnTares (MV): ability allocation commands, points, limits and reset caption. */
export class AnTaresTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'AnTares';
    }
    getCacheType() {
        return 'plugin_antares';
    }
    shouldScanEventData() {
        return false;
    }
    isDisplayFragment() {
        return false;
    }
    collectParameterTexts() {}
    collectSourceCatalog() {
        return { entries: [] };
    }
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters([this.getPluginName()]);
        for (const [field, fallback] of [
            ['smiletext', 'P'],
            ['maxtext', '上限です'],
            ['resettext', ''],
            ['comtext', 'egao'],
        ]) {
            const text = parameters[field] ?? fallback;
            if (this.isUsableText(text))
                this.entries.set(text, {
                    text,
                    ...(field === 'comtext' ? { cacheType: 'command' } : {}),
                });
        }
    }
    enablePluginTranslation() {
        // AnTares defines its windows inside an IIFE, without global exports.
        if (!hookCatalogWindowNames(this, ['Window_ATSelAct', 'Window_ViewAct', 'Window_Wake']))
            return false;
        this.precomputeCounts().catch((error) =>
            console.error('[AnTaresTranslator] Scan failed', error)
        );
        return true;
    }
}
