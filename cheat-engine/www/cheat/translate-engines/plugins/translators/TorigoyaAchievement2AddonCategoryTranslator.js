/**
 * Torigoya Achievement2 Addon: Category translator
 *
 * Supported plugin:
 * - TorigoyaMZ_Achievement2_AddonCategory v1.3.1 (MZ)
 *
 * Translation scope:
 * - Category names from plugin parameters/runtime category definitions.
 * - Runtime category command labels in Window_AchievementCategory.
 */

import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { defineHookFlag, parseJsonSafely } from './TranslatorHelpers.js';

const PLUGIN_NAME_ALIASES = [
    'TorigoyaMZ_Achievement2_AddonCategory',
    'Torigoya_Achievement2_AddonCategory',
];

export class TorigoyaAchievement2AddonCategoryTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'TorigoyaMZ_Achievement2_AddonCategory';
    }

    getPluginAliases() {
        return PLUGIN_NAME_ALIASES;
    }

    getPluginLabel() {
        return 'Torigoya Achievement2 Addon: Category';
    }

    getCacheType() {
        return 'plugin_torigoya_achievement2_addon_category';
    }

    parseCategoryStructArray(rawValue) {
        const parsed = parseJsonSafely(rawValue, []);
        if (!Array.isArray(parsed)) {
            return [];
        }

        return parsed
            .map((entry) => parseJsonSafely(entry, entry))
            .filter((entry) => entry && typeof entry === 'object' && !Array.isArray(entry));
    }

    appendCategoryNameEntry(output, category, source) {
        const categoryName = typeof category?.name === 'string' ? category.name : '';
        if (!this.isUsableText(categoryName)) {
            return;
        }

        output.push({
            text: categoryName,
            source,
        });
    }

    appendEntriesFromPluginParameters(parameters, output) {
        if (!parameters || typeof parameters !== 'object') {
            return;
        }

        const categories = this.parseCategoryStructArray(parameters.categories);
        for (let categoryIndex = 0; categoryIndex < categories.length; categoryIndex++) {
            this.appendCategoryNameEntry(output, categories[categoryIndex], {
                scope: 'pluginParameterCategory',
                categoryIndex,
            });
        }
    }

    appendEntriesFromRuntimeParameters(parameter, output) {
        if (!parameter || typeof parameter !== 'object') {
            return;
        }

        const categories = Array.isArray(parameter.categories) ? parameter.categories : [];
        for (let categoryIndex = 0; categoryIndex < categories.length; categoryIndex++) {
            this.appendCategoryNameEntry(output, categories[categoryIndex], {
                scope: 'runtimeCategory',
                categoryIndex,
            });
        }
    }

    enablePluginTranslation() {
        const categoryWindowClass =
            window.Torigoya?.Achievement2?.Addons?.Category?.Window_AchievementCategory;
        if (
            !categoryWindowClass?.prototype ||
            typeof categoryWindowClass.prototype.makeCommandList !== 'function'
        ) {
            return false;
        }

        if (categoryWindowClass.prototype.__CHEAT_TORIGOYA_ACHIEVEMENT2_ADDON_CATEGORY_PATCHED__) {
            return true;
        }

        const originalMakeCommandList = categoryWindowClass.prototype.makeCommandList;
        categoryWindowClass.prototype.makeCommandList = function () {
            const result = originalMakeCommandList.apply(this, arguments);
            const runtime =
                this?.constructor?.__CHEAT_TORIGOYA_ACHIEVEMENT2_ADDON_CATEGORY_TRANSLATOR__?.getRuntime();
            const translator =
                this?.constructor?.__CHEAT_TORIGOYA_ACHIEVEMENT2_ADDON_CATEGORY_TRANSLATOR__;
            if (
                !translator ||
                !runtime ||
                !translator.isRuntimeTranslationActive(runtime) ||
                !Array.isArray(this._list)
            ) {
                return result;
            }

            for (const command of this._list) {
                if (!command || !translator.isUsableText(command.name)) {
                    continue;
                }

                const translated = translator.resolveRuntimeTranslation(
                    command.name,
                    runtime,
                    translator.getCacheType(),
                    {
                        requireRuntimeTranslationActive: true,
                    }
                );

                if (translator.isUsableText(translated)) {
                    command.name = translated;
                }
            }

            return result;
        };

        categoryWindowClass.__CHEAT_TORIGOYA_ACHIEVEMENT2_ADDON_CATEGORY_TRANSLATOR__ = this;
        defineHookFlag(
            categoryWindowClass.prototype,
            '__CHEAT_TORIGOYA_ACHIEVEMENT2_ADDON_CATEGORY_PATCHED__'
        );

        return true;
    }

    async buildScanEntries() {
        const entries = [];

        const pluginEntry =
            this.findPluginEntry(this.getPluginName()) ||
            this.getPluginAliases()
                .map((name) => this.findPluginEntry(name))
                .find((entry) => !!entry);

        const pluginParameters =
            pluginEntry?.parameters && typeof pluginEntry.parameters === 'object'
                ? pluginEntry.parameters
                : null;

        if (pluginParameters) {
            this.appendEntriesFromPluginParameters(pluginParameters, entries);
        }

        if (entries.length <= 0) {
            this.appendEntriesFromRuntimeParameters(
                window.Torigoya?.Achievement2?.Addons?.Category?.parameter,
                entries
            );
        }

        return entries;
    }
}
