import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { defineHookFlag, parseJsonSafely } from './TranslatorHelpers.js';

const CACHE_TYPE = 'plugin_menu_sub_command';
const SUB_COMMAND_HOOK_FLAG = '__CHEAT_MENU_SUB_COMMAND_TRANSLATION_PATCHED__';
const INSTANCE_HOOK_FLAG = '__CHEAT_MENU_SUB_COMMAND_INSTANCE_PATCHED__';

/**
 * MenuSubCommandTranslator
 *
 * Plugin: MenuSubCommand.js (Triacontane)
 * Supported versions:
 * - v4.1.1 (MZ; plugin header declares @target MZ)
 * - v2.8.0 (MV)
 *
 * Translatable surfaces:
 * - Plugin parameter subCommands/SubCommand/サブコマンド[].Name
 * - Plugin parameter subCommands/SubCommand/サブコマンド[].ParentName
 *
 * Notes:
 * - Script payloads and command tokens are not translated to preserve command syntax.
 * - Runtime translation is applied by patching MenuSubCommand runtime instances created by Game_Temp.
 */
export class MenuSubCommandTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'MenuSubCommand';
    }

    getPluginLabel() {
        return 'MenuSubCommand';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    parseSubCommandArray(parameters) {
        const parsed = parseJsonSafely(
            parameters?.subCommands ?? parameters?.SubCommand ?? parameters?.['サブコマンド'],
            []
        );
        if (!Array.isArray(parsed)) {
            return [];
        }

        const result = [];
        for (const item of parsed) {
            const entry = parseJsonSafely(item, null);
            if (entry && typeof entry === 'object' && !Array.isArray(entry)) {
                result.push(entry);
            }
        }

        return result;
    }

    appendEntriesFromParameters(parameters, scope, output) {
        const subCommands = this.parseSubCommandArray(parameters);
        for (let index = 0; index < subCommands.length; index++) {
            const command = subCommands[index];

            const name = typeof command.Name === 'string' ? command.Name : '';
            if (this.isUsableText(name)) {
                output.push({
                    text: name,
                    source: {
                        scope,
                        field: 'subCommands',
                        index,
                        part: 'Name',
                    },
                });
            }

            const parentName = typeof command.ParentName === 'string' ? command.ParentName : '';
            if (this.isUsableText(parentName)) {
                output.push({
                    text: parentName,
                    source: {
                        scope,
                        field: 'subCommands',
                        index,
                        part: 'ParentName',
                    },
                });
            }
        }
    }

    patchSubCommandInstance(subCommand) {
        if (!subCommand || subCommand[INSTANCE_HOOK_FLAG]) {
            return;
        }

        if (
            typeof subCommand.getName !== 'function' ||
            typeof subCommand.getParentName !== 'function' ||
            typeof subCommand.getSelectionScript !== 'function'
        ) {
            return;
        }

        const originalGetName = subCommand.getName;
        const originalGetParentName = subCommand.getParentName;

        subCommand.getName = (...args) => {
            const originalText = originalGetName.apply(subCommand, args);
            return this.resolveRuntimeTranslation(
                originalText,
                this.getRuntime(),
                this.getCacheType(),
                {
                    requireRuntimeTranslationActive: true,
                    missValue: originalText,
                }
            );
        };

        subCommand.getParentName = (...args) => {
            const originalText = originalGetParentName.apply(subCommand, args);
            return this.resolveRuntimeTranslation(
                originalText,
                this.getRuntime(),
                this.getCacheType(),
                {
                    requireRuntimeTranslationActive: true,
                    missValue: originalText,
                }
            );
        };

        defineHookFlag(subCommand, INSTANCE_HOOK_FLAG);
    }

    patchExistingSubCommandInstances(gameTemp) {
        gameTemp.iterateMenuParents((subCommands) => {
            if (!Array.isArray(subCommands)) {
                return;
            }

            for (const subCommand of subCommands) {
                this.patchSubCommandInstance(subCommand);
            }
        });
    }

    enablePluginTranslation() {
        const gameTempPrototype = window['Game_Temp']?.prototype;
        if (!gameTempPrototype || typeof gameTempPrototype.createMenuCommand !== 'function') {
            return false;
        }

        const patchSubCommandInstance = this.patchSubCommandInstance.bind(this);

        if (!gameTempPrototype[SUB_COMMAND_HOOK_FLAG]) {
            const originalCreateMenuCommand = gameTempPrototype.createMenuCommand;

            gameTempPrototype.createMenuCommand = function (commands) {
                originalCreateMenuCommand.apply(this, arguments);

                const parentName = `${commands?.ParentName ?? ''}${commands?.CommandId ?? ''}`;
                const subCommands = this._menuParentCommands?.get(parentName);
                if (!Array.isArray(subCommands) || subCommands.length === 0) {
                    return;
                }

                const latestSubCommand = subCommands.slice(-1)[0];
                patchSubCommandInstance(latestSubCommand);
            };

            defineHookFlag(gameTempPrototype, SUB_COMMAND_HOOK_FLAG);
        }

        if (window.$gameTemp && typeof window.$gameTemp.iterateMenuParents === 'function') {
            this.patchExistingSubCommandInstances(window.$gameTemp);
        }

        return true;
    }

    buildScanEntries() {
        const entries = [];

        const pluginEntry = this.findPluginEntry(this.getPluginName());
        if (pluginEntry?.parameters) {
            this.appendEntriesFromParameters(
                pluginEntry.parameters,
                'pluginEntryParameter',
                entries
            );
        }

        const runtimeParameters = window.PluginManager?.parameters?.(this.getPluginName());
        if (runtimeParameters) {
            this.appendEntriesFromParameters(
                runtimeParameters,
                'runtimePluginManagerParameter',
                entries
            );
        }

        return entries;
    }
}
