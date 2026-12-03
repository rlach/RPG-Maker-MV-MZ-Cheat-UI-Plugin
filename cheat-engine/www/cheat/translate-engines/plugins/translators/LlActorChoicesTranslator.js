import { BasePluginTranslator } from '../BasePluginTranslator.js';

/** LL_ActorChoices v1.0.0 (MZ, showActorChoices schema). Dialogue and optional speaker
 * are original command payloads. Actor IDs, filters and result variables remain
 * literal; the registered callback still receives the untouched arguments.
 */
export class LlActorChoicesTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'LL_ActorChoices';
    }
    getPluginLabel() {
        return 'LL Actor Choices';
    }
    getEventCommandTraversalExtension() {
        return {
            collectEntriesAt: ({ command, index, pushEntry }) => {
                const [plugin, name, , args] = command.parameters || [];
                if (
                    command.code !== 357 ||
                    plugin !== this.getPluginName() ||
                    name !== 'showActorChoices'
                )
                    return null;
                if (this.isUsableText(args?.messageText))
                    pushEntry({
                        type: args.messageFaceName ? 'message_portrait' : 'message',
                        value: args.messageText,
                        cmdIndex: index,
                        command,
                    });
                if (this.isUsableText(args?.messageSpeakerName))
                    pushEntry({
                        type: 'speaker',
                        value: args.messageSpeakerName,
                        cmdIndex: index,
                        command,
                    });
                return { handled: true, nextIndex: index + 1 };
            },
        };
    }
    enablePluginTranslation() {
        const commands = window.PluginManager?._commands;
        const key = `${this.getPluginName()}:showActorChoices`;
        if (typeof commands?.[key] !== 'function') return false;
        const original = commands[key];
        const translator = this;
        commands[key] = function (args) {
            const result = original.apply(this, arguments);
            if (result === false) return result; // Busy message window: nothing was displayed.
            const runtime = translator.getRuntime();
            if (translator.isRuntimeTranslationActive(runtime)) {
                translator.resolveRuntimeMessageTranslation(args.messageText, runtime, {
                    hasPortrait: !!args.messageFaceName,
                });
                translator.resolveRuntimeTranslation(
                    args.messageSpeakerName,
                    runtime,
                    'actor_name'
                );
            }
            return result;
        };
        return true;
    }
}
