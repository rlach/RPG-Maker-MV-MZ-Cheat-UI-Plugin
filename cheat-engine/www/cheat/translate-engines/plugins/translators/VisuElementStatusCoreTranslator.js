import { VisuMenuCatalogTranslator } from '../VisuMenuCatalogTranslator.js';

export class VisuElementStatusCoreTranslator extends VisuMenuCatalogTranslator {
    constructor() {
        super();
        this.renderingBiographySources = new WeakMap();
    }
    getPluginName() {
        return 'VisuMZ_1_ElementStatusCore';
    }
    getCacheType() {
        return 'plugin_visu_element_status_core';
    }
    isTargetWindow(instance) {
        return (
            instance instanceof window.Window_StatusData ||
            instance instanceof window.Window_StatusCategory
        );
    }
    enablePluginTranslation() {
        if (
            typeof window.Window_StatusData !== 'function' ||
            typeof window.Window_StatusCategory !== 'function'
        )
            return false;
        if (!super.enablePluginTranslation()) return false;
        const prototype = window.Window_StatusData.prototype;
        if (typeof prototype.refresh === 'function') {
            const original = prototype.refresh;
            const translator = this;
            prototype.refresh = function (...args) {
                const actor = this._actor;
                const source = actor?._biography;
                translator.addBiographyText(source);
                if (
                    !actor ||
                    !translator.isUsableText(source) ||
                    !translator.isRuntimeTranslationActive()
                )
                    return original.apply(this, args);
                translator.renderingBiographySources.set(actor, source);
                actor._biography = translator.resolveRuntimeTranslation(source);
                try {
                    return original.apply(this, args);
                } finally {
                    actor._biography = source;
                    translator.renderingBiographySources.delete(actor);
                }
            };
        }
        return true;
    }
    getParameterPluginNames() {
        return [this.getPluginName(), 'VisuMZ_0_CoreEngine'];
    }
    isDisplayField(field) {
        return (
            /^(?:Text|Label|Display|Vocab\w+|[XS]ParamVocab\d+):str$/.test(field) ||
            field === 'Description:json'
        );
    }
    addBiographyText(text) {
        if (!this.isUsableText(text)) return;
        this.entries.set(text, { text });
        for (const line of text.split('\n'))
            if (this.isUsableText(line)) this.entries.set(line, { text: line });
    }
    getPendingSourceEntries() {
        // Persisted biographies are separate from translated database profiles.
        for (const actor of window.$gameActors?._data || [])
            this.addBiographyText(
                actor && (this.renderingBiographySources.get(actor) ?? actor._biography)
            );
        return super.getPendingSourceEntries();
    }
    getCachedCountsSync(options) {
        this.getPendingSourceEntries();
        return super.getCachedCountsSync(options);
    }
    async collectAdditionalTexts() {
        await super.collectAdditionalTexts();
        const response = await fetch('data/Actors.json');
        if (!response.ok) throw new Error('Cannot read original actor biographies');
        for (const actor of await response.json()) {
            for (const match of (actor?.note || '').matchAll(
                /<Biography>([\s\S]*?)<\/Biography>/gi
            )) {
                const text = match[1].trim();
                if (this.isUsableText(text)) {
                    this.entries.set(text, { text });
                    for (const line of text.split('\n'))
                        if (this.isUsableText(line)) this.entries.set(line, { text: line });
                }
            }
        }
    }
}
