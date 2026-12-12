import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { normalizeDisplaySourceText } from '../DisplaySourceText.js';
import { escapeCatalogPattern } from './JavaScriptTextCatalog.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

const POPUP = 'FSC_DiaryMonologue';
const SAVE = 'FSC_SaveScreen';
const MISSION = 'MissionSystem';
const MISSION_CACHE = 'plugin_dtext';
const SAVE_LABELS = ['NoData', 'TRUE後', 'クリア後', 'Day', 'Page'];

function wrap(target, method, handler) {
    const original = target?.[method];
    if (typeof original !== 'function') return;
    target[method] = function (...args) {
        return handler(this, original, args);
    };
}

function missionSource(text) {
    return normalizeDisplaySourceText(
        String(text ?? '').replace(/\\{2,}(?=[A-Za-z{}$.|!><^])/g, '\\')
    );
}

function saveVisibleText(text) {
    return missionSource(text)
        .replace(/\\[A-Z]+\[[^\]]*\]/gi, '')
        .replace(/\\[{}$.|!><^]/g, '')
        .replace(/\r/g, '')
        .replace(/(^|\n)\s*\\+(?=\S)/g, '$1');
}

export class FscFarmPresentationTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return POPUP;
    }
    getPluginAliases() {
        return [POPUP, SAVE, MISSION];
    }
    getPluginLabel() {
        return 'FSC Farm notifications, missions and saves';
    }
    getCacheType() {
        return 'plugin_fsc_farm_presentation';
    }
    getSourcePluginNames() {
        return [];
    }
    shouldScanEventData() {
        return this.findPluginEntry(POPUP)?.status === true;
    }

    collectMapTexts() {}

    collectCommandTexts(list = []) {
        for (const command of list) {
            if (command?.code !== 357) continue;
            const [plugin, action, , args] = command.parameters || [];
            if (
                plugin?.split('/').pop() === POPUP &&
                action === 'showMonologue' &&
                this.isUsableText(args?.text)
            )
                this.entries.set(args.text, { text: args.text });
        }
    }

    async collectAdditionalTexts() {
        if (this.findPluginEntry(SAVE)?.status)
            for (const text of SAVE_LABELS)
                if (!this.entries.has(text)) this.entries.set(text, { text });
        const plugin = this.findPluginEntry(MISSION);
        const table =
            plugin?.status && parseJsonSafely(plugin.parameters?.missionTable || '[]', []);
        this.saveMissionTemplates = [];
        for (const value of Array.isArray(table) ? table : []) {
            const mission = typeof value === 'string' ? parseJsonSafely(value, null) : value;
            const text = missionSource(mission?.text);
            if (!this.isUsableText(saveVisibleText(text))) continue;
            this.entries.set(text, { text, cacheType: MISSION_CACHE });
            const tokens = [...text.matchAll(/\\[VN]\[\d+\]/gi)].map(([token]) => token);
            const parts = text
                .split(/\\[VN]\[\d+\]/gi)
                .map((part) => escapeCatalogPattern(saveVisibleText(part)));
            this.saveMissionTemplates.push({
                text,
                tokens,
                pattern: new RegExp('^' + parts.join('([\\s\\S]+?)') + '$'),
            });
        }
    }

    translate(text, cacheType = this.getCacheType()) {
        return this.resolveRuntimeTranslation(text, this.getRuntime(), cacheType, {
            requireRuntimeTranslationActive: true,
        });
    }

    translateSaveMission(text) {
        if (!text) return text;
        for (const { pattern, tokens, text: source } of this.saveMissionTemplates || []) {
            const match = pattern.exec(text);
            if (!match) continue;
            const translated = this.translate(source, MISSION_CACHE);
            if (translated === source) return text;
            const substituted = translated.replace(/\\[VN]\[\d+\]/gi, (token) => {
                const index = tokens.findIndex(
                    (value) => value.toUpperCase() === token.toUpperCase()
                );
                return match[index + 1] ?? token;
            });
            return saveVisibleText(substituted);
        }
        return text;
    }

    withSaveLabels(bitmap, draw) {
        const original = bitmap?.drawText;
        if (!original) return draw();
        bitmap.drawText = (text, ...args) => {
            const label = SAVE_LABELS.find(
                (part) =>
                    text === part ||
                    ((part === 'Day' || part === 'Page') &&
                        typeof text === 'string' &&
                        text.startsWith(part))
            );
            return original.call(
                bitmap,
                label ? this.translate(label) + text.slice(label.length) : text,
                ...args
            );
        };
        try {
            return draw();
        } finally {
            bitmap.drawText = original;
        }
    }

    enablePluginTranslation() {
        const popup = this.findPluginEntry(POPUP)?.status;
        const save = this.findPluginEntry(SAVE)?.status;
        const map = window.Scene_Map?.prototype;
        const file = window.Scene_File?.prototype;
        if ((popup && !map?.startDiaryMonologue) || (save && !file?.fscCreate)) return false;
        this.precomputeCounts().catch((error) =>
            console.warn('[FSC Farm] Cannot scan display text:', error)
        );
        if (popup)
            wrap(map, 'startDiaryMonologue', (target, original, [options, ...args]) =>
                original.call(
                    target,
                    options ? { ...options, text: this.translate(options.text) } : options,
                    ...args
                )
            );
        if (save) {
            wrap(file, 'fscDrawPageText', (target, original, args) =>
                this.withSaveLabels(target._fscPageText?.bitmap, () => original.apply(target, args))
            );
            wrap(file, 'fscCreate', (target, original, args) => {
                const result = original.apply(target, args);
                for (const slot of target._fscSlots || []) {
                    wrap(slot, 'drawManual', (instance, draw, [bitmap, width, info]) => {
                        const display = info?.fsc?.mission
                            ? {
                                  ...info,
                                  fsc: {
                                      ...info.fsc,
                                      mission: this.translateSaveMission(info.fsc.mission),
                                  },
                              }
                            : info;
                        return this.withSaveLabels(bitmap, () =>
                            draw.call(instance, bitmap, width, display)
                        );
                    });
                    slot.refresh();
                }
                for (const slot of target._fscAutoSlots || []) {
                    wrap(slot, 'drawAuto', (instance, draw, [bitmap, ...values]) =>
                        this.withSaveLabels(bitmap, () => draw.call(instance, bitmap, ...values))
                    );
                    slot.refresh();
                }
                return result;
            });
        }
        return Boolean(popup || save || this.findPluginEntry(MISSION)?.status);
    }
}
