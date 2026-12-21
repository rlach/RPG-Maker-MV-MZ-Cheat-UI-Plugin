import { VisuMenuCatalogTranslator } from '../VisuMenuCatalogTranslator.js';
import { readOriginalPluginJson } from './TranslatorHelpers.js';
import { readExtendedNotes } from './SoRExtendedNotes.js';

/** PANDA_ConvertDataName MZ, Studio VR extension in d_586735. Translate expanded metadata only. */
export class PandaConvertDataNameTranslator extends VisuMenuCatalogTranslator {
    getPluginName() {
        return 'PANDA_ConvertDataName';
    }
    getCacheType() {
        return 'plugin_panda_convert_data_name';
    }
    isTargetWindow() {
        return true;
    }
    async collectAdditionalTexts() {
        for (const file of ['Actors', 'Items', 'Classes']) {
            const records = await readOriginalPluginJson(file);
            const notes = new Map(
                (await readExtendedNotes(this, file)).map(({ id, text }) => [id, text])
            );
            for (const record of records) {
                if (!record) continue;
                const note = notes.get(record.id) ?? record.note ?? '';
                for (const match of note.matchAll(/<(Profile|message\d+):\s*([^>]+)>/gi)) {
                    const value = match[2].trim();
                    for (const text of [value, ...value.split(/\r?\n/)]) {
                        if (this.isUsableText(text)) this.entries.set(text, { text });
                    }
                }
            }
        }
    }
    enablePluginTranslation() {
        const proto = window.Window_Base?.prototype;
        if (!proto?.convertEscapeCharacters || !super.enablePluginTranslation()) return false;
        const convert = proto.convertEscapeCharacters;
        const translator = this;
        proto.convertEscapeCharacters = function (...args) {
            const result = convert.apply(this, args);
            return translator.resolveEscapeConvertedText(result, translator.getRuntime());
        };
        return true;
    }
}
