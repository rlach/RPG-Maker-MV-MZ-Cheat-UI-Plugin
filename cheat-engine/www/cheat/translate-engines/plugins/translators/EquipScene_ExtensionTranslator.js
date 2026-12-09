import { defineHookFlag } from './TranslatorHelpers.js';
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

/**
 * EquipScene_Extension translator
 *
 * Supported plugin versions:
 * - EquipScene_Extension.js v1.4.2 (MZ)
 *
 * Translation notes:
 * - The only visible plugin-authored text we translate is `RemoveEquipText`.
 * - Runtime hook patches Window_EquipItem.drawItem and translates the empty-slot
 *   label while preserving the rest of the equipment window behavior.
 */

const PLUGIN_NAME = 'EquipScene_Extension';
const CACHE_TYPE = 'plugin_equip_scene_extension';
const PARAM_REMOVE_EQUIP_TEXT = 'RemoveEquipText';
const HOOK_FLAG = '__CHEAT_EQUIP_SCENE_EXTENSION_PATCHED__';

export class EquipSceneExtensionTranslator extends ExternBaseTranslator {
    getPluginName() {
        return PLUGIN_NAME;
    }

    getPluginLabel() {
        return 'EquipScene Extension';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    buildScanEntries() {
        const entries = [];

        for (const source of this._resolveParameterSources()) {
            const text = source.parameters?.[PARAM_REMOVE_EQUIP_TEXT];
            if (!this.isUsableText(text)) {
                continue;
            }

            entries.push({
                text: String(text),
                source: {
                    scope: source.scope,
                    field: PARAM_REMOVE_EQUIP_TEXT,
                },
            });
        }

        return entries;
    }

    enablePluginTranslation() {
        const equipItemProto = window.Window_EquipItem?.prototype;
        if (!equipItemProto || typeof equipItemProto.drawItem !== 'function') {
            return false;
        }

        if (equipItemProto[HOOK_FLAG]) {
            return true;
        }

        const originalDrawItem = equipItemProto.drawItem;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const getRemoveText = this._resolveRemoveEquipText.bind(this);
        const cacheType = this.getCacheType();

        equipItemProto.drawItem = function (index) {
            const originalText = getRemoveText();
            if (!isUsableText(originalText)) {
                return originalDrawItem.apply(this, arguments);
            }

            const runtime = getRuntime();
            if (!runtime || !isRuntimeTranslationActive(runtime)) {
                return originalDrawItem.apply(this, arguments);
            }

            const originalDrawText = this.drawText;
            let translatedFirstText = false;

            this.drawText = function (text, x, y, maxWidth, align) {
                let nextText = text;

                if (!translatedFirstText && typeof text === 'string' && text === originalText) {
                    const cacheKey = runtime.getCacheKey(text, cacheType);
                    runtime.trackCacheKeyUsage(cacheKey);
                    const translated = resolveRuntimeTranslation(text, runtime, cacheType, {
                        requireRuntimeTranslationActive: true,
                        missValue: text,
                    });
                    if (isUsableText(translated)) {
                        nextText = translated;
                    }
                    translatedFirstText = true;
                }

                return originalDrawText.call(this, nextText, x, y, maxWidth, align);
            };

            try {
                return originalDrawItem.apply(this, arguments);
            } catch (error) {
                console.warn(
                    '[EquipSceneExtensionTranslator] Failed to translate empty equip label',
                    error
                );
                return originalDrawItem.apply(this, arguments);
            } finally {
                this.drawText = originalDrawText;
            }
        };

        defineHookFlag(equipItemProto, HOOK_FLAG);

        return true;
    }

    _resolveParameterSources() {
        return this.collectPluginParameterSources();
    }

    _resolveRemoveEquipText() {
        for (const source of this._resolveParameterSources()) {
            const value = source.parameters?.[PARAM_REMOVE_EQUIP_TEXT];
            if (this.isUsableText(value)) {
                return String(value);
            }
        }

        return '';
    }
}
