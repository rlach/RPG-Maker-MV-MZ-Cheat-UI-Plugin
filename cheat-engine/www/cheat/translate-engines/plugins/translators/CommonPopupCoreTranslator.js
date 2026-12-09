import { visitRuntimeEventLists } from './TranslatorHelpers.js';
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { TAG_BRACKET, TAG_STYLE, TAG_TYPE } from '../../ai-engine/constants.js';

/*
 * CommonPopupCore (Yana) translator.
 *
 * Supported versions:
 * - MV v1.06
 * - MZ MNKR_CommonPopupCoreMZ v0.2.0
 *
 * Translation notes:
 * - Static text is primarily carried by MV plugin commands (code 356):
 *   CommonPopup add text:... and Japanese alias ポップアップ 表示 text:...
 * - MZ plugin commands (code 357) use:
 *   pluginName=MNKR_CommonPopupCoreMZ, command=CommonPopupAdd, args.text
 * - Script command blocks can also call addPopup(["add", "text:..."]).
 * - Runtime hook point is CommonPopupManager.setPopup, translating only
 *   the text payload and preserving command/action tokens unchanged.
 */

const CACHE_TYPE = 'plugin_common_popup_core';
const HOOK_FLAG_KEY = '__CHEAT_COMMON_POPUP_CORE_TRANSLATOR_HOOKED__';
const ACTION_ADD = 'add';
const ACTION_ADD_JA = '表示';
const COMMAND_COMMON_POPUP = 'commonpopup';
const COMMAND_COMMON_POPUP_JA = 'ポップアップ';
const MZ_COMMAND_COMMON_POPUP_ADD = 'commonpopupadd';
const PLUGIN_NAME_COMMON_POPUP_CORE = 'commonpopupcore';
const PLUGIN_NAME_MNKR_COMMON_POPUP_CORE_MZ = 'mnkr_commonpopupcoremz';
const PLUGIN_TAGS = [
    {
        description: 'Shows an icon as part of text, will match text size.',
        type: TAG_TYPE.WITH_CUSTOM_PARAMETER,
        style: TAG_STYLE.ESCAPE,
        tagSymbol: 'I',
        bracket: TAG_BRACKET.SQUARE,
        maskValue: true,
        requiredConsistency: true,
        alwaysTranslate: false,
        alwaysAddToKnowledgeBase: false,
    },
    {
        description: 'Shows an icon as part of text, will match text size.',
        type: TAG_TYPE.WITH_CUSTOM_PARAMETER,
        style: TAG_STYLE.ESCAPE,
        tagSymbol: 'FS',
        bracket: TAG_BRACKET.SQUARE,
        maskValue: false,
        requiredConsistency: true,
        alwaysTranslate: false,
        alwaysAddToKnowledgeBase: false,
    },
];

function isCommonPopupCommandName(value) {
    const commandName = String(value || '')
        .trim()
        .toLowerCase();
    return commandName === COMMAND_COMMON_POPUP || commandName === COMMAND_COMMON_POPUP_JA;
}

function isSupportedPluginName(value) {
    const pluginName = String(value || '')
        .trim()
        .toLowerCase();
    return (
        pluginName === PLUGIN_NAME_COMMON_POPUP_CORE ||
        pluginName === PLUGIN_NAME_MNKR_COMMON_POPUP_CORE_MZ
    );
}

function isAddAction(value) {
    const action = String(value || '')
        .trim()
        .toLowerCase();
    return action === ACTION_ADD || action === ACTION_ADD_JA;
}

function splitPluginCommandLine(commandLine) {
    const normalized = String(commandLine || '').trim();
    if (!normalized) {
        return [];
    }

    return normalized.split(/\s+/);
}

function extractTextPayloadFromToken(token) {
    const text = String(token || '');
    const match = /^text[:：](.*)$/i.exec(text);
    if (!match) {
        return null;
    }

    return String(match[1] || '');
}

function replaceTextPayloadToken(token, translatedText) {
    const text = String(token || '');
    const match = /^text([:：])(.*)$/i.exec(text);
    if (!match) {
        return token;
    }

    const separator = match[1];
    return `text${separator}${translatedText}`;
}

function extractTextFromPopupArgs(args) {
    if (!Array.isArray(args)) {
        return null;
    }

    for (const token of args) {
        const payload = extractTextPayloadFromToken(token);
        if (payload !== null) {
            return payload;
        }
    }

    return null;
}

function extractTextFromMvPluginCommand(commandLine) {
    const parts = splitPluginCommandLine(commandLine);
    if (parts.length < 2) {
        return null;
    }

    if (!isCommonPopupCommandName(parts[0])) {
        return null;
    }

    if (!isAddAction(parts[1])) {
        return null;
    }

    return extractTextFromPopupArgs(parts.slice(2));
}

function extractTextFromMzPluginCommand(command) {
    const parameters = Array.isArray(command?.parameters) ? command.parameters : [];
    const pluginName = String(parameters[0] || '').trim();
    const commandName = String(parameters[1] || '')
        .trim()
        .toLowerCase();

    if (!isSupportedPluginName(pluginName) || commandName !== MZ_COMMAND_COMMON_POPUP_ADD) {
        return null;
    }

    const args = parameters[3] && typeof parameters[3] === 'object' ? parameters[3] : null;
    return typeof args?.text === 'string' ? args.text : null;
}

function extractScriptTexts(scriptBlock) {
    const result = [];
    const source = String(scriptBlock || '');
    const addPopupRegex = /addPopup\s*\(\s*\[([\s\S]*?)\]\s*\)/g;
    let addPopupMatch = addPopupRegex.exec(source);

    while (addPopupMatch) {
        const arrayBody = String(addPopupMatch[1] || '');
        const quotedStringRegex = /(['"])(.*?)\1/g;
        let quotedMatch = quotedStringRegex.exec(arrayBody);

        while (quotedMatch) {
            const payload = extractTextPayloadFromToken(quotedMatch[2]);
            if (payload !== null) {
                result.push(payload);
            }
            quotedMatch = quotedStringRegex.exec(arrayBody);
        }

        addPopupMatch = addPopupRegex.exec(source);
    }

    return result;
}

export class CommonPopupCoreTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'CommonPopupCore';
    }

    getPluginAliases() {
        return ['CommonPopupCore', 'MNKR_CommonPopupCoreMZ'];
    }

    getPluginLabel() {
        return 'CommonPopupCore';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    enablePluginTranslation() {
        const manager = window.CommonPopupManager;
        if (!manager || typeof manager.setPopup !== 'function') {
            return false;
        }

        if (manager[HOOK_FLAG_KEY]) {
            return true;
        }

        this.registerPluginCustomTags(PLUGIN_TAGS);

        const originalSetPopup = manager.setPopup;

        manager.setPopup = ((pluginTranslator) => {
            /** @this {*} */
            return function (argParam, character) {
                const runtime = pluginTranslator.getRuntime();
                if (!pluginTranslator.isRuntimeTranslationActive(runtime)) {
                    return originalSetPopup.apply(this, arguments);
                }

                const translatedArgParam = pluginTranslator.translatePopupArgs(argParam, runtime);
                if (translatedArgParam === argParam) {
                    return originalSetPopup.apply(this, arguments);
                }

                const nextArguments = Array.from(arguments);
                nextArguments[0] = translatedArgParam;
                return originalSetPopup.apply(this, nextArguments);
            };
        })(this);

        manager[HOOK_FLAG_KEY] = true;
        return true;
    }

    translatePopupArgs(argParam, runtime) {
        if (!Array.isArray(argParam)) {
            return argParam;
        }

        let changed = false;
        const nextArgParam = argParam.slice();

        for (let index = 0; index < nextArgParam.length; index++) {
            const sourceText = extractTextPayloadFromToken(nextArgParam[index]);
            if (!this.isUsableText(sourceText)) {
                continue;
            }

            const translatedText = this.resolveRuntimeTranslation(sourceText, runtime, CACHE_TYPE, {
                requireRuntimeTranslationActive: true,
                missValue: sourceText,
            });

            if (!this.isUsableText(translatedText) || translatedText === sourceText) {
                continue;
            }

            nextArgParam[index] = replaceTextPayloadToken(nextArgParam[index], translatedText);
            changed = true;
        }

        return changed ? nextArgParam : argParam;
    }

    async buildScanEntries() {
        const entries = [];
        await visitRuntimeEventLists(
            (list, meta) => this.collectPopupTextsFromList(list, meta, entries),
            { includeTroops: true, logPrefix: 'CommonPopupCoreTranslator' }
        );
        return entries;
    }

    pushTextEntry(output, text, baseMeta, cmdIdx, kind) {
        if (!this.isUsableText(text)) {
            return;
        }

        output.push({
            text,
            source: {
                ...baseMeta,
                cmdIdx,
                kind,
            },
        });
    }

    collectPopupTextsFromScriptBlock(list, startIdx, baseMeta, output) {
        const firstCommand = list[startIdx];
        const scriptLines = [String(firstCommand?.parameters?.[0] || '')];
        let cursor = startIdx + 1;

        while (cursor < list.length && Number(list[cursor]?.code) === 655) {
            scriptLines.push(String(list[cursor]?.parameters?.[0] || ''));
            cursor += 1;
        }

        const scriptText = scriptLines.join('\n');
        const texts = extractScriptTexts(scriptText);
        for (const text of texts) {
            this.pushTextEntry(output, text, baseMeta, startIdx, 'script');
        }

        return cursor;
    }

    collectPopupTextsFromList(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        let cmdIdx = 0;
        while (cmdIdx < list.length) {
            const command = list[cmdIdx];
            if (!command) {
                cmdIdx += 1;
                continue;
            }

            const code = Number(command.code);

            if (code === 356) {
                const commandLine = String(command.parameters?.[0] || '');
                const text = extractTextFromMvPluginCommand(commandLine);
                this.pushTextEntry(output, text, baseMeta, cmdIdx, 'pluginCommand');
                cmdIdx += 1;
                continue;
            }

            if (code === 357) {
                const text = extractTextFromMzPluginCommand(command);
                this.pushTextEntry(output, text, baseMeta, cmdIdx, 'pluginCommandMZ');
                cmdIdx += 1;
                continue;
            }

            if (code === 355) {
                cmdIdx = this.collectPopupTextsFromScriptBlock(list, cmdIdx, baseMeta, output);
                continue;
            }

            cmdIdx += 1;
        }
    }
}
