import { displayLabelRuns } from '../DisplaySourceText.js';
import { readExtendedNotes } from './SoRExtendedNotes.js';
import { DisplayVariableCatalogTranslator } from '../DisplayVariableCatalogTranslator.js';
import { createDisplayReferenceCatalogEntry, parseJsonSafely } from './TranslatorHelpers.js';

/** VisuStella Common Event Menu MZ: inline/multiline display comments,
 * aliases and Extra Description panels. Conditions remain native code.
 */
export class VisuCommonEventMenuTranslator extends DisplayVariableCatalogTranslator {
    getPluginName() {
        return 'VisuMZ_2_CommonEventMenu';
    }
    getSourcePluginNames() {
        return [];
    }
    getCacheType() {
        return 'plugin_visu_common_event_menu';
    }
    shouldScanEventData() {
        return false;
    }
    addDisplayText(text) {
        if (!this.isUsableText(text)) return;
        this.collectDisplayReferences(text);
        this.displaySources.push(text);
        for (const line of [text, ...text.split(/<br>|\n/i)]) {
            if (!this.isUsableText(line)) continue;
            const entry = createDisplayReferenceCatalogEntry(line);
            // An escape reference alone is not a translatable sentence.
            if (
                entry.parts &&
                !entry.parts
                    .join('')
                    .replace(/\\[A-Za-z{}]+(?:\[\d+\])?|<[^>]*>/g, '')
                    .trim()
            )
                continue;
            this.entries.set(entry.text, entry);
        }
    }
    async collectAdditionalTexts() {
        this.displaySources = [];
        this.profileReferences = new Map();
        const response = await fetch('data/CommonEvents.json');
        if (!response.ok) throw new Error(`Cannot read CommonEvents: ${response.status}`);
        const annotations = new Map(
            (await readExtendedNotes(this, 'CommonEventsAnnotation')).map(({ id, text }) => [
                id,
                text,
            ])
        );
        for (const event of parseJsonSafely(await response.text(), [])) {
            this.collectCommandTexts(event?.list);
            const comments =
                annotations.get(event?.id) ??
                (event?.list || [])
                    .filter((c) => [108, 408].includes(c.code))
                    .map((c) => c.parameters[0])
                    .join('\n');
            if (!/<(?:Name:|Help|Sub|Extra Description)/i.test(comments)) continue;
            if (annotations.has(event.id)) {
                for (const match of comments.matchAll(
                    /<Name:\s*([^\n]*)>|<(Help|Sub|Extra Description \d+)>([\s\S]*?)<\/\2>/gi
                )) {
                    const content = match[1] ?? match[3];
                    for (const [, text] of displayLabelRuns(content)) {
                        if (this.isUsableText(text)) this.entries.set(text, { text });
                    }
                }
                continue;
            }
            this.addDisplayText(event.name);
            for (const match of comments.matchAll(/<Name:\s*([^\n]*)>/gi))
                this.addDisplayText(match[1]);
            for (const match of comments.matchAll(
                /<(Help(?: Description)?|Sub(?:text(?: Description)?)?|Extra Description \d+)>([\s\S]*?)<\/\1>/gi
            )) {
                this.addDisplayText(match[2]);
                this.addDisplayText(match[2].trim());
            }
        }
        await this.collectVariableTexts();
        let actors = [];
        // Profiles are expanded by PANDA after its first conversion pass.
        for (const [file, field, tag, type] of [
            ['Actors', 'profile', 'actor_profile', 'actor_profile'],
            ['Classes', 'description', 'actor_class_profile', 'class_description'],
            ['Items', 'description', 'item_desc', 'item_description'],
            ['Armors', 'description', 'armor_desc', 'armor_description'],
            ['Weapons', 'description', 'weapon_desc', 'weapon_description'],
        ]) {
            if (
                !this.displaySources.some((s) =>
                    file === 'Actors' || file === 'Classes'
                        ? /\\actor_(?:class_)?profile\[/i.test(s)
                        : s.toLowerCase().includes('\\' + tag + '[')
                )
            )
                continue;
            const result = await fetch(`data/${file}.json`);
            if (!result.ok) throw new Error(`Cannot read original ${file}`);
            const records = await result.json();
            if (file === 'Actors') actors = records;
            for (const record of records) {
                const text = record?.[field];
                if (this.isUsableText(text)) {
                    this.entries.set(text, { text, cacheType: type });
                    if (file !== 'Classes')
                        this.profileReferences.set(`${tag}:${record.id}`, { text, type });
                    else
                        for (const actor of actors)
                            if (actor?.classId === record.id)
                                this.profileReferences.set(`${tag}:${actor.id}`, { text, type });
                }
            }
        }
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        const prototype = window.Window_Base.prototype;
        const original = prototype.convertEscapeCharacters;
        const translator = this;
        prototype.convertEscapeCharacters = function (text) {
            const runtime = translator.getRuntime();
            const source = String(text).split(String.fromCharCode(27)).join('\\');
            const expanded = source.replace(
                /\\(actor_profile|actor_class_profile|item_desc|armor_desc|weapon_desc)\[(\d+)\]/gi,
                (tag, kind, id) => {
                    const reference = translator.profileReferences?.get(
                        `${kind.toLowerCase()}:${id}`
                    );
                    return reference
                        ? translator.resolveRuntimeTranslation(
                              reference.text,
                              runtime,
                              reference.type,
                              { harvestMissing: false, requireRuntimeTranslationActive: true }
                          )
                        : tag;
                }
            );
            const translated = translator.resolveText(expanded, runtime);
            return translator.resolveEscapeConvertedText(original.call(this, translated), runtime);
        };
        return true;
    }
}
