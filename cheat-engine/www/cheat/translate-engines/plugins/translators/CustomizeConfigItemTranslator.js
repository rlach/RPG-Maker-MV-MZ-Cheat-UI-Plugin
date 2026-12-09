import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { parseJsonSafely, parseStructArraySafely } from './TranslatorHelpers.js';

/**
 * CustomizeConfigItem.js translator
 *
 * Supported plugin:
 * - CustomizeConfigItem.js v2.1.0 (MV)
 * - CustomizeConfigItem.js v3.3.0 (MZ)
 *
 * Notes:
 * - MV 2.x stores plugin parameters with Japanese keys:
 *   `数値項目`, `文字項目`, `スイッチ項目`, `音量項目`.
 * - Collects custom option labels (Name) and mirrors them into the core `command` cache.
 * - Collects switch display values (OnText/OffText) and string option values (StringItems)
 *   into a dedicated plugin cache.
 * - Applies runtime translation at options draw-time:
 *   - Option labels via Window_Options.commandName
 *   - Switch/string status values via Window_Options.statusText
 */
export class CustomizeConfigItemTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'CustomizeConfigItem';
    }

    getPluginLabel() {
        return 'CustomizeConfigItem';
    }

    getCacheType() {
        return 'plugin_customize_config_item';
    }

    parseStructArray(rawValue) {
        return parseStructArraySafely(rawValue);
    }

    parseStringItems(rawStringItems) {
        const parsed = parseJsonSafely(rawStringItems, []);
        if (!Array.isArray(parsed)) {
            return [];
        }

        return parsed.map((item) => String(item ?? '')).filter((item) => this.isUsableText(item));
    }

    readOptionArrayByAlias(parameters, aliases) {
        if (!parameters || typeof parameters !== 'object') {
            return [];
        }

        for (const alias of aliases) {
            const parsed = this.parseStructArray(parameters[alias]);
            if (parsed.length > 0) {
                return parsed;
            }

            // Preserve explicit empty arrays when they are intentionally configured.
            const rawValue = parameters[alias];
            if (typeof rawValue === 'string' && rawValue.trim() === '[]') {
                return [];
            }
        }

        return [];
    }

    appendEntriesFromParameters(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object' || !Array.isArray(output)) {
            return;
        }

        const numberOptions = this.readOptionArrayByAlias(parameters, [
            'NumberOptions',
            '数値項目',
        ]);
        const stringOptions = this.readOptionArrayByAlias(parameters, [
            'StringOptions',
            '文字項目',
        ]);
        const switchOptions = this.readOptionArrayByAlias(parameters, [
            'SwitchOptions',
            'スイッチ項目',
        ]);
        const volumeOptions = this.readOptionArrayByAlias(parameters, [
            'VolumeOptions',
            '音量項目',
        ]);

        const appendNameEntries = (options, group) => {
            for (let optionIndex = 0; optionIndex < options.length; optionIndex++) {
                const option = options[optionIndex];
                const name = option && typeof option.Name === 'string' ? option.Name : '';
                if (!this.isUsableText(name)) {
                    continue;
                }

                output.push({
                    text: name,
                    cacheType: 'command',
                    source: {
                        scope,
                        group,
                        optionIndex,
                        field: 'Name',
                        mirrorType: 'command',
                    },
                });
            }
        };

        appendNameEntries(numberOptions, 'NumberOptions');
        appendNameEntries(stringOptions, 'StringOptions');
        appendNameEntries(switchOptions, 'SwitchOptions');
        appendNameEntries(volumeOptions, 'VolumeOptions');

        for (let optionIndex = 0; optionIndex < stringOptions.length; optionIndex++) {
            const option = stringOptions[optionIndex];
            const stringItems = this.parseStringItems(option?.StringItems);
            for (let valueIndex = 0; valueIndex < stringItems.length; valueIndex++) {
                const valueText = stringItems[valueIndex];
                output.push({
                    text: valueText,
                    cacheType: this.getCacheType(),
                    source: {
                        scope,
                        group: 'StringOptions',
                        optionIndex,
                        valueIndex,
                        field: 'StringItems',
                    },
                });
            }
        }

        for (let optionIndex = 0; optionIndex < switchOptions.length; optionIndex++) {
            const option = switchOptions[optionIndex];
            const onText = option && typeof option.OnText === 'string' ? option.OnText : '';
            const offText = option && typeof option.OffText === 'string' ? option.OffText : '';

            if (this.isUsableText(onText)) {
                output.push({
                    text: onText,
                    cacheType: this.getCacheType(),
                    source: {
                        scope,
                        group: 'SwitchOptions',
                        optionIndex,
                        field: 'OnText',
                    },
                });
            }

            if (this.isUsableText(offText)) {
                output.push({
                    text: offText,
                    cacheType: this.getCacheType(),
                    source: {
                        scope,
                        group: 'SwitchOptions',
                        optionIndex,
                        field: 'OffText',
                    },
                });
            }
        }
    }

    findRuntimeCustomOption(symbol) {
        if (!window.ConfigManager || typeof ConfigManager.getCustomParams !== 'function') {
            return null;
        }

        const customParams = ConfigManager.getCustomParams();
        if (!customParams || typeof customParams !== 'object') {
            return null;
        }

        return customParams[symbol] || null;
    }

    resolveRuntimeTranslation(
        text,
        runtime,
        cacheType,
        { requireRuntimeTranslationActive = false } = {}
    ) {
        if (!this.isUsableText(text)) {
            return text;
        }

        if (!runtime) {
            return text;
        }

        const cacheKey = runtime.getCacheKey(text, cacheType);
        runtime.trackCacheKeyUsage(cacheKey);

        if (requireRuntimeTranslationActive && !this.isRuntimeTranslationActive(runtime)) {
            return text;
        }

        if (!runtime.hasUsableCacheValue(cacheKey)) {
            return text;
        }

        const cached = runtime.translationCache.get(cacheKey);
        return this.isUsableText(cached) ? cached : text;
    }

    isCustomizeConfigValueSymbol(symbol) {
        return /^Boolean\d+$/.test(symbol) || /^String\d+$/.test(symbol);
    }

    enablePluginTranslation() {
        if (
            !window.Window_Options ||
            !Window_Options.prototype ||
            typeof Window_Options.prototype.commandName !== 'function' ||
            typeof Window_Options.prototype.statusText !== 'function'
        ) {
            return false;
        }

        const findRuntimeCustomOption = this.findRuntimeCustomOption.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const getRuntime = this.getRuntime.bind(this);
        const isCustomizeConfigValueSymbol = this.isCustomizeConfigValueSymbol.bind(this);
        const getCacheType = this.getCacheType.bind(this);

        const originalCommandName = Window_Options.prototype.commandName;

        Window_Options.prototype.commandName = function (index) {
            const name = originalCommandName.call(this, index);

            try {
                const symbol = this.commandSymbol(index);
                const customOption = findRuntimeCustomOption(symbol);
                if (!customOption) {
                    return name;
                }

                const runtime = getRuntime();
                const resolvedTranslation = resolveRuntimeTranslation(name, runtime, 'command', {
                    requireRuntimeTranslationActive: true,
                });
                if (resolvedTranslation !== name) {
                    customOption._translationApplied = true;
                }

                return resolvedTranslation;
            } catch (error) {
                console.warn(
                    '[CustomizeConfigItemTranslator] Failed to translate option label',
                    error
                );
                return name;
            }
        };

        const originalStatusText = Window_Options.prototype.statusText;

        Window_Options.prototype.statusText = function (index) {
            const status = originalStatusText.call(this, index);

            try {
                const symbol = this.commandSymbol(index);
                if (!isCustomizeConfigValueSymbol(symbol)) {
                    return status;
                }

                const customOption = findRuntimeCustomOption(symbol);
                if (!customOption) {
                    return status;
                }

                const runtime = getRuntime();
                return resolveRuntimeTranslation(status, runtime, getCacheType(), {
                    requireRuntimeTranslationActive: true,
                });
            } catch (error) {
                console.warn(
                    '[CustomizeConfigItemTranslator] Failed to translate option value text',
                    error
                );
                return status;
            }
        };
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
        if (runtimeParameters && typeof runtimeParameters === 'object') {
            this.appendEntriesFromParameters(
                runtimeParameters,
                'runtimePluginManagerParameter',
                entries
            );
        }

        return entries;
    }
}
