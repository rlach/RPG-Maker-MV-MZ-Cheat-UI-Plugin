import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

/**
 * TsumioBattleResult.js translator
 *
 * Supported plugin versions:
 * - 1.0.1 (MV)
 *
 * Translation notes:
 * - Collects translatable labels from plugin parameter DescSettings / 説明文の設定.
 * - Runtime hook observes text drawing in battle result windows created by the plugin:
 *   Window_ResultDesc, Window_ExpCalcArea, Window_ObtainedSkills, Window_ObtainedItems.
 * - Only displayed text payload is translated; plugin behavior and flow remain unchanged.
 */

const PLUGIN_NAME = 'TsumioBattleResult';
const CACHE_TYPE = 'plugin_tsumio_battle_result';
const DESC_SETTINGS_PARAM_KEYS = ['DescSettings', '説明文の設定'];
const DESC_FIELDS = ['expDesc', 'skillDesc', 'noSkillDesc', 'noItemDesc', 'itemDesc'];
const OBSERVED_WINDOW_NAMES = new Set([
    'Window_ResultDesc',
    'Window_ExpCalcArea',
    'Window_ObtainedSkills',
    'Window_ObtainedItems',
]);
const WINDOW_BASE_HOOK_FLAG = '__CHEAT_TSUMIO_BATTLE_RESULT_TRANSLATOR_HOOKED__';

function getConstructorName(instance) {
    return String(instance?.constructor?.name || '');
}

export class TsumioBattleResultTranslator extends ExternBaseTranslator {
    getPluginName() {
        return PLUGIN_NAME;
    }

    getPluginLabel() {
        return 'TsumioBattleResult';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    getDescSettingsFromParameters(parameters) {
        for (const key of DESC_SETTINGS_PARAM_KEYS) {
            const parsed = parseJsonSafely(parameters?.[key], null);
            if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) {
                return parsed;
            }
        }

        return null;
    }

    appendDescSettingEntries(descSettings, source, output) {
        if (!descSettings || typeof descSettings !== 'object' || !Array.isArray(output)) {
            return;
        }

        for (const field of DESC_FIELDS) {
            const text = String(descSettings[field] || '').trim();
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text,
                source: {
                    scope: source,
                    field,
                },
            });
        }
    }

    buildScanEntries() {
        const entries = [];
        const pluginEntry = this.findPluginEntry(this.getPluginName());

        if (pluginEntry?.parameters) {
            this.appendDescSettingEntries(
                this.getDescSettingsFromParameters(pluginEntry.parameters),
                'pluginEntryParameter',
                entries
            );
        }

        if (typeof window.PluginManager?.parameters === 'function') {
            const runtimeParameters = window.PluginManager.parameters(this.getPluginName());
            this.appendDescSettingEntries(
                this.getDescSettingsFromParameters(runtimeParameters),
                'runtimePluginManagerParameter',
                entries
            );
        }

        return entries;
    }

    shouldObserveWindow(windowInstance) {
        return OBSERVED_WINDOW_NAMES.has(getConstructorName(windowInstance));
    }

    translateObservedText(text, runtime) {
        if (!this.isUsableText(text) || !runtime) {
            return text;
        }

        if (!this.isRuntimeTranslationActive(runtime)) {
            const cacheKey = runtime.getCacheKey(text, this.getCacheType());
            runtime.trackCacheKeyUsage(cacheKey);
            return text;
        }

        const prefix =
            this._scanEntries.find((entry) => entry.source.field === 'expDesc')?.text ||
            this.getDescSettingsFromParameters(
                this.findPluginEntry(this.getPluginName())?.parameters
            )?.expDesc;
        if (prefix && text.startsWith(prefix) && text !== prefix) {
            const translated = this.resolveRuntimeTranslation(prefix, runtime);
            return translated + text.slice(prefix.length);
        }

        return this.resolveRuntimeTranslation(text, runtime, this.getCacheType(), {
            requireRuntimeTranslationActive: true,
            missValue: text,
        });
    }

    enablePluginTranslation() {
        if (
            typeof Window_Base === 'undefined' ||
            !Window_Base.prototype ||
            typeof Window_Base.prototype.drawText !== 'function' ||
            typeof Window_Base.prototype.drawTextEx !== 'function'
        ) {
            return false;
        }

        if (Window_Base.prototype[WINDOW_BASE_HOOK_FLAG]) {
            return true;
        }

        const translator = this;
        for (const method of ['drawText', 'drawTextEx']) {
            const original = Window_Base.prototype[method];
            Window_Base.prototype[method] = function (text, ...args) {
                if (
                    this.__cheatTsumioRender ||
                    !translator.shouldObserveWindow(this) ||
                    !translator.isRuntimeTranslationActive()
                )
                    return original.call(this, text, ...args);
                const rendered = translator.translateObservedText(text, translator.getRuntime());
                this.__cheatTsumioRender = true;
                try {
                    return original.call(this, rendered, ...args);
                } finally {
                    this.__cheatTsumioRender = false;
                }
            };
        }

        Window_Base.prototype[WINDOW_BASE_HOOK_FLAG] = true;
        return true;
    }
}
