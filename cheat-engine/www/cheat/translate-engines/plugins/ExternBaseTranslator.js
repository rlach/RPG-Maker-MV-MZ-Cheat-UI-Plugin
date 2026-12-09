import { BasePluginTranslator } from './BasePluginTranslator.js';

/**
 * Base class for translators that pre-scan a static data source at
 * prepare-time and deliver a flat list of { text, source } entries to
 * the translation pipeline.
 *
 * Subclasses must implement:
 *   buildScanEntries()  → { text, source }[] | null
 *   getCacheType()      → string
 *
 * Optionally override:
 *   getEntryIdPrefix()  → string  (defaults to 'plugin_<lowercased plugin name>')
 */
export class ExternBaseTranslator extends BasePluginTranslator {
    constructor() {
        super();
        this._scanPrepared = false;
        this._scanEntries = [];
        this._scanPromise = null;
        this._knownTexts = null;
    }

    // ── Abstract (must be overridden) ─────────────────────────────────────

    /** @abstract @returns {Array|null} */
    buildScanEntries() {
        return null;
    }

    /** @abstract @returns {string} */
    getCacheType() {
        return '';
    }

    getEntryIdPrefix() {
        return `plugin_${String(this.getPluginName())
            .toLowerCase()
            .replaceAll(/[^a-z0-9]+/g, '_')}`;
    }

    // ── Scan lifecycle ────────────────────────────────────────────────────

    shouldLazyScanSync() {
        return false;
    }

    ensureScanEntriesSync() {
        if (this._scanPrepared) {
            return;
        }

        const entries = this.buildScanEntries();
        if (Array.isArray(entries)) {
            this._scanEntries = entries;
            this._scanPrepared = true;
            this._knownTexts = null;
            this.onScanEntriesPrepared(entries, {});
        }
    }

    getKnownTexts() {
        if (this._knownTexts instanceof Set) {
            return this._knownTexts;
        }

        const sourceEntries = this._scanPrepared ? this._scanEntries : this.buildScanEntries();
        const known = new Set();
        if (Array.isArray(sourceEntries)) {
            for (const entry of sourceEntries) {
                const text = entry?.text;
                if (this.isUsableText(text)) {
                    known.add(String(text));
                }
            }
        }

        this._knownTexts = known;
        return known;
    }

    translateKnownText(text, runtime) {
        if (!this.isUsableText(text)) {
            return text;
        }

        const sourceText = String(text);
        if (!this.getKnownTexts().has(sourceText)) {
            return sourceText;
        }

        return this.resolveRuntimeTranslation(sourceText, runtime, this.getCacheType(), {
            requireRuntimeTranslationActive: true,
        });
    }

    onScanEntriesPrepared(_entries, _context) {
        // Optional hook for subclasses to update derived caches after scan completes.
    }

    precomputeCounts(context = {}) {
        if (
            typeof window !== 'undefined' &&
            Array.isArray(window.$plugins) &&
            !this.detectPlugin()
        ) {
            return;
        }

        if (this._scanPrepared) {
            return;
        }

        if (this._scanPromise) {
            return this._scanPromise;
        }

        this._scanPromise = Promise.resolve()
            .then(() => this.buildScanEntries(context))
            .then((entries) => {
                if (!Array.isArray(entries)) {
                    return;
                }

                this._scanEntries = entries;
                this._scanPrepared = true;
                this._knownTexts = null;
                this.onScanEntriesPrepared(entries, context);
            })
            .catch((error) => {
                console.warn(`[${this.constructor.name}] Scan failed`, error);
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    // ── Translation pipeline ──────────────────────────────────────────────

    buildUniquePendingItems(runtime) {
        const byCacheKey = new Map();
        for (const entry of this._scanEntries) {
            const text = typeof entry?.text === 'string' ? entry.text : '';
            if (!this.isUsableText(text)) {
                continue;
            }

            const cacheType = entry.cacheType || this.getCacheType();
            const cacheKey = runtime.getCacheKey(text, cacheType);
            if (!byCacheKey.has(cacheKey)) {
                byCacheKey.set(cacheKey, {
                    type: cacheType,
                    id: `${this.getEntryIdPrefix()}_${byCacheKey.size}`,
                    value: text,
                    cacheKey,
                });
            }
        }

        return Array.from(byCacheKey.values());
    }

    collectUntranslated({ runtime } = {}) {
        if (!runtime) {
            return [];
        }

        if (this.shouldLazyScanSync()) {
            this.ensureScanEntriesSync();
        }

        const items = this.buildUniquePendingItems(runtime);
        return items.filter((item) => !runtime.hasUsableCacheValue(item.cacheKey));
    }

    getCachedCountsSync({ runtime } = {}) {
        if (!runtime) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        if (this.shouldLazyScanSync()) {
            this.ensureScanEntriesSync();
        }

        const items = this.buildUniquePendingItems(runtime);
        const totalStrings = items.length;
        const leftStrings = items.filter(
            (item) => !runtime.hasUsableCacheValue(item.cacheKey)
        ).length;

        return { total: totalStrings, left: leftStrings, totalStrings, leftStrings };
    }
}
