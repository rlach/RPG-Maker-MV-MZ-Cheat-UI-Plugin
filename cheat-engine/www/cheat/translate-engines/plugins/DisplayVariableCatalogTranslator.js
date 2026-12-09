import { createDisplayReferenceCatalogEntry } from './translators/TranslatorHelpers.js';
import { SourceTextCatalogTranslator } from './SourceTextCatalogTranslator.js';
import { completeDisplayCatalogEntries } from './DisplaySourceText.js';
import {
    extractJavaScriptTextCatalog,
    readJavaScriptLiteralData,
} from './translators/JavaScriptTextCatalog.js';

export class DisplayVariableCatalogTranslator extends SourceTextCatalogTranslator {
    constructor() {
        super();
        this.displayVariables = new Set();
        this.assignments = [];
    }
    collectDisplayReferences(text) {
        for (const match of String(text || '').matchAll(/\\v\[(\d+)\]/gi))
            this.displayVariables.add(Number(match[1]));
    }
    collectCommandTexts(list = []) {
        for (const command of list || []) {
            const p = command.parameters;
            if (command.code === 122) this.assignments.push(p);
            if ([401, 108, 408].includes(command.code)) this.collectDisplayReferences(p[0]);
            if (command.code === 357 && ['TextPicture', 'DTextPicture'].includes(p[0]))
                this.collectDisplayReferences(p[3]?.text);
        }
    }
    async collectVariableTexts() {
        let changed = true;
        while (changed) {
            changed = false;
            for (const [start, end, , type, value] of this.assignments) {
                if (![...this.displayVariables].some((id) => id >= start && id <= end)) continue;
                const references =
                    type === 1
                        ? [Number(value)]
                        : type === 4
                          ? [...String(value).matchAll(/\$gameVariables\.value\((\d+)\)/g)].map(
                                (match) => Number(match[1])
                            )
                          : [];
                for (const id of references) {
                    if (!this.displayVariables.has(id)) {
                        this.displayVariables.add(id);
                        changed = true;
                    }
                }
            }
        }
        const databases = new Set();
        for (const [start, end, , type, value] of this.assignments) {
            if (type !== 4 || ![...this.displayVariables].some((id) => id >= start && id <= end))
                continue;
            for (const match of String(value).matchAll(/\$data(Armors|Items|Actors)\[/g))
                databases.add(match[1]);
        }
        for (const database of databases) {
            const response = await fetch(`data/${database}.json`);
            if (!response.ok) throw new Error(`Cannot read ${database}: ${response.status}`);
            for (const item of await response.json()) {
                for (const field of ['name', 'description']) {
                    const text = item?.[field];
                    if (this.isUsableText(text))
                        this.entries.set(text, {
                            text,
                            cacheType: `${database.slice(0, -1).toLowerCase()}_${field}`,
                        });
                }
            }
        }
        const composites = [];
        const literals = new Map();
        for (const [start, end, operation, type, expression] of this.assignments) {
            if (type !== 4) continue;
            const ids = [...this.displayVariables].filter((id) => id >= start && id <= end);
            if (!ids.length) continue;
            const value = readJavaScriptLiteralData(`const display = ${expression}`, ['display'])
                .bindings.display;
            for (const id of ids) {
                const next =
                    typeof value === 'string'
                        ? operation === 0
                            ? value
                            : operation === 1 && literals.has(id)
                              ? literals.get(id) + value
                              : null
                        : null;
                if (next === null) literals.delete(id);
                else {
                    literals.set(id, next);
                    if (operation === 1) composites.push([id, id, 0, 4, JSON.stringify(next)]);
                }
            }
        }
        for (const [start, end, , type, value] of [...this.assignments, ...composites]) {
            if (type !== 4 || ![...this.displayVariables].some((id) => id >= start && id <= end))
                continue;
            const catalog = extractJavaScriptTextCatalog(`const display = ${value}`);
            for (const entry of completeDisplayCatalogEntries(catalog.entries)) {
                const formatted = entry.parts
                    ? entry
                    : createDisplayReferenceCatalogEntry(entry.text);
                this.entries.set(formatted.text, formatted);
            }
        }
    }
}
