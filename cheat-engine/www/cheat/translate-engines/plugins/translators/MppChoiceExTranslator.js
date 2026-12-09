import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { loadMapDataById } from '../../../js/translation-runtime/ObjectTranslationModalMethods.js';

const RUNTIME_HOOK_GUARD = '__CHEAT_MPP_CHOICE_EX_TRANSLATOR_HOOKED__';
const DEFAULT_CHOICE_HELP_COMMANDS = [
    'ChoiceHelp',
    '<ChoiceHelp>',
    '選択肢ヘルプ',
    '<選択肢ヘルプ>',
];
const MPP_CHOICE_EX_OP1_PLUGIN_NAME = 'mpp_choiceex_op1';
const MPP_CHOICE_EX_OP1_ADD_CHOICE_COMMANDS = new Set(['addcustomchoice', '選択肢追加']);

const runtimeGlobal = /** @type {any} */ (globalThis);

/** MPP_ChoiceEX's native if/en suffixes are executable conditions, not prose.
 * Mask the complete expression and require its placeholder to survive unchanged. */
export const MPP_CHOICE_CONDITION_TAGS = ['if', 'en'].map((tagSymbol) => ({
    description: 'MPP ChoiceEX choice condition (immutable game logic)',
    type: 'withCustomParameter',
    style: 'plain',
    tagSymbol,
    bracket: '(',
    maskValue: true,
    requiredConsistency: true,
    consistencyMode: 'full',
}));

function normalizeChoiceDisplayText(choiceText) {
    const original = String(choiceText || '');
    return original.replace(/\s?if\((.+?)\)/i, '').replace(/\s?en\((.+?)\)/i, '');
}

function normalizeCommandName(value) {
    return String(value || '')
        .trim()
        .toLowerCase();
}

function toStringArray(value) {
    return Array.isArray(value) ? value.map((entry) => String(entry ?? '')) : [];
}

function joinHelpTextLines(lines) {
    return toStringArray(lines).join('\n');
}

function splitHelpTextBlock(text) {
    return String(text ?? '').split('\n');
}

/**
 * MPP_ChoiceEX plugin translator.
 * Translates choice items and per-choice help text messages.
 *
 * Supported versions:
 *   - ver.2.1 (MV): no choice-help API; translate command captions only while drawing.
 *   - ver.3.7 (MV): Help text stored on $gameMessage._helpTexts (private property,
 *     no public getter). setChoiceHelpTexts() is the only public mutator.
 *   - Older versions (MV): May expose a helpTexts() getter method instead of
 *     direct _helpTexts property access.
 *   - ver.4.3.5 (MV/MZ): selected help is copied into the message window by
 *     updateHelp(), bypassing the normal canStart translation path. Resolve at
 *     hover time and restore the source help table after presentation.
 */
export class MppChoiceExTranslator extends BasePluginTranslator {
    constructor() {
        super();
        this._scanPrepared = false;
        this._scanEntries = [];
        this._scanPromise = null;
        this._choiceHelpCommands = null;
    }

    getPluginName() {
        return 'MPP_ChoiceEX';
    }

    getPluginAliases() {
        return ['MPP_ChoiceEX', 'MPP_ChoiceEX_Op1'];
    }

    getPluginLabel() {
        return 'MPP ChoiceEX';
    }

    getCacheType() {
        return 'plugin_mpp_choice_ex';
    }

    getChoiceCacheType() {
        return 'choice';
    }

    getChoiceHelpCacheType() {
        return this.getCacheType();
    }

    enablePluginTranslation() {
        this.registerPluginCustomTags(MPP_CHOICE_CONDITION_TAGS);
        if (runtimeGlobal[RUNTIME_HOOK_GUARD]) {
            return true;
        }

        const choices = runtimeGlobal.Window_ChoiceList?.prototype;
        if (
            typeof choices?.updateHelp !== 'function' ||
            typeof runtimeGlobal.Game_Message?.prototype.setChoiceHelpTexts !== 'function'
        ) {
            // Op1 is also distributed standalone; its choices use the engine's
            // standard choice translation path and do not expose help windows.
            if (typeof runtimeGlobal.Game_System?.prototype.getCustomChoices === 'function')
                return true;
            return this.installLegacyChoiceDrawing(choices);
        }
        const translator = this;
        const updateHelp = choices.updateHelp;
        choices.updateHelp = function (...args) {
            const message = runtimeGlobal.$gameMessage;
            const help =
                typeof message.helpTexts === 'function' ? message.helpTexts() : message._helpTexts;
            const index = this.index();
            const entry = help?.[index];
            const text = translator.resolveChoiceHelpEntry(entry);
            if (text === null) return updateHelp.apply(this, args);
            const replacement = [...help];
            replacement[index] = splitHelpTextBlock(text);
            const originalHelp = message._helpTexts;
            const ownGetter = Object.getOwnPropertyDescriptor(message, 'helpTexts');
            message._helpTexts = replacement;
            if (typeof message.helpTexts === 'function') message.helpTexts = () => replacement;
            try {
                return updateHelp.apply(this, args);
            } finally {
                message._helpTexts = originalHelp;
                if (ownGetter) Object.defineProperty(message, 'helpTexts', ownGetter);
                else delete message.helpTexts;
            }
        };

        this.installLegacyChoiceDrawing(choices);
        runtimeGlobal[RUNTIME_HOOK_GUARD] = true;
        return true;
    }

    installLegacyChoiceDrawing(choices) {
        if (
            typeof runtimeGlobal.Game_Message?.prototype.choiceEnables !== 'function' ||
            typeof choices?.drawItem !== 'function' ||
            typeof choices.commandName !== 'function'
        )
            return false;
        const translator = this;
        const original = choices.drawItem;
        choices.drawItem = function (...args) {
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime)) return original.apply(this, args);
            const commandName = this.commandName;
            const own = Object.getOwnPropertyDescriptor(this, 'commandName');
            this.commandName = function (index) {
                const text = commandName.call(this, index);
                // The standard choice pipeline may already have localized this
                // caption. Only original, known choice keys are eligible here.
                if (
                    !translator.isUsableText(text) ||
                    !runtime.hasUsableCacheValue(runtime.getCacheKey(text, 'choice'))
                )
                    return text;
                return translator.resolveRuntimeTranslation(text, runtime, 'choice', {
                    harvestMissing: false,
                });
            };
            try {
                return original.apply(this, args);
            } finally {
                if (own) Object.defineProperty(this, 'commandName', own);
                else delete this.commandName;
            }
        };
        runtimeGlobal[RUNTIME_HOOK_GUARD] = true;
        return true;
    }

    applyRuntimeChoiceTranslations(data, startIndex) {
        if (!data || !Array.isArray(data.choices)) {
            return;
        }

        const runtime = this.getRuntime();
        if (!runtime) {
            return;
        }

        if (!Array.isArray(data.choices)) {
            return;
        }

        if (!Array.isArray(data.choices._translateOriginalChoices)) {
            Object.defineProperty(data.choices, '_translateOriginalChoices', {
                value: data.choices.slice(),
                enumerable: false,
                writable: true,
                configurable: true,
            });
        }

        for (let i = Math.max(0, Number(startIndex) || 0); i < data.choices.length; i++) {
            const originalText = String(
                data.choices._translateOriginalChoices[i] || data.choices[i] || ''
            );
            if (!this.isUsableText(originalText)) {
                continue;
            }

            const cacheKey = runtime.getCacheKey(originalText, this.getChoiceCacheType());
            runtime.trackCacheKeyUsage(cacheKey);

            if (!runtime.hasUsableCacheValue(cacheKey)) {
                continue;
            }

            const cached = runtime.translationCache.get(cacheKey);
            if (!this.isUsableText(cached)) {
                continue;
            }

            data.choices[i] = cached;
        }
    }

    resolveChoiceHelpEntry(entry) {
        if (!Array.isArray(entry)) return null;
        const originalBlock = joinHelpTextLines(entry);
        if (!this.isUsableText(originalBlock)) return null;
        const runtime = this.getRuntime();
        const translated = this.resolveRuntimeTranslation(
            originalBlock,
            runtime,
            this.getChoiceHelpCacheType(),
            { missValue: originalBlock, requireRuntimeTranslationActive: true }
        );
        return translated === originalBlock ? null : translated;
    }

    getChoiceHelpCommands() {
        if (this._choiceHelpCommands instanceof Set) {
            return this._choiceHelpCommands;
        }

        const commands = new Set(DEFAULT_CHOICE_HELP_COMMANDS);
        for (const item of this.readConfiguredChoiceHelpCommands()) {
            commands.add(item);
        }

        this._choiceHelpCommands = commands;
        return commands;
    }

    readConfiguredChoiceHelpCommands() {
        try {
            if (runtimeGlobal.PluginManager && typeof PluginManager.parameters === 'function') {
                const parameters = PluginManager.parameters(this.getPluginName()) || {};
                const raw = parameters['Choice Help Commands'];
                if (typeof raw === 'string' && raw.trim()) {
                    const parsed = JSON.parse(raw);
                    if (Array.isArray(parsed)) {
                        return parsed.filter((item) => typeof item === 'string' && item.trim());
                    }
                }
            }
        } catch (error) {
            console.warn('[MppChoiceExTranslator] Failed to parse Choice Help Commands', error);
        }

        return [];
    }

    isChoiceHelpCommand(commandText) {
        return this.getChoiceHelpCommands().has(String(commandText || ''));
    }

    extractChoiceHelpBlock(list, startIndex) {
        const lines = [];
        let lastIndex = startIndex;

        for (let i = startIndex + 1; i < list.length; i++) {
            const command = list[i];
            if (!command || Number(command.code) !== 408) {
                break;
            }

            const lineText =
                Array.isArray(command.parameters) && typeof command.parameters[0] === 'string'
                    ? command.parameters[0]
                    : '';
            lines.push(lineText);
            lastIndex = i;
        }

        if (lines.length === 0) {
            return null;
        }

        const block = joinHelpTextLines(lines);
        if (!this.isUsableText(block)) {
            return null;
        }

        return {
            text: block,
            lineCount: lines.length,
            lastIndex,
        };
    }

    async precomputeCounts() {
        if (!this.ensureDetection()) {
            return;
        }

        if (this._scanPrepared) {
            return;
        }

        if (this._scanPromise) {
            return this._scanPromise;
        }

        this._scanPromise = this.buildScanEntries()
            .then((entries) => {
                this._scanEntries = Array.isArray(entries) ? entries : [];
                this._scanPrepared = true;
            })
            .catch((error) => {
                console.warn('[MppChoiceExTranslator] Scan failed', error);
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    async buildScanEntries() {
        const entries = [];

        this.scanCommonEvents(entries);
        await this.scanMapEvents(entries);

        return entries;
    }

    scanCommonEvents(entries) {
        const commonEvents = Array.isArray(runtimeGlobal.$dataCommonEvents)
            ? runtimeGlobal.$dataCommonEvents
            : [];
        if (commonEvents.length === 0) {
            return;
        }

        for (let commonEventId = 0; commonEventId < commonEvents.length; commonEventId++) {
            const commonEvent = commonEvents[commonEventId];
            if (!commonEvent || !Array.isArray(commonEvent.list)) {
                continue;
            }

            this.collectChoiceTextsFromList(
                commonEvent.list,
                {
                    scope: 'commonEvent',
                    commonEventId,
                },
                entries
            );
        }
    }

    async scanMapEvents(entries) {
        const mapInfos = Array.isArray(runtimeGlobal.$dataMapInfos)
            ? runtimeGlobal.$dataMapInfos
            : [];
        for (const mapInfo of mapInfos) {
            const mapId = Number(mapInfo?.id);
            if (!mapId) {
                continue;
            }

            try {
                const mapData = await loadMapDataById(mapId);
                this.scanMapDataEvents(mapData, mapId, entries);
            } catch (error) {
                console.warn(`[MppChoiceExTranslator] Failed to scan map ${mapId}`, error);
            }
        }
    }

    scanMapDataEvents(mapData, mapId, entries) {
        if (!mapData || !Array.isArray(mapData.events)) {
            return;
        }

        for (let eventIdx = 0; eventIdx < mapData.events.length; eventIdx++) {
            const event = mapData.events[eventIdx];
            if (!event || !Array.isArray(event.pages)) {
                continue;
            }

            for (let pageIdx = 0; pageIdx < event.pages.length; pageIdx++) {
                const page = event.pages[pageIdx];
                if (!page || !Array.isArray(page.list)) {
                    continue;
                }

                this.collectChoiceTextsFromList(
                    page.list,
                    {
                        scope: 'mapEvent',
                        mapId,
                        eventIdx,
                        pageIdx,
                    },
                    entries
                );
            }
        }
    }

    collectChoiceTextsFromList(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        for (let cmdIdx = 0; cmdIdx < list.length; cmdIdx++) {
            const cmd = list[cmdIdx];
            if (!cmd) {
                continue;
            }

            const code = Number(cmd.code);
            if (code === 102) {
                this.collectShowChoiceItems(cmd, baseMeta, output, cmdIdx, code);
            } else if (code === 402) {
                this.collectChoiceBranchItem(cmd, baseMeta, output, cmdIdx, code);
            } else if (code === 108) {
                this.collectChoiceHelpItem(list, cmd, baseMeta, output, cmdIdx, code);
            } else if (code === 357) {
                this.collectOp1MZAddChoiceItem(cmd, baseMeta, output, cmdIdx, code);
            } else if (code === 356) {
                this.collectOp1MVAddChoiceItem(cmd, baseMeta, output, cmdIdx, code);
            }
        }
    }

    collectOp1MZAddChoiceItem(cmd, baseMeta, output, cmdIdx, code) {
        const parameters = Array.isArray(cmd.parameters) ? cmd.parameters : [];
        const pluginName = normalizeCommandName(parameters[0]);
        if (pluginName !== MPP_CHOICE_EX_OP1_PLUGIN_NAME) {
            return;
        }

        const commandName = normalizeCommandName(parameters[1]);
        if (!MPP_CHOICE_EX_OP1_ADD_CHOICE_COMMANDS.has(commandName)) {
            return;
        }

        const args = parameters[3] && typeof parameters[3] === 'object' ? parameters[3] : null;
        const choiceText = normalizeChoiceDisplayText(args?.choiceText);
        if (!this.isUsableText(choiceText)) {
            return;
        }

        output.push({
            text: choiceText,
            cacheType: this.getChoiceCacheType(),
            source: {
                ...baseMeta,
                cmdIdx,
                code,
                op1Command: 'addCustomChoice',
            },
        });
    }

    collectOp1MVAddChoiceItem(cmd, baseMeta, output, cmdIdx, code) {
        const commandLine =
            Array.isArray(cmd.parameters) && typeof cmd.parameters[0] === 'string'
                ? cmd.parameters[0]
                : '';
        if (!commandLine.trim()) {
            return;
        }

        const parts = commandLine.trim().split(/\s+/);
        const commandName = normalizeCommandName(parts.shift());
        if (!MPP_CHOICE_EX_OP1_ADD_CHOICE_COMMANDS.has(commandName)) {
            return;
        }

        if (parts.length < 2) {
            return;
        }

        const choiceText = normalizeChoiceDisplayText(parts.slice(1, -1).join(' ').trim());
        if (!this.isUsableText(choiceText)) {
            return;
        }

        output.push({
            text: choiceText,
            cacheType: this.getChoiceCacheType(),
            source: {
                ...baseMeta,
                cmdIdx,
                code,
                op1Command: 'AddCustomChoice',
            },
        });
    }

    collectShowChoiceItems(cmd, baseMeta, output, cmdIdx, code) {
        const choices =
            Array.isArray(cmd.parameters) && Array.isArray(cmd.parameters[0])
                ? cmd.parameters[0]
                : [];
        for (let choiceIdx = 0; choiceIdx < choices.length; choiceIdx++) {
            const choiceText = normalizeChoiceDisplayText(choices[choiceIdx]);
            if (!this.isUsableText(choiceText)) {
                continue;
            }

            output.push({
                text: choiceText,
                cacheType: this.getChoiceCacheType(),
                source: {
                    ...baseMeta,
                    cmdIdx,
                    code,
                    choiceIdx,
                },
            });
        }
    }

    collectChoiceBranchItem(cmd, baseMeta, output, cmdIdx, code) {
        const choiceBranchText =
            Array.isArray(cmd.parameters) && typeof cmd.parameters[1] === 'string'
                ? cmd.parameters[1]
                : '';
        const choiceText = normalizeChoiceDisplayText(choiceBranchText);
        if (!this.isUsableText(choiceText)) {
            return;
        }

        output.push({
            text: choiceText,
            cacheType: this.getChoiceCacheType(),
            source: {
                ...baseMeta,
                cmdIdx,
                code,
            },
        });
    }

    collectChoiceHelpItem(list, cmd, baseMeta, output, cmdIdx, code) {
        const commandText =
            Array.isArray(cmd.parameters) && typeof cmd.parameters[0] === 'string'
                ? cmd.parameters[0]
                : '';
        if (!this.isChoiceHelpCommand(commandText)) {
            return;
        }

        const helpBlock = this.extractChoiceHelpBlock(list, cmdIdx);
        if (!helpBlock) {
            return;
        }

        output.push({
            text: helpBlock.text,
            cacheType: this.getChoiceHelpCacheType(),
            source: {
                ...baseMeta,
                cmdIdx,
                code,
                helpLineCount: helpBlock.lineCount,
            },
        });
    }

    buildUniquePendingItems(runtime) {
        const byCacheKey = new Map();

        for (const entry of this._scanEntries) {
            const text = typeof entry.text === 'string' ? entry.text : '';
            if (!this.isUsableText(text)) {
                continue;
            }

            const entryType =
                typeof entry.cacheType === 'string' && entry.cacheType
                    ? entry.cacheType
                    : this.getCacheType();
            const cacheKey = runtime.getCacheKey(text, entryType);
            if (!byCacheKey.has(cacheKey)) {
                byCacheKey.set(cacheKey, {
                    type: entryType,
                    id: `plugin_mpp_choice_ex_${byCacheKey.size}`,
                    value: text,
                    cacheKey,
                });
            }
        }

        return Array.from(byCacheKey.values());
    }

    collectUntranslated({ runtime }) {
        if (!runtime) {
            return [];
        }

        const items = this.buildUniquePendingItems(runtime);
        return items.filter((item) => !runtime.hasUsableCacheValue(item.cacheKey));
    }

    getCachedCountsSync({ runtime }) {
        if (!runtime) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        const items = this.buildUniquePendingItems(runtime);
        const totalStrings = items.length;
        const leftStrings = items.filter(
            (item) => !runtime.hasUsableCacheValue(item.cacheKey)
        ).length;

        return {
            total: totalStrings,
            left: leftStrings,
            totalStrings,
            leftStrings,
        };
    }
}
