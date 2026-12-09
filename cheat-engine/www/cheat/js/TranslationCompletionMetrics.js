import { isMapLike, parseCacheKeyForLangPair } from './TranslateCacheRuntime.js';

function normalizeText(value) {
    if (typeof value === 'string') {
        return value;
    }

    if (value === null || value === undefined) {
        return '';
    }

    return String(value);
}

function normalizeCacheTypeSet(cacheTypes) {
    const set = new Set();
    let safeTypes = [];
    if (Array.isArray(cacheTypes)) {
        safeTypes = cacheTypes;
    } else if (cacheTypes instanceof Set) {
        safeTypes = Array.from(cacheTypes);
    }

    for (const type of safeTypes) {
        const normalized = normalizeText(type).trim();
        if (!normalized) {
            continue;
        }
        set.add(normalized);
    }

    return set;
}

function computeLangPairCompletion({ translationCache, sourceLang, targetLang, typeSet = null }) {
    let totalKeyLength = 0;
    let translatedKeyLength = 0;

    if (!isMapLike(translationCache) || (typeSet && typeSet.size === 0)) {
        return {
            totalKeyLength,
            translatedKeyLength,
            completionPercent: 0,
        };
    }

    for (const [cacheKey, value] of translationCache.entries()) {
        const parsed = parseCacheKeyForLangPair(cacheKey, sourceLang, targetLang);
        if (!parsed || (typeSet && !typeSet.has(parsed.type))) {
            continue;
        }

        const originalKey = normalizeText(parsed.original);
        const keyLength = originalKey.length;
        totalKeyLength += keyLength;

        const translation = normalizeText(value).trim();
        if (translation.length > 0) {
            translatedKeyLength += keyLength;
        }
    }

    const completionPercent = totalKeyLength > 0 ? (translatedKeyLength / totalKeyLength) * 100 : 0;

    return {
        totalKeyLength,
        translatedKeyLength,
        completionPercent,
    };
}

export function computeLangPairCompletionByKeyLength({ translationCache, sourceLang, targetLang }) {
    return computeLangPairCompletion({ translationCache, sourceLang, targetLang });
}

export function computeLangPairCompletionByCacheTypes({
    translationCache,
    sourceLang,
    targetLang,
    cacheTypes,
}) {
    return computeLangPairCompletion({
        translationCache,
        sourceLang,
        targetLang,
        typeSet: normalizeCacheTypeSet(cacheTypes),
    });
}
