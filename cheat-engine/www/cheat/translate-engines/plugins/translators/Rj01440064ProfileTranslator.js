import { registerVariableDisplayRewriter } from '../../../js/translation-runtime/VariableDisplayContext.js';
import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalPluginJson } from './TranslatorHelpers.js';

const PROFILE_OPTION_ROW = /^\\>子供(?:\/[\u3400-\u9fff]{2})+$/;
const escape = String.fromCharCode(27);
const PROFILE_VARIABLES = new RegExp(
    String.raw`\\\\|\\V\[15\]\\V\[16\]|${escape}V\[15\]${escape}V\[16\]`,
    'gi'
);

export class Rj01440064ProfileTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'RJ01440064Profile';
    }

    getPluginLabel() {
        return 'RJ01440064 profile options';
    }

    getCacheType() {
        return 'plugin_rj01440064_profile';
    }

    detectPlugin() {
        return (
            this.findPluginEntry('DTextPicture')?.status === true &&
            [window.$dataSystem?.gameTitle, window.document?.title].some((title) =>
                title?.startsWith('えぶりーでぱんつ!!!')
            )
        );
    }

    getSourcePluginNames() {
        return [];
    }

    shouldScanEventData() {
        return false;
    }

    async collectAdditionalTexts() {
        const events = await readOriginalPluginJson('CommonEvents');
        const row = events[150]?.list.find(
            (command) => command.code === 408 && PROFILE_OPTION_ROW.test(command.parameters[0])
        );
        for (const text of row?.parameters[0].slice(2).split('/') ?? []) {
            this.entries.set(text, { text });
        }
    }

    enablePluginTranslation() {
        const choices = window.Window_ChoiceList?.prototype;
        if (!choices?.commandName) return false;
        const commandName = choices.commandName;
        const translator = this;
        choices.commandName = function (index) {
            return translator.rewriteProfileVariables(commandName.call(this, index));
        };
        const textWidthEx = choices.textWidthEx;
        if (typeof textWidthEx === 'function') {
            choices.textWidthEx = function (text) {
                return textWidthEx.call(this, translator.rewriteProfileVariables(text));
            };
        }
        registerVariableDisplayRewriter((text) => this.rewriteProfileVariables(text));
        this.precomputeCounts().catch((error) =>
            console.error('[RJ01440064 profile] Source scan failed', error)
        );
        return true;
    }

    rewriteProfileVariables(text) {
        if (typeof text !== 'string' || !/V\[15\]/i.test(text)) return text;
        const runtime = this.getRuntime();
        const variables = window.$gameVariables;
        if (!variables || !this.isRuntimeTranslationActive(runtime)) return text;

        return text.replace(PROFILE_VARIABLES, (token) => {
            if (token.length === 2) return token;
            const read = variables._translateOriginalValue ?? variables.value;
            const source = String(read.call(variables, 15)) + String(read.call(variables, 16));
            if (!this.entries.has(source)) return token;
            return this.resolveRuntimeTranslation(source, runtime);
        });
    }
}
