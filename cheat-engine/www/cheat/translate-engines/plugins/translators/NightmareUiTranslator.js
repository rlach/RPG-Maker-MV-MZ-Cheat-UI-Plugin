import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import {
    readOriginalPluginParameters,
    readOriginalPluginJson,
    createDisplayReferenceCatalogEntry,
    createPositionalFormatCatalogEntry,
} from './TranslatorHelpers.js';
import { parse } from '../../../libs/acorn.js';

/** Only the display argument of this suite's event-script API is UI source. */
export function collectNightmareConfirmationTexts(script) {
    const texts = [];
    function visit(node) {
        if (!node || typeof node !== 'object') return;
        if (
            node.type === 'CallExpression' &&
            (node.callee.name === 'CenterConfirm' || node.callee.property?.name === 'CenterConfirm')
        ) {
            const argument = node.arguments[1];
            for (const value of argument?.type === 'ArrayExpression'
                ? argument.elements
                : [argument])
                if (value?.type === 'Literal' && typeof value.value === 'string')
                    texts.push(value.value);
        }
        for (const child of Object.values(node)) {
            if (Array.isArray(child)) child.forEach(visit);
            else if (child && typeof child === 'object') visit(child);
        }
    }
    visit(parse(script, { ecmaVersion: 'latest', allowReturnOutsideFunction: true }));
    return texts;
}

/** Nightmare's author-written UI suite. Source catalogs are read from enabled
 * plugin files and parameters; drawing hooks never mutate quest/save records. */
export class NightmareUiTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'SkillStreet';
    }
    getPluginAliases() {
        return [
            'SkillStreet',
            'SkillPointHud',
            'ObjectiveDisplay',
            'SaveScreen',
            'QuestAcceptScreen',
            'EquipViewOnly',
            'CheatMenu',
            'NekoShop',
            'InfoDealer',
            'HelpScreen',
            'Recollection',
            'WorldMapSelect',
            'ShopScreen',
            'TreasureInfo',
            'SoundtrackScreen',
            'BattleSkip',
            'EnemySpReward',
        ];
    }
    getPluginLabel() {
        return 'Nightmare custom UI';
    }
    getCacheType() {
        return 'plugin_nightmare_ui';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {
        // The base scanner sees live parameters; use the authored manifest below.
    }
    collectSourceCatalog(source, name) {
        const catalog = super.collectSourceCatalog(source);
        catalog.entries = catalog.entries.filter(
            (entry) =>
                !entry.parts ||
                entry.parts[0].replace(/[\p{P}\p{S}\s]/gu, '') ||
                entry.parts.slice(-1)[0].replace(/[\p{P}\p{S}\s]/gu, '') ||
                entry.parts.join('').length > 3
        );
        if (name !== 'SkillStreet') return catalog;
        // Crystal descriptions are formatted by the plugin before drawTextEx.
        // Model the rendered grammar, without translating its routing tokens.
        return {
            entries: catalog.entries.map((entry) => {
                if (entry.parts) return entry;
                const text = entry.text
                    .replace(/^<C>/, '')
                    .replace(/<Y>/g, '\\c[14]')
                    .replace(/<\/Y>/g, '\\c[0]');
                return createPositionalFormatCatalogEntry(text, /<(?:S|E|N|MP|MPE):[\d:]+>/g);
            }),
        };
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        this.hookDrawing(window.Window_Base.prototype, 'textWidth');
        return true;
    }
    async collectAdditionalTexts() {
        const destinations = new Set();
        for (const name of this.getSourcePluginNames()) {
            if (!this.findPluginEntry(name)?.status) continue;
            const parameters = await readOriginalPluginParameters([name]);
            super.collectParameterTexts(parameters);
            if (name === 'InfoDealer') {
                for (const field of ['MenuText', 'InsufficientText']) {
                    const text = parameters[field];
                    if (this.isUsableText(text))
                        this.entries.set(text, { text, cacheType: 'message' });
                }
                if (this.isUsableText(parameters.ConfirmText)) {
                    const entry = createPositionalFormatCatalogEntry(
                        parameters.ConfirmText + '（所持金：{gold}Ｇ）',
                        /\{(?:price|gold)\}/g
                    );
                    this.entries.set(entry.text, { ...entry, cacheType: 'message' });
                }
            }
            if (name === 'BattleSkip') {
                for (const [field, cacheType] of [
                    ['ConfirmMessage', this.getCacheType()],
                    ['SkipCommandName', 'command'],
                ]) {
                    const text = parameters[field];
                    if (this.isUsableText(text)) this.entries.set(text, { text, cacheType });
                }
            }
            if (name === 'EnemySpReward' && this.isUsableText(parameters.MessageFormat)) {
                const entry = createPositionalFormatCatalogEntry('\\.' + parameters.MessageFormat);
                this.entries.set(entry.text, { ...entry, cacheType: 'message' });
            }
            if (name === 'WorldMapSelect') {
                // addCommand uses the core command namespace, including locked
                // destinations that have never been rendered/seen.
                for (const value of JSON.parse(parameters.Destinations || '[]')) {
                    const destination = typeof value === 'string' ? JSON.parse(value) : value;
                    if (this.isUsableText(destination.name)) destinations.add(destination.name);
                }
            }
        }
        if (this.findPluginEntry('InfoDealer')?.status) {
            const topics = await readOriginalPluginJson('InfoDealer');
            for (const topic of topics) {
                if (!topic) continue;
                if (this.isUsableText(topic.name)) {
                    // Catalog complete choices before nested rendering can translate
                    // a location fragment and leave the rest of the topic in Japanese.
                    for (const text of [
                        topic.name,
                        '（無料）' + topic.name,
                        '（購入済み）' + topic.name,
                        `（${Number(topic.price) || 0}Ｇ）` + topic.name,
                    ])
                        this.entries.set(text, { text, cacheType: 'choice' });
                }
                for (const text of topic.messages || [])
                    if (this.isUsableText(text))
                        this.entries.set(text, { text, cacheType: 'message' });
                if (this.isUsableText(topic.acceptName))
                    this.entries.set(topic.acceptName, { text: topic.acceptName });
            }
        }
        if (
            this.findPluginEntry('SaveScreen')?.status ||
            this.findPluginEntry('SkillStreet')?.status
        ) {
            const events = await readOriginalPluginJson('CommonEvents');
            for (const event of events) this.collectConfirmationCommands(event?.list);
            const infos = await readOriginalPluginJson('MapInfos');
            await Promise.all(
                infos
                    .filter((info) => info?.id)
                    .map(async (info) => {
                        const map = await readOriginalPluginJson(
                            `Map${String(info.id).padStart(3, '0')}`
                        );
                        for (const event of map.events || [])
                            for (const page of event?.pages || [])
                                this.collectConfirmationCommands(page.list);
                        if (
                            this.findPluginEntry('SaveScreen')?.status &&
                            this.isUsableText(map.displayName)
                        )
                            this.entries.set(map.displayName, {
                                text: map.displayName,
                                cacheType: 'map_name',
                            });
                    })
            );
        }
        for (const text of destinations) this.entries.set(text, { text, cacheType: 'command' });
        if (!this.findPluginEntry('QuestAcceptScreen')?.status) return;
        const quests = await readOriginalPluginJson('Quests');
        for (const quest of quests) {
            if (!quest) continue;
            for (const field of ['name', 'description', 'location', 'clearCondition']) {
                const text = quest[field];
                if (!this.isUsableText(text)) continue;
                for (const line of new Set([text, ...text.split('\n')])) {
                    if (!this.isUsableText(line)) continue;
                    const entry = createDisplayReferenceCatalogEntry(line);
                    this.entries.set(entry.text, { ...this.entries.get(entry.text), ...entry });
                }
            }
        }
    }
    collectConfirmationCommands(list = []) {
        for (let index = 0; index < list.length; index++) {
            if (list[index].code !== 355) continue;
            let script = list[index].parameters[0];
            while (list[index + 1]?.code === 655) script += '\n' + list[++index].parameters[0];
            if (!script.includes('CenterConfirm')) continue;
            try {
                for (const text of collectNightmareConfirmationTexts(script))
                    if (this.isUsableText(text)) this.entries.set(text, { text });
            } catch (error) {
                console.warn('[Nightmare] Cannot parse confirmation source', error);
            }
        }
    }
}
