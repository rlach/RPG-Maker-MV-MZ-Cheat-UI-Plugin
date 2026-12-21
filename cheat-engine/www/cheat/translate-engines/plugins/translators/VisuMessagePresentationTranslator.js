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
            if ([108, 408].includes(command.code) && /<Random>/i.test(command.parameters[0])) {
                for (const part of command.parameters[0].split(/<Random>/i)[1].split('|')) {
                    const text = part
                        .replace(/^(?:\\CommonEvent\[\d+\])+/i, '')
                        .trim()
                        .replace(/<br>/gi, '\n');
                    if (this.isUsableText(text))
                        this.entries.set(text, { text, cacheType: 'message' });
                }
            }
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
    resolveRandomMessage(text, runtime) {
        if (
            typeof text === 'string' &&
            /<br>/i.test(text) &&
            this.isRuntimeTranslationActive(runtime)
        ) {
            const match =
                /^((?:\\(?:\w+\[[^\]]*\]|>)|<(?:Hide Buttons|Fast)>)*)([\s\S]+?)((?:\\[<^!])*)$/iu.exec(
                    text
                );
            if (match) {
                const body = match[2].replace(/<br>/gi, '\n');
                if (this.entries.get(body)?.cacheType === 'message') {
                    const translated = this.resolveRuntimeMessageTranslation(body, runtime);
                    if (translated !== body)
                        return match[1] + translated.replace(/\n/g, '<BR>') + match[3];
                }
            }
        }
        return text;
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
            args[0] = translator.resolveRandomMessage(args[0], translator.getRuntime());
            return translator.resolveEscapeConvertedText(
                original.apply(this, args),
                translator.getRuntime()
            );
        };
        return true;
    }
}
