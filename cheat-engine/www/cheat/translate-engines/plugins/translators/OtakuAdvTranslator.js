import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import {
    extractMessageEntryAt,
    extractScrollTextEntryAt,
} from '../../../js/EventCommandTraversal.js';
import { readJavaScriptLiteralData } from './JavaScriptTextCatalog.js';
import {
    readOriginalPluginParameters,
    readOriginalPluginEventLists,
    walkNestedJsonLike,
    createPositionalFormatCatalogEntry,
    parseJsonSafely,
} from './TranslatorHelpers.js';
import {
    OTAKU_DISPLAY_FIELD,
    hookOtakuPresentationWindows,
    hookOtakuTravelGuide,
    copyOtakuPresentation,
} from './OtakuUiPresentation.js';

/** OtakuADV 2.4.1 / OtakuUI 2.7.0 (MZ), including the author's UI extensions.
 * The first message line encodes portrait identity as name[expression]＾body.
 * Keep that identity native; scan bodies and speakers in the standard namespaces.
 * OtakuUI_Menu/Replay/SceneSelect: scan original commands and nested configuration,
 * translate presentation copies before private wrapping, ellipsis and layout routines.
 */
export function parseOtakuDialogue(text) {
    const match = /^(.+?)(\d*)＾([^\n]*)([\s\S]*)$/.exec(text);
    if (!match || !match[1].trim()) return null;
    return { speaker: match[1].trim(), text: match[3] + match[4] };
}

/** Match ScenarioIndex.short(): one command payload may contain embedded newlines. */
export function getOtakuDialoguePreview(text, size) {
    const body = parseOtakuDialogue(text)?.text ?? text;
    const clean = body
        .replace(/^\s*(?:[<＜]\s*(?:大禁忌|禁忌)\s*[>＞]|[[［]\s*(?:大禁忌|禁忌)\s*[\]］])/, '')
        .replace(/\s?(?:if|en)\((.+?)\)/g, '')
        .replace(/\\[A-Z]+\[[^\]]*\]/gi, '')
        .replace(/\\[.!|><^]/g, '')
        .trim()
        .replace(/\s+/g, ' ');
    return clean.length > size ? clean.slice(0, size - 1) + '…' : clean;
}

export class OtakuAdvTranslator extends SourceTextCatalogTranslator {
    constructor() {
        super();
        this.previewSources = new Map();
    }
    getPluginName() {
        return 'OtakuADV';
    }
    getPluginLabel() {
        return 'Otaku ADV dialogue and UI';
    }
    getPluginAliases() {
        return [
            'OtakuADV',
            'OtakuUI',
            'OtakuUI_Achievements',
            'OtakuUI_BackConfirm',
            'OtakuUI_Backlog',
            'OtakuUI_Checkpoint',
            'OtakuUI_Choice',
            'OtakuUI_Heart',
            'OtakuUI_Hud',
            'OtakuUI_Menu',
            'OtakuUI_Message',
            'OtakuUI_MobileSupport',
            'OtakuUI_PleasureDependency',
            'OtakuUI_Reason',
            'OtakuUI_RelationshipMemo',
            'OtakuUI_Replay',
            'OtakuUI_ResumeHistory',
            'OtakuUI_Save',
            'OtakuUI_ScenarioIndex',
            'OtakuUI_SceneProgress',
            'OtakuUI_SceneResume',
            'OtakuUI_SceneSelect',
            'OtakuUI_Shrine',
            'OtakuUI_Temptation',
            'OtakuUI_Title',
            'OtakuUI_TravelGuide',
            'OtakuUI_Tutorial',
        ];
    }
    getCacheType() {
        return 'plugin_otaku_ui';
    }
    isDisplayFragment(text) {
        return (
            !['message', 'message_portrait', 'scroll_text'].includes(
                this.entries.get(text)?.cacheType
            ) && super.isDisplayFragment(text)
        );
    }
    collectCharacterNames(data) {
        walkNestedJsonLike(data, (value, { path }) => {
            if (
                /^(?:managementName|sender|speakerName|characterName|(?:yui|rio|hinami|mifuyu)(?:Name|Short))$/.test(
                    path.slice(-1)[0]
                ) &&
                this.isUsableText(value)
            )
                this.entries.set(value, { text: value, cacheType: 'speaker' });
        });
    }
    collectParameterTexts() {
        // Live plugin parameters may already have been localized by another translator.
    }
    shouldScanEventData() {
        return false;
    }
    collectUiTexts(data) {
        walkNestedJsonLike(data, (value, { path }) => {
            const field = [...path].reverse().find((part) => !/^\d+$/.test(part));
            const displayTable = path.some((part) =>
                ['texts', 'kindNames', 'controls'].includes(part)
            );
            if ((!displayTable && !OTAKU_DISPLAY_FIELD.test(field)) || !this.isUsableText(value))
                return;
            if (parseJsonSafely(value, value) !== value) return;
            for (const text of new Set([value, ...value.split(/\r?\n/)])) {
                if (!this.isUsableText(text)) continue;
                const entry = createPositionalFormatCatalogEntry(text);
                if (!this.entries.has(entry.text)) this.entries.set(entry.text, entry);
                // Replay omits a character prefix before rendering an unreleased title.
                if (field === 'title' && text.includes('・')) {
                    const suffix = text.slice(text.indexOf('・') + 1);
                    if (suffix) this.entries.set(suffix, { text: suffix });
                }
            }
        });
        this.collectCharacterNames(data);
    }
    async collectAdditionalTexts() {
        for (const name of this.getSourcePluginNames()) {
            if (!this.findPluginEntry(name)?.status) continue;
            const parameters = await readOriginalPluginParameters([name]);
            this.collectUiTexts(parameters);
        }
        if (this.findPluginEntry('OtakuUI_ScenarioIndex')?.status) {
            // These nested native template expressions contain adjacent substitutions,
            // which the general JS scanner intentionally does not infer.
            for (const parts of [
                ['', 'の誘惑'],
                ['', 'の誘惑（', '）'],
                ['', 'の誘惑｜', ''],
                ['', 'の誘惑｜', '（', '）'],
            ]) {
                const text = parts
                    .map(
                        (part, index) => part + (index < parts.length - 1 ? `\\COT[${index}]` : '')
                    )
                    .join('');
                this.entries.set(text, { text, parts });
            }
        }
        for (const list of await readOriginalPluginEventLists((event) => {
            if (!this.findPluginEntry('OtakuUI_ScenarioIndex')?.status) return;
            if (
                !(event.pages || []).some((page) =>
                    page.list?.some((command) => [101, 102, 117].includes(command.code))
                )
            )
                return;
            const title = String(event.name || '')
                .replace(/^(?:\d+[.．]\s*|\d+-\d+\s+)/, '')
                .trim();
            if (title && !/^(?:EV\d+|TEST[_＿].*|\d+-\d+)$/i.test(title))
                this.collectUiTexts({ title });
        }))
            this.collectCommandTexts(list);
    }
    collectSourceCatalog(source) {
        const catalog = super.collectSourceCatalog(source);
        this.collectUiTexts(readJavaScriptLiteralData(source, []).objects);
        // Avoid matching arbitrary dialogue through a short particle UI template.
        catalog.entries = catalog.entries.filter(
            (entry) =>
                !entry.parts ||
                entry.parts[0].replace(/[\p{P}\p{S}\s]/gu, '') ||
                entry.parts.slice(-1)[0].replace(/[\p{P}\p{S}\s]/gu, '') ||
                entry.parts.join('').length > 3
        );
        catalog.entries = catalog.entries.map((entry) =>
            entry.parts ? entry : createPositionalFormatCatalogEntry(entry.text)
        );
        return catalog;
    }
    getEventCommandTraversalExtension() {
        if (!this.findPluginEntry('OtakuADV')?.status) return null;
        return {
            collectEntriesAt: ({ list, index, command, pushEntry, helpers }) => {
                const message = helpers.extractMessageEntryAt(list, index);
                const dialogue = message && parseOtakuDialogue(message.text);
                if (!dialogue) return null;
                pushEntry({ type: 'speaker', value: dialogue.speaker, command, cmdIndex: index });
                pushEntry({
                    type: message.hasPortrait ? 'message_portrait' : 'message',
                    value: dialogue.text,
                    command,
                    cmdIndex: index,
                    nextIndex: message.nextIndex,
                });
                return { handled: true, nextIndex: message.nextIndex };
            },
        };
    }
    collectCommandTexts(list = []) {
        for (let index = 0; index < list.length; index++) {
            const command = list[index];
            if (
                command.code === 357 &&
                this.getPluginAliases().includes(command.parameters[0]?.split('/').pop()) &&
                this.findPluginEntry(command.parameters[0])?.status
            )
                this.collectUiTexts(command.parameters[3]);
            if (command.code === 355) {
                let script = command.parameters[0];
                while (list[index + 1]?.code === 655) script += '\n' + list[++index].parameters[0];
                if (/\bOtaku(?:UI|ADV)\./.test(script))
                    for (const entry of this.collectSourceCatalog(script).entries)
                        if (!this.entries.has(entry.text)) this.entries.set(entry.text, entry);
                continue;
            }
            if (!this.findPluginEntry('OtakuADV')?.status) continue;
            const message =
                extractMessageEntryAt(list, index) || extractScrollTextEntryAt(list, index);
            if (!message) continue;
            const scroll = command.code === 105;
            const dialogue = !scroll && parseOtakuDialogue(message.text);
            const speaker = dialogue?.speaker || message.speaker;
            if (this.isUsableText(speaker))
                this.entries.set(speaker, { text: speaker, cacheType: 'speaker' });
            // Backlog lays out text before drawing and stores the original inline prefix.
            // Catalog exact bodies only, never individual lines or resolved fragments.
            const text = dialogue?.text ?? message.text;
            const type = scroll
                ? 'scroll_text'
                : message.hasPortrait
                  ? 'message_portrait'
                  : 'message';
            if (this.isUsableText(text))
                this.entries.set(text, {
                    text,
                    cacheType: type,
                });
            // ScenarioIndex removes control codes and shortens the first dialogue line.
            // Resolve those previews through their complete message key, never harvest
            // clipped or already localized previews as additional plugin dialogues.
            for (const line of message.lines) {
                for (const size of [42, 100]) {
                    const preview = getOtakuDialoguePreview(line, size);
                    if (!preview) continue;
                    if (!this.previewSources.has(preview)) this.previewSources.set(preview, []);
                    const sources = this.previewSources.get(preview);
                    if (!sources.some((source) => source.text === text && source.type === type))
                        sources.push({ text, type });
                }
            }
            index = message.nextIndex - 1;
        }
    }
    resolvePresentationText(text, runtime, field) {
        if (!this.isRuntimeTranslationActive(runtime) || !this.isUsableText(text)) return text;
        const preview =
            ['opening', 'dialoguePreview'].includes(field) && this.previewSources.get(text);
        if (preview?.length) {
            const source =
                preview.find((source) =>
                    runtime.hasUsableCacheValue(runtime.getCacheKey(source.text, source.type))
                ) || preview[0];
            return this.resolveRuntimeTranslation(source.text, runtime, source.type, {
                missValue: text,
            });
        }
        // Keep the native prefix available to Replay's omitSoloCharacterPrefix logic.
        if (field === 'title') {
            const separator = text.indexOf('・');
            const prefix = text.slice(0, separator);
            if (separator > 0 && this.entries.get(prefix)?.cacheType === 'speaker')
                return prefix + '・' + this.resolveText(text.slice(separator + 1), runtime);
        }
        return this.resolveText(text, runtime);
    }
    resolveText(text, runtime, depth = 0, allowFragments = true) {
        if (!this.isUsableText(text) || !this.isRuntimeTranslationActive(runtime)) return text;
        // A date is also drawn inside summaries such as "1日目 12:30". The general
        // catalog intentionally anchors dynamic templates to the whole string.
        const substituteDay = (match, prefix, number) => {
            const source = '\\COT[0]日目';
            const format = this.resolveRuntimeTranslation(source, runtime, this.getCacheType(), {
                missValue: '',
            });
            if (format && /\\+COT\[0\]/.test(format))
                return prefix + format.replace(/\\+COT\[0\]/g, number);
            return prefix + this.translatePositionalTemplate(runtime, number + '日目', '%1日目');
        };
        const dayPattern = /(^|[\s（(])(\d+)日目(?=$|[\s）)])/g;
        if (/^\d+日目$/.test(text)) return text.replace(dayPattern, substituteDay);
        return super
            .resolveText(text, runtime, depth, allowFragments)
            .replace(dayPattern, substituteDay);
    }
    enablePluginTranslation() {
        const nameBox = window.Window_NameBox?.prototype;
        const ui = window.OtakuUI;
        if (typeof window.Window_Base?.prototype.initialize !== 'function') return false;
        if (this.findPluginEntry('OtakuUI_Menu')?.status && !ui?.messageThreadMessages)
            return false;
        if (
            this.findPluginEntry('OtakuUI_TravelGuide')?.status &&
            (!ui?.Scenes?.TravelGuide?.prototype.create || !window.ImageManager?.loadPicture)
        )
            return false;
        if (this.findPluginEntry('OtakuUI_Message')?.status && !nameBox?.refresh) return false;
        if (!super.enablePluginTranslation()) return false;
        const translator = this;
        hookOtakuPresentationWindows(this, window);
        if (ui) {
            if (this.findPluginEntry('OtakuUI_TravelGuide')?.status)
                hookOtakuTravelGuide(this, ui, window.ImageManager);
            for (const name of ['displayCharacterName', 'messageThreadMessages']) {
                const original = ui[name];
                if (!original) continue;
                ui[name] = function (...args) {
                    const value = original.apply(this, args);
                    if (!translator.presentationScope) return value;
                    if (name === 'messageThreadMessages')
                        return copyOtakuPresentation(value, (text, field) =>
                            translator.resolvePresentationText(text, translator.getRuntime(), field)
                        );
                    return translator.resolvePresentationText(value, translator.getRuntime());
                };
            }
            if (ui.wrapMenuText) {
                const wrap = ui.wrapMenuText;
                ui.wrapMenuText = function (target, text, ...args) {
                    return wrap.call(
                        this,
                        target,
                        translator.resolvePresentationText(text, translator.getRuntime()),
                        ...args
                    );
                };
            }
            if (ui.MessageNotice?.current) {
                const current = ui.MessageNotice.current;
                ui.MessageNotice.current = function (...args) {
                    const notice = current.apply(this, args);
                    return notice
                        ? {
                              ...notice,
                              text: translator.resolvePresentationText(
                                  notice.text,
                                  translator.getRuntime()
                              ),
                          }
                        : notice;
                };
            }
        }
        if (this.findPluginEntry('OtakuUI_Message')?.status) {
            const refresh = nameBox.refresh;
            nameBox.refresh = function (...args) {
                const name = this._name;
                const message = window.$gameMessage;
                // Core may already have replaced the speaker. Native alias lookup and
                // character colors must still see the original management name.
                if (
                    translator.isRuntimeTranslationActive(translator.getRuntime()) &&
                    name === message?._speakerName &&
                    message?._translateOriginalSpeaker
                )
                    this._name = message._translateOriginalSpeaker;
                try {
                    return refresh.apply(this, args);
                } finally {
                    this._name = name;
                }
            };
        }
        const convert = window.Window_Base.prototype.convertEscapeCharacters;
        window.Window_Base.prototype.convertEscapeCharacters = function (text) {
            if (
                this.constructor.name === 'Window_OtakuLogList' &&
                translator.isRuntimeTranslationActive(translator.getRuntime())
            ) {
                const source = parseOtakuDialogue(text)?.text ?? text;
                text = translator.resolveText(source, translator.getRuntime(), 0, false);
            }
            return convert.call(this, text);
        };
        return true;
    }
}
