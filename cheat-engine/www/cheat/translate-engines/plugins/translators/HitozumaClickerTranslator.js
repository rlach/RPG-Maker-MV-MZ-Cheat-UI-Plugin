import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { getCatalogDrawingContext } from '../CatalogDrawingContext.js';
import { readOriginalPluginParameters, readOriginalPluginEventLists } from './TranslatorHelpers.js';

/** Author-written Hitozuma clicker/Osawari suite (RJ01778821, installed MZ build).
 * Catalog original tables and display expressions; keep variables and saves native. */
export class HitozumaClickerTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'HitozumaDifficulty';
    }
    getPluginAliases() {
        return [
            'HitozumaDifficulty',
            'AppMenu',
            'AppShopScene',
            'ClickerUpgrade',
            'OsawariPlus',
            'OsawariHUD',
            'HitozumaExpBar',
            'HitozumaWindow',
            'HitozumaMobRecall',
        ];
    }
    getPluginLabel() {
        return 'Hitozuma clicker UI and reactions';
    }
    getCacheType() {
        return 'plugin_hitozuma_clicker';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {
        /* Read authored parameters below, not live localized objects. */
    }
    collectSourceCatalog(source) {
        const catalog = super.collectSourceCatalog(source);
        // A short particle between arbitrary captures must never match dialogue.
        catalog.entries = catalog.entries.filter(
            (entry) =>
                !entry.parts ||
                entry.parts[0].replace(/[\p{P}\p{S}\s]/gu, '') ||
                entry.parts.slice(-1)[0].replace(/[\p{P}\p{S}\s]/gu, '') ||
                entry.parts.join('').length > 3
        );
        return catalog;
    }
    async collectAdditionalTexts() {
        for (const name of this.getSourcePluginNames()) {
            if (this.findPluginEntry(name)?.status)
                super.collectParameterTexts(await readOriginalPluginParameters([name]));
        }
        for (const list of await readOriginalPluginEventLists()) {
            for (let index = 0; index < list.length; index++) {
                const command = list[index];
                let script;
                if (command.code === 355) {
                    script = command.parameters[0];
                    while (list[index + 1]?.code === 655)
                        script += '\n' + list[++index].parameters[0];
                    if (!/\$bossData|\b(?:OSW|Upg|HzDiff)\b/.test(script)) continue;
                } else if (command.code === 122) {
                    const [start, end, , , value] = command.parameters;
                    if (
                        ![28, 37, 57].some((id) => id >= start && id <= end) ||
                        command.parameters[3] !== 4 ||
                        typeof value !== 'string'
                    )
                        continue;
                    script = value;
                } else continue;
                const catalog = this.collectSourceCatalog(script);
                for (const entry of catalog.entries)
                    if (!this.entries.has(entry.text)) this.entries.set(entry.text, entry);
            }
        }
    }
    compileSourceEntries() {
        super.compileSourceEntries();
        this.unwrappedSources = new Map();
        for (const entry of this.entries.values()) {
            if (entry.parts) continue;
            const key = entry.text.replace(/\n/g, '');
            this.unwrappedSources.set(
                key,
                this.unwrappedSources.has(key) && this.unwrappedSources.get(key) !== entry.text
                    ? null
                    : entry.text
            );
        }
    }
    resolvePictureText(text) {
        const runtime = this.getRuntime();
        if (typeof text !== 'string' || !this.isRuntimeTranslationActive(runtime)) return text;
        const source = text.split('\x1b').join('\\');
        const canonical = this.entries.has(source)
            ? source
            : this.unwrappedSources?.get(source.replace(/\n/g, ''));
        const translated = canonical
            ? this.resolveText(canonical, runtime)
            : source
                  .split('\n')
                  .map((line) => this.resolveText(line, runtime))
                  .join('\n');
        if (translated === (canonical || source)) return text;
        return translated.split('\\').join('\x1b');
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        this.hookDrawing(window.Window_Base.prototype, 'textWidth');
        const prototype = window.Game_Picture?.prototype;
        if (prototype?.getDText) {
            const original = prototype.getDText;
            const translator = this;
            prototype.getDText = function (...args) {
                const source = original.apply(this, args);
                if (getCatalogDrawingContext().depth) return source;
                return translator.resolvePictureText(source);
            };
        }
        return true;
    }
}
