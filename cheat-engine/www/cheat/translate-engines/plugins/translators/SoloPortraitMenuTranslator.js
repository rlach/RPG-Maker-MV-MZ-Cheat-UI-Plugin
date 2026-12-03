import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';

/** SoloPortraitMenu (MZ): source-owned menu labels and status text. */
export class SoloPortraitMenuTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'SoloPortraitMenu';
    }
    getCacheType() {
        return 'plugin_solo_portrait_menu';
    }
    shouldScanEventData() {
        return false;
    }
    isDisplayFragment() {
        return false;
    }
    collectParameterTexts() {
        // Runtime parameters may already contain translated presentation text.
    }
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters([this.getPluginName()]);
        for (const [key, fallback] of [
            ['locationLabel', '現在地'],
            ['playtimeLabel', '時間'],
        ]) {
            const text = String(parameters[key] || fallback);
            this.entries.set(text, { text });
        }
    }
    enablePluginTranslation() {
        const targets = [window.Window_SoloInfo, window.Window_SoloStatus, window.Window_SoloEquip];
        if (!targets[0]?.prototype.drawText) return false;
        for (const target of targets) {
            if (target?.prototype.drawText) this.hookDrawing(target.prototype, 'drawText');
        }
        this.precomputeCounts().catch((error) =>
            console.error('[SoloPortraitMenuTranslator] Catalog scan failed', error)
        );
        return true;
    }
}
