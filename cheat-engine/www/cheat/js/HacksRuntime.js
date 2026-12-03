import { installResourceUnicodeNormalization } from './ResourceUnicodeNormalization.js';
import { getUnsafeMvSavePath } from './SavePathWarning.js';
import { KeyValueStorage } from './KeyValueStorage.js';
import { GameTranslationSettings } from './GameTranslationSettings.js';
import { FailedResourcesModal } from './FailedResourcesModal.js';
import {
    ensureRootWindowStateValue,
    getRootWindow,
    setRootWindowStateValue,
    notifyRootWindowEvent,
} from './RootWindowState.js';

const HACKS_STORAGE = new KeyValueStorage('./www/cheat-settings/hacks.json');
const STORAGE_KEY = 'data';
export const HACKS_SETTINGS_EVENT = 'cheat:hacks-settings';
const BITMAP_GET_PIXEL_LONG_FIX_KEY = 'bitmapGetPixelLongFix';
const PATCH_GUARD_KEY = '__CHEAT_BITMAP_GET_PIXEL_LONG_FIX_PATCHED__';
const PATCH_ORIGINAL_KEY = '__CHEAT_BITMAP_GET_PIXEL_LONG_FIX_ORIGINAL__';
const MV_LOCAL_SAVE_PATH_FIX_KEY = 'mvLocalSavePathFix';
const MV_SAVE_PATH_PATCH_GUARD_KEY = '__CHEAT_MV_LOCAL_SAVE_PATH_FIX_PATCHED__';
const MV_SAVE_PATH_PATCH_ORIGINAL_KEY = '__CHEAT_MV_LOCAL_SAVE_PATH_FIX_ORIGINAL__';
const MESSAGE_SKIP_PLUGIN_NAME = 'MessageSkip';
const MESSAGE_SKIP_SWITCH_KEYS = ['SkipSwitchId', 'スキップスイッチ'];

function hasOwn(source, key) {
    return Object.prototype.hasOwnProperty.call(source, key);
}

function toLongSafe(value) {
    const num = Number(value);
    return Number.isFinite(num) ? Math.trunc(num) : 0;
}

function getPluginEntry(root, pluginName) {
    if (!root || !Array.isArray(root.$plugins) || !pluginName) {
        return null;
    }

    const normalizedPluginName = String(pluginName).trim().toLowerCase();
    if (!normalizedPluginName) {
        return null;
    }

    return (
        root.$plugins.find((plugin) => {
            if (!plugin || typeof plugin.name !== 'string' || plugin.status === false) {
                return false;
            }

            return plugin.name.trim().toLowerCase() === normalizedPluginName;
        }) || null
    );
}

function getPluginParameters(root, pluginName) {
    if (!root || !pluginName) {
        return {};
    }

    const pluginManager = root.PluginManager;
    if (pluginManager && typeof pluginManager.parameters === 'function') {
        const parameters = pluginManager.parameters(pluginName);
        if (parameters && typeof parameters === 'object') {
            return parameters;
        }
    }

    const pluginEntry = getPluginEntry(root, pluginName);
    if (typeof pluginEntry?.parameters === 'object') {
        return pluginEntry.parameters;
    }

    return {};
}

function getFirstDefinedProperty(source, keys) {
    if (!source || typeof source !== 'object' || !Array.isArray(keys)) {
        return undefined;
    }

    for (const key of keys) {
        if (hasOwn(source, key)) {
            return source[key];
        }
    }

    return undefined;
}

function toSwitchId(value) {
    const num = Number(value);
    if (!Number.isFinite(num)) {
        return 0;
    }

    return Math.max(0, Math.trunc(num));
}

class HacksRuntime {
    constructor() {
        this.state = {
            normalizeResourceUnicode: false,
            improveFailedResourcesModal: false,
            [BITMAP_GET_PIXEL_LONG_FIX_KEY]: false,
            [MV_LOCAL_SAVE_PATH_FIX_KEY]: false,
        };
        this._load();
    }

    _load() {
        try {
            const json = HACKS_STORAGE.getItem(STORAGE_KEY);
            const legacy = json ? JSON.parse(json) : {};
            const data = new GameTranslationSettings().updateSection(
                'hacks',
                {
                    ...this.state,
                    ...legacy,
                },
                { missingOnly: true }
            );
            if (data && typeof data === 'object') {
                this.state.normalizeResourceUnicode = !!data.normalizeResourceUnicode;
                this.state.improveFailedResourcesModal = !!data.improveFailedResourcesModal;
                if (hasOwn(data, BITMAP_GET_PIXEL_LONG_FIX_KEY)) {
                    this.state[BITMAP_GET_PIXEL_LONG_FIX_KEY] =
                        !!data[BITMAP_GET_PIXEL_LONG_FIX_KEY];
                }
                if (hasOwn(data, MV_LOCAL_SAVE_PATH_FIX_KEY)) {
                    this.state[MV_LOCAL_SAVE_PATH_FIX_KEY] = !!data[MV_LOCAL_SAVE_PATH_FIX_KEY];
                }
            }
        } catch (err) {
            console.warn('[HacksRuntime] Failed to load settings', err);
        }
    }

    _save() {
        try {
            new GameTranslationSettings().updateSection('hacks', this.state);
        } catch (err) {
            console.warn('[HacksRuntime] Failed to save settings', err);
        }
        notifyRootWindowEvent(HACKS_SETTINGS_EVENT);
    }

    getState() {
        return { ...this.state };
    }

    isBitmapGetPixelLongFixEnabled() {
        return !!this.state[BITMAP_GET_PIXEL_LONG_FIX_KEY];
    }

    setBitmapGetPixelLongFixEnabled(enabled) {
        this.state[BITMAP_GET_PIXEL_LONG_FIX_KEY] = !!enabled;
        this._save();

        if (this.state[BITMAP_GET_PIXEL_LONG_FIX_KEY]) {
            return this.applyBitmapGetPixelLongFix();
        }

        return this.removeBitmapGetPixelLongFix();
    }

    isNormalizeResourceUnicodeEnabled() {
        return !!this.state.normalizeResourceUnicode;
    }

    setNormalizeResourceUnicodeEnabled(enabled) {
        this.state.normalizeResourceUnicode = !!enabled;
        this._save();
        this.applyResourceUnicodeNormalization();
    }

    applyResourceUnicodeNormalization() {
        installResourceUnicodeNormalization(getRootWindow(), () =>
            this.isNormalizeResourceUnicodeEnabled()
        );
    }

    applyEnabledHacks() {
        if (this.isNormalizeResourceUnicodeEnabled()) this.applyResourceUnicodeNormalization();
        if (this.state.improveFailedResourcesModal) this.applyFailedResourcesModal();
        if (this.isBitmapGetPixelLongFixEnabled()) {
            this.applyBitmapGetPixelLongFix();
        }
        if (this.isMvLocalSavePathFixEnabled()) {
            this.applyMvLocalSavePathFix();
        }
    }

    isImproveFailedResourcesModalEnabled() {
        return !!this.state.improveFailedResourcesModal;
    }

    setImproveFailedResourcesModalEnabled(enabled) {
        this.state.improveFailedResourcesModal = !!enabled;
        this._save();
        return this.applyFailedResourcesModal();
    }

    applyFailedResourcesModal() {
        const root = getRootWindow();
        this._failedResourcesModal ??= new FailedResourcesModal(root);
        this._failedResourcesModal.setEnabled(this.state.improveFailedResourcesModal);
        return this._failedResourcesModal.install();
    }

    getMessageSkipForcedSkipSwitchId() {
        const root = getRootWindow();
        const parameters = getPluginParameters(root, MESSAGE_SKIP_PLUGIN_NAME);
        const rawSwitchId = getFirstDefinedProperty(parameters, MESSAGE_SKIP_SWITCH_KEYS);
        const switchId = toSwitchId(rawSwitchId);

        if (switchId > 0) {
            return switchId;
        }

        const pluginEntry = getPluginEntry(root, MESSAGE_SKIP_PLUGIN_NAME);
        if (!pluginEntry) {
            return switchId;
        }

        return toSwitchId(
            getFirstDefinedProperty(pluginEntry?.parameters, MESSAGE_SKIP_SWITCH_KEYS)
        );
    }

    hasMessageSkipConfiguredSkipSwitch() {
        const root = getRootWindow();
        const parameters = getPluginParameters(root, MESSAGE_SKIP_PLUGIN_NAME);
        if (getFirstDefinedProperty(parameters, MESSAGE_SKIP_SWITCH_KEYS) !== undefined) {
            return true;
        }

        const pluginEntry = getPluginEntry(root, MESSAGE_SKIP_PLUGIN_NAME);
        return (
            getFirstDefinedProperty(pluginEntry?.parameters, MESSAGE_SKIP_SWITCH_KEYS) !== undefined
        );
    }

    hasMessageSkipForcedSkipSwitch() {
        return this.getMessageSkipForcedSkipSwitchId() > 0;
    }

    isMessageSkipForcedSkipEnabled() {
        const root = getRootWindow();
        const switchId = this.getMessageSkipForcedSkipSwitchId();
        const gameSwitches = root?.$gameSwitches;

        if (!switchId || !gameSwitches || typeof gameSwitches.value !== 'function') {
            return false;
        }

        return !!gameSwitches.value(switchId);
    }

    setMessageSkipForcedSkipEnabled(enabled) {
        const root = getRootWindow();
        const switchId = this.getMessageSkipForcedSkipSwitchId();
        const gameSwitches = root?.$gameSwitches;

        if (!switchId || !gameSwitches || typeof gameSwitches.setValue !== 'function') {
            return false;
        }

        gameSwitches.setValue(switchId, !!enabled);
        return !!gameSwitches.value(switchId);
    }

    applyBitmapGetPixelLongFix() {
        const root = getRootWindow();
        const bitmapProto = root?.Bitmap?.prototype;

        if (!bitmapProto || typeof bitmapProto.getPixel !== 'function') {
            return false;
        }

        if (bitmapProto[PATCH_GUARD_KEY]) {
            return true;
        }

        const original = bitmapProto.getPixel;

        Object.defineProperty(bitmapProto, PATCH_ORIGINAL_KEY, {
            value: original,
            configurable: true,
            writable: true,
            enumerable: false,
        });

        bitmapProto.getPixel = function (x, y) {
            return original.call(this, toLongSafe(x), toLongSafe(y));
        };

        Object.defineProperty(bitmapProto, PATCH_GUARD_KEY, {
            value: true,
            configurable: true,
            writable: true,
            enumerable: false,
        });

        console.log('[HacksRuntime] Installed Bitmap.getPixel long-type fix');
        return true;
    }

    isMvLocalSavePathFixEnabled() {
        return !!this.state[MV_LOCAL_SAVE_PATH_FIX_KEY];
    }

    getUnsafeMvSavePath() {
        return this.isMvLocalSavePathFixEnabled() ? null : getUnsafeMvSavePath(getRootWindow());
    }

    setMvLocalSavePathFixEnabled(enabled) {
        this.state[MV_LOCAL_SAVE_PATH_FIX_KEY] = !!enabled;
        this._save();

        if (this.state[MV_LOCAL_SAVE_PATH_FIX_KEY]) {
            return this.applyMvLocalSavePathFix();
        }

        return this.removeMvLocalSavePathFix();
    }

    applyMvLocalSavePathFix() {
        const root = getRootWindow();
        const storageManager = root?.StorageManager;

        if (!storageManager || typeof storageManager.localFileDirectoryPath !== 'function') {
            return false;
        }

        if (storageManager[MV_SAVE_PATH_PATCH_GUARD_KEY]) {
            return true;
        }

        const original = storageManager.localFileDirectoryPath;

        Object.defineProperty(storageManager, MV_SAVE_PATH_PATCH_ORIGINAL_KEY, {
            value: original,
            configurable: true,
            writable: true,
            enumerable: false,
        });

        storageManager.localFileDirectoryPath = function () {
            const path = require('path');
            const base = path.dirname(process.mainModule.filename);
            return path.join(base, 'save/');
        };

        Object.defineProperty(storageManager, MV_SAVE_PATH_PATCH_GUARD_KEY, {
            value: true,
            configurable: true,
            writable: true,
            enumerable: false,
        });

        console.log('[HacksRuntime] Installed MV StorageManager.localFileDirectoryPath fix');
        return true;
    }

    removeMvLocalSavePathFix() {
        const root = getRootWindow();
        const storageManager = root?.StorageManager;

        if (!storageManager) {
            return false;
        }

        if (!storageManager[MV_SAVE_PATH_PATCH_GUARD_KEY]) {
            return true;
        }

        const original = storageManager[MV_SAVE_PATH_PATCH_ORIGINAL_KEY];
        if (typeof original === 'function') {
            storageManager.localFileDirectoryPath = original;
        }

        try {
            delete storageManager[MV_SAVE_PATH_PATCH_GUARD_KEY];
        } catch (err) {
            console.warn('[HacksRuntime] Failed to delete MV save path patch guard', err);
            storageManager[MV_SAVE_PATH_PATCH_GUARD_KEY] = false;
        }

        try {
            delete storageManager[MV_SAVE_PATH_PATCH_ORIGINAL_KEY];
        } catch (err) {
            console.warn('[HacksRuntime] Failed to delete MV save path original reference', err);
            storageManager[MV_SAVE_PATH_PATCH_ORIGINAL_KEY] = undefined;
        }

        console.log('[HacksRuntime] Removed MV StorageManager.localFileDirectoryPath fix');
        return true;
    }

    removeBitmapGetPixelLongFix() {
        const root = getRootWindow();
        const bitmapProto = root?.Bitmap?.prototype;

        if (!bitmapProto) {
            return false;
        }

        if (!bitmapProto[PATCH_GUARD_KEY]) {
            return true;
        }

        const original = bitmapProto[PATCH_ORIGINAL_KEY];
        if (typeof original === 'function') {
            bitmapProto.getPixel = original;
        }

        try {
            delete bitmapProto[PATCH_GUARD_KEY];
        } catch (err) {
            console.warn('[HacksRuntime] Failed to delete patch guard flag', err);
            bitmapProto[PATCH_GUARD_KEY] = false;
        }

        try {
            delete bitmapProto[PATCH_ORIGINAL_KEY];
        } catch (err) {
            console.warn('[HacksRuntime] Failed to delete original method reference', err);
            bitmapProto[PATCH_ORIGINAL_KEY] = undefined;
        }

        console.log('[HacksRuntime] Removed Bitmap.getPixel long-type fix');
        return true;
    }
}

export const HACKS_RUNTIME = ensureRootWindowStateValue(
    '__HACKS_RUNTIME',
    () => new HacksRuntime()
);
setRootWindowStateValue('__HACKS_RUNTIME', HACKS_RUNTIME);

export function ensureHacksRuntime() {
    HACKS_RUNTIME.applyEnabledHacks();
    setRootWindowStateValue('__HACKS_RUNTIME', HACKS_RUNTIME);
    return HACKS_RUNTIME;
}
