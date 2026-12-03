import { AltWindowTextMoveTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AltWindowTextMoveTranslator.js';
import { afterEach, expect, it, vi } from 'vitest';
import { resolveTextLayout } from '../cheat-engine/www/cheat/js/translation-runtime/TextLayoutGeometry.js';
import {
    registerTextLayoutProvider,
    getTextLayoutCapacities,
    applyTextLayoutProviders,
    TEXT_LAYOUT_CHANGED_EVENT,
} from '../cheat-engine/www/cheat/js/translation-runtime/TextLayoutProviders.js';
import { subscribeRootWindowEvent } from '../cheat-engine/www/cheat/js/RootWindowState.js';
import { DarkPlasmaAutoLineBreakTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DarkPlasmaAutoLineBreakTranslator.js';
import { MessagePlusTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/MessagePlusTranslator.js';
import { SetMessageFontSizeTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SetMessageFontSizeTranslator.js';
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});
function setup() {
    class Bitmap {
        measureTextWidth() {
            return this.fontSize / 2;
        }
    }
    const message = {
        contents: { fontSize: 99 },
        contentsWidth: () => 524,
        resetFontSettings() {
            this.contents.fontSize = 20;
        },
        makeFontBigger() {
            this.contents.fontSize += 4;
        },
        makeFontSmaller() {
            this.contents.fontSize -= 4;
        },
        newLineX: () => 4,
        lineWidth: () => 520,
        isAutoLineBreakEnabled: () => true,
    };
    const root = {
        Bitmap,
        $gameSystem: {},
        $gameMessage: { faceName: () => '' },
        Window_Base: { prototype: message },
        Window_Message: { prototype: message },
        SceneManager: { _scene: { _messageWindow: message } },
        $plugins: [
            { name: 'DarkPlasma_AutoLineBreak', status: true },
            { name: 'MessagePlus', status: true, parameters: { faceWindow: '{"enabled":"true"}' } },
        ],
    };
    vi.stubGlobal('window', root);
    return { root, message };
}
it('accounts for the native auto-wrap boundary (52 becomes 51) without changing legacy defaults', () => {
    const { root, message } = setup();
    expect(resolveTextLayout({}, 'message', root)).toMatchObject({ width: 520, maxChars: 52 });
    expect(new DarkPlasmaAutoLineBreakTranslator().enablePluginTranslation()).toBe(true);
    expect(resolveTextLayout({}, 'message', root)).toMatchObject({ width: 516, maxChars: 51 });
    message.isAutoLineBreakEnabled = () => false;
    expect(resolveTextLayout({}, 'message', root)).toMatchObject({ width: 520, maxChars: 52 });
    expect(message.contents.fontSize).toBe(99);
});
it('composes a separate portrait window with auto-wrap and uses native font size steps', () => {
    const { root } = setup();
    new MessagePlusTranslator().enablePluginTranslation();
    new DarkPlasmaAutoLineBreakTranslator().enablePluginTranslation();
    const normal = resolveTextLayout({}, 'message', root);
    const portrait = resolveTextLayout({}, 'message_portrait', root);
    expect(portrait.width).toBe(normal.width);
    expect(getTextLayoutCapacities(normal)).toEqual({ minus1: 64, base: 51, plus1: 43, plus2: 36 });
    expect(resolveTextLayout({ manuallySetTextWidths: true }, 'message', root)).toBeNull();
    expect(resolveTextLayout({ manuallySetTextWidths: true }, 'message', root, true).maxChars).toBe(
        51
    );
});
it('shares provider registration and refresh notifications across overlay and separate window', () => {
    const { root } = setup();
    const changed = vi.fn();
    subscribeRootWindowEvent(TEXT_LAYOUT_CHANGED_EVENT, changed);
    const child = { __CHEAT_EXTERNAL_WINDOW__: true, opener: root };
    vi.stubGlobal('window', child);
    const remove = registerTextLayoutProvider('ExamplePlugin', ({ geometry }) => ({
        font: { ...geometry.font, measureGlyph: () => 20 },
    }));
    expect(resolveTextLayout({}, 'message', root).maxChars).toBe(26);
    expect(changed).toHaveBeenCalledOnce();
    remove();
    expect(resolveTextLayout({}, 'message', root).maxChars).toBe(52);
    expect(changed).toHaveBeenCalledTimes(2);
});
it('rejects invalid provider output without losing default geometry or changing other games', () => {
    const { root } = setup();
    const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
    registerTextLayoutProvider('BrokenPlugin', () => ({ width: Infinity }));
    expect(resolveTextLayout({}, 'message', root).maxChars).toBe(52);
    expect(warning).toHaveBeenCalledOnce();
    expect(getTextLayoutCapacities(null)).toEqual({
        minus1: null,
        base: null,
        plus1: null,
        plus2: null,
    });
});

it('uses the injected message size before any message is displayed and measures native font steps at that size', () => {
    const { root, message } = setup();
    root.Game_Message = class {
        add(text) {
            return '\\FS[48]' + text;
        }
    };
    const translator = new SetMessageFontSizeTranslator();
    vi.spyOn(translator, 'getRuntime').mockReturnValue({ replaceMessageText() {} });
    translator.enablePluginTranslation();
    const layout = resolveTextLayout({}, 'message', root);
    expect(layout.font.baseFontSize).toBe(48);
    expect(layout.font.measureGlyph('0')).toBe(24);
    expect(getTextLayoutCapacities(layout)).toEqual({ minus1: 23, base: 21, plus1: 20, plus2: 18 });
    expect(resolveTextLayout({}, 'message_portrait', root).font.baseFontSize).toBe(48);
    const helpGeometry = { width: 520, inset: 0, font: { ...layout.font, baseFontSize: 20 } };
    expect(applyTextLayoutProviders(helpGeometry, { type: 'description' }, root)).toBe(
        helpGeometry
    );
    expect(resolveTextLayout({ manuallySetTextWidths: true }, 'message', root)).toBeNull();
    expect(
        resolveTextLayout({ manuallySetTextWidths: true }, 'message', root, true).font.baseFontSize
    ).toBe(48);
    expect(message.contents.fontSize).toBe(99);
    root.$gameMessage._texts = ['\\FS[40]Changed'];
    expect(resolveTextLayout({}, 'message', root).font.baseFontSize).toBe(40);
});

it('subtracts the help draw origin once when the plugin has a wider right margin', () => {
    const { root, message } = setup();
    class ItemScene {}
    const help = {
        ...message,
        baseTextRect: () => ({ x: 4, width: 516 }),
        contentsHeight: () => 88,
        itemHeight: () => 44,
        lineWidth: () => 508,
    };
    root.Scene_Item = ItemScene;
    root.SceneManager._scene = Object.assign(new ItemScene(), { _helpWindow: help });
    new DarkPlasmaAutoLineBreakTranslator().enablePluginTranslation();
    expect(resolveTextLayout({}, 'description', root)).toMatchObject({ width: 504, maxRows: 2 });
});

it('supports MV 1.0.1 lineBreakWidth and its native help origin without MZ methods', () => {
    const { root, message } = setup();
    root.Utils = { RPGMAKER_NAME: 'MV' };
    delete message.lineWidth;
    message.windowWidth = () => 560;
    message.standardPadding = () => 18;
    message.lineHeight = () => 44;
    message.lineBreakWidth = () => 510;
    message.newLineX = () => 0;
    expect(new DarkPlasmaAutoLineBreakTranslator().enablePluginTranslation()).toBe(true);
    expect(resolveTextLayout({}, 'message', root)).toMatchObject({ width: 510, maxChars: 51 });
    class ItemScene {}
    const help = {
        ...message,
        textPadding: () => 6,
        contentsHeight: () => 88,
        itemHeight: () => 44,
    };
    root.Scene_Item = ItemScene;
    root.SceneManager._scene = Object.assign(new ItemScene(), { _helpWindow: help });
    expect(resolveTextLayout({}, 'description', root)).toMatchObject({ width: 504, maxRows: 2 });
    help.isAutoLineBreakEnabled = () => false;
    expect(resolveTextLayout({}, 'description', root).width).toBe(518);
});

it('waits for an actual auto-wrap boundary before registering a provider', () => {
    const { root, message } = setup();
    delete message.lineWidth;
    expect(new DarkPlasmaAutoLineBreakTranslator().enablePluginTranslation()).toBe(false);
    expect(resolveTextLayout({}, 'message', root).width).toBe(520);
});

it('subtracts ALT_WindowTextMove drawing offsets for MV dialogue and portrait geometry without changing rendering', () => {
    const { root, message } = setup();
    root.Utils = { RPGMAKER_NAME: 'MV' };
    message.windowWidth = () => 816;
    message.standardPadding = () => 18;
    message.newLineX = () => 0;
    message.resetFontSettings = function () {
        this.contents.fontSize = 28;
    };
    message.processNormalCharacter = vi.fn();
    const draw = message.processNormalCharacter;
    root.$plugins.push({
        name: 'ALT_WindowTextMove',
        status: false,
        parameters: { zahyou_X: '25', zahyou_Y: '0' },
    });
    const translator = new AltWindowTextMoveTranslator();
    expect(translator.detectPlugin()).toBe(false);
    expect(resolveTextLayout({}, 'message', root)).toMatchObject({ width: 780, maxChars: 55 });
    const beforePortrait = resolveTextLayout({}, 'message_portrait', root);
    root.$plugins.at(-1).status = true;
    expect(translator.detectPlugin()).toBe(true);
    expect(translator.enablePluginTranslation()).toBe(true);
    const after = resolveTextLayout({}, 'message', root);
    expect(after).toMatchObject({ width: 755, maxChars: 53 });
    expect(resolveTextLayout({}, 'message_portrait', root).width).toBe(beforePortrait.width - 25);
    const before = { width: 780, inset: 4, font: after.font, maxRows: 2 };
    expect(applyTextLayoutProviders(before, { type: 'description', root }, root)).toBe(before);
    expect(message.processNormalCharacter).toBe(draw);
    expect(draw).not.toHaveBeenCalled();
    expect(message.contents.fontSize).toBe(99);
    expect(resolveTextLayout({ manuallySetTextWidths: true }, 'message', root)).toBeNull();
    expect(resolveTextLayout({ manuallySetTextWidths: true }, 'message', root, true).maxChars).toBe(
        53
    );
});

it.each(['', '-25', 'invalid'])(
    'does not invent extra capacity for empty, negative or invalid ALT offsets (%s)',
    (offset) => {
        const { root } = setup();
        root.Window_Message.prototype.processNormalCharacter = () => {};
        root.$plugins.push({
            name: 'ALT_WindowTextMove',
            status: true,
            parameters: { zahyou_X: offset },
        });
        const before = resolveTextLayout({}, 'message', root);
        expect(new AltWindowTextMoveTranslator().enablePluginTranslation()).toBe(true);
        expect(resolveTextLayout({}, 'message', root).width).toBe(before.width);
    }
);
