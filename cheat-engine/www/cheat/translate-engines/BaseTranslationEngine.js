/**
 * Base class for translation engines
 * All engines must implement these methods
 */
export default class BaseTranslationEngine {
    constructor(runtime) {
        this.runtime = runtime;
    }

    /**
     * Get engine identifier
     * @returns {string}
     */
    getId() {
        throw new Error('getId() must be implemented');
    }

    /**
     * Get human-readable engine name
     * @returns {string}
     */
    getName() {
        throw new Error('getName() must be implemented');
    }

    /**
     * Batch translate items (texts, speakers, choices)
     * @param {Array} items - Array of {type, id, value, cacheKey} objects
     * @returns {Promise<{successes: Array, failures: Array}>}
     */
    async batchTranslate(items) {
        throw new Error('batchTranslate() must be implemented');
    }

    /**
     * Get Vue template for engine-specific configuration UI
     * @returns {string} Vue template HTML
     */
    getConfigTemplate() {
        return ''; // Default: no additional config
    }

    /**
     * Get data properties for engine-specific configuration
     * @returns {object}
     */
    getConfigData() {
        return {}; // Default: no additional data
    }

    /**
     * Check if engine is fully configured
     * @returns {boolean}
     */
    isFullyConfigured() {
        // Default: assume fully configured
        // Override in subclasses if additional configuration is required
        return true;
    }

    /**
     * Get methods for engine-specific configuration
     * @returns {object}
     */
    getConfigMethods() {
        return {}; // Default: no additional methods
    }

    /**
     * Initialize engine (called when selected)
     */
    async initialize() {
        // Override if needed
    }

    /**
     * Cleanup engine (called when deselected)
     */
    async cleanup() {
        // Override if needed
    }

    /**
     * Scan a collection of cache keys for unrecognized tag-like patterns.
     * Returns an array of { pattern, count } objects sorted by count descending.
     * Default implementation returns an empty array (not all engines use tags).
     * @param {Map|Iterable} cacheKeys - Iterable of original text strings to scan
     * @returns {{ pattern: string, count: number }[]}
     */
    scanForUnknownTags(cacheKeys) {
        return [];
    }

    async scanForUnknownTagsAsync(cacheKeys, _options = {}) {
        return this.scanForUnknownTags(cacheKeys);
    }

    // Helper methods available to all engines
    getCacheKey(text, type) {
        return this.runtime.getCacheKey(text, type);
    }

    setCacheValue(key, value) {
        return this.runtime.setCacheValue(key, value);
    }

    wrapText(text, maxWidth, options = {}) {
        return this.runtime.wrapText(text, maxWidth, options);
    }

    cleanTranslatedText(text) {
        return this.runtime.cleanTranslatedText(text);
    }

    normalizeSpeakerNameCase(name) {
        return this.runtime.normalizeSpeakerNameCase(name);
    }

    isDescriptionType(type) {
        return (
            typeof type === 'string' && (type.endsWith('_description') || type === 'actor_profile')
        );
    }

    isMessageType(type) {
        return type === 'message' || type === 'message_portrait' || type === 'scroll_text';
    }

    getWrapConfigForType(type, { boxingMode, sourceText } = {}) {
        const isDescription = this.isDescriptionType(type);
        const isPortraitMessage = type === 'message_portrait';
        let maxWidth = this.runtime.maxLineWidth;
        if (isDescription) {
            maxWidth = this.runtime.descriptionMaxLineWidth || this.runtime.maxLineWidth;
        } else if (isPortraitMessage) {
            maxWidth = this.runtime.maxLineWidthWithPortrait || this.runtime.maxLineWidth;
        }
        const geometryType = isDescription ? 'description' : type;
        const layout =
            !boxingMode &&
            (isDescription || type === 'message' || isPortraitMessage) &&
            this.runtime.getAutomaticTextLayout?.(geometryType, { sourceText });
        if (layout) maxWidth = layout.width;
        const wrapOptions =
            isDescription || layout
                ? { flattenExistingNewlines: isDescription, font: layout?.font }
                : undefined;
        return { isDescription, maxWidth, wrapOptions, isMessage: this.isMessageType(type) };
    }

    postprocessTranslatedItem(item, translated, options) {
        const itemType = item?.type;
        let value = typeof translated === 'string' ? translated : '';
        const { isDescription, isMessage, maxWidth, wrapOptions } = this.getWrapConfigForType(
            itemType,
            { ...options, sourceText: item?.value }
        );

        if (isMessage && !isDescription) {
            const maxCount = Number(this.runtime?.removeNewlinesBeforeWrappingMaxCount);
            if (Number.isFinite(maxCount) && maxCount > 0) {
                const regex = new RegExp(`(?<!\\n)\\n{1,${maxCount}}(?!\\n)`, 'g');
                value = value.replace(regex, ' ');
            }
        }

        if (isMessage || isDescription) {
            return this.wrapText(this.cleanTranslatedText(value), maxWidth, wrapOptions);
        }

        if (itemType === 'choice') {
            return this.cleanTranslatedText(value);
        }

        if (itemType === 'speaker') {
            return this.normalizeSpeakerNameCase(value);
        }

        return value;
    }
}
