import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

/**
 * YEP_X_BattleStatistics translator
 *
 * Plugin: YEP_X_BattleStatistics.js
 * Supported versions:
 * - v1.02 (MV): status command label and battle statistics labels/formats.
 *
 * Notes:
 * - Translatable strings are sourced from plugin parameters mirrored into
 *   Yanfly.Param.BStats* runtime fields.
 * - Runtime hooks patch YEP battle-stat draw methods and command builders.
 *   Format templates are translated before .format(...) is applied.
 */

const PLUGIN_NAME = 'YEP_X_BattleStatistics';
const CACHE_TYPE = 'plugin_yep_x_battle_statistics';

const TRANSLATABLE_PARAMETER_KEYS = Object.freeze([
    'Command Name',
    'Battle Count Text',
    'Battle Count Format',
    'Kill Count Text',
    'Kill Count Format',
    'Death Count Text',
    'Death Count Format',
    'Assist Count Text',
    'Assist Count Format',
    'Damage Dealt',
    'Damage Taken',
    'Healing Dealt',
    'Healing Taken',
]);

const RUNTIME_PARAM_KEYS = Object.freeze({
    command: ['BStatsCmdName'],
    battleCount: ['BStatsBCountText', 'BStatsBCountFmt'],
    kdaCount: ['BStatsKCountText', 'BStatsDCountText', 'BStatsACountText'],
    kdaRatios: ['BStatsKCountFmt', 'BStatsDCountFmt', 'BStatsACountFmt'],
    totals: ['BStatsDmgDealt', 'BStatsDmgTaken', 'BStatsHealDealt', 'BStatsHealTaken'],
});

export class YepBattleStatisticsTranslator extends ExternBaseTranslator {
    constructor() {
        super();
        this._knownTexts = null;
    }

    getPluginName() {
        return PLUGIN_NAME;
    }

    getPluginLabel() {
        return 'YEP X BattleStatistics';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    appendParameterEntries(output, parameters, scope) {
        this.appendParameterTextEntries(output, parameters, TRANSLATABLE_PARAMETER_KEYS, scope);
    }

    buildScanEntries() {
        const entries = [];

        const pluginEntry = this.findPluginEntry(this.getPluginName());
        if (pluginEntry?.parameters) {
            this.appendParameterEntries(entries, pluginEntry.parameters, 'pluginEntryParameters');
        }

        const runtimeParameters = this.getRuntimeParameters();
        if (runtimeParameters) {
            this.appendParameterEntries(entries, runtimeParameters, 'runtimePluginParameters');
        }

        return entries;
    }

    onScanEntriesPrepared() {
        this._knownTexts = null;
    }

    withTranslatedRuntimeParams(runtime, paramKeys, invoke) {
        const yanflyParams = window.Yanfly?.Param;
        if (
            !yanflyParams ||
            !this.isRuntimeTranslationActive(runtime) ||
            !Array.isArray(paramKeys)
        ) {
            return invoke();
        }

        const restore = [];

        for (const key of paramKeys) {
            const original = yanflyParams[key];
            const translated = this.translateKnownText(original, runtime);

            if (translated === original) {
                continue;
            }

            yanflyParams[key] = translated;
            restore.push([key, original]);
        }

        if (!restore.length) {
            return invoke();
        }

        try {
            return invoke();
        } finally {
            for (const [key, original] of restore) {
                yanflyParams[key] = original;
            }
        }
    }

    installStatusCommandHooks() {
        const klass = window.Window_StatusCommand;
        if (!klass?.prototype) {
            return false;
        }

        const getRuntime = this.getRuntime.bind(this);
        let installed = false;

        if (
            typeof klass.prototype.createCommand === 'function' &&
            !klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_CREATE_COMMAND_HOOKED__
        ) {
            const original = klass.prototype.createCommand;
            const withTranslatedRuntimeParams = this.withTranslatedRuntimeParams.bind(this);
            klass.prototype.createCommand = function () {
                return withTranslatedRuntimeParams(getRuntime(), RUNTIME_PARAM_KEYS.command, () =>
                    original.apply(this, arguments)
                );
            };

            klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_CREATE_COMMAND_HOOKED__ = true;
            installed = true;
        }

        if (
            typeof klass.prototype.addCustomCommands === 'function' &&
            !klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_ADD_CUSTOM_COMMANDS_HOOKED__
        ) {
            const original = klass.prototype.addCustomCommands;
            const withTranslatedRuntimeParams = this.withTranslatedRuntimeParams.bind(this);
            klass.prototype.addCustomCommands = function () {
                return withTranslatedRuntimeParams(getRuntime(), RUNTIME_PARAM_KEYS.command, () =>
                    original.apply(this, arguments)
                );
            };

            klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_ADD_CUSTOM_COMMANDS_HOOKED__ = true;
            installed = true;
        }

        return installed;
    }

    installStatusInfoHooks() {
        const klass = window.Window_StatusInfo;
        if (!klass?.prototype) {
            return false;
        }

        const getRuntime = this.getRuntime.bind(this);
        let installed = false;

        if (
            typeof klass.prototype.drawBattleCount === 'function' &&
            !klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_DRAW_BATTLE_COUNT_HOOKED__
        ) {
            const original = klass.prototype.drawBattleCount;
            const withTranslatedRuntimeParams = this.withTranslatedRuntimeParams.bind(this);
            klass.prototype.drawBattleCount = function () {
                return withTranslatedRuntimeParams(
                    getRuntime(),
                    RUNTIME_PARAM_KEYS.battleCount,
                    () => original.apply(this, arguments)
                );
            };

            klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_DRAW_BATTLE_COUNT_HOOKED__ = true;
            installed = true;
        }

        if (
            typeof klass.prototype.drawKDACount === 'function' &&
            !klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_DRAW_KDA_COUNT_HOOKED__
        ) {
            const original = klass.prototype.drawKDACount;
            const withTranslatedRuntimeParams = this.withTranslatedRuntimeParams.bind(this);
            klass.prototype.drawKDACount = function () {
                return withTranslatedRuntimeParams(getRuntime(), RUNTIME_PARAM_KEYS.kdaCount, () =>
                    original.apply(this, arguments)
                );
            };

            klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_DRAW_KDA_COUNT_HOOKED__ = true;
            installed = true;
        }

        if (
            typeof klass.prototype.drawKDARatios === 'function' &&
            !klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_DRAW_KDA_RATIOS_HOOKED__
        ) {
            const original = klass.prototype.drawKDARatios;
            const withTranslatedRuntimeParams = this.withTranslatedRuntimeParams.bind(this);
            klass.prototype.drawKDARatios = function () {
                return withTranslatedRuntimeParams(getRuntime(), RUNTIME_PARAM_KEYS.kdaRatios, () =>
                    original.apply(this, arguments)
                );
            };

            klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_DRAW_KDA_RATIOS_HOOKED__ = true;
            installed = true;
        }

        if (
            typeof klass.prototype.drawTotalDamageHealing === 'function' &&
            !klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_DRAW_TOTALS_HOOKED__
        ) {
            const original = klass.prototype.drawTotalDamageHealing;
            const withTranslatedRuntimeParams = this.withTranslatedRuntimeParams.bind(this);
            klass.prototype.drawTotalDamageHealing = function () {
                return withTranslatedRuntimeParams(getRuntime(), RUNTIME_PARAM_KEYS.totals, () =>
                    original.apply(this, arguments)
                );
            };

            klass.prototype.__CHEAT_YEP_X_BATTLE_STATISTICS_DRAW_TOTALS_HOOKED__ = true;
            installed = true;
        }

        return installed;
    }

    enablePluginTranslation() {
        const commandReady =
            !!window.Window_StatusCommand?.prototype &&
            (typeof window.Window_StatusCommand.prototype.createCommand === 'function' ||
                typeof window.Window_StatusCommand.prototype.addCustomCommands === 'function');
        const statusInfoReady =
            !!window.Window_StatusInfo?.prototype &&
            (typeof window.Window_StatusInfo.prototype.drawBattleCount === 'function' ||
                typeof window.Window_StatusInfo.prototype.drawKDACount === 'function' ||
                typeof window.Window_StatusInfo.prototype.drawKDARatios === 'function' ||
                typeof window.Window_StatusInfo.prototype.drawTotalDamageHealing === 'function');

        if (!commandReady && !statusInfoReady) {
            return false;
        }

        const commandInstalled = this.installStatusCommandHooks();
        const statusInfoInstalled = this.installStatusInfoHooks();

        return commandInstalled || statusInfoInstalled;
    }

    buildUniquePendingItems(runtime) {
        const entries = this._scanPrepared ? this._scanEntries : this.buildScanEntries();
        const byCacheKey = new Map();

        for (const entry of entries) {
            const text = entry?.text;
            if (!this.isUsableText(text)) {
                continue;
            }

            const cacheKey = runtime.getCacheKey(text, this.getCacheType());
            if (byCacheKey.has(cacheKey)) {
                continue;
            }

            byCacheKey.set(cacheKey, {
                type: this.getCacheType(),
                id: `plugin_yep_x_battle_statistics_${byCacheKey.size}`,
                value: text,
                cacheKey,
            });
        }

        return Array.from(byCacheKey.values());
    }
}
