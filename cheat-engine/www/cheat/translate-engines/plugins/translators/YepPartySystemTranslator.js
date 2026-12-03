import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';
/** YEP_PartySystem v1.13 (MV). Visible terms only. Bitmap-only empty slots are
 * localized within their native methods; party composition and IDs stay original. */
export class YepPartySystemTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'YEP_PartySystem';
    }
    getCacheType() {
        return 'plugin_yep_party_system';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        for (const [field, text] of Object.entries(
            await readOriginalPluginParameters(this.getPluginAliases())
        ))
            if (
                /^(?:(?:Change|Remove|Revert|Finish) Command|Empty Text|Actor Parameters|Actor Equipment)$/.test(
                    field
                ) &&
                this.isUsableText(text)
            )
                this.entries.set(text, { text });
    }
    enablePluginTranslation() {
        if (
            !window.Window_PartySelect?.prototype.drawEmpty ||
            !window.Window_PartyDetail?.prototype.clear
        )
            return false;
        if (
            !enableScopedCatalogDrawing(
                this,
                [
                    'Window_PartyMenuCommand',
                    'Window_PartySelect',
                    'Window_PartyList',
                    'Window_PartyDetail',
                ],
                ['drawText', 'drawTextEx', 'textWidth']
            )
        )
            return false;
        for (const [name, method] of [
            ['Window_PartySelect', 'drawEmpty'],
            ['Window_PartyDetail', 'clear'],
        ]) {
            const prototype = window[name]?.prototype;
            if (!prototype?.[method]) continue;
            const native = prototype[method],
                translator = this;
            prototype[method] = function (...args) {
                const bitmap = this.contents,
                    own = Object.prototype.hasOwnProperty.call(bitmap, 'drawText'),
                    draw = bitmap.drawText;
                translator.hookDrawing(bitmap, 'drawText');
                try {
                    return native.apply(this, args);
                } finally {
                    if (own) bitmap.drawText = draw;
                    else delete bitmap.drawText;
                }
            };
        }
        return true;
    }
}
