/**
 * KnowledgeBase – pure domain module for translation knowledge entries.
 *
 * Responsibilities:
 *  - Entry normalization (trim key/translation/info/plugin)
 *  - Validation (key is required)
 *  - Merge policy (do not overwrite existing translation unless empty;
 *    update info when description differs and non-empty)
 *  - Case-insensitive relevance matching over preprocessed batch strings
 *  - LLM kbase payload extraction / validation
 *  - Language-pair file-name helpers
 *
 * This module is intentionally free of DOM, window, and storage dependencies
 * so it can be unit-tested without mocks.
 */

import { containsTransportTags } from '../translate-engines/ai-engine/TagSyntax.js';

// ---------------------------------------------------------------------------
// Entry normalization
// ---------------------------------------------------------------------------

/**
 * Trim a string value; returns empty string for non-strings.
 * @param {*} value
 * @returns {string}
 */
export function trimString(value) {
    return typeof value === 'string' ? value.trim() : '';
}

/**
 * Normalize a single knowledge entry (in place is fine – we return a new object).
 * @param {{ key?: string, translation?: string, info?: string, plugin?: string }} raw
 * @returns {{ key: string, translation: string, info: string, plugin: string } | null}
 *   null when key is missing / empty after trim.
 */
export function normalizeEntry(raw) {
    if (!raw || typeof raw !== 'object') {
        return null;
    }

    const key = trimString(raw.key);
    if (!key) {
        return null;
    }

    return {
        key,
        translation: trimString(raw.translation),
        info: trimString(raw.info),
        plugin: trimString(raw.plugin),
    };
}

// ---------------------------------------------------------------------------
// Stored data shape helpers
// ---------------------------------------------------------------------------

/**
 * Convert a stored knowledge map (JSON shape) into an array of normalized entries.
 *
 * Stored format:
 * ```json
 * { "keyText": { "translation": "...", "info": "...", "plugin": "..." } }
 * ```
 *
 * @param {Record<string, { translation?: string, info?: string, plugin?: string }>} storedMap
 * @returns {Array<{ key: string, translation: string, info: string, plugin: string }>}
 */
export function storedMapToEntries(storedMap) {
    if (!storedMap || typeof storedMap !== 'object' || Array.isArray(storedMap)) {
        return [];
    }

    const entries = [];
    for (const [rawKey, rawValue] of Object.entries(storedMap)) {
        const key = trimString(rawKey);
        if (!key) {
            continue;
        }

        const value =
            rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue) ? rawValue : {};

        entries.push({
            key,
            translation: trimString(value.translation),
            info: trimString(value.info),
            plugin: trimString(value.plugin),
        });
    }

    return entries;
}

/**
 * Convert an array of normalized entries back into the stored map format.
 * Duplicate keys (after trim) are collapsed – last-write wins.
 *
 * @param {Array<{ key: string, translation?: string, info?: string, plugin?: string }>} entries
 * @returns {Record<string, { translation: string, info: string, plugin?: string }>}
 */
export function entriesToStoredMap(entries) {
    const map = {};
    if (!Array.isArray(entries)) {
        return map;
    }

    for (const entry of entries) {
        const normalized = normalizeEntry(entry);
        if (!normalized) {
            continue;
        }

        const value = {
            translation: normalized.translation,
            info: normalized.info,
        };

        if (normalized.plugin) {
            value.plugin = normalized.plugin;
        }

        map[normalized.key] = value;
    }

    return map;
}

// ---------------------------------------------------------------------------
// Merge policy
// ---------------------------------------------------------------------------

/**
 * Merge a single incoming entry into an existing stored map.
 *
 * Rules:
 *  - If key is new → add it.
 *  - If key exists:
 *    - translation: overwrite ONLY when existing translation is empty.
 *    - info: overwrite when incoming info is non-empty and differs from existing.
 *    - plugin: overwrite when incoming plugin is non-empty and existing is empty.
 *
 * @param {Record<string, { translation: string, info: string, plugin?: string }>} storedMap
 * @param {{ key: string, translation?: string, info?: string, plugin?: string }} incoming
 * @returns {boolean} true if the map was mutated.
 */
export function mergeEntryIntoMap(storedMap, incoming) {
    const normalized = normalizeEntry(incoming);
    if (!normalized) {
        return false;
    }

    const existing = storedMap[normalized.key];
    if (!existing) {
        // New entry
        const value = {
            translation: normalized.translation,
            info: normalized.info,
        };
        if (normalized.plugin) {
            value.plugin = normalized.plugin;
        }
        storedMap[normalized.key] = value;
        return true;
    }

    let changed = false;

    // Translation: fill only when existing is empty
    if (!trimString(existing.translation) && normalized.translation) {
        existing.translation = normalized.translation;
        changed = true;
    }

    // Info: update when incoming is non-empty and different
    if (normalized.info && trimString(existing.info) !== normalized.info) {
        existing.info = normalized.info;
        changed = true;
    }

    // Plugin: fill only when existing is empty
    if (normalized.plugin && !trimString(existing.plugin)) {
        existing.plugin = normalized.plugin;
        changed = true;
    }

    return changed;
}

/**
 * Merge multiple incoming entries into a stored map.
 * @param {Record<string, object>} storedMap
 * @param {Array<{ key: string, translation?: string, info?: string, plugin?: string }>} incomingEntries
 * @returns {boolean} true if any mutation occurred.
 */
export function mergeEntriesIntoMap(storedMap, incomingEntries) {
    if (!Array.isArray(incomingEntries) || !storedMap || typeof storedMap !== 'object') {
        return false;
    }

    let anyChanged = false;
    for (const entry of incomingEntries) {
        if (mergeEntryIntoMap(storedMap, entry)) {
            anyChanged = true;
        }
    }

    return anyChanged;
}

// ---------------------------------------------------------------------------
// Relevance matching
// ---------------------------------------------------------------------------

/**
 * Given an array of knowledge entries and an array of preprocessed strings to
 * translate, return the subset of knowledge entries whose key appears
 * (case-insensitive) anywhere inside the concatenated preprocessed texts.
 *
 * @param {Array<{ key: string, translation: string, info: string, plugin?: string }>} entries
 * @param {string[]} preprocessedTexts
 * @returns {Array<{ key: string, translation: string, info: string, plugin?: string }>}
 */
export function findRelevantEntries(entries, preprocessedTexts) {
    if (!Array.isArray(entries) || !entries.length) {
        return [];
    }

    if (!Array.isArray(preprocessedTexts) || !preprocessedTexts.length) {
        return [];
    }

    // Build a single lowercase haystack by joining all preprocessed texts.
    const haystack = preprocessedTexts.join('\n').toLowerCase();
    if (!haystack) {
        return [];
    }

    const result = [];
    for (const entry of entries) {
        const key = trimString(entry.key);
        if (!key) {
            continue;
        }

        if (haystack.includes(key.toLowerCase())) {
            result.push(entry);
        }
    }

    return result;
}

/**
 * Convert translation cache entries from *_name categories to knowledge-entry shape.
 *
 * Rules:
 *  - include only categories ending with `_name`
 *  - exclude `actor_name` (already sent separately via name hints)
 *  - include only current language pair entries
 *  - include only non-empty original key and translation
 *
 * @param {Map<string, string>} translationCache
 * @param {string} sourceLang
 * @param {string} targetLang
 * @returns {Array<{ key: string, translation: string, info: string, plugin: string }>}
 */
export function nameCacheMapToEntries(translationCache, sourceLang, targetLang) {
    if (!(translationCache instanceof Map)) {
        return [];
    }

    const normalizedSourceLang = trimString(sourceLang) || 'ja';
    const normalizedTargetLang = trimString(targetLang) || 'en';
    const langPrefix = `${normalizedSourceLang}-${normalizedTargetLang}-`;

    const result = [];
    for (const [cacheKey, rawTranslation] of translationCache.entries()) {
        if (typeof cacheKey !== 'string' || !cacheKey) {
            continue;
        }

        const separatorIndex = cacheKey.indexOf(':');
        if (separatorIndex <= 0) {
            continue;
        }

        const category = cacheKey.slice(0, separatorIndex);
        if (!category.endsWith('_name') || category === 'actor_name') {
            continue;
        }

        const keyBody = cacheKey.slice(separatorIndex + 1);
        if (!keyBody.startsWith(langPrefix)) {
            continue;
        }

        const key = trimString(keyBody.slice(langPrefix.length));
        const translation = trimString(rawTranslation);
        if (!key || !translation) {
            continue;
        }

        result.push({ key, translation, info: '', plugin: '' });
    }

    return result;
}

/**
 * Merge two entry lists by key (case-insensitive), preserving order and
 * preferring the first list when duplicates exist.
 *
 * @param {Array<{ key: string, translation: string, info: string, plugin?: string }>} primaryEntries
 * @param {Array<{ key: string, translation: string, info: string, plugin?: string }>} secondaryEntries
 * @returns {Array<{ key: string, translation: string, info: string, plugin: string }>}
 */
export function mergeEntriesByKey(primaryEntries, secondaryEntries) {
    const merged = [];
    const seenKeys = new Set();

    const append = (entries) => {
        if (!Array.isArray(entries)) {
            return;
        }

        for (const entry of entries) {
            const key = trimString(entry?.key).toLowerCase();
            if (!key || seenKeys.has(key)) {
                continue;
            }
            seenKeys.add(key);
            merged.push({
                key: trimString(entry.key),
                translation: trimString(entry.translation),
                info: trimString(entry.info),
                plugin: trimString(entry.plugin),
            });
        }
    };

    append(primaryEntries);
    append(secondaryEntries);

    return merged;
}

// ---------------------------------------------------------------------------
// Prompt building helpers
// ---------------------------------------------------------------------------

/**
 * Build the knowledge hint string for injection into the LLM system prompt.
 * Format: "key: translation (info)" per entry, comma-separated.
 *
 * @param {Array<{ key: string, translation: string, info?: string }>} relevantEntries
 * @returns {string}
 */
export function buildKnowledgeHints(relevantEntries) {
    if (!Array.isArray(relevantEntries) || !relevantEntries.length) {
        return '';
    }

    const parts = [];
    for (const entry of relevantEntries) {
        const key = trimString(entry.key);
        if (!key) {
            continue;
        }

        const translation = trimString(entry.translation);
        const info = trimString(entry.info);

        if (!translation && !info) {
            continue;
        }

        let hint = `${key}: ${translation || '?'}`;
        if (info) {
            hint += ` (${info})`;
        }

        parts.push(hint);
    }

    return parts.join(', ');
}

/**
 * Build the kbase instruction text appended to the prompt when the toggle is on.
 * @returns {string}
 */
export function buildKbaseInstruction() {
    return (
        'The optional "kbase" field is an APPEND-ONLY DELTA, never a copy of the supplied knowledge base. ' +
        'Return ONLY NEW proper names or distinctive named terms actually encountered in the CURRENT source text ' +
        'and translated in this response. Do NOT repeat any entry already provided in the knowledge hints, official ' +
        'name translations, or other reference lists, even if you used it or want to change its translation. ' +
        'Do NOT output the full knowledge base, ordinary sentences, common vocabulary, or inferred names absent from the source. ' +
        'If there are no new entries, omit "kbase" or return "kbase": []. ' +
        'Place it inside THE SAME response JSON object as the translations. Each new entry has "key" (source spelling) ' +
        'and "translation"; an optional short "description" must contain only context established by the source. ' +
        'Never include escaped transport tags in these fields. ' +
        'Example of one NEW entry only: "kbase": [{"key":"例題技法","translation":"Example Technique"}].'
    );
}

// ---------------------------------------------------------------------------
// LLM kbase response parsing
// ---------------------------------------------------------------------------

/**
 * Extract and normalize kbase entries from a parsed LLM response map.
 *
 * @param {Record<string, *>} translatedMap – the full parsed JSON response from LLM.
 * @returns {Array<{ key: string, translation: string, info: string }>}
 *   Normalized entries (info sourced from "description" field).
 *   Entries with empty key are filtered out.
 */
export function extractKbaseEntries(translatedMap) {
    if (!translatedMap || typeof translatedMap !== 'object') {
        return [];
    }

    const kbaseRaw = translatedMap.kbase;
    if (!Array.isArray(kbaseRaw)) {
        return [];
    }

    const result = [];
    for (const item of kbaseRaw) {
        if (!item || typeof item !== 'object' || Array.isArray(item)) {
            continue;
        }

        const key = trimString(item.key);
        if (
            !key ||
            [item.key, item.translation, item.info, item.description].some(containsTransportTags)
        ) {
            continue;
        }

        result.push({
            key,
            translation: trimString(item.translation),
            info: trimString(item.description) || trimString(item.info),
        });
    }

    return result;
}

/**
 * Remove the kbase key from a translated map so downstream per-item processing
 * doesn't see it as an unexpected key.
 * @param {Record<string, *>} translatedMap
 * @returns {Record<string, *>} same object reference, mutated.
 */
export function stripKbaseFromMap(translatedMap) {
    if (translatedMap && typeof translatedMap === 'object') {
        delete translatedMap.kbase;
    }
    return translatedMap;
}

// ---------------------------------------------------------------------------
// File-path helpers
// ---------------------------------------------------------------------------

/**
 * Get the knowledge cache file name for a given language pair.
 * @param {string} sourceLang e.g. "ja"
 * @param {string} targetLang e.g. "en"
 * @returns {string} e.g. "knowledge.ja-en.json"
 */
export function getKnowledgeFileName(sourceLang, targetLang) {
    const src = trimString(sourceLang) || 'unknown';
    const tgt = trimString(targetLang) || 'unknown';
    return `knowledge.${src}-${tgt}.json`;
}
