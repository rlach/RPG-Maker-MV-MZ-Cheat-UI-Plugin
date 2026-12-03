import {
    getOverlayDimWhenNotHovered,
    OVERLAY_APPEARANCE_EVENT,
} from './js/OverlayAppearanceSettings.js';
import CheatModal from './CheatModal.js';
import { GLOBAL_SHORTCUT } from './js/GlobalShortcut.js';
import { GeneralCheat, MessageCheat } from './js/CheatHelper.js';
import AlertSnackbar from './components/AlertSnackbar.js';
import ConfirmDialog from './components/ConfirmDialog.js';
import ObjectTranslationModalHost from './components/ObjectTranslationModalHost.js';
import BoxingModal from './components/BoxingModal.js';
import { customizeRPGMakerFunctions } from './init/customize_functions.js';
import { Key, UNASSIGNED_KEY_CODE } from './js/KeyCodes.js';
import { Alert } from './js/AlertHelper.js';
import { CHEAT_WINDOW_MANAGER } from './js/CheatWindowManager.js';
import { isUtilsReady } from './js/Tools.js';
import {
    getOverlayLauncherSettings,
    getOverlayLauncherStyle,
    OVERLAY_LAUNCHER_EVENT,
} from './js/OverlayLauncherSettings.js';
import { subscribeRootWindowEvent } from './js/RootWindowState.js';
import { HACKS_RUNTIME } from './js/HacksRuntime.js';

export default {
    name: 'MainComponent',
    components: {
        CheatModal,
        AlertSnackbar,
        ConfirmDialog,
        ObjectTranslationModalHost,
        BoxingModal,
    },
    template: `
<div
    class="pa-2"
    ref="rootDiv">
    <v-btn v-if="launcher.enabled && !isExternalWindow && !show" icon size="36"
        :style="launcherStyle" aria-label="Open cheat overlay" title="Open cheat overlay"
        @pointerdown.stop @mousedown.stop @touchstart.stop @click.stop.prevent="openOverlay">
        <v-icon size="20">mdi-tune</v-icon>
    </v-btn>
    <v-fade-transition leave-absolute>
        <cheat-modal
            id="cheat-modal"
            :class="{ 'opaque-on-mouseover': dimOverlayWhenNotHovered && !isExternalWindow }"
            v-model:current-component-name="currentComponentName"
            v-if="show"
            :show-close-button="launcher.enabled && !isExternalWindow"
            @close="closeOverlay"
            >
        </cheat-modal>
    </v-fade-transition>
    <alert-snackbar></alert-snackbar>
    <confirm-dialog></confirm-dialog>
    <object-translation-modal-host></object-translation-modal-host>
    <boxing-modal></boxing-modal>
</div>`,

    data() {
        const defaultComponent = window.__CHEAT_DEFAULT_COMPONENT__ || null;
        return {
            currentKey: Key.createEmpty(),
            show: false,
            currentComponentName: defaultComponent,
            cheatInitializedNotificationShown: false,
            launcher: { ...getOverlayLauncherSettings() },
            dimOverlayWhenNotHovered: getOverlayDimWhenNotHovered(),
            isExternalWindow: !!window.__CHEAT_EXTERNAL_WINDOW__,
        };
    },

    created() {
        const self = this;

        customizeRPGMakerFunctions(self);

        CHEAT_WINDOW_MANAGER.setMainComponent(this);
        try {
            window.__CHEAT_MAIN_COMPONENT__ = this;
        } catch (err) {
            // best-effort exposure for external window coordination
        }

        GeneralCheat.toggleCheatModal = (componentName = null) => {
            this.toggleCheatModal(componentName);
        };

        GeneralCheat.openCheatModal = (componentName = null) => {
            this.openCheatModal(componentName);
        };

        window.addEventListener('keydown', this.onGlobalKeyDown);
        window.addEventListener('keyup', this.onGlobalKeyUp);

        this.checkVersion();
    },

    mounted() {
        this.unsubscribeAppearance = subscribeRootWindowEvent(OVERLAY_APPEARANCE_EVENT, () => {
            this.dimOverlayWhenNotHovered = getOverlayDimWhenNotHovered();
        });
        this.unsubscribeLauncher = subscribeRootWindowEvent(OVERLAY_LAUNCHER_EVENT, () => {
            this.launcher = { ...getOverlayLauncherSettings() };
        });
        this.notifyCheatInitialized();
    },

    beforeUnmount() {
        this.unsubscribeAppearance?.();
        this.unsubscribeLauncher?.();
        window.removeEventListener('keydown', this.onGlobalKeyDown);
        window.removeEventListener('keyup', this.onGlobalKeyUp);
    },

    computed: {
        launcherStyle() {
            return getOverlayLauncherStyle(this.launcher.corner);
        },
    },
    watch: {
        show: {
            immediate: true,
            handler(value) {},
        },
    },

    methods: {
        openOverlay() {
            this.show = true;
        },
        closeOverlay() {
            this.show = false;
        },
        isCombiningKeyCode(keyCode) {
            return (
                keyCode === 16 ||
                keyCode === 17 ||
                keyCode === 18 ||
                keyCode === 91 ||
                keyCode === 93
            );
        },

        resetStuckPrimaryWhenModifierPressed(keyCode) {
            if (!this.isCombiningKeyCode(keyCode)) {
                return;
            }

            // If a non-modifier was left pressed when focus left, clear it before processing
            if (
                this.currentKey.code !== UNASSIGNED_KEY_CODE &&
                !this.isCombiningKeyCode(this.currentKey.code)
            ) {
                this.currentKey = Key.createEmpty();
            }
        },

        shouldIgnoreGlobalShortcut(e) {
            const target = e && e.target;
            if (!target) {
                return false;
            }

            const tag = target.tagName ? target.tagName.toLowerCase() : '';
            if (tag === 'input' || tag === 'textarea' || tag === 'select' || tag === 'option') {
                return true;
            }

            if (target.isContentEditable) {
                return true;
            }

            const role = target.getAttribute && target.getAttribute('role');
            if (role === 'textbox') {
                return true;
            }

            return false;
        },

        onGlobalKeyDown(e) {
            this.resetStuckPrimaryWhenModifierPressed(e.keyCode);

            if (this.shouldIgnoreGlobalShortcut(e)) {
                return;
            }

            if (e.repeat) {
                GLOBAL_SHORTCUT.runKeyRepeatEvent(e, Key.fromKey(this.currentKey));
            } else {
                GLOBAL_SHORTCUT.runKeyLeaveEvent(e, Key.fromKey(this.currentKey));
                this.currentKey.add(e.keyCode);
                this.currentKey.adjustCombiningKey(e);

                // Fallback path for object-translation modal shortcut if shortcut map is stale
                const currentKey = Key.fromKey(this.currentKey);
                const modalShortcut =
                    GLOBAL_SHORTCUT && typeof GLOBAL_SHORTCUT.getShortcut === 'function'
                        ? GLOBAL_SHORTCUT.getShortcut('openObjectTranslationModal')
                        : null;
                if (
                    modalShortcut &&
                    typeof modalShortcut.equals === 'function' &&
                    currentKey.equals(modalShortcut)
                ) {
                    MessageCheat.openObjectTranslationModal();
                    e.preventDefault();
                    e.stopImmediatePropagation();
                    e.stopPropagation();
                    return;
                }

                GLOBAL_SHORTCUT.runKeyEnterEvent(e, currentKey);
            }
        },

        onGlobalKeyUp(e) {
            if (this.shouldIgnoreGlobalShortcut(e)) {
                return;
            }

            GLOBAL_SHORTCUT.runKeyLeaveEvent(e, Key.fromKey(this.currentKey));
            this.currentKey.remove(e.keyCode);
            // Don't run enter action if only modifier keys remain
            // Modifier key codes: Ctrl=17, Alt=18, Shift=16, Meta=91/93
            const remainingKey = Key.fromKey(this.currentKey);
            const isOnlyModifiers =
                remainingKey.code === 0 ||
                remainingKey.code === 16 ||
                remainingKey.code === 17 ||
                remainingKey.code === 18 ||
                remainingKey.code === 91 ||
                remainingKey.code === 93;
            if (!isOnlyModifiers && !remainingKey.isEmpty()) {
                GLOBAL_SHORTCUT.runKeyEnterEvent(e, remainingKey);
            }
        },

        openCheatModal(componentName) {
            console.log(
                '[MainComponent] openCheatModal called, separateWindow?',
                CHEAT_WINDOW_MANAGER.isSeparateWindowEnabled()
            );
            if (CHEAT_WINDOW_MANAGER.isSeparateWindowEnabled()) {
                // Do NOT show overlay - use external window instead
                console.log('[MainComponent] Using external window');
                this.show = false;
                CHEAT_WINDOW_MANAGER.openCheatUi(componentName || this.currentComponentName);
                return;
            }

            // Overlay mode
            console.log('[MainComponent] Using overlay mode');
            if (componentName) {
                this.currentComponentName = componentName;
            }
            this.show = true;
        },

        toggleCheatModal(componentName) {
            console.log(
                '[MainComponent] toggleCheatModal called, separateWindow?',
                CHEAT_WINDOW_MANAGER.isSeparateWindowEnabled()
            );
            if (CHEAT_WINDOW_MANAGER.isSeparateWindowEnabled()) {
                // Use external window - ensure overlay is closed
                console.log('[MainComponent] Toggling external window');
                this.show = false;
                CHEAT_WINDOW_MANAGER.toggleCheatUi(componentName || this.currentComponentName);
                return;
            }

            // Overlay mode
            const prevComponentName = this.currentComponentName;

            if (componentName) {
                this.currentComponentName = componentName;
            }

            if (this.show) {
                if (!componentName || componentName === prevComponentName) {
                    this.show = false;
                }
                return;
            }

            this.show = true;
        },

        async checkVersion() {
            if (!isUtilsReady()) {
                return;
            }

            try {
                const releaseInfo = (
                    await axios.get(
                        'https://api.github.com/repos/rlach/RPG-Maker-MV-MZ-Cheat-UI-Plugin/releases/latest'
                    )
                ).data;

                const currentCheatVersion = this.getCurrentCheatVersion();

                if (!currentCheatVersion) {
                    return;
                }

                if (currentCheatVersion < releaseInfo.tag_name) {
                    Alert.warn(
                        `New cheat version has been released : ${currentCheatVersion} → ${releaseInfo.tag_name}`,
                        null,
                        3000
                    );
                }
            } catch (err) {
                /* empty */
            }
        },

        escapeHtml(text) {
            if (typeof text !== 'string') {
                return String(text);
            }

            return text
                .replace(/&/g, '&amp;')
                .replace(/</g, '&lt;')
                .replace(/>/g, '&gt;')
                .replace(/"/g, '&quot;')
                .replace(/'/g, '&#39;');
        },

        notifyCheatInitialized(retryCount = 0) {
            if (this.cheatInitializedNotificationShown) {
                return;
            }

            if (window.__CHEAT_EXTERNAL_WINDOW__) {
                return;
            }

            if (
                !GLOBAL_SHORTCUT ||
                typeof GLOBAL_SHORTCUT.isInitialized !== 'function' ||
                !GLOBAL_SHORTCUT.isInitialized()
            ) {
                setTimeout(() => this.notifyCheatInitialized(retryCount + 1), 100);
                return;
            }

            const toggleShortcut =
                GLOBAL_SHORTCUT && typeof GLOBAL_SHORTCUT.getShortcut === 'function'
                    ? GLOBAL_SHORTCUT.getShortcut('toggleCheatModal')
                    : null;

            if (!toggleShortcut || typeof toggleShortcut.asDisplayString !== 'function') {
                setTimeout(() => this.notifyCheatInitialized(retryCount + 1), 100);
                return;
            }

            const shortcutLabel = toggleShortcut.asDisplayString();

            const highlightedShortcut = `<span style="color:#ffd54f">${this.escapeHtml(shortcutLabel)}</span>`;
            Alert.action(
                'info',
                `Cheat engine initialized, press ${highlightedShortcut} to open menu`,
                'or click here',
                () => this.openOverlay(),
                5000,
                true
            );
            this.cheatInitializedNotificationShown = true;
            const unsafeSavePath = HACKS_RUNTIME.getUnsafeMvSavePath();
            if (unsafeSavePath)
                Alert.action(
                    'warn',
                    `This game saves at the drive root (${unsafeSavePath}). Enable the save path fix to save inside the game folder. Existing saves are not moved.`,
                    'Enable save path fix',
                    () => {
                        if (HACKS_RUNTIME.setMvLocalSavePathFixEnabled(true))
                            Alert.success(
                                'Save path fix enabled. New saves will use the game folder.',
                                null,
                                5000
                            );
                        else Alert.error('The save path fix could not be enabled.');
                    },
                    -1
                );
        },

        getCurrentCheatVersion() {
            try {
                const targetDir = Utils.RPGMAKER_NAME === 'MV' ? 'www' : '.';

                const description = JSON.parse(
                    require('fs').readFileSync(
                        targetDir + '/cheat-version-description.json',
                        'utf-8'
                    )
                );

                return description.version;
            } catch (err) {
                return null;
            }
        },
    },
};
