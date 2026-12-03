import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';
/** AddPartyloser v1.03 (MV), including RJ276790's recruitment prompt. Complete
 * dialogue uses message, options use choice. Names remain dynamic catalog slots;
 * native capture probability, callbacks and party membership are untouched. */
export class AddPartyLoserTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'AddPartyloser';
    }
    getCacheType() {
        return 'plugin_add_party_loser';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    collectSourceCatalog(source) {
        const catalog = super.collectSourceCatalog(source);
        catalog.entries = catalog.entries.filter(
            (entry) =>
                entry.parts ||
                !catalog.entries.some((parent) =>
                    parent.parts?.some((part) => part.includes(entry.text))
                )
        );
        for (const entry of catalog.entries) entry.cacheType = 'message';
        return catalog;
    }
    async collectAdditionalTexts() {
        for (const [field, text] of Object.entries(
            await readOriginalPluginParameters(this.getPluginAliases())
        )) {
            if (!this.isUsableText(text)) continue;
            if (/^text(?:allow|forbid)$/.test(field))
                this.entries.set(text, { text, cacheType: 'choice' });
            if (/^text[12]$/.test(field)) {
                const entry = { text: '\\COT[0]' + text, parts: ['', text], cacheType: 'message' };
                this.entries.set(entry.text, entry);
            }
        }
    }
    enablePluginTranslation() {
        if (!window.Game_Message?.prototype.add) return false;
        if (
            !enableScopedCatalogDrawing(
                this,
                ['Window_Message', 'Window_ChoiceList'],
                ['convertEscapeCharacters', 'drawText', 'drawTextEx']
            )
        )
            return false;
        const native = window.Game_Message.prototype.add,
            translator = this;
        window.Game_Message.prototype.add = function (text) {
            translator.cacheMessageTranslation(text, this);
            return native.apply(this, arguments);
        };
        return true;
    }
}
