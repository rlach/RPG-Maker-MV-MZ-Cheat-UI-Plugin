import { visitRuntimeEventLists } from './TranslatorHelpers.js';
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

/**
 * ProfileExtend.js translator
 *
 * Supported plugin versions:
 * - 1.1.1 (MV)
 *
 * Translation notes:
 * - Collects extension profile text from actor meta tag: <PE拡張:...>
 * - Collects runtime-overridable profile text from MV plugin command 356:
 *   PE_拡張プロフィール設定 <actorId> <text>
 *   PE_SET_EXTEND_PROFILE <actorId> <text>
 * - Hooks Game_Actor.getExtendProfile() to translate displayed text while preserving
 *   original command syntax and source payloads.
 */

const PROFILE_EXTEND_COMMANDS = new Set(['PE_拡張プロフィール設定', 'PE_SET_EXTEND_PROFILE']);
const CACHE_TYPE = 'plugin_profile_extend';

function toUpperSafe(value) {
    return String(value || '')
        .trim()
        .toUpperCase();
}

function isProfileExtendCommand(commandName) {
    return PROFILE_EXTEND_COMMANDS.has(String(commandName || '').trim());
}

function buildProfileExtendCommandEntry(commandLine) {
    const line = String(commandLine || '');
    if (!line.trim()) {
        return null;
    }

    // Mirror MV command356 tokenization behavior (split on regular space).
    const parts = line.split(' ');
    const commandName = String(parts.shift() || '');
    if (!commandName) {
        return null;
    }

    if (
        !isProfileExtendCommand(commandName) &&
        !PROFILE_EXTEND_COMMANDS.has(toUpperSafe(commandName))
    ) {
        return null;
    }

    const actorIdArg = String(parts[0] || '').trim();
    const profileText = String(parts[1] || '').trim();

    if (!profileText) {
        return null;
    }

    return {
        commandName,
        actorIdArg,
        text: profileText,
    };
}

export class ProfileExtendTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'ProfileExtend';
    }

    getPluginLabel() {
        return 'ProfileExtend';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    enablePluginTranslation() {
        if (
            !window.Game_Actor ||
            !Game_Actor.prototype ||
            typeof Game_Actor.prototype.getExtendProfile !== 'function'
        ) {
            return false;
        }

        const originalGetExtendProfile = Game_Actor.prototype.getExtendProfile;
        const translator = this;

        Game_Actor.prototype.getExtendProfile = function () {
            const originalValue = originalGetExtendProfile.apply(this, arguments);

            try {
                return translator.resolveRuntimeTranslation(
                    originalValue,
                    translator.getRuntime(),
                    translator.getCacheType(),
                    {
                        requireRuntimeTranslationActive: true,
                    }
                );
            } catch (error) {
                console.warn(
                    '[ProfileExtendTranslator] Failed to apply runtime profile extension translation',
                    error
                );
                return originalValue;
            }
        };

        return true;
    }

    async buildScanEntries() {
        const entries = [];

        this.collectActorMetaEntries(entries);

        await visitRuntimeEventLists(
            (list, meta) => this.collectProfileExtendCommandsFromList(list, meta, entries),
            { logPrefix: 'ProfileExtendTranslator' }
        );

        return entries;
    }

    collectActorMetaEntries(output) {
        if (!Array.isArray(output) || !Array.isArray(window.$dataActors)) {
            return;
        }

        for (let actorId = 1; actorId < $dataActors.length; actorId++) {
            const actor = $dataActors[actorId];
            if (!actor || !actor.meta || typeof actor.meta !== 'object') {
                continue;
            }

            const text = String(actor.meta['PE拡張'] || '').trim();
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text,
                source: {
                    scope: 'actorMeta',
                    actorId,
                    metaKey: 'PE拡張',
                },
            });
        }
    }

    collectProfileExtendCommandsFromList(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        for (let cmdIdx = 0; cmdIdx < list.length; cmdIdx++) {
            const cmd = list[cmdIdx];
            if (!cmd || Number(cmd.code) !== 356) {
                continue;
            }

            const commandLine =
                Array.isArray(cmd.parameters) && typeof cmd.parameters[0] === 'string'
                    ? cmd.parameters[0]
                    : '';

            const parsed = buildProfileExtendCommandEntry(commandLine);
            if (!parsed || !this.isUsableText(parsed.text)) {
                continue;
            }

            output.push({
                text: parsed.text,
                commandName: parsed.commandName,
                actorIdArg: parsed.actorIdArg,
                source: {
                    ...baseMeta,
                    cmdIdx,
                },
            });
        }
    }
}
