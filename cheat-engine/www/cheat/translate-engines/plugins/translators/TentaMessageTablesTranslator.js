import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { hasDisplayTextContent } from '../DisplaySourceText.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

/** T-E Mes (MV, unversioned): the registered message tables supply variable-driven dialogue. */
export class TentaMessageTablesTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'T_E_mes';
    }

    getCacheType() {
        return 'message_portrait';
    }

    async buildCatalog() {
        const plugin = this.findPluginEntry(this.getPluginName());
        const manifest = await fetch(`js/plugins/${plugin.name}.js`);
        if (!manifest.ok) throw new Error(`Cannot read ${plugin.name}: ${manifest.status}`);
        const files = new Set(
            Array.from(
                (await manifest.text()).matchAll(/\bsrc\s*:\s*['"]\.\.\/mes\/([\w-]+\.json)['"]/g),
                (match) => match[1]
            )
        );
        if (!files.size) throw new Error('No T-E Mes dialogue tables found');

        const tables = await Promise.all(
            [...files].map(async (file) => {
                const response = await fetch(`mes/${file}`);
                if (!response.ok) throw new Error(`Cannot read mes/${file}: ${response.status}`);
                const rows = parseJsonSafely(await response.text());
                if (!Array.isArray(rows)) throw new Error(`Invalid dialogue table mes/${file}`);
                return rows;
            })
        );
        for (const rows of tables) {
            for (const row of rows) {
                const text = row?.me;
                if (this.isUsableText(text) && hasDisplayTextContent(text))
                    this.entries.set(text, { text });
            }
        }
    }

    getCatalogCacheTypes() {
        return [this.getCacheType(), 'message'];
    }

    enablePluginTranslation() {
        const prototype = window.Window_Message?.prototype;
        const original = prototype?.convertEscapeCharacters;
        if (!original) return false;
        const translator = this;
        prototype.convertEscapeCharacters = function (text, ...args) {
            const runtime = translator.getRuntime();
            if (typeof text !== 'string' || !translator.isRuntimeTranslationActive(runtime))
                return original.call(this, text, ...args);
            const prepared = text.replace(/(\\+)v\[(\d+)\]/gi, (token, escapes, id) => {
                if (escapes.length % 2 === 0) return token;
                const source = window.$gameVariables.value(Number(id));
                if (!translator.entries.has(source)) return token;
                const translated = translator.resolveRuntimeTranslation(
                    source,
                    runtime,
                    translator.getCatalogCacheTypes()
                );
                return translated === source ? token : escapes.slice(1) + translated;
            });
            return original.call(this, prepared, ...args);
        };
        this.precomputeCounts().catch((error) =>
            console.error(`[${this.getPluginName()}] Dialogue scan failed`, error)
        );
        return true;
    }
}
