import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalUiPlugins } from './MyGameTextCatalog.js';
import {
    parseJsonSafely,
    parseStructArraySafely,
    readOriginalPluginJson,
    readOriginalPluginEventLists,
} from './TranslatorHelpers.js';

/** BattleEffectPopup v1.8.1 (MV) and v2.8.0 (MZ). Parameters, state/item note messages and both
 * BEP popup commands. Picture mode is excluded: those values are filenames.
 * Translate the display getter, keeping queued battler messages original.
 */
export class BattleEffectPopupTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'BattleEffectPopup';
    }
    getPluginLabel() {
        return 'Battle Effect Popup';
    }
    getCacheType() {
        return 'plugin_battle_effect_popup';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    collectSourceCatalog() {
        return { entries: [] };
    }
    async collectAdditionalTexts() {
        const [plugin] = await readOriginalUiPlugins([this.getPluginName()]);
        const params = plugin?.parameters || {};
        this.pictureMode = /^(?:true|on)$/i.test(
            params.UsingPicture || params['画像使用'] || 'false'
        );
        if (this.pictureMode) return;
        for (const key of [
            'Buff',
            'Debuff',
            'StateGuard',
            'Substitute',
            'Critical',
            'Avoid',
            'Miss',
            'Invalid',
            'Guard',
            'Reflection',
            'Counter',
            'Weakness',
            'Resistance',
            'クリティカル',
            '回避',
            'ミス',
            '無効',
            'ガード',
            '魔法反射',
            '反撃',
            '弱点',
            '耐性',
        ]) {
            const value = parseJsonSafely(params[key], params[key]);
            if (value && typeof value === 'object') this.collectPopup(value);
            else if (this.isUsableText(value)) this.entries.set(value, { text: value });
        }
        for (const popup of parseStructArraySafely(params.StateList)) this.collectPopup(popup);
        const paramNames = parseJsonSafely(params.ParamName, []);
        for (const text of Array.isArray(paramNames) ? paramNames : [])
            if (this.isUsableText(text)) this.entries.set(text, { text });
        for (const file of ['States', 'Items', 'Skills'])
            for (const record of await readOriginalPluginJson(file))
                for (const match of record?.note?.matchAll(
                    /<BEP(?:メッセージ|Message):([^>]+)>/gi
                ) || [])
                    this.entries.set(match[1], { text: match[1] });
        for (const list of await readOriginalPluginEventLists())
            for (const command of list || []) {
                if (
                    command.code === 357 &&
                    command.parameters?.[0] === this.getPluginName() &&
                    ['USER_POPUP', 'TARGET_POPUP'].includes(command.parameters[1])
                ) {
                    this.collectPopup(parseJsonSafely(command.parameters[3]?.value, {}));
                }
                const match =
                    command.code === 356 &&
                    /^BEP(?:_USER_POPUP|_TARGET_POPUP|使用者ポップアップ|対象者ポップアップ)\s+(\S+)/i.exec(
                        command.parameters[0]
                    );
                if (match) this.entries.set(match[1], { text: match[1] });
            }
    }
    collectPopup(popup) {
        if (popup?.fileName || !this.isUsableText(popup?.text)) return;
        const text = popup.text.replace(/%1/g, '\\COT[0]');
        this.entries.set(text, { text });
    }
    enablePluginTranslation() {
        const prototype = window.Game_Battler?.prototype;
        if (prototype?.getMessagePopup) {
            const original = prototype.getMessagePopup;
            const translator = this;
            prototype.getMessagePopup = function (...args) {
                const popup = original.apply(this, args);
                if (!popup || popup.fileName || !translator.isRuntimeTranslationActive())
                    return popup;
                const runtime = translator.getRuntime();
                const text = translator
                    .resolveText(
                        String(popup.text || '').replace(/%1/g, '\\COT[0]'),
                        runtime,
                        0,
                        false
                    )
                    .replace(/\\COT\[0\]/g, '%1');
                const param = translator.resolveText(popup.param, runtime, 0, false);
                if (text === popup.text && param === popup.param) return popup;
                // PluginCommonBase exposes non-enumerable accessors. Inherit the
                // original styling/SE fields rather than losing them in a spread.
                return Object.create(popup, {
                    text: { value: text, enumerable: true },
                    param: { value: param, enumerable: true },
                });
            };
            return true;
        }
        if (!prototype?.getMessagePopupText) return false;
        const original = prototype.getMessagePopupText;
        const translator = this;
        prototype.getMessagePopupText = function (...args) {
            const text = original.apply(this, args);
            return translator.pictureMode
                ? text
                : translator.resolveText(text, translator.getRuntime(), 0, false);
        };
        return true;
    }
}
