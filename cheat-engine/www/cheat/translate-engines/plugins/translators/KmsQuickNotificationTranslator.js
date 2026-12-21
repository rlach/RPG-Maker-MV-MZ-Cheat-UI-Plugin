import { defineHookFlag, readOriginalPluginEventLists } from './TranslatorHelpers.js';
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
 * - Scans map, common, and troop events for direct notifications and the
 *   first Show Text reachable on each conditional path after registration.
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

function notificationParts(text) {
    const lines = normalizeQuickNotificationSourceText(text).split('\n');
    const separateRewards = lines.every(
        (line) => !line.trim() || /^\s*\\C\[\d+\]\s*【.+】\s*\\C\[0\]\s*$/i.test(line)
    );
    return separateRewards ? lines : [lines.join('\n')];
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
                    const active = isRuntimeTranslationActive(runtime);
                    const parts = notificationParts(sourceText);
                    const translations = parts.map((part) => {
                        if (!isUsableText(part)) return part;
                        runtime.trackCacheKeyUsage(runtime.getCacheKey(part, cacheType));
                        return active
                            ? resolveRuntimeTranslation(part, runtime, cacheType, {
                                  trackUsage: false,
                              })
                            : part;
                    });
                    let translatedText = translations.join('\n');
                    if (
                        active &&
                        parts.length > 1 &&
                        parts.some(
                            (part, index) => isUsableText(part) && part === translations[index]
                        )
                    ) {
                        translatedText = resolveRuntimeTranslation(sourceText, runtime, cacheType, {
                            trackUsage: false,
                            missValue: translatedText,
                        });
                    }

                    if (translatedText !== sourceText && isUsableText(translatedText)) {
                        nextNotification = { ...notification, text: translatedText };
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
        for (const list of await readOriginalPluginEventLists()) {
            this.collectNotificationEntriesFromList(list, {}, entries);
        }
        return entries;
    }

    collectNotificationEntriesFromList(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        const starts = [];
        const unregister = new Set();
        const add = (text, cmdIdx) => {
            for (const part of notificationParts(text)) {
                if (this.isUsableText(part))
                    output.push({ text: part, source: { ...baseMeta, cmdIdx } });
            }
        };
        for (const [index, command] of list.entries()) {
            if (Number(command?.code) !== 356) continue;
            const [name, action, face, faceIndex, ...rest] = String(
                command.parameters?.[0] || ''
            ).split(' ');
            if (name !== PLUGIN_COMMAND_NAME) continue;
            if (action === PLUGIN_COMMAND_REGISTER) starts.push(index + 1);
            if (action === 'unregister') unregister.add(index);
            if (action === 'show' && face && faceIndex !== undefined) {
                const text = (isNaN(faceIndex) ? [faceIndex, ...rest] : rest).join(' ');
                add(text.replace(/\\n|<br>/gi, '\n'), index);
            }
        }

        const visited = new Set();
        while (starts.length) {
            const index = starts.pop();
            const command = list[index];
            if (!command || visited.has(index) || unregister.has(index)) continue;
            visited.add(index);
            const code = Number(command.code);
            if (code === 101) {
                add(extractMessageEntryAt(list, index)?.text || '', index);
                continue;
            }
            if (code === 115) continue;
            if (code === 111 || code === 411) {
                let next = index + 1;
                while (list[next]?.indent > command.indent) next++;
                if (list[next]) starts.push(next + 1);
                if (code === 411) continue;
            }
            starts.push(index + 1);
        }
    }
}
