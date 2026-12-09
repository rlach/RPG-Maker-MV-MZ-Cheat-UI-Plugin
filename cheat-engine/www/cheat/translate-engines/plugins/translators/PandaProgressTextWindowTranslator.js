import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

const RUNTIME_HOOK_GUARD = '__CHEAT_PANDA_PROGRESS_TEXT_WINDOW_TRANSLATOR_HOOKED__';

export class PandaProgressTextWindowTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'PANDA_ProgressTextWindow';
    }

    getPluginLabel() {
        return 'PANDA ProgressTextWindow';
    }

    getCacheType() {
        return 'plugin_panda_progress_text_window';
    }

    parseProgressTextParameter(rawValue) {
        if (typeof rawValue !== 'string') {
            return [];
        }

        const normalized = rawValue.trim();
        if (!normalized) {
            return [];
        }

        const parsed = parseJsonSafely(normalized.replaceAll(String.raw`\\n`, String.raw`\n`), []);
        if (!Array.isArray(parsed)) {
            return [];
        }

        const result = [];
        for (const item of parsed) {
            if (typeof item !== 'string') {
                continue;
            }

            const decoded = parseJsonSafely(item, item);
            if (this.isUsableText(decoded)) {
                result.push(decoded);
            }
        }

        return result;
    }

    appendEntriesFromParameters(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        const texts = this.parseProgressTextParameter(parameters.ProgressText);
        for (let index = 0; index < texts.length; index++) {
            output.push({
                text: texts[index],
                source: {
                    scope,
                    progressIndex: index + 1,
                },
            });
        }
    }

    isProgressWindowInstance(windowInstance) {
        if (!windowInstance || typeof windowInstance !== 'object') {
            return false;
        }

        const ctorName =
            windowInstance.constructor && typeof windowInstance.constructor.name === 'string'
                ? windowInstance.constructor.name
                : '';

        return ctorName === 'Window_Progress';
    }

    translateRuntimeText(text, runtime) {
        if (!this.isUsableText(text)) {
            return text;
        }

        if (!runtime) {
            return text;
        }

        const cacheKey = runtime.getCacheKey(text, this.getCacheType());

        runtime.trackCacheKeyUsage(cacheKey);

        if (!runtime.hasUsableCacheValue(cacheKey)) {
            return text;
        }

        const cached = runtime.translationCache.get(cacheKey);
        return this.isUsableText(cached) ? cached : text;
    }

    enablePluginTranslation() {
        if (window[RUNTIME_HOOK_GUARD]) {
            return true;
        }

        if (
            !window.Window_Help ||
            !Window_Help.prototype ||
            typeof Window_Help.prototype.setText !== 'function'
        ) {
            return false;
        }

        const originalSetText = Window_Help.prototype.setText;
        const translator = this;

        Window_Help.prototype.setText = function (text) {
            try {
                if (translator.isProgressWindowInstance(this)) {
                    const runtime = translator.getRuntime();
                    const translated = translator.translateRuntimeText(text, runtime);
                    if (translated !== text) {
                        arguments[0] = translated;
                    }
                }
            } catch (error) {
                console.warn(
                    '[PandaProgressTextWindowTranslator] Failed to apply runtime progress text translation',
                    error
                );
            }

            return originalSetText.apply(this, arguments);
        };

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

        if (window.PluginManager && typeof PluginManager.parameters === 'function') {
            const runtimeParameters = PluginManager.parameters(this.getPluginName());
            this.appendEntriesFromParameters(
                runtimeParameters,
                'runtimePluginManagerParameter',
                entries
            );
        }

        return entries;
    }
}
