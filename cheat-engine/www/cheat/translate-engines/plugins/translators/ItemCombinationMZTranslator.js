import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

/**
 * ItemCombinationMZ translator
 *
 * Plugin: ItemCombinationMZ.js
 * Supported versions:
 * - v1.0.0 (MZ): base crafting scene and recipe flow.
 * - v1.1.0 (MZ): direct scene call command.
 * - v1.2.0 (MZ): bulk crafting flow.
 *
 * Notes:
 * - UI labels are sourced from plugin parameters and scanned as plugin cache entries.
 * - Runtime fix reverse-resolves translated recipe names back to original item names
 *   using item_name cache values, preventing recipe lookup failures in crafting scene.
 */

const CACHE_TYPE = 'plugin_item_combination_mz';
const ITEM_NAME_CACHE_TYPE = 'item_name';

const TEXT_PARAMETER_KEYS = [
    'commandName',
    'requiredItemText',
    'combineText',
    'failureText',
    'requiredToolText',
    'possessionPrefixText',
    'trackedPossessionSuffixStart',
    'trackedPossessionSuffixEnd',
    'bulkCraftPlusButtonText',
    'bulkCraftMinusButtonText',
    'bulkCraftAmountText',
];

function normalizeText(value) {
    return String(value || '').trim();
}

export class ItemCombinationMZTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'ItemCombinationMZ';
    }

    getPluginLabel() {
        return 'ItemCombinationMZ';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    getPluginEntry() {
        if (!Array.isArray(window.$plugins)) {
            return null;
        }

        const pluginName = normalizeText(this.getPluginName()).toLowerCase();
        return (
            window.$plugins.find((plugin) => {
                const name = normalizeText(plugin?.name).toLowerCase();
                return !!name && name === pluginName;
            }) || null
        );
    }

    buildTextEntriesFromParameters(parameters) {
        if (!parameters || typeof parameters !== 'object') {
            return [];
        }

        const entries = [];
        for (const key of TEXT_PARAMETER_KEYS) {
            const text = parameters[key];
            if (!this.isUsableText(text)) {
                continue;
            }

            entries.push({
                type: CACHE_TYPE,
                key,
                text,
            });
        }

        return entries;
    }

    async buildScanEntries() {
        const plugin = this.getPluginEntry();
        const parameters = plugin?.parameters || null;
        return this.buildTextEntriesFromParameters(parameters);
    }

    buildTranslatedItemNameToOriginalMap(runtime) {
        const translatedToOriginal = new Map();

        if (!(runtime.translationCache instanceof Map)) {
            return translatedToOriginal;
        }

        const sourceLang = normalizeText(runtime.sourceLang);
        const targetLang = normalizeText(runtime.targetLang);
        if (!sourceLang || !targetLang) {
            return translatedToOriginal;
        }

        const prefix = `${ITEM_NAME_CACHE_TYPE}:${sourceLang}-${targetLang}-`;
        for (const [cacheKey, value] of runtime.translationCache.entries()) {
            if (typeof cacheKey !== 'string' || !cacheKey.startsWith(prefix)) {
                continue;
            }

            const translated = normalizeText(value);
            if (!translated || translatedToOriginal.has(translated)) {
                continue;
            }

            const original = normalizeText(cacheKey.slice(prefix.length));
            if (!original) {
                continue;
            }

            translatedToOriginal.set(translated, original);
        }

        return translatedToOriginal;
    }

    resolveOriginalRecipeKeyName(recipeKeyName, runtime) {
        const normalized = normalizeText(recipeKeyName);
        if (!normalized) {
            return recipeKeyName;
        }

        const recipes = window.$gameParty?._craftingRecipes;
        if (!recipes || typeof recipes !== 'object') {
            return recipeKeyName;
        }
        const recipeKeys = Object.keys(recipes);

        if (recipeKeys.includes(normalized)) {
            return normalized;
        }

        const translatedToOriginal = this.buildTranslatedItemNameToOriginalMap(runtime);
        const original = translatedToOriginal.get(normalized);
        if (!original || !recipeKeys.includes(original)) {
            return recipeKeyName;
        }

        const cacheKey = runtime.getCacheKey(original, ITEM_NAME_CACHE_TYPE);
        runtime.trackCacheKeyUsage(cacheKey);

        return original;
    }

    translateItemCombinationSceneText(text, runtime) {
        if (!this.isUsableText(text)) {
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
        const sceneCtor = window['Scene_CraftingMenu'];
        // Original releases keep the scene constructor private inside an IIFE.
        const hasPrivateScene =
            !sceneCtor?.prototype &&
            typeof window.Game_Party?.prototype.ingredients === 'function' &&
            typeof window.Game_Party?.prototype.canCombine === 'function';
        if (!sceneCtor?.prototype && !hasPrivateScene) return false;

        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveOriginalRecipeKeyName = this.resolveOriginalRecipeKeyName.bind(this);
        const translateItemCombinationSceneText = this.translateItemCombinationSceneText.bind(this);

        if (typeof sceneCtor?.prototype.currentRecipeSymbol === 'function') {
            const originalCurrentRecipeSymbol = sceneCtor.prototype.currentRecipeSymbol;

            sceneCtor.prototype.currentRecipeSymbol = function () {
                const result = originalCurrentRecipeSymbol.apply(this, arguments);
                const runtime = getRuntime();
                if (!isRuntimeTranslationActive(runtime)) {
                    return result;
                }

                return resolveOriginalRecipeKeyName(result, runtime);
            };
        } else if (!hasPrivateScene) {
            return false;
        }

        if (window.Window_Base?.prototype && typeof Window_Base.prototype.drawText === 'function') {
            const originalDrawText = Window_Base.prototype.drawText;

            Window_Base.prototype.drawText = function () {
                const runtime = getRuntime();
                const scene = window.SceneManager?._scene;
                const isCraftingScene = sceneCtor
                    ? scene instanceof sceneCtor
                    : scene?.constructor?.name === 'Scene_CraftingMenu';

                if (
                    isCraftingScene &&
                    isRuntimeTranslationActive(runtime) &&
                    arguments.length > 0
                ) {
                    arguments[0] = translateItemCombinationSceneText(arguments[0], runtime);
                }

                return originalDrawText.apply(this, arguments);
            };
        }

        return true;
    }
}
