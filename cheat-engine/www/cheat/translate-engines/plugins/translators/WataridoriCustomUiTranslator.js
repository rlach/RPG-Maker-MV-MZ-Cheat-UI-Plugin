import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { hookCatalogWindowNames } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginJson } from './TranslatorHelpers.js';
import { readUiSourceMetadata, collectWataridoriTable } from './WataridoriUiSources.js';
import { TAG_TYPE, TAG_STYLE } from '../../ai-engine/constants.js';

const PLUGINS = [
    'Wataridori_Core',
    'Wataridori_Window',
    'Wataridori_SeamlessBattleSystem',
    ...[
        'Title',
        'Menu',
        'Item',
        'Skill',
        'Equip',
        'Shop',
        'Tyougou',
        'Infomation',
        'Zukan',
        'Story',
        'Diary',
        'Map',
        'SaveAndLoad',
    ].map((name) => 'Scene_Original_' + name),
];
const METHODS = ['drawText', 'drawTextEx', 'textWidth', 'convertEscapeCharacters'];

/** Wataridori's author-written MV UI family, v1.0 / 2018-03-06 and RJ262401 build.
 * Source scripts and declared Text_* tables supply labels, books, journals and
 * synthesis conversations. Only presentation changes; IDs and save data stay native.
 */
export class WataridoriCustomUiTranslator extends SourceTextCatalogTranslator {
    constructor() {
        super();
        this.windowNames = [];
        this.tables = new Set();
    }
    getPluginName() {
        return 'Wataridori_Core';
    }
    getPluginAliases() {
        return PLUGINS;
    }
    getPluginLabel() {
        return 'Wataridori Custom Menus';
    }
    getCacheType() {
        return 'plugin_wataridori_ui';
    }
    shouldScanEventData() {
        return false;
    }
    collectSourceCatalog(source) {
        const metadata = readUiSourceMetadata(source);
        const newWindows = metadata.windows.filter((name) => !this.windowNames.includes(name));
        this.windowNames.push(...newWindows);
        for (const table of metadata.tables) this.tables.add(table);
        // Global constructors can override drawTextEx. Closure-local overrides
        // still pass through the scoped base convertEscapeCharacters hook.
        for (const name of newWindows) {
            const prototype = window[name]?.prototype;
            for (const method of METHODS)
                if (
                    prototype &&
                    Object.prototype.hasOwnProperty.call(prototype, method) &&
                    typeof prototype[method] === 'function'
                )
                    this.hookDrawing(prototype, method);
        }
        const catalog = super.collectSourceCatalog(source);
        catalog.entries = catalog.entries.filter((entry) => !/^(.)\1{3,}$/u.test(entry.text));
        return catalog;
    }
    async collectAdditionalTexts() {
        for (const table of this.tables)
            collectWataridoriTable(table, await readOriginalPluginJson(table), this.entries);
        const names = new Set(
            (await readOriginalPluginJson('Actors')).filter(Boolean).map((actor) => actor.name)
        );
        for (const entry of this.entries.values())
            if (!entry.cacheType && names.has(entry.text)) entry.cacheType = 'actor_name';
    }
    enablePluginTranslation() {
        if (!hookCatalogWindowNames(this, this.windowNames, METHODS)) return false;
        if (this.findPluginEntry('Improvement_DrawText')?.status)
            this.registerPluginCustomTags(
                ['M', 'N', 'L', 'R'].map((tagSymbol) => ({
                    tagSymbol,
                    description: 'Wataridori message presentation control',
                    type: TAG_TYPE.WITHOUT_PARAMETER,
                    style: TAG_STYLE.ESCAPE,
                    requiredConsistency: true,
                    reservedWidth: 0,
                }))
            );
        this.scanPromise ??= this.buildCatalog();
        this.scanPromise.catch((error) =>
            console.error('[WataridoriCustomUiTranslator] Source hydration failed', error)
        );
        return true;
    }
}
