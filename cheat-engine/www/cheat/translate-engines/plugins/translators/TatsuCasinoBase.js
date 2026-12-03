import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalUiPlugins } from './MyGameTextCatalog.js';
import { walkNestedJsonLike, parseJsonSafely } from './TranslatorHelpers.js';
import { readJavaScriptLiteralData } from './JavaScriptTextCatalog.js';

/** Shared presentation catalog for Tatsu's MV/MZ casino games. Card/reel IDs,
 * coin variables, payout logic and image filenames are never translated.
 */
export class TatsuCasinoBase extends SourceTextCatalogTranslator {
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    addCasinoText(text, entry = {}) {
        if (!this.isUsableText(text)) return;
        if (parseJsonSafely(text, text) !== text) return;
        const parts = text.split(/%[ds]/);
        if (parts.length > 1) {
            text = parts
                .map((part, index) => (index ? `\\COT[${index - 1}]${part}` : part))
                .join('');
            entry = { ...entry, parts };
        }
        this.entries.set(text, { ...entry, text });
    }
    collectSourceCatalog(source) {
        for (const entry of this.extractCatalog(source).entries)
            this.addCasinoText(entry.text, entry);
        const names = [...source.matchAll(/\b(?:const|let|var)\s+(TATSU_\w*MSG\w*)\s*=/g)].map(
            (match) => match[1]
        );
        for (const text of Object.values(readJavaScriptLiteralData(source, names).bindings))
            this.addCasinoText(text);
        return { entries: [] };
    }
    async collectAdditionalTexts() {
        for (const plugin of await readOriginalUiPlugins(this.getPluginAliases()))
            walkNestedJsonLike(plugin.parameters, (value, { path }) => {
                const field = [...path].reverse().find((part) => !/^\d+$/.test(part)) || '';
                if (
                    /(?:message\d*|infoStr|Language(?:List)?|role|roleName|roleStr|name|text)$/i.test(
                        field
                    )
                )
                    this.addCasinoText(value);
            });
    }

    enablePluginTranslation() {
        const prototype = window.Window_Base?.prototype;
        if (!prototype?.textWidth) return false;
        if (!super.enablePluginTranslation()) return false;
        // Private casino windows size themselves from the text before drawing it.
        this.hookDrawing(prototype, 'textWidth');
        return true;
    }
}
