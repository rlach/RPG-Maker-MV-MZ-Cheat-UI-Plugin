import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { hookCatalogWindowNames } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginJson } from './TranslatorHelpers.js';
import { readUiSourceMetadata, collectWataridoriTable } from './WataridoriUiSources.js';

/** KMS_ExtendStatusScene v0.2.0 (MV, 2016-12-24), including Wataridori's
 * additional captions and registered Text_Tips table. Standard builds without
 * that table do not read it. Status calculations and parameters remain native.
 */
export class KmsExtendStatusSceneTranslator extends SourceTextCatalogTranslator {
    constructor() {
        super();
        this.tables = new Set();
    }
    getPluginName() {
        return 'KMS_ExtendStatusScene';
    }
    getCacheType() {
        return 'plugin_kms_extend_status';
    }
    shouldScanEventData() {
        return false;
    }
    collectSourceCatalog(source) {
        for (const table of readUiSourceMetadata(source).tables) this.tables.add(table);
        return super.collectSourceCatalog(source);
    }
    collectParameterTexts(parameters) {
        for (const [field, text] of Object.entries(parameters || {}))
            if (/^Caption for /i.test(field) && this.isUsableText(text))
                this.entries.set(text, { text });
    }
    async collectAdditionalTexts() {
        for (const table of this.tables)
            collectWataridoriTable(table, await readOriginalPluginJson(table), this.entries);
    }
    enablePluginTranslation() {
        if (
            !hookCatalogWindowNames(
                this,
                ['Window_Status'],
                ['drawText', 'drawTextEx', 'textWidth']
            )
        )
            return false;
        this.scanPromise ??= this.buildCatalog();
        this.scanPromise.catch((error) =>
            console.error('[KmsExtendStatusSceneTranslator] Source hydration failed', error)
        );
        return true;
    }
}
