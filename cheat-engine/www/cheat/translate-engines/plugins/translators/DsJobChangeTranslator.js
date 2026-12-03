import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalUiPlugins } from './MyGameTextCatalog.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

/** dsJobChange v1.11.5 (MV), including MenuAlt01. Original class jobInfo
 * descriptions and menu captions are display text; class IDs, requirements,
 * formulas and battler asset names remain untouched.
 */
export class DsJobChangeTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'dsJobChange';
    }
    getPluginAliases() {
        return ['dsJobChange', 'dsJobChangeMenuAlt01'];
    }
    getPluginLabel() {
        return 'dsJobChange';
    }
    getCacheType() {
        return 'plugin_ds_job_change';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        for (const plugin of await readOriginalUiPlugins(this.getPluginAliases()))
            for (const key of ['Command Name', 'Optimize Equip Text']) {
                const text = plugin.parameters[key];
                if (this.isUsableText(text)) this.entries.set(text, { text });
            }
        const response = await fetch('data/Classes.json');
        if (!response.ok) throw new Error('Cannot read dsJobChange classes');
        for (const record of parseJsonSafely(await response.text(), []))
            for (const match of record?.note?.matchAll(/<jobInfo:([^>]+)>/gi) || []) {
                const text = match[1];
                this.entries.set(text, { text });
            }
    }
}
