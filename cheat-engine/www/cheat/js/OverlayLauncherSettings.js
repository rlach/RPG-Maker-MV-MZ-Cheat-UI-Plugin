import { ensureRootWindowStateValue, notifyRootWindowEvent } from './RootWindowState.js';
import { getUnifiedSetting, setUnifiedSetting } from './UnifiedSettings.js';

export const OVERLAY_LAUNCHER_EVENT = 'cheat:overlay-launcher-settings';
export const OVERLAY_LAUNCHER_CORNERS = [
    { title: 'Top left', value: 'top-left' },
    { title: 'Top right', value: 'top-right' },
    { title: 'Bottom left', value: 'bottom-left' },
    { title: 'Bottom right', value: 'bottom-right' },
];

export function normalizeOverlayLauncherSettings(value = {}) {
    return {
        enabled: value?.enabled === true,
        corner: OVERLAY_LAUNCHER_CORNERS.some(({ value: corner }) => corner === value?.corner)
            ? value.corner
            : 'top-left',
    };
}

export function getOverlayLauncherSettings() {
    return ensureRootWindowStateValue('__CHEAT_OVERLAY_LAUNCHER_SETTINGS__', () =>
        normalizeOverlayLauncherSettings(getUnifiedSetting('overlayLauncher', {}))
    );
}

export function setOverlayLauncherSettings(changes) {
    const state = getOverlayLauncherSettings();
    Object.assign(state, normalizeOverlayLauncherSettings({ ...state, ...changes }));
    setUnifiedSetting('overlayLauncher', { ...state });
    notifyRootWindowEvent(OVERLAY_LAUNCHER_EVENT, { ...state });
}

export function getOverlayLauncherStyle(corner) {
    const normalized = normalizeOverlayLauncherSettings({ corner }).corner;
    const [vertical, horizontal] = normalized.split('-');
    return {
        position: 'fixed',
        [vertical]: '8px',
        [horizontal]: '8px',
        zIndex: 1001,
        background: 'rgba(24,24,24,0.48)',
        color: 'white',
        border: '1px solid rgba(255,255,255,0.3)',
    };
}
