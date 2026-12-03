import { afterEach, expect, it, vi } from 'vitest';
const settings = vi.hoisted(() => new Map());
vi.mock('../cheat-engine/www/cheat/js/UnifiedSettings.js', () => ({
    getUnifiedSetting: (key, fallback) => settings.get(key) || fallback,
    setUnifiedSetting: (key, value) => settings.set(key, value),
}));
import {
    getOverlayLauncherSettings,
    setOverlayLauncherSettings,
    getOverlayLauncherStyle,
    OVERLAY_LAUNCHER_EVENT,
} from '../cheat-engine/www/cheat/js/OverlayLauncherSettings.js';
import { subscribeRootWindowEvent } from '../cheat-engine/www/cheat/js/RootWindowState.js';
import {
    getUnsafeMvSavePath,
    isDriveRootSaveDirectory,
} from '../cheat-engine/www/cheat/js/SavePathWarning.js';
afterEach(() => {
    vi.unstubAllGlobals();
    settings.clear();
});

it('persists opt-in launcher settings across windows and preserves unrelated settings', () => {
    const root = {};
    vi.stubGlobal('window', root);
    settings.set('ui', { openInSeparateWindow: true });
    settings.set('hacks', { mvLocalSavePathFix: true });
    expect(getOverlayLauncherSettings()).toEqual({ enabled: false, corner: 'top-left' });
    const rootChanged = vi.fn();
    const stop = subscribeRootWindowEvent(OVERLAY_LAUNCHER_EVENT, rootChanged);
    vi.stubGlobal('window', { __CHEAT_EXTERNAL_WINDOW__: true, opener: root });
    const childChanged = vi.fn();
    const stopChild = subscribeRootWindowEvent(OVERLAY_LAUNCHER_EVENT, childChanged);
    setOverlayLauncherSettings({ enabled: true, corner: 'bottom-right' });
    expect(getOverlayLauncherSettings()).toBe(root.__CHEAT_OVERLAY_LAUNCHER_SETTINGS__);
    expect(rootChanged).toHaveBeenCalledOnce();
    expect(childChanged).toHaveBeenCalledOnce();
    expect(settings.get('overlayLauncher')).toEqual({ enabled: true, corner: 'bottom-right' });
    expect(settings.get('ui')).toEqual({ openInSeparateWindow: true });
    expect(settings.get('hacks')).toEqual({ mvLocalSavePathFix: true });
    stop();
    stopChild();
    setOverlayLauncherSettings({ corner: 'invalid' });
    expect(getOverlayLauncherSettings().corner).toBe('top-left');
    expect(rootChanged).toHaveBeenCalledOnce();
});

it.each(['top-left', 'top-right', 'bottom-left', 'bottom-right'])(
    'anchors the small launcher in %s',
    (corner) => {
        const [vertical, horizontal] = corner.split('-');
        const style = getOverlayLauncherStyle(corner);
        expect(style[vertical]).toBe('8px');
        expect(style[horizontal]).toBe('8px');
        expect(
            Object.keys(style).filter((key) => ['top', 'bottom', 'left', 'right'].includes(key))
        ).toHaveLength(2);
        expect(style.background).toContain('0.48');
    }
);

it.each(['C:/save/', 'D:\\save\\', '/save/', 'c:/SAVE'])(
    'detects the MV drive-root save bug: %s',
    (directory) => {
        const original = vi.fn(() => directory);
        const root = {
            Utils: { RPGMAKER_NAME: 'MV' },
            StorageManager: { localFileDirectoryPath: original, isLocalMode: () => true },
        };
        expect(isDriveRootSaveDirectory(directory)).toBe(true);
        expect(getUnsafeMvSavePath(root)).toBe(directory);
        expect(root.StorageManager.localFileDirectoryPath).toBe(original);
    }
);
it.each([
    'D:/Games/Game/save/',
    '//server/share/save/',
    'save/',
    '/home/game/save/',
    'C:/save/other/',
])('leaves a normal/custom save directory alone: %s', (directory) => {
    expect(isDriveRootSaveDirectory(directory)).toBe(false);
});
it('does not warn for MZ, web storage or an unavailable save backend', () => {
    expect(
        getUnsafeMvSavePath({
            Utils: { RPGMAKER_NAME: 'MZ' },
            StorageManager: { localFileDirectoryPath: () => 'C:/save' },
        })
    ).toBeNull();
    expect(
        getUnsafeMvSavePath({
            Utils: { RPGMAKER_NAME: 'MV' },
            StorageManager: { isLocalMode: () => false, localFileDirectoryPath: () => 'C:/save' },
        })
    ).toBeNull();
    expect(getUnsafeMvSavePath({ Utils: { RPGMAKER_NAME: 'MV' } })).toBeNull();
});
