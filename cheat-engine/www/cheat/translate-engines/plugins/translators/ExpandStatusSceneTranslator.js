import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalPluginParameters, parseJsonSafely } from './TranslatorHelpers.js';

/** Tsumio ExpandStatusScene 1.1.2 (MV): captions, radar abbreviations and actor notes.
 * Translate whole strings before the private window splits them into glyphs.
 */
export class ExpandStatusSceneTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'ExpandStatusScene';
    }
    getCacheType() {
        return 'plugin_expand_status_scene';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {}
    collectSourceCatalog() {
        return { entries: ['キャラ切り替え', 'ページ切り替え'].map((text) => ({ text })) };
    }
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters([this.getPluginName()]);
        for (const field of [
            '名前',
            '二つ名',
            'プロフィール',
            '備考',
            '職業',
            ...['攻撃力', '防御力', '魔法力', '魔法防御', '敏捷性', '運'].map(
                (name) => `「${name}」の省略名`
            ),
        ]) {
            const text = parameters[field];
            if (this.isUsableText(text)) this.entries.set(text, { text });
        }
        const response = await fetch('data/Actors.json');
        if (!response.ok) throw new Error(`Cannot read Actors: ${response.status}`);
        for (const actor of parseJsonSafely(await response.text(), [])) {
            const text = actor?.note?.match(/<tsumio>([\s\S]*?)<\/tsumio>/)?.[1];
            if (this.isUsableText(text)) this.entries.set(text, { text });
        }
    }
    enablePluginTranslation() {
        const prototype = window.Scene_Status?.prototype;
        if (!prototype?.refreshActor) return false;
        const translator = this;
        const patched = new WeakSet();
        const original = prototype.refreshActor;
        prototype.refreshActor = function (...args) {
            const target = this._statusWindow;
            if (target?.createBasicText_ESS && !patched.has(Object.getPrototypeOf(target))) {
                patched.add(Object.getPrototypeOf(target));
                translator.hookDrawing(Object.getPrototypeOf(target), 'createBasicText_ESS');
                const notePrototype = Object.getPrototypeOf(target);
                const readNote = notePrototype.getActorNote;
                notePrototype.getActorNote = function (...noteArgs) {
                    return translator.resolveText(
                        readNote.apply(this, noteArgs),
                        translator.getRuntime()
                    );
                };
            }
            return original.apply(this, args);
        };
        this.precomputeCounts().catch((error) =>
            console.error('[ExpandStatusSceneTranslator] Scan failed', error)
        );
        return true;
    }
}
