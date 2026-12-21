import { TAG_TYPE } from './constants.js';
import { COMPACT_JSON_KEY_PATTERN } from './CompactJsonKeys.js';

function stripTranslationTags(value, tagManager) {
    let text = String(value || '');
    if (tagManager?.prepareTranslationText) text = tagManager.prepareTranslationText(text);
    for (const entry of tagManager?.tagEntries || []) {
        text = text.replace(new RegExp(entry.prePattern.source, 'gi'), '');
    }
    return text.replace(/\\[{}]/g, '').replace(/<br\s*\/?\s*>/gi, '');
}

/**
 * Strip tags whose values are not meant to be translated (no-parameter, numeric,
 * and masked custom-parameter tags), while keeping the inner value of unmasked
 * custom-parameter tags so untranslated tag payloads still count as text.
 */
function stripNonTranslatableTags(value, tagManager) {
    let text = String(value || '');
    if (tagManager?.prepareTranslationText) text = tagManager.prepareTranslationText(text);
    for (const entry of tagManager?.tagEntries || []) {
        const pattern = new RegExp(entry.prePattern.source, 'gi');
        if (entry.type === TAG_TYPE.WITH_CUSTOM_PARAMETER && !entry.maskValue) {
            text = text.replace(pattern, (_match, inner) =>
                typeof inner === 'string' ? inner : ''
            );
        } else {
            text = text.replace(pattern, '');
        }
    }
    return text.replace(/\\[{}]/g, '').replace(/<br\s*\/?\s*>/gi, '');
}

function hasTranslatableContentForIdenticalCheck(value, tagManager) {
    return /\p{L}/u.test(stripNonTranslatableTags(value, tagManager));
}

const withoutClosingQuotes = (text) => text.trim().replace(/[\s"'”’」』）)\]】»]+$/g, '');

export function isCutOffTranslation(original, translated, tagManager) {
    const source = stripTranslationTags(original, tagManager);
    const output = withoutClosingQuotes(stripTranslationTags(translated, tagManager));
    const ending = /[.!?。！？…⋯]$/u;
    return (
        ending.test(withoutClosingQuotes(source)) &&
        /[\p{L}\p{N}]$/u.test(output) &&
        !ending.test(output.replace(/\s+lol$/iu, ''))
    );
}

const CJK_LANGUAGES = new Set(['ja', 'ko', 'zh']);

const RESPONSE_QUOTE = `['"‘’“”]`;
const LEAKED_RESPONSE_KEYS = new RegExp(
    String.raw`${RESPONSE_QUOTE}(?:\s*[,;]\s*)?(${COMPACT_JSON_KEY_PATTERN})(?:${RESPONSE_QUOTE}\s*:|\s*$)`,
    'g'
);

function findLeakedMessageKey(source, output) {
    const outputKeys = [...output.matchAll(LEAKED_RESPONSE_KEYS)];
    if (!outputKeys.length) return null;
    const sourceCounts = new Map();
    for (const [, key] of source.matchAll(LEAKED_RESPONSE_KEYS)) {
        sourceCounts.set(key, (sourceCounts.get(key) ?? 0) + 1);
    }
    for (const [, key] of outputKeys) {
        const remaining = sourceCounts.get(key) ?? 0;
        if (!remaining) return key;
        sourceCounts.set(key, remaining - 1);
    }
    return null;
}

export function detectLeakedMessageKey(source, output) {
    if (typeof source !== 'string' || typeof output !== 'string') return null;
    const key = findLeakedMessageKey(source, output);
    return key
        ? {
              id: 'json-parts',
              label: 'JSON parts',
              message: `The translation contains an embedded response key: ${key}.`,
          }
        : null;
}

function normalizeBaseLanguage(lang) {
    return String(lang || '')
        .trim()
        .toLowerCase()
        .split(/[-_]/)[0];
}

export function getForeignScriptPattern(sourceLang, targetLang) {
    const sourceBase = normalizeBaseLanguage(sourceLang);
    const targetBase = normalizeBaseLanguage(targetLang);
    if (!sourceBase || !targetBase || sourceBase === targetBase || !CJK_LANGUAGES.has(sourceBase)) {
        return null;
    }

    if (!CJK_LANGUAGES.has(targetBase)) {
        return /[\p{Script=Hiragana}\p{Script=Katakana}\p{Script=Hangul}\p{Script=Han}]/gu;
    }

    if (sourceBase === 'ja' && (targetBase === 'ko' || targetBase === 'zh')) {
        return /[\p{Script=Hiragana}\p{Script=Katakana}]/gu;
    }

    if (sourceBase === 'ko' && (targetBase === 'ja' || targetBase === 'zh')) {
        return /[\p{Script=Hangul}]/gu;
    }

    return null;
}

/** Advisory checks never change or reject the translated text. */
export function detectTranslationSuspicions(original, translated, tagManager, options = {}) {
    const source = stripTranslationTags(original, tagManager);
    const output = stripTranslationTags(translated, tagManager);
    const reasons = [];
    const normalizedOriginal = String(original ?? '').trim();
    const normalizedTranslated = String(translated ?? '').trim();
    if (
        normalizedOriginal.length > 0 &&
        normalizedOriginal === normalizedTranslated &&
        hasTranslatableContentForIdenticalCheck(normalizedOriginal, tagManager)
    ) {
        reasons.push({
            id: 'identical-translation',
            label: 'Identical translation',
            message: 'The translation is identical to the original text.',
        });
    }
    const foreignScriptPattern = getForeignScriptPattern(
        options?.sourceLang ?? tagManager?.runtime?.sourceLang,
        options?.targetLang ?? tagManager?.runtime?.targetLang
    );
    if (foreignScriptPattern) {
        const foreignMatches = Array.from(new Set(output.match(foreignScriptPattern) || []));
        if (foreignMatches.length > 0) {
            reasons.push({
                id: 'foreign-characters',
                label: 'Foreign characters',
                message: `The translation contains unexpected source-script characters: ${foreignMatches
                    .slice(0, 8)
                    .join('')}`,
            });
        }
    }
    // Japanese and full-width square brackets share the same occurrence budget
    // as ASCII brackets. Normalize both sides so retained brackets still count.
    const [sourceJsonParts, outputJsonParts] = [source, output].map((text) =>
        text.replace(/[【［]/g, '[').replace(/[】］]/g, ']')
    );
    const hasExtraBrackets = ['{', '}', '[', ']'].some(
        (part) => outputJsonParts.split(part).length > sourceJsonParts.split(part).length
    );
    const leakedMessageKey = detectLeakedMessageKey(source, output);
    if (leakedMessageKey) {
        reasons.push(leakedMessageKey);
    } else if (hasExtraBrackets) {
        reasons.push({
            id: 'json-parts',
            label: 'JSON parts',
            message:
                'The translation contains more occurrences of a brace or square bracket than the original.',
        });
    }
    const contentLength = (text) => Array.from(text.replace(/[\p{P}\s⋯]/gu, '')).length;
    const sentenceLengths = (text) => {
        const normalized = withoutClosingQuotes(text).replace(/(\d)\.(?=\d)/g, '$1');
        return normalized
            .split(/[.!?。！？…⋯]+/u)
            .map(contentLength)
            .filter(Boolean);
    };
    const sourceLengths = sentenceLengths(source);
    const outputLengths = sentenceLengths(output);
    const significantSourceLengths = sourceLengths.filter((length) => length > 1);
    const missingCount = significantSourceLengths.length - outputLengths.length;
    // Cross-language counts cannot identify omitted sentences semantically.
    // Use the shortest surplus sentences to estimate the minimum missing content.
    const missingLength = significantSourceLengths
        .sort((a, b) => a - b)
        .slice(0, Math.max(0, missingCount))
        .reduce((total, length) => total + length, 0);
    if (missingCount > 0 && missingLength > contentLength(source) * 0.05) {
        reasons.push({
            id: 'fewer-sentences',
            label: 'Fewer sentences',
            message: `The original has ${sourceLengths.length} sentences, but the translation has ${outputLengths.length}.`,
        });
    }
    return reasons;
}
