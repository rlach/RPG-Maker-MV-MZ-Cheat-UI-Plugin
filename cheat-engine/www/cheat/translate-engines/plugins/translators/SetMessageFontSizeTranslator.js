import { registerCatalogTextNormalizer } from '../CatalogDrawingContext.js';
import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { registerTextLayoutProvider } from '../../../js/translation-runtime/TextLayoutProviders.js';

/** SetMessageFontSize (MV/MZ) and its renamed fontsize variant (MZ, fixed 48px).
 * Both prepend a font-size command to each Game_Message.add line. Canonical
 * message keys remain the authored event text; injected formatting is restored
 * only when displaying a cached translation. Geometry uses the injected font size
 * and native glyph metrics/font steps. Help/menu fonts are unaffected.
 * There are no additional MT strings.
 */
const FS_LINE_PREFIX_RE = /(^|\n)\\FS\[\d+\]/g;

export class SetMessageFontSizeTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'SetMessageFontSize';
    }
    getPluginAliases() {
        return [this.getPluginName(), 'fontsize'];
    }
    collectUntranslated() {
        return [];
    }
    getCachedCountsSync() {
        return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
    }
    resolveMessageCacheSourceText({ text, mode } = {}) {
        if (mode === 'collection' || typeof text !== 'string') return null;
        const stripped = text.replace(FS_LINE_PREFIX_RE, '$1');
        return stripped === text ? null : stripped;
    }
    enablePluginTranslation() {
        registerCatalogTextNormalizer(this.getPluginName(), (text) => {
            const stripped = text.replace(FS_LINE_PREFIX_RE, '$1');
            const prefix = text.match(/^\\FS\[\d+\]/)?.[0];
            return prefix && stripped !== text
                ? {
                      text: stripped,
                      restore: (translated) =>
                          translated
                              .split('\n')
                              .map((line) => (line.startsWith(prefix) ? line : prefix + line))
                              .join('\n'),
                  }
                : null;
        });
        // These variants use a literal prefix in Game_Message.add. Reading its
        // function source avoids executing add() or changing the real message.
        // A live prefix also supports later changes to the injected font size.
        const configuredSize = Number(
            window.Game_Message?.prototype.add?.toString().match(/\\FS\[(\d+)\]/)?.[1]
        );
        registerTextLayoutProvider(this.getPluginName(), ({ type, geometry, root }) => {
            if (!['message', 'message_portrait'].includes(type)) return null;
            const liveSize = Number(root.$gameMessage?._texts?.[0]?.match(/^\\FS\[(\d+)\]/)?.[1]);
            const size = liveSize > 0 ? liveSize : configuredSize;
            if (!Number.isFinite(size) || size <= 0) return null;
            return {
                font: {
                    ...geometry.font,
                    baseFontSize: size,
                    digitWidth: geometry.font.measureGlyph('0', size),
                    measureGlyph: (character, fontSize = size) =>
                        geometry.font.measureGlyph(character, fontSize),
                },
            };
        });
        const runtime = this.getRuntime();
        const original = runtime.replaceMessageText;
        runtime.replaceMessageText = function (text) {
            const prefix = window.$gameMessage?._texts?.[0]?.match(/^\\FS\[\d+\]/)?.[0];
            if (prefix && typeof text === 'string')
                text = text
                    .split('\n')
                    .map((line) => (line.startsWith(prefix) ? line : prefix + line))
                    .join('\n');
            return original.call(this, text);
        };
        return true;
    }
}
