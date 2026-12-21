import { visitRuntimeEventLists } from './TranslatorHelpers.js';
import { TAG_BRACKET, TAG_TYPE } from '../../ai-engine/constants.js';
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

/**
 * LunatlazurActorNameWindowTranslator — runtime translation for Lunatlazur_ActorNameWindow.
 *
 * Plugin: Lunatlazur_ActorNameWindow
 * Version: 1.0.0 (2018-04-01)
 * Engine: MV
 *
 * Supported in this translator:
 * - v1.0.0: name box text from \N<name> escape tags in message text.
 * - Runtime compatibility with PANDA_KeywordColor: protect name tags from
 *   its <S...> color parser before Window_Base converts message characters.
 *
 * Notes:
 * - Uses actor_name cache (no plugin-specific name cache) for both runtime and mass translation.
 * - Scans map/common-event message lines (event command code 401) for \N<...> tags.
 */

const ACTOR_NAME_CACHE_TYPE = 'actor_name';
const NAME_TAG_REGEX = /\\N<([^>]+)>/gi;
const ACTOR_REFERENCE_NAME = /^\\N\[(\d+)\]$/i;

const LUNATLAZUR_ACTOR_NAME_WINDOW_PLUGIN_TAGS = [
    {
        description: 'Creates an actor name window with x string.',
        type: TAG_TYPE.WITH_CUSTOM_PARAMETER,
        tagSymbol: 'N',
        bracket: TAG_BRACKET.ANGLE,
        maskValue: false,
        requiredConsistency: true,
        alwaysTranslate: true,
        alwaysAddToKnowledgeBase: false,
    },
];

export class LunatlazurActorNameWindowTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'Lunatlazur_ActorNameWindow';
    }

    getPluginLabel() {
        return 'Lunatlazur ActorNameWindow';
    }

    getCacheType() {
        return ACTOR_NAME_CACHE_TYPE;
    }

    enablePluginTranslation() {
        if (
            !window.Window_Message ||
            !Window_Message.prototype ||
            typeof Window_Message.prototype.createSubWindows !== 'function' ||
            typeof Window_Message.prototype.convertEscapeCharacters !== 'function'
        ) {
            return false;
        }

        const patchNameWindowSetText = this.patchNameWindowSetText.bind(this);
        const originalCreateSubWindows = Window_Message.prototype.createSubWindows;

        Window_Message.prototype.createSubWindows = function () {
            const result = originalCreateSubWindows.apply(this, arguments);
            try {
                patchNameWindowSetText(this._nameWindow);
            } catch (error) {
                console.warn(
                    '[LunatlazurActorNameWindowTranslator] Failed to patch actor name window',
                    error
                );
            }
            return result;
        };

        const currentMessageWindow = window.SceneManager?._scene?._messageWindow;
        if (currentMessageWindow?._nameWindow) {
            this.patchNameWindowSetText(currentMessageWindow._nameWindow);
        }

        this.patchMessageNameParsing();

        this.registerPluginCustomTags(LUNATLAZUR_ACTOR_NAME_WINDOW_PLUGIN_TAGS);
        return true;
    }

    patchMessageNameParsing() {
        const prototype = window.Window_Message.prototype;
        const original = prototype.convertEscapeCharacters;
        const translator = this;
        prototype.convertEscapeCharacters = function (text) {
            if (
                !translator.isRuntimeTranslationActive(translator.getRuntime()) ||
                !this._nameWindow
            ) {
                return original.call(this, text);
            }
            const names = [];
            let prefix = '\uE000LUNATL_NAME_';
            while (text.includes(prefix)) prefix += '_';
            // Hide whole tags, so neither the color parser nor the name-window
            // translator can observe a temporary name as an original cache key.
            // eslint-disable-next-line no-control-regex -- RPG Maker uses ESC for converted commands.
            const protectedText = text.replace(/(?<!\\)(?:\\|\x1b)N<([^>]*)>/gi, (_tag, name) => {
                const token = prefix + names.length + '\uE001';
                names.push({ token, name });
                return token;
            });
            if (!names.length) return original.call(this, protectedText);
            const restoreNameTags = (value) => {
                for (const { token, name } of names) {
                    if (!value.includes(token)) continue;
                    const convertedName = window.Window_Base.prototype.convertEscapeCharacters.call(
                        this,
                        name
                    );
                    value = value.split(token).join('\x1bN<' + convertedName + '>');
                }
                return value;
            };
            const nameWindow = this._nameWindow;
            const processActorName = nameWindow.processActorName;
            nameWindow.processActorName = function (value) {
                return processActorName.call(this, restoreNameTags(value));
            };
            try {
                return restoreNameTags(original.call(this, protectedText));
            } finally {
                nameWindow.processActorName = processActorName;
            }
        };
    }

    patchNameWindowSetText(nameWindow) {
        if (!nameWindow || typeof nameWindow.setText !== 'function') {
            return;
        }

        if (nameWindow._cheatLunatlazurActorNameHooked) {
            return;
        }

        const originalSetText = nameWindow.setText;
        const getRuntime = this.getRuntime.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const resolveNameSource = this.resolveNameSource.bind(this);

        // Hook the plugin's own name-box text setter so only the visible name payload is replaced.
        nameWindow.setText = function (text) {
            let nextText = text;

            try {
                const runtime = getRuntime();
                if (runtime && isUsableText(text) && isRuntimeTranslationActive(runtime)) {
                    const source = resolveNameSource(text, runtime);
                    const actorReference = ACTOR_REFERENCE_NAME.exec(source);
                    nextText = actorReference
                        ? this.actorName(Number(actorReference[1]))
                        : resolveRuntimeTranslation(source, runtime, ACTOR_NAME_CACHE_TYPE, {
                              missValue: text,
                          });
                }
            } catch (error) {
                console.warn(
                    '[LunatlazurActorNameWindowTranslator] Failed to resolve actor name translation',
                    error
                );
            }

            return originalSetText.call(this, nextText);
        };

        nameWindow._cheatLunatlazurActorNameHooked = true;
    }

    resolveNameSource(text, runtime) {
        // The name tag may come from a translated message. Only the preserved
        // original message can establish which speaker this display belongs to.
        const original = window.$gameMessage?._translateOriginalText;
        if (typeof original !== 'string') return text;
        const names = [...original.matchAll(/\\N<([^>]+)>/gi)].map((match) => match[1]);
        if (names.includes(text)) return text;
        if (new Set(names).size === 1) return names[0];
        const candidates = names.filter(
            (name) =>
                runtime.translationCache.get(runtime.getCacheKey(name, ACTOR_NAME_CACHE_TYPE)) ===
                text
        );
        return new Set(candidates).size === 1 ? candidates[0] : text;
    }

    async buildScanEntries() {
        const entries = [];
        await visitRuntimeEventLists(
            (list, meta) => this.collectNamesFromCommandList(list, meta, entries),
            { logPrefix: 'LunatlazurActorNameWindowTranslator' }
        );
        return entries;
    }

    collectNamesFromCommandList(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        for (let cmdIdx = 0; cmdIdx < list.length; cmdIdx++) {
            const cmd = list[cmdIdx];
            if (!cmd || Number(cmd.code) !== 401) {
                continue;
            }

            const text = String(cmd.parameters?.[0] || '');
            if (!text) {
                continue;
            }

            let match;
            while ((match = NAME_TAG_REGEX.exec(text)) !== null) {
                const name = String(match[1] || '').trim();
                if (!name || ACTOR_REFERENCE_NAME.test(name)) {
                    continue;
                }

                output.push({
                    text: name,
                    source: { ...baseMeta, cmdIdx },
                });
            }

            NAME_TAG_REGEX.lastIndex = 0;
        }
    }
}
