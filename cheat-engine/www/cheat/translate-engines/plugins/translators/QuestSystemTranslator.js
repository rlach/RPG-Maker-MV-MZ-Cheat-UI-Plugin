import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';
import { readOriginalUiPlugins } from './MyGameTextCatalog.js';

/** QuestSystem v1.4.0 (MV/MZ, source parameter schema with DetailNote/HiddenDetailNote).
 * Read original manifest text only. Known-source drawing hooks cover private quest
 * windows; createTextState translates before the plugin wraps and measures text.
 * Quest IDs, state, rewards and source configuration are never mutated.
 */
const QUEST_DATA_TEXT_FIELDS = ['Title', 'Requester', 'Difficulty', 'Place', 'TimeLimit'];

const QUEST_DETAIL_FIELDS = [
    {
        noteField: 'DetailNote',
        legacyField: 'Detail',
        outputField: 'Detail',
    },
    {
        noteField: 'HiddenDetailNote',
        legacyField: 'HiddenDetail',
        outputField: 'HiddenDetail',
    },
];

const TEXT_COMMAND_FIELDS = new Set([
    'MenuQuestSystemText',
    'questShowOrderText',
    'AllCommandText',
    'QuestOrderCommandText',
    'OrderingQuestCommandText',
    'QuestCancelCommandText',
    'QuestReportCommandText',
    'ReportedQuestCommandText',
    'FailedQuestCommandText',
    'ExpiredQuestCommandText',
    'HiddenQuestCommandText',
]);

function resolveQuestDetailText(noteValue, legacyValue) {
    const noteText = parseJsonSafely(noteValue, noteValue);
    if (typeof noteText === 'string' && noteText.trim() !== '') {
        return noteText;
    }

    const legacyText = parseJsonSafely(legacyValue, legacyValue);
    if (typeof legacyText === 'string' && legacyText.trim() !== '') {
        return legacyText;
    }

    return '';
}

export class QuestSystemTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'QuestSystem';
    }
    getPluginLabel() {
        return 'QuestSystem';
    }
    getCacheType() {
        return 'plugin_quest_system';
    }
    collectMapTexts() {}
    collectCommandTexts(list = []) {
        for (const { code, parameters } of list || []) {
            if (code !== 357) continue;
            const [plugin, command, , args] = parameters;
            if (plugin?.split('/').pop() !== this.getPluginName() || !args) continue;
            const entries = [];
            const scope = { command, variableId: args.VariableId };
            if (command === 'ChangeDetail')
                this.appendQuestDetailEntries(args, scope, undefined, entries);
            if (command === 'ChangeRewards') this.appendRewardEntries(args.Rewards, scope, entries);
            for (const entry of entries) this.entries.set(entry.text, entry);
        }
    }
    collectSourceCatalog() {
        return { entries: [] };
    }
    collectParameterTexts() {}
    appendTextStructEntries(rawTextStruct, scope, output) {
        const parsed = parseJsonSafely(rawTextStruct, null);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return;
        }

        for (const [field, value] of Object.entries(parsed)) {
            if (!this.isUsableText(value)) {
                continue;
            }

            output.push({
                text: value,
                cacheType: TEXT_COMMAND_FIELDS.has(field) ? 'command' : undefined,
                source: { scope, group: 'Text', field },
            });
        }
    }

    appendRewardEntries(rawRewards, scope, output) {
        const parsedRewards = parseJsonSafely(rawRewards, []);
        if (!Array.isArray(parsedRewards)) {
            return;
        }

        for (let rewardIndex = 0; rewardIndex < parsedRewards.length; rewardIndex++) {
            const rewardRaw = parsedRewards[rewardIndex];
            const reward =
                typeof rewardRaw === 'string'
                    ? parseJsonSafely(rewardRaw, null)
                    : rewardRaw || null;

            if (!reward || typeof reward !== 'object' || Array.isArray(reward)) {
                continue;
            }

            const rewardText = reward.Text;
            if (!this.isUsableText(rewardText)) {
                continue;
            }

            output.push({
                text: rewardText,
                source: {
                    ...scope,
                    group: 'QuestDatas',
                    field: 'Rewards.Text',
                    rewardIndex,
                },
            });
        }
    }

    appendQuestDetailEntries(quest, scope, questIndex, output) {
        for (const detailField of QUEST_DETAIL_FIELDS) {
            const detailText = resolveQuestDetailText(
                quest[detailField.noteField],
                quest[detailField.legacyField]
            );
            if (!this.isUsableText(detailText)) {
                continue;
            }

            output.push({
                text: detailText,
                source: {
                    ...scope,
                    group: 'QuestDatas',
                    questIndex,
                    field: detailField.outputField,
                    noteField: detailField.noteField,
                    legacyField: detailField.legacyField,
                },
            });
        }
    }

    appendQuestDataEntries(rawQuestDatas, scope, output) {
        const parsedQuestDatas = parseJsonSafely(rawQuestDatas, []);
        if (!Array.isArray(parsedQuestDatas)) {
            return;
        }

        for (let questIndex = 0; questIndex < parsedQuestDatas.length; questIndex++) {
            const questRaw = parsedQuestDatas[questIndex];
            const quest =
                typeof questRaw === 'string' ? parseJsonSafely(questRaw, null) : questRaw || null;

            if (!quest || typeof quest !== 'object' || Array.isArray(quest)) {
                continue;
            }

            for (const field of QUEST_DATA_TEXT_FIELDS) {
                const value = quest[field];
                if (!this.isUsableText(value)) {
                    continue;
                }

                output.push({
                    text: value,
                    source: {
                        ...scope,
                        group: 'QuestDatas',
                        questIndex,
                        field,
                    },
                });
            }

            this.appendQuestDetailEntries(quest, scope, questIndex, output);

            this.appendRewardEntries(quest.Rewards, { ...scope, questIndex }, output);
        }
    }

    appendEntriesFromParameters(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        this.appendTextStructEntries(parameters.Text, scope, output);
        this.appendQuestDataEntries(parameters.QuestDatas, scope, output);
    }

    async collectAdditionalTexts() {
        const entries = [];
        for (const plugin of await readOriginalUiPlugins([this.getPluginName()]))
            this.appendEntriesFromParameters(plugin.parameters, 'originalPluginParameter', entries);
        for (const entry of entries) this.entries.set(entry.text, entry);
    }
    enablePluginTranslation() {
        const prototype = window.Window_Base?.prototype;
        if (!prototype?.createTextState) return false;
        if (!super.enablePluginTranslation()) return false;
        this.hookDrawing(prototype, 'createTextState');
        return true;
    }
}
