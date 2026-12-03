import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalPluginJson } from './TranslatorHelpers.js';

/** Torigoya_BalloonInBattle (MV, legacy v1). All Speech/type[id] note tags,
 * including custom types dispatched by BalloonBattle commands. Translate the
 * selected balloon before measurement, preserving battler speech and metadata.
 */
export class TorigoyaBalloonInBattleMvTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'Torigoya_BalloonInBattle';
    }
    getPluginLabel() {
        return 'Torigoya battle balloons (MV)';
    }
    getCacheType() {
        return 'plugin_torigoya_balloon_in_battle_mv';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    collectSourceCatalog() {
        return { entries: [] };
    }
    async collectAdditionalTexts() {
        for (const file of ['Actors', 'Enemies']) {
            for (const record of await readOriginalPluginJson(file))
                for (const match of record?.note?.matchAll(/<Speech\/[^:>]+:([^>]+)>/gi) || []) {
                    // The plugin uses backslash-escaped commas, then trims each variant.
                    for (const raw of match[1].match(/(?:\\,|[^,])+/g) || []) {
                        const speech = raw.replace(/\\,/g, ',').trim();
                        const parts = speech.split('\\1');
                        const text = parts.join('\\COT[0]');
                        if (this.isUsableText(text))
                            this.entries.set(text, {
                                text,
                                cacheType: 'message',
                                ...(parts.length > 1 ? { parts } : {}),
                            });
                    }
                }
        }
    }
    enablePluginTranslation() {
        const prototype = window.Torigoya?.BalloonInBattle?.Window_Balloon?.prototype;
        if (!prototype?.setSpeech) return false;
        const translator = this;
        const original = prototype.setSpeech;
        prototype.setSpeech = function (text) {
            return original.call(
                this,
                translator.resolveText(text, translator.getRuntime(), 0, false)
            );
        };
        return true;
    }
}
