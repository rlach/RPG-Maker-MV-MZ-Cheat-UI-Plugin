import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { registerTextLayoutProvider } from '../../../js/translation-runtime/TextLayoutProviders.js';

/** ALT_WindowTextMove v1.0.2 (MV) offsets glyph/icon drawing without changing
 * newLineX or contentsWidth. Expose its positive X offset to cache-time geometry.
 * There are no translatable strings, and no game rendering methods are replaced.
 */
export class AltWindowTextMoveTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'ALT_WindowTextMove';
    }
    collectUntranslated() {
        return [];
    }
    enablePluginTranslation() {
        if (typeof window.Window_Message?.prototype.processNormalCharacter !== 'function')
            return false;
        const value = Number(this.findPluginEntry(this.getPluginName())?.parameters?.zahyou_X || 0);
        // Negative offsets may clip the beginning of a line; do not advertise
        // additional capacity merely because text is drawn outside its canvas.
        const offset = Number.isFinite(value) ? Math.max(0, value) : 0;
        registerTextLayoutProvider(this.getPluginName(), ({ type, geometry }) =>
            ['message', 'message_portrait'].includes(type)
                ? { inset: geometry.inset + offset }
                : null
        );
        return true;
    }
}
