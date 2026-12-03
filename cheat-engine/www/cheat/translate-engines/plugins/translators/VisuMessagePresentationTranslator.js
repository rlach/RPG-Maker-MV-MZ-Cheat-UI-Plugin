import { DisplayVariableCatalogTranslator } from '../DisplayVariableCatalogTranslator.js';
import { createDisplayReferenceCatalogEntry, parseJsonSafely } from './TranslatorHelpers.js';
/** VisuStella MZ Message/Save Core: picture labels and save descriptions.
 * Translate only rendering; stored descriptions and referenced variables stay original.
 */
export class VisuMessagePresentationTranslator extends DisplayVariableCatalogTranslator {
    getPluginName() {
        return 'VisuMZ_1_MessageCore';
    }
    getPluginAliases() {
        return ['VisuMZ_1_MessageCore', 'VisuMZ_1_SaveCore'];
    }
    getSourcePluginNames() {
        return [];
    }
    getCacheType() {
        return 'plugin_visu_message_presentation';
    }
    collectMapTexts() {}
    collectCommandTexts(list = []) {
        super.collectCommandTexts(list);
        for (const command of list) {
            const [plugin, name, , args] = command.parameters || [];
            if (
                command.code !== 357 ||
                !this.getPluginAliases().includes(plugin) ||
                !['PictureTextChange', 'SaveDescription'].includes(name)
            )
                continue;
            for (const [field, value] of Object.entries(args || {})) {
                if (!field.endsWith(':json') && field !== 'Text:str') continue;
                const text = parseJsonSafely(value, value);
                if (!this.isUsableText(text)) continue;
                this.collectDisplayReferences(text);
                for (const line of [text, ...text.split(/<br>|\n/i)]) {
                    if (!this.isUsableText(line)) continue;
                    const entry = createDisplayReferenceCatalogEntry(line);
                    this.entries.set(entry.text, entry);
                }
            }
        }
    }
    async collectAdditionalTexts() {
        await this.collectVariableTexts();
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        const prototype = window.Window_Base.prototype;
        const original = prototype.convertEscapeCharacters;
        const translator = this;
        prototype.convertEscapeCharacters = function (...args) {
            return translator.resolveEscapeConvertedText(
                original.apply(this, args),
                translator.getRuntime()
            );
        };
        return true;
    }
}
