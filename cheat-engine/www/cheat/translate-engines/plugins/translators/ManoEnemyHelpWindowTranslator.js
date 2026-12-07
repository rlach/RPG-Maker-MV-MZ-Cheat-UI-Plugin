import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters, readOriginalPluginJson } from './TranslatorHelpers.js';

/** Mano_EnemyHelpWindow v1.0 (MV, 2017-07-16): private Window_EenmyHelp.
 * Labels and their measurements use plugin entries; element names retain the
 * standard element namespace. Rates, hidden-state rules and icon IDs stay native. */
export class ManoEnemyHelpWindowTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'Mano_EnemyHelpWindow';
    }
    getCacheType() {
        return 'plugin_mano_enemy_help_window';
    }
    getSourcePluginNames() {
        return [];
    }
    shouldScanEventData() {
        return false;
    }
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters(this.getPluginAliases());
        for (const field of ['WeakName', 'ResistanceName']) {
            const text = parameters[field];
            if (typeof text === 'string' && text.trim()) this.entries.set(text, { text });
        }
        const system = await readOriginalPluginJson('System');
        if (!Array.isArray(system.elements)) throw new Error('Invalid enemy-help element source');
        this.elementNames = new Set(
            system.elements.filter((text) => typeof text === 'string' && text.trim())
        );
        for (const text of this.elementNames)
            if (!this.entries.has(text)) this.entries.set(text, { text, cacheType: 'element' });
    }
    isDisplayFragment(text) {
        return this.elementNames?.has(text) || super.isDisplayFragment(text);
    }
    enablePluginTranslation() {
        return enableScopedCatalogDrawing(this, ['Window_EenmyHelp'], ['drawText', 'textWidth']);
    }
}
