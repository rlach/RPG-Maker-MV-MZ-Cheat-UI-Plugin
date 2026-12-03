import { ensureRootWindowStateValue } from '../../js/RootWindowState.js';
import { SourceTextCatalogTranslator } from '../plugins/SourceTextCatalogTranslator.js';

/** Core-owned catalog adapter; it uses system cache keys rather than plugin scanning. */
class EquipmentCaptionCatalog extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'CoreEquipmentCaptions';
    }
    getCacheType() {
        return 'equipType';
    }
}

/** Resolve hardcoded status equipment captions through the canonical system array cache. */
export function installEquipmentCaptionDrawing(system) {
    const prototype = typeof window === 'undefined' ? null : window.Window_Status?.prototype;
    if (!prototype?.drawText || !Array.isArray(system?.equipTypesOriginal)) return;
    const catalogs = ensureRootWindowStateValue(
        '__CHEAT_EQUIPMENT_CAPTION_CATALOGS__',
        () => new WeakMap()
    );
    let catalog = catalogs.get(prototype);
    if (!catalog) {
        catalog = new EquipmentCaptionCatalog();
        catalog.hookDrawing(prototype, 'drawText');
        catalogs.set(prototype, catalog);
    }
    catalog.entries.clear();
    for (const text of system.equipTypesOriginal)
        if (typeof text === 'string' && text)
            catalog.entries.set(text, { text, cacheType: 'equipType' });
    return catalog;
}
