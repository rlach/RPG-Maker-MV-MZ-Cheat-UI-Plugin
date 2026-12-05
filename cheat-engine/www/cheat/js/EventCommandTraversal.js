import { collectTextQuestionAnswers } from './TextQuestionAnswers.js';

const SHOW_TEXT_CODE = 101;
const SHOW_TEXT_LINE_CODE = 401;
const SHOW_CHOICES_CODE = 102;
const SHOW_SCROLL_TEXT_CODE = 105;
const SHOW_SCROLL_TEXT_LINE_CODE = 405;
const CHANGE_NAME_CODE = 320;
const CONTROL_VARIABLES_CODE = 122;
const SCRIPT_CODE = 355;
const SCRIPT_LINE_CODE = 655;
const VARIABLE_OPERAND_CONSTANT = 0;
const VARIABLE_OPERAND_SCRIPT = 4;
const SCRIPT_SET_VARIABLE_PATTERN =
    /(?:window\.)?\$gameVariables\.setValue\(\s*(\d+)\s*,\s*('(?:\\.|[^'\\])*'|"(?:\\.|[^"\\])*")\s*\)/g;

function isNonEmptyString(value) {
    return typeof value === 'string' && value !== '';
}

function decodeSimpleJsStringLiteral(expression) {
    if (typeof expression !== 'string') {
        return null;
    }

    const trimmed = expression.trim();
    if (trimmed.length < 2) {
        return null;
    }

    const quote = trimmed[0];
    if ((quote !== "'" && quote !== '"') || trimmed[trimmed.length - 1] !== quote) {
        return null;
    }

    let decoded = '';
    for (let i = 1; i < trimmed.length - 1; i++) {
        const char = trimmed[i];
        if (char !== '\\') {
            decoded += char;
            continue;
        }

        i += 1;
        if (i >= trimmed.length - 1) {
            return null;
        }

        const escaped = trimmed[i];
        switch (escaped) {
            case 'n':
                decoded += '\n';
                break;
            case 'r':
                decoded += '\r';
                break;
            case 't':
                decoded += '\t';
                break;
            case 'b':
                decoded += '\b';
                break;
            case 'f':
                decoded += '\f';
                break;
            case 'v':
                decoded += '\v';
                break;
            case '0':
                decoded += '\0';
                break;
            case '\\':
                decoded += '\\';
                break;
            case "'":
                decoded += "'";
                break;
            case '"':
                decoded += '"';
                break;
            case 'x': {
                const hex = trimmed.slice(i + 1, i + 3);
                if (!/^[0-9a-fA-F]{2}$/.test(hex)) {
                    return null;
                }
                decoded += String.fromCharCode(parseInt(hex, 16));
                i += 2;
                break;
            }
            case 'u': {
                const unicode = trimmed.slice(i + 1, i + 5);
                if (!/^[0-9a-fA-F]{4}$/.test(unicode)) {
                    return null;
                }
                decoded += String.fromCharCode(parseInt(unicode, 16));
                i += 4;
                break;
            }
            case '\n':
                break;
            case '\r':
                if (trimmed[i + 1] === '\n') {
                    i += 1;
                }
                break;
            default:
                decoded += escaped;
                break;
        }
    }

    return decoded;
}

function resolveControlVariableStringValue(parameters) {
    const operandType = Number(parameters?.[3]);
    const operandValue = parameters?.[4];

    if (operandType === VARIABLE_OPERAND_CONSTANT) {
        return typeof operandValue === 'string' ? operandValue : null;
    }

    if (operandType === VARIABLE_OPERAND_SCRIPT) {
        try {
            return eval(operandValue);
        } catch {
            return decodeSimpleJsStringLiteral(operandValue);
        }
    }

    return null;
}

export function extractMessageEntryAt(list, messageCmdIndex) {
    if (!Array.isArray(list) || messageCmdIndex < 0 || messageCmdIndex >= list.length) {
        return null;
    }

    const cmd = list[messageCmdIndex];
    if (!cmd || cmd.code !== SHOW_TEXT_CODE) {
        return null;
    }

    const faceName =
        cmd.parameters && cmd.parameters[0] !== undefined && cmd.parameters[0] !== null
            ? String(cmd.parameters[0])
            : '';
    const hasPortrait = faceName.trim() !== '';

    const speaker = (cmd.parameters && cmd.parameters[4]) || '';
    const lines = [];
    let nextIndex = messageCmdIndex + 1;
    while (
        nextIndex < list.length &&
        list[nextIndex] &&
        list[nextIndex].code === SHOW_TEXT_LINE_CODE
    ) {
        lines.push(list[nextIndex].parameters && list[nextIndex].parameters[0]);
        nextIndex += 1;
    }

    return {
        cmdIndex: messageCmdIndex,
        nextIndex,
        command: cmd,
        hasPortrait,
        speaker,
        lines,
        text: lines.join('\n'),
    };
}

export function extractScrollTextEntryAt(list, scrollCmdIndex) {
    if (!Array.isArray(list) || scrollCmdIndex < 0 || scrollCmdIndex >= list.length) {
        return null;
    }

    const cmd = list[scrollCmdIndex];
    if (!cmd || cmd.code !== SHOW_SCROLL_TEXT_CODE) {
        return null;
    }

    const lines = [];
    let nextIndex = scrollCmdIndex + 1;
    while (
        nextIndex < list.length &&
        list[nextIndex] &&
        list[nextIndex].code === SHOW_SCROLL_TEXT_LINE_CODE
    ) {
        lines.push(list[nextIndex].parameters && list[nextIndex].parameters[0]);
        nextIndex += 1;
    }

    return {
        cmdIndex: scrollCmdIndex,
        nextIndex,
        command: cmd,
        lines,
        text: lines.join('\n'),
    };
}

function collectScriptVariableAssignmentEntries(
    scriptText,
    cmdIndex,
    command,
    allowedIds,
    entries
) {
    if (!isNonEmptyString(scriptText)) {
        return;
    }

    SCRIPT_SET_VARIABLE_PATTERN.lastIndex = 0;
    let match = SCRIPT_SET_VARIABLE_PATTERN.exec(scriptText);
    while (match) {
        const variableId = Number(match[1]) || 0;
        const rawOperandValue = match[2];
        const value = decodeSimpleJsStringLiteral(rawOperandValue);

        if (
            variableId > 0 &&
            isNonEmptyString(value) &&
            (!allowedIds || allowedIds.has(variableId))
        ) {
            entries.push({
                type: 'variable_value',
                value,
                operandType: VARIABLE_OPERAND_SCRIPT,
                rawOperandValue,
                variableIds: [variableId],
                variableIdStart: variableId,
                variableIdEnd: variableId,
                cmdIndex,
                command,
            });
        }

        match = SCRIPT_SET_VARIABLE_PATTERN.exec(scriptText);
    }
}

export function collectVariableAssignmentEntries(list, options = {}) {
    if (!Array.isArray(list)) {
        return [];
    }

    const allowedVariableIds =
        options && typeof options === 'object' && 'allowedVariableIds' in options
            ? options.allowedVariableIds
            : null;

    let allowedIds = null;
    if (allowedVariableIds instanceof Set) {
        allowedIds = allowedVariableIds;
    } else if (Array.isArray(allowedVariableIds)) {
        allowedIds = new Set(
            allowedVariableIds
                .map((id) => Number(id))
                .filter((id) => Number.isInteger(id) && id > 0)
        );
    }
    const entries = [];

    for (let i = 0; i < list.length; i++) {
        const cmd = list[i];
        if (!cmd) {
            continue;
        }

        if (cmd.code === SCRIPT_CODE || cmd.code === SCRIPT_LINE_CODE) {
            const lines = [String(cmd.parameters?.[0] || '')];
            let nextIndex = i + 1;
            while (
                cmd.code === SCRIPT_CODE &&
                nextIndex < list.length &&
                list[nextIndex]?.code === SCRIPT_LINE_CODE
            ) {
                lines.push(String(list[nextIndex].parameters?.[0] || ''));
                nextIndex += 1;
            }

            collectScriptVariableAssignmentEntries(lines.join('\n'), i, cmd, allowedIds, entries);
            i = nextIndex - 1;
            continue;
        }

        if (cmd.code !== CONTROL_VARIABLES_CODE) {
            continue;
        }

        const parameters = Array.isArray(cmd.parameters) ? cmd.parameters : [];
        const startId = Number(parameters[0]) || 0;
        const endId = Number(parameters[1]) || startId;
        const minId = Math.max(0, Math.min(startId, endId));
        const maxId = Math.max(minId, startId, endId);
        const value = resolveControlVariableStringValue(parameters);
        const operandType = Number(parameters[3]);

        if (!isNonEmptyString(value) || maxId <= 0) {
            continue;
        }

        const matchedVariableIds = [];
        if (allowedIds) {
            for (const variableId of allowedIds) {
                if (variableId >= minId && variableId <= maxId) {
                    matchedVariableIds.push(variableId);
                }
            }
        } else {
            for (let variableId = minId; variableId <= maxId; variableId++) {
                matchedVariableIds.push(variableId);
            }
        }

        if (matchedVariableIds.length === 0) {
            continue;
        }

        entries.push({
            type: 'variable_value',
            value,
            operandType,
            rawOperandValue: parameters[4],
            variableIds: matchedVariableIds,
            variableIdStart: minId,
            variableIdEnd: maxId,
            cmdIndex: i,
            command: cmd,
        });
    }

    return entries;
}

function applyEntryTransform(entry, transformEntry) {
    if (typeof transformEntry !== 'function') {
        return entry;
    }

    const transformed = transformEntry(entry);
    return transformed && typeof transformed === 'object' ? transformed : entry;
}

function buildTraversalExtensionState(extensions, list) {
    return extensions.map((extension) => {
        if (typeof extension?.createState !== 'function') {
            return undefined;
        }

        return extension.createState({ list });
    });
}

function collectWithTraversalExtensions({
    extensions,
    extensionStates,
    list,
    index,
    command,
    pushEntry,
}) {
    if (!Array.isArray(extensions) || extensions.length === 0) {
        return null;
    }

    for (let extensionIndex = 0; extensionIndex < extensions.length; extensionIndex++) {
        const extension = extensions[extensionIndex];
        if (typeof extension?.collectEntriesAt !== 'function') {
            continue;
        }

        const result = extension.collectEntriesAt({
            list,
            index,
            command,
            state: extensionStates[extensionIndex],
            pushEntry,
            helpers: {
                extractMessageEntryAt,
                extractScrollTextEntryAt,
                isNonEmptyString,
            },
        });

        if (!result || result.handled !== true) {
            continue;
        }

        return result;
    }

    return null;
}

/**
 * @param {Array} list
 * @param {{
 *   transformEntry?: (entry: any) => any,
 *   traversalExtensions?: Array<{ createState?: (context: any) => any, collectEntriesAt?: (context: any) => ({handled:boolean,nextIndex?:number}|null|undefined) }>
 * }} [options]
 */
export function collectEventCommandEntries(
    list,
    { transformEntry, traversalExtensions = [] } = {}
) {
    if (!Array.isArray(list)) {
        return [];
    }

    const entries = [];
    const extensions = Array.isArray(traversalExtensions)
        ? traversalExtensions.filter(Boolean)
        : [];
    const extensionStates = buildTraversalExtensionState(extensions, list);

    const pushEntry = (entry) => {
        const transformedEntry = applyEntryTransform(entry, transformEntry);
        if (isNonEmptyString(transformedEntry?.value)) {
            entries.push(transformedEntry);
        }
    };

    for (let i = 0; i < list.length; i++) {
        const cmd = list[i];
        if (!cmd || typeof cmd.code !== 'number') {
            continue;
        }

        const extensionResult = collectWithTraversalExtensions({
            extensions,
            extensionStates,
            list,
            index: i,
            command: cmd,
            pushEntry,
        });
        if (extensionResult?.handled === true) {
            const nextIndex = Number(extensionResult.nextIndex);
            if (Number.isInteger(nextIndex) && nextIndex > i) {
                i = nextIndex - 1;
            }
            continue;
        }

        if (cmd.code === SHOW_TEXT_CODE) {
            const messageEntry = extractMessageEntryAt(list, i);
            if (!messageEntry) {
                continue;
            }

            const messageType = messageEntry.hasPortrait ? 'message_portrait' : 'message';

            if (isNonEmptyString(messageEntry.speaker)) {
                const speakerEntry = applyEntryTransform(
                    {
                        type: 'speaker',
                        value: messageEntry.speaker,
                        cmdIndex: i,
                        nextIndex: messageEntry.nextIndex,
                        command: cmd,
                    },
                    transformEntry
                );

                pushEntry(speakerEntry);
            }

            if (isNonEmptyString(messageEntry.text)) {
                const textEntry = applyEntryTransform(
                    {
                        type: messageType,
                        value: messageEntry.text,
                        cmdIndex: i,
                        nextIndex: messageEntry.nextIndex,
                        command: cmd,
                    },
                    transformEntry
                );

                pushEntry(textEntry);
            }

            continue;
        }

        if (cmd.code === SHOW_CHOICES_CODE || cmd.code === 303) {
            const choices =
                cmd.code === 303 ? collectTextQuestionAnswers(list, i) : cmd.parameters?.[0];
            if (!Array.isArray(choices)) {
                continue;
            }

            for (let choiceIndex = 0; choiceIndex < choices.length; choiceIndex++) {
                const choice = choices[choiceIndex];
                if (!isNonEmptyString(choice)) {
                    continue;
                }

                const choiceEntry = applyEntryTransform(
                    {
                        type: 'choice',
                        value: choice,
                        cmdIndex: i,
                        choiceIndex,
                        command: cmd,
                    },
                    transformEntry
                );

                pushEntry(choiceEntry);
            }

            continue;
        }

        if (cmd.code === SHOW_SCROLL_TEXT_CODE) {
            const scrollEntry = extractScrollTextEntryAt(list, i);
            if (!scrollEntry || !isNonEmptyString(scrollEntry.text)) {
                continue;
            }

            const textEntry = applyEntryTransform(
                {
                    type: 'scroll_text',
                    value: scrollEntry.text,
                    cmdIndex: i,
                    nextIndex: scrollEntry.nextIndex,
                    command: cmd,
                },
                transformEntry
            );

            pushEntry(textEntry);

            continue;
        }

        // Change Name (RPG Maker command 320): actorId, newName
        // Treat as speaker so cache keys are stored under actor_name namespace.
        if (cmd.code === CHANGE_NAME_CODE) {
            const changedName = cmd.parameters && cmd.parameters[1];
            if (!isNonEmptyString(changedName)) {
                continue;
            }

            const nameEntry = applyEntryTransform(
                {
                    type: 'speaker',
                    value: changedName,
                    cmdIndex: i,
                    command: cmd,
                },
                transformEntry
            );

            pushEntry(nameEntry);
        }
    }

    return entries;
}

/**
 * @param {Array} list
 * @param {{ isUntranslated?: (entry: any) => boolean, transformEntry?: (entry: any) => any, traversalExtensions?: object[] }} [options]
 */
export function countEventCommandEntries(list, { isUntranslated, ...traversalOptions } = {}) {
    const entries = collectEventCommandEntries(list, traversalOptions);
    let totalStrings = 0;
    let leftStrings = 0;

    for (const entry of entries) {
        totalStrings += 1;
        if (typeof isUntranslated === 'function' && isUntranslated(entry) === true) {
            leftStrings += 1;
        }
    }

    return { totalStrings, leftStrings };
}

export function findNearestMessageEntry(list, startIndex = 0) {
    if (!Array.isArray(list) || list.length === 0) {
        return null;
    }

    const start = Math.max(0, Math.min(list.length - 1, Number(startIndex) || 0));

    for (let i = start; i >= 0; i--) {
        const found = extractMessageEntryAt(list, i);
        if (found && isNonEmptyString(found.text)) {
            return found;
        }
    }

    for (let i = start + 1; i < list.length; i++) {
        const found = extractMessageEntryAt(list, i);
        if (found && isNonEmptyString(found.text)) {
            return found;
        }
    }

    return null;
}

export function nameIsTag(cacheKey) {
    // Detect tags \N[\d+] or \V[\d+] patterns as they are used for dynamic content and not suitable for name translation.
    return /^\\N\[\d+\]$/.test(cacheKey) || /^\\V\[\d+\]$/.test(cacheKey);
}
