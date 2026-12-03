import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import {
    readOriginalPluginParameters,
    readOriginalPluginJson,
    createPositionalFormatCatalogEntry,
} from './TranslatorHelpers.js';

/** YEP_ItemCore v1.04 (MV). UI labels and independent-item presentation resolve
 * original database names/descriptions in their standard namespaces. Saved item
 * instances, affixes, IDs and logic-owned fields are never rewritten.
 */
export class YepItemCoreTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'YEP_ItemCore';
    }
    getCacheType() {
        return 'plugin_yep_item_core';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters(this.getPluginAliases());
        for (const [field, text] of Object.entries(parameters))
            if (
                /^(?:Recovery Format|Add State|Add Buff|Remove State|Remove Buff|Use Command|Carry Format)$/.test(
                    field
                ) &&
                this.isUsableText(text)
            ) {
                const entry = createPositionalFormatCatalogEntry(text);
                this.entries.set(entry.text, entry);
            }
        for (const [file, type] of [
            ['Items', 'item'],
            ['Weapons', 'weapon'],
            ['Armors', 'armor'],
        ])
            for (const item of await readOriginalPluginJson(file))
                for (const field of ['name', 'description']) {
                    const text = item?.[field];
                    if (this.isUsableText(text))
                        this.entries.set(text, { text, cacheType: `${type}_${field}` });
                }
    }
    enablePluginTranslation() {
        return enableScopedCatalogDrawing(
            this,
            [
                'Window_ItemStatus',
                'Window_ItemInfo',
                'Window_ItemActionCommand',
                'Window_ItemList',
                'Window_EquipSlot',
                'Window_EquipItem',
                'Window_Help',
                'Window_ShopBuy',
                'Window_ShopSell',
                'Window_ShopStatus',
                'Window_Status',
            ],
            ['drawText', 'drawTextEx', 'textWidth', 'convertEscapeCharacters']
        );
    }
}
