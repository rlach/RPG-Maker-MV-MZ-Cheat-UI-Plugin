import { defineHookFlag } from './TranslatorHelpers.js';
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

const RUNTIME_HOOK_GUARD = '__CHEAT_SKILL_CP_SYSTEM_TRANSLATOR_HOOKED__';
const CACHE_TYPE = 'plugin_skill_cp_system';
const COMMAND_CACHE_TYPE = 'command';

const MENU_TITLE_FIELD = 'Menu Skill Setting Title';
const PARAM_FIELDS = ['CP Name', 'Set Name', 'No Equip Slot Name', MENU_TITLE_FIELD];

export class SkillCPSystemTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'SkillCPSystem';
    }

    getPluginLabel() {
        return 'SkillCPSystem';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    getCacheTypeByField(field) {
        if (field === MENU_TITLE_FIELD) {
            return COMMAND_CACHE_TYPE;
        }

        return this.getCacheType();
    }

    appendEntriesFromParameters(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        for (const field of PARAM_FIELDS) {
            const text = typeof parameters[field] === 'string' ? parameters[field] : '';
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text,
                source: {
                    scope,
                    field,
                },
            });
        }
    }

    getSourceTextByField() {
        const result = new Map();

        const pluginEntry = this.findPluginEntry();
        if (pluginEntry?.parameters && typeof pluginEntry.parameters === 'object') {
            for (const field of PARAM_FIELDS) {
                const value = pluginEntry.parameters[field];
                if (!result.has(field) && this.isUsableText(value)) {
                    result.set(field, value);
                }
            }
        }

        const runtimeParameters = this.getRuntimeParameters();
        if (runtimeParameters) {
            for (const field of PARAM_FIELDS) {
                const value = runtimeParameters[field];
                if (!result.has(field) && this.isUsableText(value)) {
                    result.set(field, value);
                }
            }
        }

        return result;
    }

    translateIfSkillCpField(text, fields) {
        if (!this.isUsableText(text) || !Array.isArray(fields) || fields.length === 0) {
            return text;
        }

        const byField = this.getSourceTextByField();
        for (const field of fields) {
            if (byField.get(field) === text) {
                return this.resolveRuntimeTranslation(
                    text,
                    this.getRuntime(),
                    this.getCacheTypeByField(field)
                );
            }
        }

        return text;
    }

    patchMenuCommandRuntime() {
        if (
            !window.Window_MenuCommand ||
            !Window_MenuCommand.prototype ||
            typeof Window_MenuCommand.prototype.addOriginalCommands !== 'function'
        ) {
            return false;
        }

        const translator = this;
        const originalAddOriginalCommands = Window_MenuCommand.prototype.addOriginalCommands;

        Window_MenuCommand.prototype.addOriginalCommands = function () {
            const result = originalAddOriginalCommands.apply(this, arguments);

            try {
                if (!Array.isArray(this._list)) {
                    return result;
                }

                for (const entry of this._list) {
                    if (entry?.symbol !== 'skillSetting') {
                        continue;
                    }

                    const translated = translator.translateIfSkillCpField(entry.name, [
                        MENU_TITLE_FIELD,
                    ]);

                    if (translated !== entry.name) {
                        entry.name = translated;
                    }
                }
            } catch (error) {
                console.warn(
                    '[SkillCPSystemTranslator] Failed to apply runtime menu command translation',
                    error
                );
            }

            return result;
        };
        return true;
    }

    patchWindowInstanceDrawText(windowInstance, guardProp, fields, warningLabel) {
        if (!windowInstance || typeof windowInstance.drawText !== 'function') {
            return;
        }

        if (windowInstance[guardProp]) {
            return;
        }

        const translator = this;
        const originalDrawText = windowInstance.drawText;

        windowInstance.drawText = function (text, x, y, maxWidth, align) {
            try {
                const translated = translator.translateIfSkillCpField(text, fields);
                if (translated !== text) {
                    arguments[0] = translated;
                }
            } catch (error) {
                console.warn(
                    `[SkillCPSystemTranslator] Failed to apply ${warningLabel} text translation`,
                    error
                );
            }

            return originalDrawText.apply(this, arguments);
        };

        defineHookFlag(windowInstance, guardProp);
    }

    patchSkillEquipSceneRuntime() {
        if (
            !window.Scene_SkillEquip ||
            !Scene_SkillEquip.prototype ||
            typeof Scene_SkillEquip.prototype.createCPWindow !== 'function' ||
            typeof Scene_SkillEquip.prototype.createSlotWindow !== 'function'
        ) {
            return;
        }

        const translator = this;
        const originalCreateCPWindow = Scene_SkillEquip.prototype.createCPWindow;
        const originalCreateSlotWindow = Scene_SkillEquip.prototype.createSlotWindow;

        Scene_SkillEquip.prototype.createCPWindow = function () {
            const result = originalCreateCPWindow.apply(this, arguments);

            try {
                translator.patchWindowInstanceDrawText(
                    this._cpWindow,
                    '__CHEAT_SKILL_CP_INSTANCE_DRAW_TEXT_PATCHED__',
                    ['CP Name', 'Set Name'],
                    'CP window'
                );
            } catch (error) {
                console.warn(
                    '[SkillCPSystemTranslator] Failed to patch Scene_SkillEquip.createCPWindow',
                    error
                );
            }

            return result;
        };

        Scene_SkillEquip.prototype.createSlotWindow = function () {
            const result = originalCreateSlotWindow.apply(this, arguments);

            try {
                translator.patchWindowInstanceDrawText(
                    this._slotWindow,
                    '__CHEAT_SKILL_CP_SLOT_INSTANCE_DRAW_TEXT_PATCHED__',
                    ['No Equip Slot Name'],
                    'slot window'
                );
            } catch (error) {
                console.warn(
                    '[SkillCPSystemTranslator] Failed to patch Scene_SkillEquip.createSlotWindow',
                    error
                );
            }

            return result;
        };
    }

    enablePluginTranslation() {
        if (window[RUNTIME_HOOK_GUARD]) {
            return true;
        }

        if (!this.patchMenuCommandRuntime()) {
            return false;
        }
        this.patchSkillEquipSceneRuntime();

        window[RUNTIME_HOOK_GUARD] = true;
        return true;
    }

    buildScanEntries() {
        const entries = [];

        const pluginEntry = this.findPluginEntry();
        if (pluginEntry?.parameters) {
            this.appendEntriesFromParameters(
                pluginEntry.parameters,
                'pluginEntryParameter',
                entries
            );
        }

        const runtimeParameters = this.getRuntimeParameters();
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
