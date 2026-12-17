import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';

/** TMSecondName v1.0.1 (MV): captions for title collection, experience and equipped titles. */
export class TmSecondNameTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'TMSecondName';
    }

    getCacheType() {
        return 'plugin_tm_second_name';
    }

    shouldScanEventData() {
        return false;
    }

    collectSourceCatalog() {
        return { entries: [] };
    }

    collectParameterTexts() {}

    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters([this.getPluginName()]);
        for (const field of ['equipText', 'infoWindowNumberText', 'infoWindowExpText']) {
            const text = parameters[field];
            if (this.isUsableText(text)) this.entries.set(text, { text });
        }
    }

    isDisplayFragment() {
        return false;
    }

    enablePluginTranslation() {
        return enableScopedCatalogDrawing(this, ['Window_SecondName', 'Window_SecondNameInfo']);
    }
}
