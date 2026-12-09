import { defineHookFlag, visitRuntimeEventLists } from './TranslatorHelpers.js';
import { extractMessageEntryAt } from '../../../js/EventCommandTraversal.js';
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

/**
 * KMS QuickNotification translator.
 *
 * Supported plugin versions:
 * - KMS_QuickNotification.js v0.1.1 (MV)
 *
 * Translation notes:
 * - Notification text is authored through the MV plugin command
 *   `QuickNotification register`, which causes the next Show Text command
 *   (`command101` + following 401 lines) to be diverted into the plugin's
 *   notification queue instead of the normal message window.
 * - Scans map events, common events, and troop event pages by mirroring that
 *   register-then-next-message flow exactly.
 * - Runtime translation hooks `Game_Temp.registerQuickNotification`, which is
 *   the narrow queue insertion point that still receives the original text.
 */

const CACHE_TYPE = 'plugin_kms_quick_notification';
const PLUGIN_NAME = 'KMS_QuickNotification';
const PLUGIN_COMMAND_NAME = 'QuickNotification';
const PLUGIN_COMMAND_REGISTER = 'register';
const HOOK_FLAG = '__CHEAT_KMS_QUICK_NOTIFICATION_TRANSLATOR_HOOKED__';

function normalizeQuickNotificationSourceText(text) {
    const source = typeof text === 'string' ? text : String(text ?? '');
    const lines = source.split('\n');

    // Plugin runtime strips leading empty Show Text lines in register flow.
    while (lines.length > 1 && lines[0] === '') {
        lines.shift();
    }

    return lines.join('\n');
}

function splitMvPluginCommandLine(commandLine) {
    const normalized = String(commandLine || '').trim();
    if (!normalized) {
        return [];
    }

    return normalized.split(' ').filter((part) => part !== '');
}

function isRegisterCommand(commandLine) {
    const parts = splitMvPluginCommandLine(commandLine);
    if (parts.length < 2) {
        return false;
    }

    return parts[0] === PLUGIN_COMMAND_NAME && parts[1] === PLUGIN_COMMAND_REGISTER;
}

export class KmsQuickNotificationTranslator extends ExternBaseTranslator {
    getPluginName() {
        return PLUGIN_NAME;
    }

    getPluginAliases() {
        return [PLUGIN_NAME, PLUGIN_COMMAND_NAME];
    }

    getPluginLabel() {
        return 'KMS QuickNotification';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    enablePluginTranslation() {
        const gameTempProto = window.Game_Temp?.prototype;
        if (!gameTempProto || typeof gameTempProto.registerQuickNotification !== 'function') {
            return false;
        }

        if (gameTempProto[HOOK_FLAG]) {
            return true;
        }

        const originalRegisterQuickNotification = gameTempProto.registerQuickNotification;
        const getRuntime = this.getRuntime.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const cacheType = this.getCacheType();

        gameTempProto.registerQuickNotification = function (notification) {
            let nextNotification = notification;

            try {
                const sourceText = normalizeQuickNotificationSourceText(notification?.text || '');
                const runtime = getRuntime();

                if (runtime && isUsableText(sourceText)) {
                    const cacheKey = runtime.getCacheKey(sourceText, cacheType);
                    runtime.trackCacheKeyUsage(cacheKey);

                    if (isRuntimeTranslationActive(runtime)) {
                        const translatedText = resolveRuntimeTranslation(
                            sourceText,
                            runtime,
                            cacheType,
                            {
                                requireRuntimeTranslationActive: true,
                                missValue: sourceText,
                                harvestMissing: false,
                            }
                        );

                        if (translatedText !== sourceText && isUsableText(translatedText)) {
                            nextNotification = {
                                ...notification,
                                text: translatedText,
                            };
                        }
                    }
                }
            } catch (error) {
                console.warn(
                    '[KmsQuickNotificationTranslator] Failed to resolve runtime notification translation',
                    error
                );
            }

            return originalRegisterQuickNotification.call(this, nextNotification);
        };

        defineHookFlag(gameTempProto, HOOK_FLAG);

        return true;
    }

    async buildScanEntries() {
        const entries = [];
        await visitRuntimeEventLists(
            (list, meta) => this.collectNotificationEntriesFromList(list, meta, entries),
            { includeTroops: true, logPrefix: 'KmsQuickNotificationTranslator' }
        );
        return entries;
    }

    collectNotificationEntriesFromList(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        let isRegistrationPending = false;

        let cmdIdx = 0;
        while (cmdIdx < list.length) {
            const cmd = list[cmdIdx];
            if (!cmd) {
                cmdIdx += 1;
                continue;
            }

            if (Number(cmd.code) === 356) {
                const commandLine = String(cmd.parameters?.[0] || '');
                if (isRegisterCommand(commandLine)) {
                    isRegistrationPending = true;
                }
                cmdIdx += 1;
                continue;
            }

            if (!isRegistrationPending || Number(cmd.code) !== 101) {
                cmdIdx += 1;
                continue;
            }

            const messageEntry = extractMessageEntryAt(list, cmdIdx);
            isRegistrationPending = false;
            const sourceText = normalizeQuickNotificationSourceText(messageEntry?.text || '');
            if (!this.isUsableText(sourceText)) {
                cmdIdx += 1;
                continue;
            }

            output.push({
                text: sourceText,
                source: {
                    ...baseMeta,
                    cmdIdx,
                },
            });

            cmdIdx = messageEntry.nextIndex;
        }
    }
}
