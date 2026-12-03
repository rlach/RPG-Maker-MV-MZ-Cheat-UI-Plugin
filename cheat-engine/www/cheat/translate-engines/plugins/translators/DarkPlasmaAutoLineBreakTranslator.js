import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { registerTextLayoutProvider } from '../../../js/translation-runtime/TextLayoutProviders.js';

/** DarkPlasma_AutoLineBreak: expose the plugin's native right boundary.
 * Supported: 1.4.1 (MZ, lineWidth) and 1.0.1 (MV, lineBreakWidth).
 * No text is rewritten; the active window's ignore/enable state is respected.
 */
export class DarkPlasmaAutoLineBreakTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'DarkPlasma_AutoLineBreak';
    }
    collectUntranslated() {
        return [];
    }
    enablePluginTranslation() {
        const prototype = window.Window_Base?.prototype;
        const boundaryMethod =
            typeof prototype?.lineWidth === 'function' ? 'lineWidth' : 'lineBreakWidth';
        if (
            typeof prototype?.[boundaryMethod] !== 'function' ||
            typeof prototype?.isAutoLineBreakEnabled !== 'function'
        )
            return false;
        registerTextLayoutProvider(
            this.getPluginName(),
            ({ window: target, type, geometry, root }) => {
                if (!target?.isAutoLineBreakEnabled()) return null;
                const start =
                    type === 'description'
                        ? root.Utils?.RPGMAKER_NAME === 'MV'
                            ? target.textPadding()
                            : target.baseTextRect().x
                        : 0;
                return { width: Math.min(geometry.width, target[boundaryMethod]() - start) };
            }
        );
        return true;
    }
}
