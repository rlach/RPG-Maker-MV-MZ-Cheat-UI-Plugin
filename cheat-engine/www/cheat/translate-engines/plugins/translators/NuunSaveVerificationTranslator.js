/**
 * NuunSaveVerificationTranslator
 *
 * Translator for NUUN_SaveVerification.js
 * Supported versions:
 * - v1.0.0 (MZ)
 *
 * Text sources:
 * - SaveVerificationMessage parameter (string array)
 * - SaveVerificationYesText / SaveVerificationNoText
 */

import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { defineHookFlag, parseJsonSafely } from './TranslatorHelpers.js';

export class NuunSaveVerificationTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'NUUN_SaveVerification';
    }

    getPluginLabel() {
        return 'NUUN SaveVerification';
    }

    getCacheType() {
        return 'plugin_nuun_save_verification';
    }

    buildScanEntries() {
        const entries = [];
        const parameters = this._resolvePluginParameters();
        if (!parameters) {
            return entries;
        }

        const yesText = String(parameters.SaveVerificationYesText || '');
        if (this.isUsableText(yesText)) {
            entries.push({
                text: yesText,
                source: { scope: 'pluginParam', paramKey: 'SaveVerificationYesText' },
            });
        }

        const noText = String(parameters.SaveVerificationNoText || '');
        if (this.isUsableText(noText)) {
            entries.push({
                text: noText,
                source: { scope: 'pluginParam', paramKey: 'SaveVerificationNoText' },
            });
        }

        const messageList = parseJsonSafely(parameters.SaveVerificationMessage, []);
        if (Array.isArray(messageList)) {
            for (let i = 0; i < messageList.length; i += 1) {
                const text = String(messageList[i] || '');
                if (!this.isUsableText(text)) {
                    continue;
                }

                entries.push({
                    text,
                    source: { scope: 'pluginParam', paramKey: 'SaveVerificationMessage', index: i },
                });
            }
        }

        return entries;
    }

    enablePluginTranslation() {
        const commandProto = window.Window_Command?.prototype;
        const messageProto = window.Window_Base?.prototype;

        if (
            !commandProto ||
            !messageProto ||
            typeof commandProto.addCommand !== 'function' ||
            typeof messageProto.drawText !== 'function'
        ) {
            console.log(
                '[NuunSaveVerificationTranslator] Required prototypes or methods not found, cannot apply translation hooks. State of functions:',
                {
                    commandAddCommand: typeof commandProto?.addCommand,
                    messageDrawText: typeof messageProto?.drawText,
                    commandPrototype: commandProto,
                    messagePrototype: messageProto,
                }
            );
            return false;
        }

        this._hookCommandWindow(commandProto);
        this._hookMessageWindow(messageProto);
        return true;
    }

    _hookCommandWindow(prototype) {
        if (prototype.__CHEAT_NUUN_SAVE_VERIFICATION_ADD_COMMAND_PATCHED__) {
            return;
        }

        const original = prototype.addCommand;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);

        prototype.addCommand = function (name, symbol, enabled, ext) {
            if (this?.constructor?.name !== 'Window_SaveVerificationWindow') {
                return original.call(this, name, symbol, enabled, ext);
            }

            const runtime = getRuntime();
            if (!isRuntimeTranslationActive(runtime)) {
                return original.call(this, name, symbol, enabled, ext);
            }

            const translated = resolveRuntimeTranslation(
                name,
                runtime,
                'plugin_nuun_save_verification',
                {
                    requireRuntimeTranslationActive: true,
                    missValue: name,
                }
            );

            return original.call(this, translated, symbol, enabled, ext);
        };

        defineHookFlag(prototype, '__CHEAT_NUUN_SAVE_VERIFICATION_ADD_COMMAND_PATCHED__');
    }

    _hookMessageWindow(prototype) {
        if (prototype.__CHEAT_NUUN_SAVE_VERIFICATION_MESSAGE_PATCHED__) {
            return;
        }

        const original = prototype.drawText;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const isUsableText = this.isUsableText.bind(this);

        prototype.drawText = function (text, x, y, maxWidth, align) {
            if (this?.constructor?.name !== 'Window_SaveVerificationMessageWindow') {
                return original.call(this, text, x, y, maxWidth, align);
            }

            const runtime = getRuntime();
            if (!isRuntimeTranslationActive(runtime)) {
                return original.call(this, text, x, y, maxWidth, align);
            }

            const source = isUsableText(text) ? text : String(text || '');
            const translated = resolveRuntimeTranslation(
                source,
                runtime,
                'plugin_nuun_save_verification',
                {
                    requireRuntimeTranslationActive: true,
                    missValue: source,
                }
            );

            return original.call(this, translated, x, y, maxWidth, align);
        };

        defineHookFlag(prototype, '__CHEAT_NUUN_SAVE_VERIFICATION_MESSAGE_PATCHED__');
    }

    _resolvePluginParameters() {
        return this.resolvePluginParameters();
    }
}
