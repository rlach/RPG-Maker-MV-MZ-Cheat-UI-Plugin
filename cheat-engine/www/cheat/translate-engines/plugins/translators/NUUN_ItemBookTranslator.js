import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { defineHookFlag } from './TranslatorHelpers.js';

/**
 * NUUN_ItemBook translator.
 *
 * Supported plugin versions:
 * - NUUN_ItemBook.js v1.6.4 (MZ)
 * - NUUN_ItemBook.js v1.6.5 (MZ): built-in detail labels and occasion/consume values.
 *
 * Translation notes:
 * - Translatable strings are sourced from plugin parameters, including nested
 *   struct arrays for category labels, percent labels, and page definitions.
 * - Runtime translation uses stable display points only: menu command entries,
 *   item-book command windows, and percent-label rendering.
 */

const PLUGIN_NAME = 'NUUN_ItemBook';
const CACHE_TYPE = 'plugin_nuun_item_book';

const MENU_COMMAND_SYMBOL = 'itemBook';

const MENU_HOOK_FLAG = '__CHEAT_NUUN_ITEM_BOOK_MENU_HOOKED__';
const COMMAND_HOOK_FLAG = '__CHEAT_NUUN_ITEM_BOOK_COMMAND_HOOKED__';
const DRAW_TEXT_HOOK_FLAG = '__CHEAT_NUUN_ITEM_BOOK_DRAW_TEXT_HOOKED__';

const TOP_LEVEL_TEXT_KEYS = new Set(['CommandName', 'UnknownData', 'UnknownItemData']);
const NESTED_TEXT_KEYS = new Set([
    'CategoryName',
    'ContentName',
    'PageName',
    'ParamName',
    'paramName',
    'CommonText',
]);

const NESTED_PARAMETER_KEYS = [
    'ItemBookCategory',
    'PercentContent',
    'ItemPageSetting',
    'WeaponPageSetting',
    'ArmorPageSetting',
];

const COMMAND_WINDOW_CTORS = new Set(['Window_ItemBook_Category', 'Window_ItemBookPageCategory']);
const PERCENT_WINDOW_CTOR = 'Window_ItemBook_Percent';
const PAGE_WINDOW_CTOR = 'Window_ItemBookPageCategory';

// Built-in display defaults used when page definitions omit paramName.
// Keep these in the catalog even when the current inventory cannot show them yet.
const DETAIL_TEXTS = [
    '所持数',
    '最大所持数',
    '価格',
    '使用可能時',
    '消耗',
    '速度補正',
    '成功率',
    '得TP',
    '武器タイプ',
    '防具タイプ',
    '装備タイプ',
    '会心率',
    '会心回避率',
    '魔法回避率',
    '魔法反射率',
    '反撃率',
    'HP再生率',
    'MP再生率',
    'TP再生率',
    '狙われ率',
    '防御効果率',
    '回復効果率',
    '薬の知識',
    'MP消費率',
    'TPチャージ率',
    '物理ダメージ率',
    '魔法ダメージ率',
    '床ダメージ率',
    '獲得経験率',
    'Max possession',
    'Price',
    'Occasion',
    'Consume',
    'Speed',
    'Success',
    'TP Gain',
    'Weapon type',
    'Armmor type',
    'Equipment type',
    'Critcal Rate',
    'Critical Evade',
    'Magic Evade',
    'Magic Reflect',
    'Counter',
    'HP Regen',
    'MP Regen',
    'TP Regen',
    'Aggro',
    'Guard',
    'Recovery',
    'Item Effect',
    'MP Cost',
    'TP Charge',
    'Physical Damage',
    'Magical Damage',
    'Floor Damage',
    'EXP Gain',
    '常時',
    '戦闘時',
    '移動時',
    '使用不可',
    '消耗する',
    '消耗しない',
];

export class NuunItemBookTranslator extends ExternBaseTranslator {
    getPluginName() {
        return PLUGIN_NAME;
    }

    getPluginLabel() {
        return 'NUUN ItemBook';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    _appendEntry(output, text, source) {
        if (!Array.isArray(output) || !this.isUsableText(text)) {
            return;
        }

        output.push({
            text: String(text),
            source,
        });
    }

    _appendParameterEntries(parameters, scope, output) {
        this.appendNestedParameterEntries(output, parameters, scope, {
            topLevelKeys: TOP_LEVEL_TEXT_KEYS,
            nestedParamKeys: NESTED_PARAMETER_KEYS,
            nestedTextKeys: NESTED_TEXT_KEYS,
        });
    }

    buildScanEntries() {
        const entries = [];
        for (const text of DETAIL_TEXTS) {
            this._appendEntry(entries, text, { scope: 'builtInDetail' });
        }

        const pluginEntry = this.findPluginEntry(this.getPluginName());
        if (pluginEntry?.parameters) {
            this._appendParameterEntries(pluginEntry.parameters, 'pluginEntry', entries);
        }

        if (window.PluginManager?.parameters) {
            const runtimeParameters = window.PluginManager.parameters(this.getPluginName());
            this._appendParameterEntries(runtimeParameters, 'runtimeParameters', entries);
        }

        return entries;
    }

    enablePluginTranslation() {
        const menuProto = window.Window_MenuCommand?.prototype;
        const commandProto = window.Window_Command?.prototype;
        const baseProto = window.Window_Base?.prototype;

        if (
            !menuProto ||
            typeof menuProto.addOriginalCommands !== 'function' ||
            !commandProto ||
            typeof commandProto.addCommand !== 'function' ||
            !baseProto ||
            typeof baseProto.drawText !== 'function'
        ) {
            return false;
        }

        const getRuntime = this.getRuntime.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const cacheType = this.getCacheType();
        const detailTexts = new Set(this.buildScanEntries().map((entry) => entry.text));

        if (!menuProto[MENU_HOOK_FLAG]) {
            const originalAddOriginalCommands = menuProto.addOriginalCommands;
            menuProto.addOriginalCommands = function () {
                originalAddOriginalCommands.apply(this, arguments);

                try {
                    const runtime = getRuntime();
                    if (!runtime || !Array.isArray(this._list)) {
                        return;
                    }

                    const command = this._list.find(
                        (entry) => entry?.symbol === MENU_COMMAND_SYMBOL
                    );
                    const sourceText = String(command?.name || '');
                    if (!isUsableText(sourceText)) {
                        return;
                    }

                    const cacheKey = runtime.getCacheKey(sourceText, cacheType);
                    runtime.trackCacheKeyUsage(cacheKey);

                    if (!isRuntimeTranslationActive(runtime)) {
                        return;
                    }

                    command.name = resolveRuntimeTranslation(sourceText, runtime, cacheType, {
                        requireRuntimeTranslationActive: true,
                        missValue: sourceText,
                        harvestMissing: false,
                    });
                } catch (error) {
                    console.warn(
                        '[NUUN_ItemBookTranslator] Failed to translate menu command',
                        error
                    );
                }
            };

            defineHookFlag(menuProto, MENU_HOOK_FLAG);
        }

        if (!commandProto[COMMAND_HOOK_FLAG]) {
            const originalAddCommand = commandProto.addCommand;
            commandProto.addCommand = function (name, symbol, enabled, ext) {
                let nextName = name;

                try {
                    const ctorName = String(this?.constructor?.name || '');
                    if (COMMAND_WINDOW_CTORS.has(ctorName) && isUsableText(name)) {
                        const runtime = getRuntime();
                        if (runtime) {
                            const sourceText = String(name);
                            const cacheKey = runtime.getCacheKey(sourceText, cacheType);
                            runtime.trackCacheKeyUsage(cacheKey);

                            if (isRuntimeTranslationActive(runtime)) {
                                nextName = resolveRuntimeTranslation(
                                    sourceText,
                                    runtime,
                                    cacheType,
                                    {
                                        requireRuntimeTranslationActive: true,
                                        missValue: sourceText,
                                        harvestMissing: false,
                                    }
                                );
                            }
                        }
                    }
                } catch (error) {
                    console.warn(
                        '[NUUN_ItemBookTranslator] Failed to translate command name',
                        error
                    );
                }

                return originalAddCommand.call(this, nextName, symbol, enabled, ext);
            };

            defineHookFlag(commandProto, COMMAND_HOOK_FLAG);
        }

        if (!baseProto[DRAW_TEXT_HOOK_FLAG]) {
            const originalDrawText = baseProto.drawText;
            baseProto.drawText = function (text, x, y, maxWidth, align) {
                let nextText = text;

                try {
                    const runtime = getRuntime();
                    if (!runtime || !isUsableText(text)) {
                        return originalDrawText.call(this, nextText, x, y, maxWidth, align);
                    }

                    const ctorName = String(this?.constructor?.name || '');

                    if (ctorName === PERCENT_WINDOW_CTOR) {
                        const sourceText = String(text);
                        const separatorIndex = sourceText.indexOf(' : ');
                        if (separatorIndex > 0) {
                            const sourceLabel = sourceText.slice(0, separatorIndex);
                            const tail = sourceText.slice(separatorIndex);
                            const cacheKey = runtime.getCacheKey(sourceLabel, cacheType);
                            runtime.trackCacheKeyUsage(cacheKey);

                            if (isRuntimeTranslationActive(runtime)) {
                                const translatedLabel = resolveRuntimeTranslation(
                                    sourceLabel,
                                    runtime,
                                    cacheType,
                                    {
                                        requireRuntimeTranslationActive: true,
                                        missValue: sourceLabel,
                                        harvestMissing: false,
                                    }
                                );
                                nextText = `${translatedLabel}${tail}`;
                            }
                        }
                    } else if (
                        ctorName === PAGE_WINDOW_CTOR ||
                        (ctorName === 'Window_ItemBook' && detailTexts.has(text))
                    ) {
                        const sourceText = String(text);
                        const cacheKey = runtime.getCacheKey(sourceText, cacheType);
                        runtime.trackCacheKeyUsage(cacheKey);

                        if (isRuntimeTranslationActive(runtime)) {
                            nextText = resolveRuntimeTranslation(sourceText, runtime, cacheType, {
                                requireRuntimeTranslationActive: true,
                                missValue: sourceText,
                                harvestMissing: false,
                            });
                        }
                    }
                } catch (error) {
                    console.warn(
                        '[NUUN_ItemBookTranslator] Failed to translate drawText payload',
                        error
                    );
                }

                return originalDrawText.call(this, nextText, x, y, maxWidth, align);
            };

            defineHookFlag(baseProto, DRAW_TEXT_HOOK_FLAG);
        }

        return true;
    }
}
