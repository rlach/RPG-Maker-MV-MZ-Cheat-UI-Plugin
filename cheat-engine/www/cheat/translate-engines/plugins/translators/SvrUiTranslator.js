import { displayLabelRuns } from '../DisplaySourceText.js';
import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import {
    readOriginalPluginParameters,
    readOriginalPluginEventLists,
    createPositionalFormatCatalogEntry,
    parseJsonSafely,
    walkNestedJsonLike,
} from './TranslatorHelpers.js';
import { extractJavaScriptTextCatalog } from './JavaScriptTextCatalog.js';
import { TAG_TYPE, TAG_STYLE, TAG_BRACKET } from '../../ai-engine/constants.js';

/** Studio VR Svr_* presentation family (MZ, RJ01332139/25.02.07 and d_586735).
 * Scan original UI literals and random dialogue; histories, symbols and conditions stay original.
 */
export class SvrUiTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'Svr_RandomText';
    }
    getPluginAliases() {
        return [
            'Svr_RandomText',
            'Svr_OptionsTooltip',
            'Svr_VariableArithmetic',
            'Svr_NovelGameUI',
            'Svr_SkillDrawRate',
            'Svr_WeaponEnhanceSystem',
            'Svr_CommonEventValidator',
            'Svr_ActorProfile',
        ];
    }
    getSourcePluginNames() {
        return (window.$plugins || [])
            .filter((p) => p.status && /^Svr_/.test(p.name) && !/^Svr_CheckProduct/.test(p.name))
            .map((p) => p.name);
    }
    getCacheType() {
        return 'plugin_svr_ui';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters(['Svr_RandomText']);
        for (const raw of parseJsonSafely(parameters.RandomTextList, [])) {
            const group = parseJsonSafely(raw, {});
            for (const value of parseJsonSafely(group.Texts, [])) {
                const text = String(value)
                    .replace(/^"(.*)"$/, '$1')
                    .replace(/\\n/g, '\n')
                    .split('\n')
                    .map((line) => line.trimEnd())
                    .join('\n');
                if (this.isUsableText(text)) this.entries.set(text, { text, cacheType: 'message' });
            }
        }
        await this.collectCharacterEventCaptions();
        if (this.findPluginEntry('Svr_WeaponEnhanceSystem')?.status) {
            const settings = await readOriginalPluginParameters(['Svr_WeaponEnhanceSystem']);
            for (const [key, value] of Object.entries(settings)) {
                if (!key.endsWith('Text')) continue;
                this.addCaption(parseJsonSafely(value, value));
            }
            for (const list of await readOriginalPluginEventLists()) {
                for (const cmd of list || []) {
                    if (cmd.code !== 357 || cmd.parameters[0] !== 'Svr_WeaponEnhanceSystem')
                        continue;
                    for (const [key, value] of Object.entries(cmd.parameters[3] || {}))
                        if (/^blacksmith\w*Message$/.test(key)) this.addCaption(value);
                }
            }
        }
        const tooltip = await readOriginalPluginParameters(['Svr_OptionsTooltip']);
        walkNestedJsonLike(tooltip, (value, { path }) => {
            if (
                ['Text', 'Tooltip', 'Description'].includes(path.slice(-1)[0]) &&
                this.isUsableText(value)
            ) {
                for (const text of [value, ...value.split(/\\n|\r?\n/)])
                    if (this.isUsableText(text)) this.entries.set(text, { text });
            }
        });
    }
    addCaption(value) {
        if (!this.isUsableText(value)) return;
        const entry = createPositionalFormatCatalogEntry(value);
        this.entries.set(entry.text, entry);
    }
    collectEventCaption(command) {
        const [name, action, , args] = command.parameters;
        if (
            command.code === 357 &&
            name === 'Svr_CommonEventValidator' &&
            action === 'setDefaultEventSettings' &&
            this.findPluginEntry(name)?.status
        ) {
            for (const [literal] of (args.defaultPreScript || '').matchAll(/"(?:\\.|[^"\\])*"/g)) {
                const value = parseJsonSafely(literal, '');
                if (!value.includes('\\')) continue;
                for (const [, text] of displayLabelRuns(value)) {
                    if (text && !['F', 'の'].includes(text)) this.addCaption(text);
                }
            }
        }
    }
    async collectCharacterEventCaptions() {
        // Studio VR builds the character-selection event panel in display variables
        // 2200 + actor index. Parse that authored builder without running its code.
        const response = await fetch('data/CommonEvents.json');
        if (!response.ok) throw new Error('Cannot read original character event captions');
        for (const event of parseJsonSafely(await response.text(), [])) {
            const commands = event?.list || [];
            for (let index = 0; index < commands.length; index++) {
                this.collectEventCaption(commands[index]);
                if (commands[index].code !== 355) continue;
                const lines = [commands[index].parameters[0]];
                while (commands[index + 1]?.code === 655)
                    lines.push(commands[++index].parameters[0]);
                const source = lines.join('\n');
                if (!/\$gameVariables\.setValue\(\s*2200\s*\+/.test(source)) continue;
                for (const entry of extractJavaScriptTextCatalog(source).entries) {
                    this.entries.set(entry.text, entry);
                    if (!entry.parts)
                        for (const text of entry.text.split(/<br>/i))
                            if (this.isUsableText(text)) this.entries.set(text, { text });
                }
            }
        }
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        this.registerPluginCustomTags(
            [
                'ITEM_DESC',
                'WEAPON_DESC',
                'ARMOR_DESC',
                'ACTOR_PROFILE',
                'VC',
                'RANDTEXT',
                'COMMONEVENT',
            ].map((tagSymbol) => ({
                tagSymbol,
                description: 'Studio VR technical display reference',
                type: TAG_TYPE.WITH_CUSTOM_PARAMETER,
                style: TAG_STYLE.ESCAPE,
                bracket: TAG_BRACKET.SQUARE,
                maskValue: true,
                requiredConsistency: true,
            }))
        );
        const prototype = window.Game_System?.prototype;
        if (prototype?.getRandomText) {
            const original = prototype.getRandomText;
            const translator = this;
            prototype.getRandomText = function (...args) {
                const text = original.apply(this, args);
                return translator.resolveRuntimeMessageTranslation(text, translator.getRuntime());
            };
        }
        return true;
    }
}
