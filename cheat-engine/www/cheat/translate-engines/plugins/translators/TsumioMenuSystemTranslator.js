import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import {
    readOriginalPluginParameters,
    readOriginalPluginEventLists,
    parseJsonSafely,
    createDisplayReferenceCatalogEntry,
    createPositionalFormatCatalogEntry,
} from './TranslatorHelpers.js';

const FIELDS =
    /^(?:LocationChars|FortuneChars|CombatNumberChars|PlayTimeChars|Option[12](?:Contents)?|HelpText|現在地を表す文字列|所持金を表す文字列|戦闘回数を表す文字列|プレイ時間を表す文字列|オプション[12](?:の内容)?|ヘルプ用テキスト)$/;

/** TsumioMenuSystem v1.1.4 (MV). Original TMS commands and bilingual parameters;
 * anonymous closure-local windows are scoped by their plugin-owned render methods.
 * Chapter/tips storage, escape references and script option tokens remain original.
 */
export class TsumioMenuSystemTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'TsumioMenuSystem';
    }
    getCacheType() {
        return 'plugin_tsumio_menu_system';
    }
    shouldScanEventData() {
        return false;
    }
    collectSourceCatalog(source) {
        const catalog = super.collectSourceCatalog(source);
        // Parameter aliases and Debug.log payloads are not rendered labels.
        catalog.entries = catalog.entries
            .filter((entry) => ['回', 'EXP'].includes(entry.text))
            .map((entry) =>
                entry.text === '回' ? createPositionalFormatCatalogEntry('%1 回') : entry
            );
        return catalog;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters(this.getPluginAliases());
        for (const [field, value] of Object.entries(parameters)) {
            if (!FIELDS.test(field)) continue;
            const values = parseJsonSafely(value, value);
            for (const text of Array.isArray(values) ? values : [values])
                if (this.isUsableText(text) && !/^\[(?:Destination|Chronus.*)\]$/.test(text)) {
                    const entry = createDisplayReferenceCatalogEntry(text);
                    if (!entry.parts || entry.parts.join('').trim())
                        this.entries.set(entry.text, entry);
                }
        }
        for (const list of await readOriginalPluginEventLists())
            for (const command of list || []) {
                if (command.code !== 356) continue;
                const tokens = command.parameters[0].split(' ');
                if (tokens[0] !== 'TMS' || !/^set(?:ChapterName|Tips[12])$/.test(tokens[1]))
                    continue;
                const text = tokens
                    .slice(2)
                    .map((token) => token + ' ')
                    .join('');
                if (this.isUsableText(text)) this.entries.set(text, { text });
            }
    }
    enablePluginTranslation() {
        return enableScopedCatalogDrawing(
            this,
            (panel) =>
                ['drawChapterText', 'drawTipsText', 'drawInfoText'].some(
                    (method) => typeof panel[method] === 'function'
                ),
            ['drawText', 'drawTextEx', 'textWidth', 'convertEscapeCharacters']
        );
    }
}
