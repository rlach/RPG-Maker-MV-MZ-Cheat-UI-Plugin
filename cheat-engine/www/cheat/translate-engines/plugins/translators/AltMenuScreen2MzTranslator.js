import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { createPositionalFormatCatalogEntry } from './TranslatorHelpers.js';

/** AltMenuScreen2MZ (MZ). The map prefix and next-level caption are plugin parameters. */
export class AltMenuScreen2MzTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'AltMenuScreen2MZ';
    }

    getPluginLabel() {
        return 'Alt Menu Screen 2 MZ';
    }

    getCacheType() {
        return 'plugin_alt_menu_screen_2_mz';
    }

    shouldScanEventData() {
        return false;
    }

    isDisplayFragment() {
        return false;
    }

    collectSourceCatalog() {
        return { entries: [] };
    }

    collectParameterTexts(parameters) {
        const location = parameters?.['location string'] || 'Location:';
        this.entries.set(location, { text: location });
        const nextLevel = createPositionalFormatCatalogEntry(parameters?.textNextLevel || 'Next%1');
        this.entries.set(nextLevel.text, nextLevel);
    }

    enablePluginTranslation() {
        const base = window.Window_Base?.prototype;
        if (!base?.initialize || !base.drawText || !base.textWidth) return false;
        this.collectParameterTexts(this.resolvePluginParameters());
        this.compileSourceEntries();
        const translator = this;
        const initialize = base.initialize;
        const location = this.resolvePluginParameters()?.['location string'] || 'Location:';
        base.initialize = function (...args) {
            const name = this.constructor.name;
            if (name === 'Window_MapNameAlt3') {
                const draw = this.drawText;
                const measure = this.textWidth;
                this.drawText = function (text, ...values) {
                    if (text !== location) return draw.call(this, text, ...values);
                    return base.drawText.call(
                        this,
                        translator.resolveText(text, translator.getRuntime(), 0, false),
                        ...values
                    );
                };
                this.textWidth = function (text) {
                    return measure.call(
                        this,
                        text === location
                            ? translator.resolveText(text, translator.getRuntime(), 0, false)
                            : text
                    );
                };
            } else if (name === 'Window_MenuStatus') {
                const draw = this.drawText;
                this.drawText = function (text, ...values) {
                    return draw.call(
                        this,
                        translator.resolveText(text, translator.getRuntime(), 0, false),
                        ...values
                    );
                };
            }
            return initialize.apply(this, args);
        };
        return true;
    }
}
