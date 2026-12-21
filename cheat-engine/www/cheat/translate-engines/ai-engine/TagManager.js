import { getTagConsistencyMode } from './constants.js';
/**
 * TagManager
 * Game script tag escaping/unescaping
 * Handles preprocessing \V[5] -> ⟪TAG:xy5⟫ and postprocessing ⟪TAG:xy5⟫ -> \V[5]
 */

import {
    LLM_MAX_CONSECUTIVE_IDENTICAL_CHARS,
    SIMPLE_NEWLINE_TAG_CONFIG,
    TAG_BRACKET,
    TAG_CONFIGS,
    TAG_STYLE,
    TAG_TYPE,
} from './constants.js';
import { TagSyntax } from './TagSyntax.js';
import { ensureTranslateCacheRuntime } from '../../js/TranslateCacheRuntime.js';

const BRACKET_CLOSE_BY_OPEN = Object.freeze({
    [TAG_BRACKET.ANGLE]: '>',
    [TAG_BRACKET.SQUARE]: ']',
    [TAG_BRACKET.ROUND]: ')',
    [TAG_BRACKET.CURLY]: '}',
});

const ID_ALPHABET = 'abcdefghijklmnopqrstuvwxyz0123456789';
const ESCAPE_PREFIX_PATTERN = String.raw`(?:\\|\u001b)`;
const SPACE_RUN_TRIGGER_THRESHOLD = LLM_MAX_CONSECUTIVE_IDENTICAL_CHARS + 1;
const ESCAPE_TAG_SYMBOL_START_CLASS = 'A-Za-z${}|.!><^';
const PROTECTED_TAG_PREFIX = '__protected_encoded_tag__';
const LONG_RUN_TAG_CONFIGS = Object.freeze([
    { tagId: 'sp', character: ' ' },
    { tagId: 'sw', character: '　' },
]);
const SIMPLE_NEWLINE_PROMPT_DEFAULT = SIMPLE_NEWLINE_TAG_CONFIG.extraPromptForLlm;

const escapeRegExp = (value) => value.replace(/[.*+?^${}()|[\]\\]/g, String.raw`\$&`);

const makeTagIdSeed = (value) =>
    String(value || '')
        .toLowerCase()
        .replace(/[^a-z0-9]/g, '');

const cloneTagConfig = (config) => ({ ...config });

export class TagManager {
    constructor(runtime) {
        this.runtime = runtime;
        this.syntax = new TagSyntax();
        this.tagEntries = [];
        this.customParameterEntries = [];
        this.longRunEntries = [];
        this.simpleNEntry = {
            key: 'simpleN',
            description: 'simpleN',
            tagId: 'sn',
            requiredConsistency: true,
            addSpace: false,
            reservedWidth: 0,
            extraPromptForLlm: SIMPLE_NEWLINE_PROMPT_DEFAULT,
            prePattern: /\n/g,
            postPattern: this.syntax.pattern('sn', 'g'),
        };
        this.simpleNConfig = {
            requiredConsistency: true,
            reservedWidth: 0,
            extraPromptForLlm: SIMPLE_NEWLINE_PROMPT_DEFAULT,
        };
        this.spaceRunEntry = null;
        this.baseTagConfigs = TAG_CONFIGS.map(cloneTagConfig);
        this.customTagConfigs = [];
        this.initializeTagRegistry();
    }

    setTagFormat(format) {
        const syntax = new TagSyntax(format);
        if (syntax.format === this.syntax.format) return;
        this.syntax = syntax;
        this.initializeTagRegistry();
    }

    setSimpleNConfig(config = {}, options = {}) {
        const parsedReservedWidth = Number(config?.reservedWidth);
        const normalizedPrompt =
            typeof config?.extraPromptForLlm === 'string' ? config.extraPromptForLlm.trim() : '';

        this.simpleNConfig = {
            requiredConsistency: config?.requiredConsistency === true,
            consistencyMode: getTagConsistencyMode(config),
            reservedWidth:
                Number.isFinite(parsedReservedWidth) && parsedReservedWidth > 0
                    ? Math.floor(parsedReservedWidth)
                    : 0,
            extraPromptForLlm: normalizedPrompt || SIMPLE_NEWLINE_PROMPT_DEFAULT,
        };

        if (options?.reinitialize !== false) {
            this.initializeTagRegistry();
        }
    }

    buildNormalizedLongRunTagConfigs() {
        const normalized = [];
        const seenCharacters = new Set();

        for (const config of LONG_RUN_TAG_CONFIGS) {
            const character = typeof config?.character === 'string' ? config.character : '';
            if (!character || seenCharacters.has(character)) {
                continue;
            }

            const tagId =
                typeof config?.tagId === 'string'
                    ? config.tagId
                          .trim()
                          .toLowerCase()
                          .replace(/[^a-z0-9]/g, '')
                          .slice(0, 2)
                    : '';

            normalized.push({
                character,
                tagId,
            });
            seenCharacters.add(character);
        }

        return normalized;
    }

    createLongRunEntry(config, tagId, index) {
        const character = config.character;
        const codePoint = character.codePointAt(0);
        const safeCodePoint = Number.isFinite(codePoint)
            ? codePoint.toString(16).toUpperCase()
            : `IDX${index}`;
        const escapedCharacter = escapeRegExp(character);
        const key = `longRun${safeCodePoint}`;

        return {
            key,
            description: `longRun:${safeCodePoint}`,
            tagId,
            character,
            requiredConsistency: true,
            // Short line indentation is presentation data too, not model prose.
            prePattern: /[^\S\r\n]/.test(character)
                ? new RegExp(
                      `^${escapedCharacter}+|${escapedCharacter}{${SPACE_RUN_TRIGGER_THRESHOLD},}`,
                      'gm'
                  )
                : new RegExp(`${escapedCharacter}{${SPACE_RUN_TRIGGER_THRESHOLD},}`, 'g'),
            postPattern: this.syntax.pattern(String.raw`${tagId}(\d+)`),
        };
    }

    setBaseTagConfigs(baseTagConfigs = []) {
        this.baseTagConfigs = Array.isArray(baseTagConfigs)
            ? baseTagConfigs.map(cloneTagConfig)
            : TAG_CONFIGS.map(cloneTagConfig);
        this.initializeTagRegistry();
    }

    setCustomTagConfigs(customTagConfigs = []) {
        this.customTagConfigs = Array.isArray(customTagConfigs)
            ? customTagConfigs.map(cloneTagConfig)
            : [];
        this.initializeTagRegistry();
    }

    getPatternSignature(config) {
        const symbol = String(config.tagSymbol || '').toLowerCase();
        const type = config.type || '';
        const style = config.style || TAG_STYLE.ESCAPE;
        const bracket = config.type === TAG_TYPE.WITH_CUSTOM_PARAMETER ? config.bracket || '' : '';
        return `${style}:${type}:${symbol}:${bracket}`;
    }

    /**
     * Returns a Set of normalized detection patterns that are already covered by
     * registered tag entries. Used by the unknown tag scanner to filter false positives.
     * Pattern format matches scanForUnknownTags output: e.g. "\\FF[…]", "\\V[N]", "\\G"
     */
    getRegisteredDetectionPatterns() {
        const patterns = new Set();
        for (const entry of this.tagEntries) {
            const sym = String(entry.tagSymbol || '');
            if (!sym) continue;

            if (entry.style === TAG_STYLE.XML || entry.style === TAG_STYLE.PLAIN) {
                // XML tags are not detected by ESC_TAG_RE, skip
                continue;
            }

            if (entry.type === TAG_TYPE.WITHOUT_PARAMETER) {
                patterns.add(`\\${sym}`);
            } else if (entry.type === TAG_TYPE.WITH_NUMERIC_PARAMETER) {
                patterns.add(`\\${sym}[N]`);
            } else if (entry.type === TAG_TYPE.WITH_CUSTOM_PARAMETER) {
                const bracket = entry.bracket || '[';
                if (bracket === '[') {
                    patterns.add(`\\${sym}[N]`);
                    patterns.add(`\\${sym}[…]`);
                } else if (bracket === '<') {
                    patterns.add(`\\${sym}<…>`);
                } else if (bracket === '(') {
                    patterns.add(`\\${sym}(…)`);
                } else if (bracket === '{') {
                    patterns.add(`\\${sym}{…}`);
                }
            }
        }
        return patterns;
    }

    initializeTagRegistry() {
        const configs = [...this.baseTagConfigs, ...this.customTagConfigs];
        const longRunTagConfigs = this.buildNormalizedLongRunTagConfigs();
        const usedTagIds = new Set();
        const usedLongRunTagIds = new Set();
        const usedPatternSignatures = new Set();
        const simpleNId = 'sn';

        // Keep newline tag stable across sessions, prompts and LLM responses.
        usedTagIds.add(simpleNId);

        for (const config of longRunTagConfigs) {
            if (config.tagId?.length === 2) {
                usedTagIds.add(config.tagId);
            }
        }

        this.tagEntries = [];
        this.customParameterEntries = [];
        this.longRunEntries = [];

        for (let i = 0; i < configs.length; i++) {
            const config = this.validateAndNormalizeConfig(configs[i], i);

            // Deduplicate: skip entries with same effective regex pattern signature
            const patternSignature = this.getPatternSignature(config);
            if (usedPatternSignatures.has(patternSignature)) {
                continue;
            }
            usedPatternSignatures.add(patternSignature);

            const tagId = this.generateUniqueTagId(config, usedTagIds);
            const entry = this.createTagEntry(config, tagId, i);
            this.tagEntries.push(entry);
            if (entry.type === TAG_TYPE.WITH_CUSTOM_PARAMETER) {
                this.customParameterEntries.push(entry);
            }
            usedTagIds.add(tagId);
        }

        this.simpleNEntry = {
            key: 'simpleN',
            description: 'simpleN',
            tagId: simpleNId,
            requiredConsistency: this.simpleNConfig.requiredConsistency === true,
            consistencyMode: getTagConsistencyMode(this.simpleNConfig),
            addSpace: false,
            reservedWidth: this.simpleNConfig.reservedWidth,
            extraPromptForLlm: this.simpleNConfig.extraPromptForLlm,
            prePattern: /\n/g,
            postPattern: this.syntax.pattern(simpleNId, 'g'),
        };

        this.longRunEntries = longRunTagConfigs.map((config, index) => {
            let tagId = config.tagId;
            if (tagId?.length !== 2 || usedLongRunTagIds.has(tagId)) {
                tagId = this.generateUniqueTagId(
                    {
                        description: `longRun${index}`,
                    },
                    usedTagIds
                );
            }

            usedTagIds.add(tagId);
            usedLongRunTagIds.add(tagId);
            return this.createLongRunEntry(config, tagId, index);
        });

        this.spaceRunEntry = this.longRunEntries[0] || null;
    }

    validateAndNormalizeConfig(config, index) {
        const normalized = { ...config };

        if (!normalized || typeof normalized !== 'object') {
            throw new Error(`Invalid tag config at index ${index}`);
        }
        if (typeof normalized.description !== 'string' || !normalized.description) {
            throw new Error(`Tag config missing description at index ${index}`);
        }
        if (typeof normalized.tagSymbol !== 'string') {
            throw new Error(`Tag config missing tagSymbol: ${normalized.description}`);
        }
        if (typeof normalized.requiredConsistency !== 'boolean') {
            throw new Error(`Tag config missing requiredConsistency: ${normalized.description}`);
        }
        if (!Object.values(TAG_TYPE).includes(normalized.type)) {
            throw new Error(`Tag config has invalid type: ${normalized.description}`);
        }

        // Normalize style — default to ESCAPE for backward compatibility
        normalized.style = Object.values(TAG_STYLE).includes(normalized.style)
            ? normalized.style
            : TAG_STYLE.ESCAPE;

        if (normalized.type === TAG_TYPE.WITH_CUSTOM_PARAMETER) {
            if (normalized.style === TAG_STYLE.XML) {
                // XML custom-parameter tags use colon as separator; bracket defaults to NONE
                normalized.bracket = Object.values(TAG_BRACKET).includes(normalized.bracket)
                    ? normalized.bracket
                    : TAG_BRACKET.NONE;
                if (typeof normalized.maskValue !== 'boolean') {
                    normalized.maskValue = false;
                }
            } else {
                // Escape-style: bracket must be a real bracket (not NONE)
                if (
                    !Object.values(TAG_BRACKET).includes(normalized.bracket) ||
                    normalized.bracket === TAG_BRACKET.NONE
                ) {
                    throw new Error(
                        `Custom-parameter tag missing valid bracket: ${normalized.description}`
                    );
                }
                if (typeof normalized.maskValue !== 'boolean') {
                    throw new Error(
                        `Custom-parameter tag missing maskValue: ${normalized.description}`
                    );
                }
            }
        }

        normalized.addSpace = !!normalized.addSpace;
        const parsedReservedWidth = Number(normalized.reservedWidth);
        normalized.reservedWidth =
            Number.isFinite(parsedReservedWidth) && parsedReservedWidth > 0
                ? Math.floor(parsedReservedWidth)
                : 0;

        normalized.extraPromptForLlm =
            typeof normalized.extraPromptForLlm === 'string'
                ? normalized.extraPromptForLlm.trim()
                : '';

        // alwaysTranslate: only valid for non-masked withCustomParameter or withoutParameter
        // (not applicable when maskValue is true — value is not sent to LLM)
        const isMasked =
            normalized.type === TAG_TYPE.WITH_CUSTOM_PARAMETER && normalized.maskValue === true;
        normalized.alwaysTranslate = !isMasked && normalized.alwaysTranslate === true;

        // alwaysAddToKnowledgeBase: only valid for withCustomParameter (non-masked, non-numeric)
        const supportsKbase = !isMasked && normalized.type === TAG_TYPE.WITH_CUSTOM_PARAMETER;
        normalized.alwaysAddToKnowledgeBase =
            supportsKbase && normalized.alwaysAddToKnowledgeBase === true;

        return normalized;
    }

    generateUniqueTagId(config, usedTagIds) {
        const seedSource = makeTagIdSeed(config.description) || 't';
        const firstChar = seedSource[0] || 't';
        const preferredSecondChar = seedSource[1] || '0';
        const preferred = `${firstChar}${preferredSecondChar}`;

        if (!usedTagIds.has(preferred)) {
            return preferred;
        }

        for (const secondChar of ID_ALPHABET) {
            const candidate = `${firstChar}${secondChar}`;
            if (!usedTagIds.has(candidate)) {
                return candidate;
            }
        }

        for (const first of ID_ALPHABET) {
            for (const second of ID_ALPHABET) {
                const candidate = `${first}${second}`;
                if (!usedTagIds.has(candidate)) {
                    return candidate;
                }
            }
        }

        throw new Error('No available 2-char tag identifiers left');
    }

    createTagEntry(config, tagId, index) {
        const key = `${config.description}#${index}`;
        const symbol = config.tagSymbol;
        const escapedSymbol = escapeRegExp(symbol);
        const isXml = config.style === TAG_STYLE.XML;

        // ---- XML-style tags: <Symbol>, <Symbol:N>, <Symbol:value> ----

        if (isXml && config.type === TAG_TYPE.WITH_NUMERIC_PARAMETER) {
            return {
                ...config,
                key,
                tagId,
                // Matches <Symbol:123>
                prePattern: new RegExp(String.raw`<${escapedSymbol}:(\d+)>`, 'gi'),
                // Same encoded form as escape-style numeric: ⟪TAG:idN⟫
                postPattern: this.syntax.pattern(String.raw`${tagId}(\d+)`),
            };
        }

        if (isXml && config.type === TAG_TYPE.WITHOUT_PARAMETER) {
            return {
                ...config,
                key,
                tagId,
                // Matches <Symbol>
                prePattern: new RegExp(`<${escapedSymbol}>`, 'gi'),
                // Same encoded form as escape-style no-param: ⟪TAG:id⟫
                postPattern: this.syntax.pattern(tagId),
            };
        }

        if (isXml && config.type === TAG_TYPE.WITH_CUSTOM_PARAMETER) {
            // Original: <Symbol:value>  Encoded: ⟪TAG:id<value>⟫ (angle brackets for encoding)
            return {
                ...config,
                key,
                tagId,
                bracket: '<', // encoding bracket (for customParameterEntries / normalizeTagIdentity)
                bracketClose: '>', // encoding bracket close
                // Matches <Symbol:anything-except-> >
                prePattern: new RegExp(`<${escapedSymbol}:([^>]*)>`, 'gi'),
                postPattern: this.syntax.pattern(`${tagId}<([^>]*)>`),
            };
        }

        // Plain plugin controls share masking/validation but have no backslash.
        const sourcePrefix = config.style === TAG_STYLE.PLAIN ? '' : ESCAPE_PREFIX_PATTERN;
        const sourceFlags = config.style === TAG_STYLE.PLAIN ? 'g' : 'gi';

        if (config.type === TAG_TYPE.WITH_NUMERIC_PARAMETER) {
            return {
                ...config,
                key,
                tagId,
                prePattern: new RegExp(
                    String.raw`${sourcePrefix}${escapedSymbol}\[(\d+)\]`,
                    sourceFlags
                ),
                postPattern: this.syntax.pattern(String.raw`${tagId}(\d+)`),
            };
        }

        if (config.type === TAG_TYPE.WITHOUT_PARAMETER) {
            return {
                ...config,
                key,
                tagId,
                prePattern: new RegExp(`${sourcePrefix}${escapedSymbol}(?![A-Za-z])`, sourceFlags),
                postPattern: this.syntax.pattern(tagId),
            };
        }

        if (config.type === TAG_TYPE.WITH_CUSTOM_PARAMETER) {
            const open = config.bracket;
            const close = BRACKET_CLOSE_BY_OPEN[open];
            const escapedOpen = escapeRegExp(open);
            const escapedClose = escapeRegExp(close);
            const valueCapture = `([^${escapedClose}]*)`;
            return {
                ...config,
                key,
                tagId,
                bracketClose: close,
                prePattern: new RegExp(
                    `${sourcePrefix}${escapedSymbol}${escapedOpen}${valueCapture}${escapedClose}`,
                    sourceFlags
                ),
                postPattern: this.syntax.pattern(
                    `${tagId}${escapedOpen}${valueCapture}${escapedClose}`
                ),
            };
        }

        // Legacy TAG_TYPE.XML — kept for backward compatibility; use style: TAG_STYLE.XML instead
        if (config.type === TAG_TYPE.XML) {
            return {
                ...config,
                key,
                tagId,
                prePattern: new RegExp(`<${escapedSymbol}>`, 'gi'),
                postPattern: this.syntax.pattern(tagId),
            };
        }

        throw new Error(`Unsupported tag type: ${config.description}`);
    }

    /** Translation-only ruby expansion; source/cache identity remains with the caller. */
    prepareTranslationText(text) {
        let result = text;
        for (const entry of this.tagEntries) {
            if (
                (entry.translationMode !== 'rubyBase' &&
                    entry.translationMode !== 'rubyBaseFirst') ||
                entry.type !== TAG_TYPE.WITH_CUSTOM_PARAMETER ||
                entry.style === TAG_STYLE.XML ||
                entry.bracket !== '['
            )
                continue;
            for (let depth = 0; depth < 16; depth++) {
                const next = this.replaceEscapeStyleCustomTags(result, entry, (value, token) => {
                    const comma =
                        entry.translationMode === 'rubyBaseFirst'
                            ? value.indexOf(',')
                            : value.lastIndexOf(',');
                    if (comma >= 0) return value.slice(0, comma);
                    if (entry.translationMode === 'rubyBaseFirst') {
                        const alternate =
                            /^(\p{Script=Han}+)\/[\p{Script=Hiragana}\p{Script=Katakana}ー]+$/u.exec(
                                value
                            );
                        if (alternate) return alternate[1];
                    }
                    return token;
                }).text;
                if (next === result) break;
                result = next;
            }
        }
        return result;
    }

    withProtectedPlainControls(text, transform) {
        if (typeof text !== 'string') return transform(text);
        let marker = '\uE000PLUGIN_CONTROL';
        while (text.includes(marker)) marker += '_';
        const controls = [];
        let prepared = text;
        for (const entry of this.customParameterEntries) {
            if (entry.style !== TAG_STYLE.PLAIN || !entry.maskValue) continue;
            prepared = this.replaceEscapeStyleCustomTags(prepared, entry, (_value, token) => {
                const id = controls.push(token) - 1;
                return `${marker}${id}\uE001`;
            }).text;
        }
        let result = transform(prepared);
        for (let id = 0; id < controls.length; id++)
            result = result.split(`${marker}${id}\uE001`).join(controls[id]);
        return result;
    }

    preprocessTags(text) {
        if (typeof text !== 'string') {
            return { preprocessedText: text, tagCounts: {}, caseMap: {} };
        }

        let result = this.prepareTranslationText(text);
        const tagCounts = {};
        const caseMap = {
            tagFormat: this.syntax.format,
            maskedByTagKey: {},
            expectedMaskedIdsByTagKey: {},
            hasLiteralClosingTag: text.includes(this.syntax.closingTag),
        };

        for (const entry of this.tagEntries) {
            const matches = result.match(entry.prePattern) || [];
            tagCounts[entry.key] = matches.length;

            if (entry.type === TAG_TYPE.WITH_NUMERIC_PARAMETER) {
                result = result.replace(entry.prePattern, (_, param) => {
                    return this.syntax.encode(`${entry.tagId}${param}`);
                });
                continue;
            }

            if (entry.type === TAG_TYPE.WITHOUT_PARAMETER) {
                result = result.replace(entry.prePattern, () => {
                    return this.syntax.encode(`${entry.tagId}`);
                });
                continue;
            }

            if (entry.type === TAG_TYPE.WITH_CUSTOM_PARAMETER) {
                const maskedValues = [];
                let replacementResult;

                if (entry.style === TAG_STYLE.XML) {
                    replacementResult = this.replaceXmlCustomTags(result, entry, (paramValue) => {
                        if (!entry.maskValue) {
                            return this.syntax.encode(
                                `${entry.tagId}${entry.bracket}${paramValue}${entry.bracketClose}`
                            );
                        }

                        const nextMaskId = maskedValues.length;
                        maskedValues.push(paramValue);
                        return this.syntax.encode(
                            `${entry.tagId}${entry.bracket}${nextMaskId}${entry.bracketClose}`
                        );
                    });
                } else {
                    replacementResult = this.replaceEscapeStyleCustomTags(
                        result,
                        entry,
                        (paramValue) => {
                            if (!entry.maskValue) {
                                return this.syntax.encode(
                                    `${entry.tagId}${entry.bracket}${paramValue}${entry.bracketClose}`
                                );
                            }

                            const nextMaskId = maskedValues.length;
                            maskedValues.push(paramValue);
                            return this.syntax.encode(
                                `${entry.tagId}${entry.bracket}${nextMaskId}${entry.bracketClose}`
                            );
                        }
                    );
                }

                result = replacementResult.text;
                tagCounts[entry.key] = replacementResult.count;

                if (entry.maskValue) {
                    caseMap.maskedByTagKey[entry.key] = maskedValues;
                    caseMap.expectedMaskedIdsByTagKey[entry.key] = maskedValues.map(
                        (_, idx) => idx
                    );
                }
                continue;
            }

            if (entry.type === TAG_TYPE.XML) {
                result = result.replace(entry.prePattern, () =>
                    this.syntax.encode(`${entry.tagId}`)
                );
            }
        }

        caseMap.expectedLongRunLengthsByTagKey = {};
        for (const entry of this.longRunEntries) {
            const expectedRunLengths = [];
            const runMatches = result.match(entry.prePattern) || [];
            tagCounts[entry.key] = runMatches.length;
            result = result.replace(entry.prePattern, (run) => {
                expectedRunLengths.push(run.length);
                return this.syntax.encode(`${entry.tagId}${run.length}`);
            });
            caseMap.expectedLongRunLengthsByTagKey[entry.key] = expectedRunLengths;
        }

        const newlineMatches = result.match(this.simpleNEntry.prePattern) || [];
        tagCounts[this.simpleNEntry.key] = newlineMatches.length;
        result = result.replace(
            this.simpleNEntry.prePattern,
            this.syntax.encode(`${this.simpleNEntry.tagId}`)
        );

        return { preprocessedText: result, tagCounts, caseMap };
    }

    postprocessTags(text, tagCounts, caseMap) {
        if (caseMap?.tagFormat && caseMap.tagFormat !== this.syntax.format) {
            const parser = Object.create(this);
            parser.syntax = new TagSyntax(caseMap.tagFormat);
            parser.initializeTagRegistry();
            return parser.postprocessTags(text, tagCounts, caseMap);
        }

        if (typeof text !== 'string') {
            return {
                text,
                valid: false,
                errorReason: 'Value is not a string',
                expectedCounts: tagCounts,
                actualCounts: {},
            };
        }

        const strictResult = this.postprocessTagsOnce(text, tagCounts, caseMap, {
            allowLooseXmlCustomTagClosing: false,
        });

        if (
            strictResult.valid ||
            strictResult.errorReason !== 'Unresolved encoded tags left in output'
        ) {
            return strictResult;
        }

        const fallbackXmlTagIds = new Set();
        const strictText = strictResult.text;
        for (const entry of this.customParameterEntries) {
            if (entry.style !== TAG_STYLE.XML) {
                continue;
            }

            const tokenPrefix = `${this.syntax.open}${entry.tagId}${entry.bracket}`.toLowerCase();
            const expectedCount = Number(tagCounts?.[entry.key] || 0);
            if (
                expectedCount > 0 ||
                String(strictText || '')
                    .toLowerCase()
                    .includes(tokenPrefix)
            ) {
                fallbackXmlTagIds.add(entry.tagId);
            }
        }

        if (fallbackXmlTagIds.size === 0) {
            return strictResult;
        }

        return this.postprocessTagsOnce(text, tagCounts, caseMap, {
            allowLooseXmlCustomTagClosing: true,
            onlyLooseXmlTagIds: fallbackXmlTagIds,
            skipMalformedRangeProtection: true,
        });
    }

    postprocessTagsOnce(text, tagCounts, caseMap, options = {}) {
        const malformedBreak = /<br["'][^>]*>/i.exec(text);
        if (malformedBreak) {
            return {
                text,
                valid: false,
                errorReason: `Malformed line-break tag: ${malformedBreak[0]}`,
                expectedCounts: tagCounts,
                actualCounts: {},
            };
        }
        let result = this.prepareTranslationText(text);
        const actualCounts = {};
        // Plain controls are executable plugin syntax. Only encoded placeholders
        // may restore them; never accept code invented in the model's prose.
        const plainEntries = this.customParameterEntries.filter(
            (entry) => entry.style === TAG_STYLE.PLAIN && entry.maskValue
        );
        let ordinaryText = result;
        const encodedRanges = this.mergeOverlappingRanges(
            (plainEntries.length ? this.syntax.tokens(result) : []).map((token) => ({
                start: token.index,
                end: token.end,
            }))
        );
        for (const range of encodedRanges.reverse())
            ordinaryText = ordinaryText.slice(0, range.start) + ordinaryText.slice(range.end);
        for (const entry of plainEntries) {
            if (
                entry.style === TAG_STYLE.PLAIN &&
                this.replaceEscapeStyleCustomTags(ordinaryText, entry, () => '').count
            ) {
                return {
                    text: result,
                    valid: false,
                    errorReason: 'Unmasked plugin control code in output',
                    expectedCounts: tagCounts,
                    actualCounts,
                };
            }
        }
        const usedMaskedIdsByTagKey = {};
        const maskedByTagKey = caseMap?.maskedByTagKey || {};
        const allowLooseXmlCustomTagClosing = options?.allowLooseXmlCustomTagClosing === true;
        const onlyLooseXmlTagIds = options?.onlyLooseXmlTagIds || null;
        const skipMalformedRangeProtection = options?.skipMalformedRangeProtection === true;
        const processingEntries = [
            ...this.tagEntries.filter((entry) => entry.type === TAG_TYPE.WITH_CUSTOM_PARAMETER),
            ...this.tagEntries.filter((entry) => entry.type !== TAG_TYPE.WITH_CUSTOM_PARAMETER),
        ];
        if (!skipMalformedRangeProtection) {
            const malformedCustomRanges = this.findMalformedEncodedCustomTagRanges(result, {
                allowLooseXmlCustomTagClosing,
            });
            result = this.protectEncodedTagsInRanges(
                result,
                malformedCustomRanges,
                PROTECTED_TAG_PREFIX
            );
        }

        // Unmasking an outer parameter can reveal encoded tags whose entries
        // were already processed. Decode those in subsequent passes and retain
        // their counts for consistency validation. Bound expansion by the number
        // of masked values so malformed/cyclic input cannot loop indefinitely.
        const maxDecodePasses = Object.values(maskedByTagKey).reduce(
            (total, values) => total + values.length,
            1
        );
        for (let pass = 0; pass < maxDecodePasses; pass++) {
            const beforePass = result;
            for (const entry of processingEntries) {
                if (entry.type === TAG_TYPE.WITH_NUMERIC_PARAMETER) {
                    const matches = result.match(entry.postPattern) || [];
                    actualCounts[entry.key] = (actualCounts[entry.key] || 0) + matches.length;
                    result = result.replace(
                        entry.postPattern,
                        (match, param, offset, sourceText) => {
                            if (entry.style === TAG_STYLE.XML) {
                                return `<${entry.tagSymbol}:${param}>`;
                            }

                            return this.appendSpaceAfterLetterEndedEscapeTag(
                                `${entry.style === TAG_STYLE.PLAIN ? '' : '\\'}${entry.tagSymbol}[${param}]`,
                                sourceText[offset + match.length] || ''
                            );
                        }
                    );
                    continue;
                }

                if (entry.type === TAG_TYPE.WITHOUT_PARAMETER) {
                    const matches = result.match(entry.postPattern) || [];
                    actualCounts[entry.key] = (actualCounts[entry.key] || 0) + matches.length;
                    result = result.replace(entry.postPattern, (match, offset, sourceText) => {
                        if (entry.style === TAG_STYLE.XML) {
                            return `<${entry.tagSymbol}>`;
                        }
                        const replacement = `${entry.style === TAG_STYLE.PLAIN ? '' : '\\'}${entry.tagSymbol}`;
                        if (entry.addSpace) {
                            return `${replacement} `;
                        }

                        return this.appendSpaceAfterLetterEndedEscapeTag(
                            replacement,
                            sourceText[offset + match.length] || ''
                        );
                    });
                    continue;
                }

                if (entry.type === TAG_TYPE.WITH_CUSTOM_PARAMETER) {
                    if (
                        onlyLooseXmlTagIds &&
                        entry.style === TAG_STYLE.XML &&
                        !onlyLooseXmlTagIds.has(entry.tagId)
                    ) {
                        actualCounts[entry.key] = 0;
                        continue;
                    }

                    const replacementResult = this.replaceEncodedCustomTags(
                        result,
                        entry,
                        (paramValue, context = {}) => {
                            let resolvedValue = paramValue;

                            if (entry.maskValue) {
                                const maskedValues = maskedByTagKey[entry.key] || [];
                                const maskId = Number(paramValue);
                                if (!usedMaskedIdsByTagKey[entry.key]) {
                                    usedMaskedIdsByTagKey[entry.key] = new Set();
                                }
                                if (Number.isFinite(maskId)) {
                                    usedMaskedIdsByTagKey[entry.key].add(maskId);
                                }
                                resolvedValue =
                                    Number.isFinite(maskId) && maskedValues[maskId] !== undefined
                                        ? maskedValues[maskId]
                                        : paramValue;
                            }

                            if (entry.style === TAG_STYLE.XML) {
                                return `<${entry.tagSymbol}:${resolvedValue}>`;
                            }

                            return this.appendSpaceAfterLetterEndedEscapeTag(
                                `${entry.style === TAG_STYLE.PLAIN ? '' : '\\'}${entry.tagSymbol}${entry.bracket}${resolvedValue}${entry.bracketClose}`,
                                context.nextChar || ''
                            );
                        },
                        {
                            allowLooseXmlCustomTagClosing,
                        }
                    );
                    result = replacementResult.text;
                    actualCounts[entry.key] =
                        (actualCounts[entry.key] || 0) + replacementResult.count;
                    continue;
                }

                // Legacy TAG_TYPE.XML — always restores as <symbol>
                if (entry.type === TAG_TYPE.XML) {
                    const matches = result.match(entry.postPattern) || [];
                    actualCounts[entry.key] = (actualCounts[entry.key] || 0) + matches.length;
                    result = result.replace(entry.postPattern, () => `<${entry.tagSymbol}>`);
                }
            }

            if (result === beforePass) break;
        }

        // LLMs sometimes insert raw line wraps inside escape-command chains
        // (e.g. "\\AA[FFF]\n\\FH[OFF]"). Remove only those literal wraps;
        // intended newlines are still encoded as ⟪TAG:…⟫ at this stage.
        result = this.repairLiteralLineWrapsAroundEscapeTags(result);

        // Keep only newlines that were explicitly preserved as safe tags.
        // Any literal line breaks returned by the LLM are removed before unpacking.
        result = result.replace(/\r?\n/g, '');

        const simpleNMatches = result.match(this.simpleNEntry.postPattern) || [];
        actualCounts[this.simpleNEntry.key] = simpleNMatches.length;
        result = result.replace(this.simpleNEntry.postPattern, () => '\n');

        const expectedLongRunLengthsByTagKey = caseMap?.expectedLongRunLengthsByTagKey || {};
        const actualLongRunLengthsByTagKey = {};
        for (const entry of this.longRunEntries) {
            const actualRunLengths = [];
            const runMatches = result.match(entry.postPattern) || [];
            actualCounts[entry.key] = runMatches.length;
            result = result.replace(entry.postPattern, (match, runLengthText) => {
                const runLength = Number(runLengthText);
                actualRunLengths.push(runLength);

                if (!Number.isSafeInteger(runLength) || runLength < 0) {
                    return match;
                }

                return entry.character.repeat(runLength);
            });
            actualLongRunLengthsByTagKey[entry.key] = actualRunLengths;
        }

        const originalHadClosingTag = !!caseMap?.hasLiteralClosingTag;
        result = this.restoreProtectedEncodedTags(result, PROTECTED_TAG_PREFIX);
        if (!originalHadClosingTag) {
            result = result.replace(this.syntax.closingPattern(), '');
        }

        let hasUnresolvedEscapedTag = this.syntax.tokens(result).length > 0;
        if (hasUnresolvedEscapedTag && onlyLooseXmlTagIds instanceof Set) {
            hasUnresolvedEscapedTag = false;
            for (const entry of this.customParameterEntries) {
                if (entry.style !== TAG_STYLE.XML || !onlyLooseXmlTagIds.has(entry.tagId)) {
                    continue;
                }

                const tokenPrefix =
                    `${this.syntax.open}${entry.tagId}${entry.bracket}`.toLowerCase();
                if (result.toLowerCase().includes(tokenPrefix)) {
                    hasUnresolvedEscapedTag = true;
                    break;
                }
            }
        }
        if (hasUnresolvedEscapedTag) {
            // Keep every occurrence, including malformed/unclosed tokens. Offsets
            // refer to the postprocessed text and distinguish repeated tags.
            const completeTokens = new Map(
                this.syntax.tokens(result).map((token) => [token.index, token])
            );
            const starts = [...result.matchAll(this.syntax.prefixPattern())].map(
                (match) => match.index
            );
            const unresolvedTags = starts.map((index, occurrence) => {
                const next = starts[occurrence + 1] ?? result.length;
                const closing = result.indexOf(this.syntax.close, index);
                const end =
                    completeTokens.get(index)?.end ??
                    (closing >= 0 && closing < next ? closing + 1 : next);
                return {
                    tag: result.slice(index, end),
                    index,
                    context: result.slice(
                        Math.max(0, index - 40),
                        Math.min(result.length, end + 40)
                    ),
                };
            });
            return {
                text: result,
                valid: false,
                errorReason: 'Unresolved encoded tags left in output',
                unresolvedTags,
                expectedCounts: tagCounts,
                actualCounts,
            };
        }

        // Inspect before the advisory checks strip surrounding game tags.
        // A broken transport token can be nested inside a valid name command.
        const transportFragments = [...result.matchAll(/⟪[^\r\n]*|\bTAG:[^\s]*|⟫/gi)].filter(
            (match) =>
                (!/^tag:$/i.test(match[0]) ||
                    match[0] === 'TAG:' ||
                    result[match.index - 1] === '<') &&
                !(
                    /^tag:/i.test(match[0]) &&
                    result[match.index - 1] === '<' &&
                    result[match.index - 2] !== '<' &&
                    /^tag:[^<>]*>/i.test(result.slice(match.index))
                )
        );
        if (transportFragments.length) {
            return {
                text: result,
                valid: false,
                errorReason: 'Unresolved encoded tags left in output',
                unresolvedTags: transportFragments.map((match) => ({
                    tag: match[0],
                    index: match.index,
                    context: result,
                })),
                expectedCounts: tagCounts,
                actualCounts,
            };
        }
        for (const entry of plainEntries) {
            const restored = [];
            this.replaceEscapeStyleCustomTags(result, entry, (value) => {
                restored.push(value);
                return '';
            });
            const expected = maskedByTagKey[entry.key] || [];
            if (
                restored.length !== expected.length ||
                restored.some((value, index) => value !== expected[index])
            )
                return {
                    text: result,
                    valid: false,
                    errorReason: 'Plugin control code was changed',
                    expectedCounts: tagCounts,
                    actualCounts,
                };
        }
        let valid = this.areAllTagsWithRequiredConsistencyValid(tagCounts, actualCounts);

        const expectedMaskedIdsByTagKey = caseMap?.expectedMaskedIdsByTagKey || {};
        const maskedIdsValid = Object.keys(expectedMaskedIdsByTagKey).every((key) => {
            const expected = expectedMaskedIdsByTagKey[key] || [];
            const seenSet = usedMaskedIdsByTagKey[key] || new Set();
            const mode = getTagConsistencyMode(this.tagEntries.find((entry) => entry.key === key));
            if (mode === 'any' || mode === 'missing')
                return [...seenSet].every((id) => expected.includes(id));
            if (expected.length !== seenSet.size) {
                return false;
            }
            return expected.every((maskId) => seenSet.has(maskId));
        });

        if (!maskedIdsValid) {
            valid = false;
        }

        const longRunsValid = this.longRunEntries.every((entry) => {
            const expectedRuns = expectedLongRunLengthsByTagKey[entry.key] || [];
            const actualRuns = actualLongRunLengthsByTagKey[entry.key] || [];
            return (
                expectedRuns.length === actualRuns.length &&
                expectedRuns.every((length, index) => actualRuns[index] === length)
            );
        });

        if (!longRunsValid) {
            valid = false;
        }

        const differences = {};
        if (!valid) {
            const allKeys = new Set([
                ...Object.keys(tagCounts || {}),
                ...Object.keys(actualCounts || {}),
            ]);

            for (const key of allKeys) {
                const expected = Number(tagCounts?.[key] || 0);
                const got = Number(actualCounts?.[key] || 0);
                if (expected === got) {
                    continue;
                }

                differences[key] = {
                    expected,
                    got,
                };
            }
        }

        return {
            text: result,
            valid,
            errorReason: valid ? undefined : 'Tag count mismatch',
            differences,
            expectedLongRunLengthsByTagKey,
            actualLongRunLengthsByTagKey,
            expectedMaskedIdsByTagKey,
            actualMaskedIdsByTagKey: Object.fromEntries(
                Object.entries(usedMaskedIdsByTagKey).map(([key, ids]) => [key, [...ids]])
            ),
            expectedCounts: tagCounts,
            actualCounts,
            suspicions: this.getConsistencySuspicions(tagCounts, actualCounts),
        };
    }

    areAllTagsWithRequiredConsistencyValid(expectedCounts, actualCounts) {
        return this.tagEntries.every((entry) => {
            const expected = Number(expectedCounts?.[entry.key] || 0);
            const actual = Number(actualCounts?.[entry.key] || 0);
            const mode = getTagConsistencyMode(entry);
            return mode === 'full' ? actual === expected : mode !== 'missing' || actual <= expected;
        });
    }

    getConsistencySuspicions(expectedCounts, actualCounts) {
        return [...this.tagEntries, this.simpleNEntry].flatMap((entry) => {
            const expected = Number(expectedCounts?.[entry.key] || 0);
            const actual = Number(actualCounts?.[entry.key] || 0);
            const mode = getTagConsistencyMode(entry);
            if (expected === actual || !['missing', 'any'].includes(mode)) return [];
            const symbol = entry.tagSymbol || 'n';
            const tag =
                entry.style === TAG_STYLE.XML
                    ? `<${symbol}>`
                    : `\\${symbol}${entry.type === TAG_TYPE.WITH_NUMERIC_PARAMETER ? '[N]' : ''}`;
            return [
                {
                    id: `tag-${actual < expected ? 'missing' : 'inconsistent'}:${tag}`,
                    label: `${actual < expected ? 'Missing' : 'Inconsistent'} ${tag} tag`,
                    message: `Tag ${tag} appeared ${actual} times instead of ${expected}.`,
                },
            ];
        });
    }

    /**
     * Validate that no unknown ⟪TAG:…⟫ tags were hallucinated
     * @param {string} rawText - Original text with escape codes
     * @param {Object} originalPreprocessed - Original preprocessed result
     * @returns {Object} {valid, unknownTags[]}
     */
    validateUnknownTags(rawText, originalPreprocessed) {
        if (typeof rawText !== 'string') {
            return { valid: true, unknownTags: [] };
        }

        const syntax = new TagSyntax(originalPreprocessed.caseMap?.tagFormat || this.syntax.format);
        const originalTags = new Set(
            syntax
                .tokens(originalPreprocessed.preprocessedText)
                .map((token) => this.normalizeTagIdentity(token.payload))
        );
        const unknownTags = syntax
            .tokens(rawText)
            .map((token) => token.payload)
            .filter((tag) => !originalTags.has(this.normalizeTagIdentity(tag)));

        return {
            valid: unknownTags.length === 0,
            unknownTags,
        };
    }

    normalizeTagIdentity(tag) {
        if (typeof tag !== 'string') {
            return tag;
        }

        for (const entry of this.customParameterEntries) {
            const open = entry.bracket;
            const close = entry.bracketClose;
            const prefix = `${entry.tagId}${open}`;
            if (tag.startsWith(prefix) && tag.endsWith(close)) {
                return `${entry.tagId}${open}${close}`;
            }
        }

        return tag;
    }

    appendSpaceAfterLetterEndedEscapeTag(replacement, nextChar) {
        if (typeof replacement !== 'string' || typeof nextChar !== 'string') {
            return replacement;
        }

        if (!/[A-Za-z]$/.test(replacement) || !/^[A-Za-z]$/.test(nextChar)) {
            return replacement;
        }

        return `${replacement} `;
    }

    replaceXmlCustomTags(text, entry, replacementFactory) {
        const prefix = `<${entry.tagSymbol}:`.toLowerCase();
        const lower = text.toLowerCase();
        let cursor = 0;
        let count = 0;
        let output = '';
        while (cursor < text.length) {
            const start = lower.indexOf(prefix, cursor);
            if (start === -1) {
                output += text.slice(cursor);
                break;
            }
            output += text.slice(cursor, start);
            // Read the complete value, including nested XML, rather than stopping
            // at the first inner closing bracket and corrupting token ownership.
            const balanced = this.readBalancedValue(text, start, '<', '>');
            if (!balanced) {
                output += text[start];
                cursor = start + 1;
                continue;
            }
            const value = balanced.value.slice(prefix.length - 1);
            const nested = entry.maskValue
                ? { text: value, count: 0 }
                : this.replaceXmlCustomTags(value, entry, replacementFactory);
            output += replacementFactory(nested.text);
            count += nested.count + 1;
            cursor = balanced.closeIndex + 1;
        }
        return { text: output, count };
    }

    replaceEncodedCustomTags(text, entry, replacementFactory, options = {}) {
        if (typeof text !== 'string') {
            return { text, count: 0 };
        }

        const tokenPrefix = `${this.syntax.open}${entry.tagId}${entry.bracket}`.toLowerCase();
        const source = text;
        const sourceLower = source.toLowerCase();
        const open = entry.bracket;
        const close = entry.bracketClose;
        const allowLooseXmlCustomTagClosing = options?.allowLooseXmlCustomTagClosing === true;
        let cursor = 0;
        let count = 0;
        let output = '';

        while (cursor < source.length) {
            const tokenStart = sourceLower.indexOf(tokenPrefix, cursor);
            if (tokenStart === -1) {
                output += source.slice(cursor);
                break;
            }

            output += source.slice(cursor, tokenStart);
            const openIndex = tokenStart + tokenPrefix.length - 1;
            const balanced = this.readBalancedValue(source, openIndex, open, close);
            const hasStrictClosing =
                balanced && source[balanced.closeIndex + 1] === this.syntax.close;
            const hasLooseXmlClosing =
                allowLooseXmlCustomTagClosing &&
                entry.style === TAG_STYLE.XML &&
                balanced &&
                !hasStrictClosing;

            if (!balanced || (!hasStrictClosing && !hasLooseXmlClosing)) {
                // Leave malformed/mismatched token untouched and continue scanning.
                output += source[tokenStart];
                cursor = tokenStart + 1;
                continue;
            }

            const nextIndex = balanced.closeIndex + (hasStrictClosing ? 2 : 1);
            const nested = entry.maskValue
                ? { text: balanced.value, count: 0 }
                : this.replaceEncodedCustomTags(balanced.value, entry, replacementFactory, options);
            output += replacementFactory(nested.text, {
                nextChar: source[nextIndex] || '',
            });
            cursor = nextIndex;
            count += nested.count + 1;
        }

        return { text: output, count };
    }

    replaceEscapeStyleCustomTags(text, entry, replacementFactory) {
        if (typeof text !== 'string') {
            return { text, count: 0 };
        }

        const open = entry.bracket;
        const close = entry.bracketClose;
        const escapedSymbol = escapeRegExp(entry.tagSymbol);
        const escapedOpen = escapeRegExp(open);
        const pattern = new RegExp(
            `${entry.style === TAG_STYLE.PLAIN ? '' : ESCAPE_PREFIX_PATTERN}${escapedSymbol}${escapedOpen}`,
            entry.style === TAG_STYLE.PLAIN ? 'g' : 'gi'
        );
        const source = text;
        let cursor = 0;
        let count = 0;
        let output = '';
        let match;

        pattern.lastIndex = 0;
        while ((match = pattern.exec(source)) !== null) {
            const tokenStart = match.index;
            const openIndex = tokenStart + match[0].length - 1;
            const balanced = this.readBalancedValue(source, openIndex, open, close);

            if (!balanced) {
                continue;
            }

            output += source.slice(cursor, tokenStart);
            output += replacementFactory(
                balanced.value,
                source.slice(tokenStart, balanced.closeIndex + 1)
            );
            cursor = balanced.closeIndex + 1;
            count += 1;
            pattern.lastIndex = cursor;
        }

        output += source.slice(cursor);
        return { text: output, count };
    }

    findMalformedEncodedCustomTagRanges(text, options = {}) {
        if (typeof text !== 'string' || text.length === 0) {
            return [];
        }

        const ranges = [];
        const entries = this.customParameterEntries;
        const allowLooseXmlCustomTagClosing = options?.allowLooseXmlCustomTagClosing === true;

        for (const entry of entries) {
            const tokenPrefix = `${this.syntax.open}${entry.tagId}${entry.bracket}`.toLowerCase();
            const source = text;
            const sourceLower = source.toLowerCase();
            const open = entry.bracket;
            const close = entry.bracketClose;
            let cursor = 0;

            while (cursor < source.length) {
                const tokenStart = sourceLower.indexOf(tokenPrefix, cursor);
                if (tokenStart === -1) {
                    break;
                }

                const openIndex = tokenStart + tokenPrefix.length - 1;
                const balanced = this.readBalancedValue(source, openIndex, open, close);
                const hasStrictClosing =
                    balanced && source[balanced.closeIndex + 1] === this.syntax.close;
                const hasLooseXmlClosing =
                    allowLooseXmlCustomTagClosing &&
                    entry.style === TAG_STYLE.XML &&
                    balanced &&
                    !hasStrictClosing;

                if (!balanced) {
                    cursor = tokenStart + 1;
                    continue;
                }

                if (!hasStrictClosing && !hasLooseXmlClosing) {
                    ranges.push({
                        start: tokenStart,
                        end: balanced.closeIndex + 1,
                    });
                    cursor = balanced.closeIndex + 1;
                    continue;
                }

                cursor = balanced.closeIndex + (hasStrictClosing ? 2 : 1);
            }
        }

        return this.mergeOverlappingRanges(ranges);
    }

    mergeOverlappingRanges(ranges) {
        if (!Array.isArray(ranges) || ranges.length === 0) {
            return [];
        }

        const sorted = [...ranges].sort((a, b) => a.start - b.start);
        const merged = [sorted[0]];

        for (let i = 1; i < sorted.length; i++) {
            const current = sorted[i];
            const last = merged[merged.length - 1];
            if (current.start <= last.end) {
                last.end = Math.max(last.end, current.end);
            } else {
                merged.push({ ...current });
            }
        }

        return merged;
    }

    protectEncodedTagsInRanges(text, ranges, marker) {
        if (typeof text !== 'string' || !Array.isArray(ranges) || ranges.length === 0) {
            return text;
        }

        let output = '';
        let cursor = 0;

        for (const range of ranges) {
            output += text.slice(cursor, range.start);
            const segment = text.slice(range.start, range.end);
            output += segment.replace(this.syntax.prefixPattern(), `[${marker}=`);
            cursor = range.end;
        }

        output += text.slice(cursor);
        return output;
    }

    restoreProtectedEncodedTags(text, marker) {
        if (typeof text !== 'string') {
            return text;
        }

        const restorePattern = new RegExp(String.raw`\[${escapeRegExp(marker)}=`, 'gi');
        return text.replace(restorePattern, this.syntax.open);
    }

    replaceRawCustomTags(text, entry, replacementFactory) {
        if (typeof text !== 'string') {
            return { text, count: 0 };
        }

        const source = text;
        const sourceLower = source.toLowerCase();
        const symbol = String(entry.tagSymbol || '');
        const symbolLower = symbol.toLowerCase();
        const symbolLength = symbol.length;
        const open = entry.bracket;
        const close = entry.bracketClose;
        let cursor = 0;
        let count = 0;
        let output = '';

        if (!symbolLength) {
            return { text, count };
        }

        while (cursor < source.length) {
            let tokenStart = -1;
            let openIndex = -1;

            for (let i = cursor; i < source.length; i++) {
                const prefix = source[i];
                if (prefix !== '\\' && prefix !== '\u001b') {
                    continue;
                }

                const symbolStart = i + 1;
                const symbolEnd = symbolStart + symbolLength;
                if (sourceLower.slice(symbolStart, symbolEnd) !== symbolLower) {
                    continue;
                }

                if (source[symbolEnd] !== open) {
                    continue;
                }

                tokenStart = i;
                openIndex = symbolEnd;
                break;
            }

            if (tokenStart === -1) {
                output += source.slice(cursor);
                break;
            }

            output += source.slice(cursor, tokenStart);
            const balanced = this.readBalancedValue(source, openIndex, open, close);

            if (!balanced) {
                // Keep malformed token as-is and continue from the next character.
                output += source[tokenStart];
                cursor = tokenStart + 1;
                continue;
            }

            output += replacementFactory(balanced.value);
            cursor = balanced.closeIndex + 1;
            count += 1;
        }

        return { text: output, count };
    }

    repairLiteralLineWrapsAroundEscapeTags(text) {
        if (typeof text !== 'string' || text.length === 0) {
            return text;
        }

        // Case 1: line wrap between commands, e.g. "... ]\n\\FH[...]"
        const newlineBeforeEscapeCommand = new RegExp(
            String.raw`\r?\n(?=\\[${ESCAPE_TAG_SYMBOL_START_CLASS}])`,
            'g'
        );
        let repaired = text.replace(newlineBeforeEscapeCommand, '');

        // Case 2: line wrap after backslash, e.g. "\\\nFH[...]"
        const newlineAfterEscapeSlash = new RegExp(
            String.raw`\\\r?\n(?=[${ESCAPE_TAG_SYMBOL_START_CLASS}])`,
            'g'
        );
        repaired = repaired.replace(newlineAfterEscapeSlash, '\\');

        return repaired;
    }

    readBalancedValue(text, openIndex, open, close) {
        if (text[openIndex] !== open) {
            return null;
        }

        let depth = 0;
        for (let i = openIndex + 1; i < text.length; i++) {
            const current = text[i];
            if (current === open) {
                depth += 1;
                continue;
            }
            if (current === close) {
                if (depth === 0) {
                    return {
                        value: text.slice(openIndex + 1, i),
                        closeIndex: i,
                    };
                }
                depth -= 1;
            }
        }

        return null;
    }

    /**
     * Get all tag entries whose `alwaysTranslate` flag is set and whose encoded pattern
     * appears in at least one of the provided preprocessed texts.
     * Returns an array of `⟪TAG:tagId⟫` strings for use in the LLM prompt.
     * @param {string[]} preprocessedTexts
     * @returns {string[]}
     */
    getAlwaysTranslateTagIds(preprocessedTexts) {
        const texts = Array.isArray(preprocessedTexts) ? preprocessedTexts : [];
        const result = [];
        for (const entry of this.tagEntries) {
            if (!entry.alwaysTranslate) {
                continue;
            }
            const needle = `${this.syntax.open}${entry.tagId}`;
            if (texts.some((t) => typeof t === 'string' && t.includes(needle))) {
                result.push(this.syntax.encode(entry.tagId));
            }
        }
        return result;
    }

    /**
     * Get all tag entries whose `alwaysAddToKnowledgeBase` flag is set and whose encoded
     * pattern appears in at least one of the provided preprocessed texts.
     * Returns an array of `⟪TAG:tagId⟫` strings for use in the LLM prompt.
     * @param {string[]} preprocessedTexts
     * @returns {string[]}
     */
    getAlwaysAddToKnowledgeBaseTagIds(preprocessedTexts) {
        const texts = Array.isArray(preprocessedTexts) ? preprocessedTexts : [];
        const result = [];
        for (const entry of this.tagEntries) {
            if (!entry.alwaysAddToKnowledgeBase) {
                continue;
            }
            const needle = `${this.syntax.open}${entry.tagId}`;
            if (texts.some((t) => typeof t === 'string' && t.includes(needle))) {
                result.push(this.syntax.encode(entry.tagId));
            }
        }
        return result;
    }

    /**
     * Collect additional prompt entries for tags that are present in preprocessed texts.
     * Returns values formatted as "⟪TAG:tagId⟫ - extraPromptText".
     * @param {string[]} preprocessedTexts
     * @returns {string[]}
     */
    getAdditionalTagPromptInfos(preprocessedTexts) {
        const texts = Array.isArray(preprocessedTexts) ? preprocessedTexts : [];
        const result = [];

        for (const entry of this.tagEntries) {
            const extraPrompt =
                typeof entry.extraPromptForLlm === 'string' ? entry.extraPromptForLlm.trim() : '';
            if (!extraPrompt) {
                continue;
            }

            const needle = `${this.syntax.open}${entry.tagId}`;
            if (!texts.some((t) => typeof t === 'string' && t.includes(needle))) {
                continue;
            }

            const compactPrompt = extraPrompt.replace(/\s+/g, ' ').trim();
            result.push(
                `${this.syntax.encode(entry.tagId)} - ${this.syntax.formatPrompt(compactPrompt)}`
            );
        }

        for (const entry of this.longRunEntries) {
            if (!/[^\S\r\n]/.test(entry.character)) continue;
            if (
                !texts.some(
                    (text) =>
                        typeof text === 'string' &&
                        text.includes(`${this.syntax.open}${entry.tagId}`)
                )
            )
                continue;
            result.push(
                `${this.syntax.encode(`${entry.tagId}N`)} - Encoded spacing for presentation. Preserve its count and position. Keep line indentation at the start of its line; never move it to match grammar.`
            );
        }

        const newlinePrompt =
            typeof this.simpleNEntry?.extraPromptForLlm === 'string'
                ? this.simpleNEntry.extraPromptForLlm.trim()
                : '';
        if (
            newlinePrompt &&
            texts.some(
                (t) =>
                    typeof t === 'string' &&
                    t.includes(this.syntax.encode(`${this.simpleNEntry.tagId}`))
            )
        ) {
            const mode = getTagConsistencyMode(this.simpleNEntry);
            const consistencyPrompt =
                mode === 'full'
                    ? ' Preserve exactly the same number of newline tokens in EACH JSON value. Never merge or split source lines. This requirement overrides suggestions to reflow text.'
                    : mode === 'missing'
                      ? ' Do not add newline tokens; existing ones may be omitted.'
                      : '';
            const compactPrompt = newlinePrompt.replace(/\s+/g, ' ').trim() + consistencyPrompt;
            result.push(
                `${this.syntax.encode(this.simpleNEntry.tagId)} - ${this.syntax.formatPrompt(compactPrompt)}`
            );
        }

        return result;
    }

    /**
     * Build hint string with official character name translations from cache.
     * Returns all actor_name entries that have a non-empty translation, formatted
     * as "original: translated, ..." for use in the AI prompt.
     * @returns {string}
     */
    buildNameHints() {
        if (!this.runtime) {
            return '';
        }

        const sourceLang = this.runtime.sourceLang || 'ja';
        const targetLang = this.runtime.targetLang || 'en';
        const pairKey = `${sourceLang}-${targetLang}`;
        const prefix = `actor_name:${sourceLang}-${targetLang}-`;
        const pairProfiles = this.runtime.nameProfilesByLangPair?.[pairKey] || {};

        const { cache } = ensureTranslateCacheRuntime();
        if (!(cache instanceof Map)) {
            return '';
        }

        const hints = [];
        for (const [key, value] of cache.entries()) {
            if (!key.startsWith(prefix)) continue;
            if (!value?.trim()) continue;
            const originalName = key.slice(prefix.length);
            if (originalName) {
                const profile = pairProfiles[originalName] || {};
                const gender = profile && typeof profile.gender === 'string' ? profile.gender : '';
                const genderSuffix = gender === 'male' || gender === 'female' ? ` (${gender})` : '';
                hints.push(`${originalName}: ${value}${genderSuffix}`);
            }
        }

        return hints.join(', ');
    }
}
