import { collectScriptVariableAssignments } from './ScriptVariableAssignments.js';
import { DisplayVariableCatalogTranslator } from './DisplayVariableCatalogTranslator.js';
import { readOriginalPluginEventLists } from './translators/TranslatorHelpers.js';
import {
    isIdentifierFragment,
    normalizeDisplaySourceText,
    hasDisplayTextContent,
} from './DisplaySourceText.js';

/** Original variable expressions, resolved only inside a plugin's text renderer. */
export class PluginDisplayVariables extends DisplayVariableCatalogTranslator {
    constructor(owner) {
        super();
        this.owner = owner;
        this.nameSources = new Map();
    }
    getPluginName() {
        return this.owner.getPluginName();
    }
    getCacheType() {
        return this.owner.getCacheType();
    }
    getCatalogCacheTypes() {
        return [
            this.getCacheType(),
            'variable_value',
            ...(this.owner.findPluginEntry('DTextPicture')?.status ? ['plugin_dtext'] : []),
            'item_name',
            'armor_name',
            'weapon_name',
        ];
    }
    getSourcePluginNames() {
        return [];
    }
    isUsableText(value) {
        return super.isUsableText(value) && hasDisplayTextContent(value);
    }
    shouldScanEventData() {
        return false;
    }
    async collectAdditionalTexts() {
        if (!this.displayVariables.size) return;
        for (const list of await readOriginalPluginEventLists()) {
            for (const command of list || [])
                if (command.code === 122) this.assignments.push(command.parameters);
            this.assignments.push(...collectScriptVariableAssignments(list));
        }
        await this.collectVariableTexts();
        for (const entry of [...this.entries.values()]) {
            const text = normalizeDisplaySourceText(entry.text).replace(/\n$/, '');
            this.entries.delete(entry.text);
            if (!this.isUsableText(text)) continue;
            this.entries.set(text, {
                ...entry,
                text,
                ...(entry.parts
                    ? {
                          parts: entry.parts.map((part) => normalizeDisplaySourceText(part)),
                      }
                    : {}),
            });
            if (entry.parts && entry.text.endsWith('\n'))
                this.entries.get(text).parts[this.entries.get(text).parts.length - 1] = this.entries
                    .get(text)
                    .parts.slice(-1)[0]
                    .replace(/\n$/, '');
        }
        // DynamicDatabase's native getter decodes doubled escape prefixes once.
        for (const entry of [...this.entries.values()]) {
            if (!entry.cacheType?.endsWith('_name')) continue;
            const canonical = this.owner.findPluginEntry('DynamicDatabase')?.status
                ? entry.text.replace(/\\\\/g, '\\')
                : entry.text;
            this.entries.delete(entry.text);
            this.entries.set(canonical, { ...entry, text: canonical });
            const plain = canonical.replace(/^\\I\[\d+\]/i, '');
            if (plain !== canonical) this.nameSources.set(plain, { ...entry, text: canonical });
        }
    }
    resolveText(text, runtime, depth = 0, allowFragments = true) {
        if (typeof text !== 'string' || !this.isRuntimeTranslationActive(runtime)) return text;
        const complete = super.resolveText(text, runtime, depth, false);
        if (complete !== text) return complete;
        if (text.includes('\n')) {
            const rows = text
                .split('\n')
                .map((line) =>
                    this.resolveText(line, runtime, depth, allowFragments).replace(/\n$/, '')
                );
            const rendered = rows.join('\n');
            if (rendered !== text) return rendered;
        }
        let source = text;
        for (const [plain, entry] of this.nameSources) {
            if (!source.includes(plain)) continue;
            const translated = this.resolveRuntimeTranslation(
                entry.text,
                runtime,
                entry.cacheType,
                { harvestMissing: false }
            );
            if (translated !== entry.text)
                source = source.replaceAll(plain, (match, index) => {
                    if (isIdentifierFragment(source, index, match)) return match;
                    return translated.replace(/^\\I\[\d+\]/i, '');
                });
        }
        return source !== text ? source : super.resolveText(text, runtime, depth, allowFragments);
    }

    withDisplay(callback) {
        const variables = window.$gameVariables;
        if (!variables || this.displayDepth || !this.isRuntimeTranslationActive())
            return callback();
        const original = variables.value;
        const descriptor = Object.getOwnPropertyDescriptor(variables, 'value');
        const catalog = this;
        variables.value = function (id) {
            const value = original.call(this, id);
            if (typeof value !== 'string' || !catalog.displayVariables.has(id)) return value;
            const escape = String.fromCharCode(27);
            const source = value.replaceAll(escape, '\\');
            const translated = catalog.resolveText(source, catalog.getRuntime());
            // Variable expansion happens after the native backslash conversion.
            // Leave misses untouched and return renderer-ready escapes on a hit.
            return translated === source
                ? value
                : translated.replaceAll('\\', escape).replaceAll(escape + escape, '\\');
        };
        this.displayDepth = 1;
        try {
            return callback();
        } finally {
            if (descriptor) Object.defineProperty(variables, 'value', descriptor);
            else delete variables.value;
            this.displayDepth = 0;
        }
    }
}
