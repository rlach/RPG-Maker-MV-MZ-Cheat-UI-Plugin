import { afterEach, expect, it, vi } from 'vitest';
const hacks = vi.hoisted(() => ({ path: null, fixed: false, enable: vi.fn() }));
vi.mock('../cheat-engine/www/cheat/CheatModal.js', () => ({ default: {} }));
vi.mock('../cheat-engine/www/cheat/components/ConfirmDialog.js', () => ({ default: {} }));
vi.mock('../cheat-engine/www/cheat/components/ObjectTranslationModalHost.js', () => ({
    default: {},
}));
vi.mock('../cheat-engine/www/cheat/components/BoxingModal.js', () => ({ default: {} }));
vi.mock('../cheat-engine/www/cheat/js/GlobalShortcut.js', () => ({
    GLOBAL_SHORTCUT: {
        isInitialized: () => true,
        getShortcut: () => ({ asDisplayString: () => 'F11' }),
    },
}));
vi.mock('../cheat-engine/www/cheat/js/CheatHelper.js', () => ({
    GeneralCheat: {},
    MessageCheat: {},
}));
vi.mock('../cheat-engine/www/cheat/init/customize_functions.js', () => ({
    customizeRPGMakerFunctions: vi.fn(),
}));
vi.mock('../cheat-engine/www/cheat/js/CheatWindowManager.js', () => ({
    CHEAT_WINDOW_MANAGER: { isSeparateWindowEnabled: () => true },
}));
vi.mock('../cheat-engine/www/cheat/js/Tools.js', () => ({ isUtilsReady: () => true }));
vi.mock('../cheat-engine/www/cheat/js/HacksRuntime.js', () => ({
    HACKS_RUNTIME: {
        getUnsafeMvSavePath: () => (hacks.fixed ? null : hacks.path),
        setMvLocalSavePathFixEnabled: (enabled) => {
            hacks.fixed = enabled;
            hacks.enable(enabled);
            return true;
        },
    },
}));
import Main from '../cheat-engine/www/cheat/MainComponent.js';
import Snackbar from '../cheat-engine/www/cheat/components/AlertSnackbar.js';
import { Alert } from '../cheat-engine/www/cheat/js/AlertHelper.js';

it('closes and reopens the overlay without changing launcher settings', () => {
    const state = { show: true, launcher: { enabled: true, corner: 'bottom-right' } };
    Main.methods.closeOverlay.call(state);
    expect(state.show).toBe(false);
    Main.methods.openOverlay.call(state);
    expect(state.show).toBe(true);
    expect(state.launcher).toEqual({ enabled: true, corner: 'bottom-right' });
});
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
    hacks.path = null;
    hacks.fixed = false;
    hacks.enable.mockClear();
});
function main() {
    const context = { show: false, cheatInitializedNotificationShown: false };
    for (const [name, method] of Object.entries(Main.methods)) context[name] = method.bind(context);
    return context;
}
it('opens the overlay from the startup notification without keyboard input, even with separate-window mode selected', () => {
    vi.stubGlobal('window', {});
    const alerts = vi.spyOn(Alert, 'alertInternal').mockImplementation(() => {});
    const context = main();
    context.notifyCheatInitialized();
    const [level, message] = alerts.mock.calls[0];
    expect(level).toBe('info');
    expect(message.text).toContain('F11');
    expect(message.action.label).toBe('or click here');
    expect(context.show).toBe(false);
    message.action.run();
    expect(context.show).toBe(true);
    context.notifyCheatInitialized();
    expect(alerts).toHaveBeenCalledOnce();
});
it('offers a persistent save warning with an explicit fix action and skips fixed/external sessions', () => {
    vi.stubGlobal('window', {});
    hacks.path = 'C:/save/';
    const alerts = vi.spyOn(Alert, 'alertInternal').mockImplementation(() => {});
    main().notifyCheatInitialized();
    const [level, message, , timeout] = alerts.mock.calls[1];
    expect(level).toBe('warn');
    expect(timeout).toBe(-1);
    expect(message.text).toContain('C:/save/');
    expect(hacks.enable).not.toHaveBeenCalled();
    message.action.run();
    expect(hacks.enable).toHaveBeenCalledWith(true);
    alerts.mockClear();
    main().notifyCheatInitialized();
    expect(alerts).toHaveBeenCalledOnce();
    alerts.mockClear();
    window.__CHEAT_EXTERNAL_WINDOW__ = true;
    main().notifyCheatInitialized();
    expect(alerts).not.toHaveBeenCalled();
});
it('keeps each notification callback with its own queued message and executes it once', async () => {
    const context = {
        ...Snackbar.data(),
        $nextTick: (callback) => Promise.resolve().then(callback),
    };
    for (const [name, method] of Object.entries(Snackbar.methods))
        context[name] = method.bind(context);
    Snackbar.mounted.call(context);
    const open = vi.fn();
    const fix = vi.fn();
    try {
        Alert.action('info', 'Open menu', 'or click here', open, -1);
        Alert.action('warn', 'Wrong save path', 'Enable fix', fix, -1);
        context.runAction();
        expect(open).toHaveBeenCalledOnce();
        expect(fix).not.toHaveBeenCalled();
        await Promise.resolve();
        expect(context.color).toBe('amber');
        context.runAction();
        expect(fix).toHaveBeenCalledOnce();
        context.runAction();
        expect(fix).toHaveBeenCalledOnce();
    } finally {
        Snackbar.beforeUnmount.call(context);
    }
});
