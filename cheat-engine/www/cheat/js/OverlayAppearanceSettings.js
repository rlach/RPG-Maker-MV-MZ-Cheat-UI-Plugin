import {
    ensureRootWindowStateValue,
    setRootWindowStateValue,
    notifyRootWindowEvent,
} from './RootWindowState.js';
import { getUnifiedSetting, setUnifiedSetting } from './UnifiedSettings.js';

export const OVERLAY_APPEARANCE_EVENT = 'cheat:overlay-appearance-settings';
const STATE_KEY = '__CHEAT_OVERLAY_DIM_WHEN_NOT_HOVERED__';
const SETTING_KEY = 'overlayDimWhenNotHovered';

export function getOverlayDimWhenNotHovered() {
    return ensureRootWindowStateValue(
        STATE_KEY,
        () => getUnifiedSetting(SETTING_KEY, false) === true
    );
}

export function setOverlayDimWhenNotHovered(enabled) {
    const value = enabled === true;
    setRootWindowStateValue(STATE_KEY, value);
    setUnifiedSetting(SETTING_KEY, value);
    notifyRootWindowEvent(OVERLAY_APPEARANCE_EVENT, { enabled: value });
}
