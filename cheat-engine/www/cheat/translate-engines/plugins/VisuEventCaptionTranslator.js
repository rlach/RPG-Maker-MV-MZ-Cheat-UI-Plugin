import { SourceTextCatalogTranslator } from './SourceTextCatalogTranslator.js';
import { readOriginalPluginEventLists, parseJsonSafely } from './translators/TranslatorHelpers.js';

/** Shared authored note/comment collection and non-mutating event caption getters. */
export class VisuEventCaptionTranslator extends SourceTextCatalogTranslator {
    getSourcePluginNames() {
        return [];
    }
    shouldScanEventData() {
        return false;
    }
    async collectAdditionalTexts() {
        const lists = await readOriginalPluginEventLists((event) =>
            this.collectCaptionTags(event.note || '')
        );
        for (const list of lists) this.collectCommandTexts(list);
    }
    collectCommandTexts(list = []) {
        const comments = [];
        for (const command of list) {
            if ([108, 408].includes(command.code)) comments.push(command.parameters[0]);
            if (
                command.code === 357 &&
                command.parameters[0] === this.getPluginName() &&
                command.parameters[1] === this.getTextCommandName()
            ) {
                const text = parseJsonSafely(command.parameters[3]?.['Text:json']);
                if (this.isUsableText(text))
                    this.entries.set(text, { text, cacheType: this.getCatalogCacheTypes()[0] });
            }
        }
        this.collectCaptionTags(comments.join('\n'));
    }
    collectCaptionTags(source) {
        for (const pattern of this.getCaptionPatterns()) {
            const text = pattern.exec(source)?.[1]?.trim();
            if (this.isUsableText(text))
                this.entries.set(text, { text, cacheType: this.getCatalogCacheTypes()[0] });
        }
    }
    enablePluginTranslation() {
        const prototype = window.Game_Event?.prototype;
        const getter = this.getCaptionGetter();
        const original = prototype?.[getter];
        if (typeof original !== 'function') return false;
        const translator = this;
        prototype[getter] = function (...args) {
            const text = original.apply(this, args);
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime) || !translator.isUsableText(text))
                return text;
            const source = translator.getCaptionSource(this, text);
            const translated = translator.resolveRuntimeTranslation(
                source,
                runtime,
                translator.getCatalogCacheTypes()
            );
            return translated === source
                ? text
                : translator.renderCaption(this, translated, original, args);
        };
        return true;
    }
    getCaptionSource(event, text) {
        return text;
    }
    renderCaption(event, text) {
        return text;
    }
}
