import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalPluginParameters, walkNestedJsonLike } from './TranslatorHelpers.js';

/** NUUN_OptionEx v1.3.2 (MZ): categories, option labels, value lists and
 * keyboard/gamepad configuration labels. Symbols and saved config stay original.
 * Scoped source-catalog drawing hooks also cover built-in ON/OFF/reset captions.
 */
export class NuunOptionExTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'NUUN_OptionEx';
    }
    getCacheType() {
        return 'plugin_nuun_option_ex';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters(this.getPluginAliases());
        walkNestedJsonLike(parameters, (text, { path }) => {
            const field = [...path].reverse().find((part) => !/^\d+$/.test(part));
            if (['OptionName', 'OptionsStringList'].includes(field) && this.isUsableText(text))
                this.entries.set(text, { text });
        });
    }
    enablePluginTranslation() {
        const prototype = window.Window_Base?.prototype;
        if (
            typeof prototype?.drawText !== 'function' ||
            typeof prototype?.drawTextEx !== 'function'
        )
            return false;
        for (const method of ['drawText', 'drawTextEx']) {
            const original = prototype[method];
            this.hookDrawing(prototype, method);
            const translated = prototype[method];
            prototype[method] = function (...args) {
                // Value captions such as ON/OFF must not replace substrings in
                // unrelated dialogue or menus. Category windows are closure-local.
                return /^(?:Window_Options|Window_CategoryOptions)$/.test(this.constructor?.name)
                    ? translated.apply(this, args)
                    : original.apply(this, args);
            };
        }
        this.precomputeCounts().catch((error) =>
            console.error('[NuunOptionExTranslator] Source scan failed', error)
        );
        return true;
    }
}
