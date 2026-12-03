import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
/** Author-modified AltMenuScreen_custom (MV, Yoji Ojima layout). Source-owned
 * menu captions only; actor data, experience values and gauges stay native. */
export class AltMenuScreenCustomTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'AltMenuScreen_custom';
    }
    getCacheType() {
        return 'plugin_alt_menu_screen_custom';
    }
    shouldScanEventData() {
        return false;
    }
    enablePluginTranslation() {
        return enableScopedCatalogDrawing(
            this,
            ['Window_MenuStatus', 'Window_MenuCommand'],
            ['drawText', 'drawTextEx', 'textWidth']
        );
    }
}
