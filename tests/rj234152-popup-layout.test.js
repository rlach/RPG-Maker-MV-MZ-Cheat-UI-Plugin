import { expect, it, vi, afterEach } from 'vitest';
import { resolveTextLayout } from '../cheat-engine/www/cheat/js/translation-runtime/TextLayoutGeometry.js';
import { translateOnTheFlyMessageMethods } from '../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyMessageMethods.js';
import BaseTranslationEngine from '../cheat-engine/www/cheat/translate-engines/BaseTranslationEngine.js';
afterEach(() => vi.unstubAllGlobals());
function fixture(popup) {
    class Bitmap {
        measureTextWidth() {
            return this.fontSize / 2;
        }
    }
    const win = {
        popup,
        width: 260,
        contents: { fontSize: 22 },
        isPopup() {
            return this.popup;
        },
        windowWidth() {
            return 816;
        },
        standardPadding() {
            return this.isPopup() ? 10 : 18;
        },
        newLineX() {
            return 0;
        },
        resetFontSettings() {
            this.contents.fontSize = this.isPopup() ? 22 : 28;
        },
        makeFontBigger() {
            this.contents.fontSize += 12;
        },
        makeFontSmaller() {
            this.contents.fontSize -= 12;
        },
    };
    const root = {
        $gameSystem: {},
        $gameMessage: { faceName: () => '' },
        Bitmap,
        Utils: { RPGMAKER_NAME: 'MV' },
        Window_Base: { _faceWidth: 144, _iconWidth: 32 },
        SceneManager: { _scene: { _messageWindow: win } },
    };
    return { win, root };
}
it('uses standard MV geometry when a popup is active, including later reuse and portrait limits', () => {
    const { win, root } = fixture(true);
    const popup = resolveTextLayout({}, 'message', root);
    expect(popup).toMatchObject({ width: 780, maxChars: 55 });
    expect(popup.font.baseFontSize).toBe(28);
    win.popup = false;
    const normal = resolveTextLayout({}, 'message', root);
    expect(normal).toMatchObject({ width: 780, maxChars: 55 });
    expect(normal.font).toBe(popup.font);
    expect(resolveTextLayout({}, 'message_portrait', root)).toMatchObject({
        width: 612,
        maxChars: 43,
    });
    expect(win.width).toBe(260);
    expect(win.contents.fontSize).toBe(22);
});
it('persists wrapping under the same geometry shown in Quick Start instead of the active popup font', () => {
    const { win, root } = fixture(true);
    vi.stubGlobal('window', root);
    const runtime = {
        maxLineWidth: 55,
        maxLineWidthWithPortrait: 43,
        enableTextWrapping: true,
        textWrapFontScaleMultiplier: 0.72,
        engine: { tagManager: { tagEntries: [] } },
        getAutomaticTextLayout(type) {
            return resolveTextLayout(this, type, root);
        },
        wrapText: translateOnTheFlyMessageMethods.wrapText,
        cleanTranslatedText: (value) => value,
    };
    const engine = new BaseTranslationEngine(runtime);
    const source =
        'タンザナ\n…あのね、伝説の魔王ラーヴァがヒト型のツノ女なわけ\nないでしょ？ふざけるのも大概にして。';
    const translation =
        "Tanzana \n...Listen, the legendary Demon Lord Lava isn't supposed to be \nsome horned girl in human form, right? Stop messing around.";
    const stored = engine.postprocessTranslatedItem(
        { type: 'message', value: source },
        translation,
        {}
    );
    expect(stored).not.toContain("...Listen, the legendary Demon Lord Lava isn't supposed to be");
    expect(stored.split('\n').every((line) => line.length <= 55)).toBe(true);
    win.popup = false;
    expect(resolveTextLayout(runtime, 'message', root, true).maxChars).toBe(55);
    expect(stored).toContain('Lava');
    expect(win.contents.fontSize).toBe(22);
});
it('retains the original window and source-specific provider overrides after measuring the standard baseline', () => {
    const { win, root } = fixture(true);
    const provider = vi.fn(({ window, sourceText, geometry }) => {
        expect(window).toBe(win);
        return sourceText === 'small bubble' ? { width: 140, inset: 0, font: geometry.font } : null;
    });
    root.__CHEAT_TEXT_LAYOUT_PROVIDERS__ = new Map([['source-specific', provider]]);
    expect(resolveTextLayout({}, 'message', root, false, 'small bubble').maxChars).toBe(10);
    expect(resolveTextLayout({}, 'message', root, false, 'ordinary text').maxChars).toBe(55);
    expect(provider).toHaveBeenCalledTimes(2);
});
