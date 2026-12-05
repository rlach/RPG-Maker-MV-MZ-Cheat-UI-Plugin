import {
    getOverlayDimWhenNotHovered,
    setOverlayDimWhenNotHovered,
    OVERLAY_APPEARANCE_EVENT,
} from '../js/OverlayAppearanceSettings.js';
import {
    GeneralCheat,
    GameSpeedCheat,
    SpeedCheat,
    SceneCheat,
    AlwaysDashCheat,
    TextSpeedCheat,
} from '../js/CheatHelper.js';
import { CHEAT_WINDOW_MANAGER } from '../js/CheatWindowManager.js';
import { getRpgMakerName } from '../js/RpgMakerRuntime.js';
import {
    getOverlayLauncherSettings,
    setOverlayLauncherSettings,
    OVERLAY_LAUNCHER_EVENT,
    OVERLAY_LAUNCHER_CORNERS,
} from '../js/OverlayLauncherSettings.js';
import { subscribeRootWindowEvent } from '../js/RootWindowState.js';
import {
    getShowTextQuestionAnswers,
    setShowTextQuestionAnswers,
    TEXT_QUESTION_SETTINGS_EVENT,
} from '../js/TextQuestionSettings.js';

export default {
    name: 'GeneralPanel',

    template: `
<v-card
    class="cheat-refresh-panel ma-0 pa-0"
    flat>
    <v-card-subtitle class="pb-0 font-weight-bold">Edit</v-card-subtitle>

    <v-card-text  class="cheat-panel-header py-0 caption text-grey-lighten-1">
        Cheat version: {{cheatVersion}}, RPG maker: {{rpgMakerName}}, nwjs: {{nwjsNodeWebkitVersion}} {{nwjsFlavor}}
    </v-card-text>

    <v-card-text class="py-0">
        <v-checkbox v-model="dimOverlayWhenNotHovered" label="Make overlay translucent when not hovered"
            hide-details density="compact" @update:model-value="onOverlayAppearanceChange" />
        <v-checkbox v-model="launcher.enabled" label="Show on-screen overlay button"
            hide-details density="compact" @update:model-value="onLauncherChange" />
        <v-select v-if="launcher.enabled" v-model="launcher.corner" :items="launcherCorners"
            label="Overlay button position" variant="outlined" density="compact" hide-details
            class="mb-3" @update:model-value="onLauncherChange" />
        <v-checkbox v-model="showTextQuestionAnswers" label="Show answers to questions in overlay"
            hide-details density="compact" @update:model-value="onShowTextQuestionAnswersChange" />
    </v-card-text>

    <v-card-text
        class="py-0">
        <v-checkbox
            v-model="noClip"
            label="No Clip"
            @update:model-value="onNoClipChange">
        </v-checkbox>

        <v-checkbox
            v-model="openInSeparateWindow"
            label="Open in separate window"
            @update:model-value="onOpenInSeparateWindowChange">
        </v-checkbox>
    </v-card-text>

    <v-card-text class="py-0">
        <v-text-field type="number" step="1"
            v-model="gold"
            label="Gold" variant="outlined" density="compact"
            hide-details
            @keydown.stop
            @update:model-value="onGoldChange"
            @focus="$event.target.select()">
        </v-text-field>
    </v-card-text>

    <v-card-text class="pt-4 pb-0">
        <v-slider
            v-model="speed"
            :min="minSpeed"
            :max="maxSpeed"
            :step="stepSpeed"
            thumb-label
            thumb-color="red"
            hide-details
            @update:model-value="onSpeedChange">
            <template v-slot:prepend>
                <span class="text-grey-lighten-1 align-self-center mr-2 body-2" style="white-space: nowrap;">Move Speed</span>
                <v-icon color="grey-lighten-3" @click="addSpeed(-stepSpeed)">mdi-chevron-left</v-icon>
            </template>
            <template v-slot:append>
                <v-icon color="grey-lighten-3" @click="addSpeed(stepSpeed)">mdi-chevron-right</v-icon>
                <span class="text-grey-lighten-1 align-self-center ml-2">{{speed.toFixed(1)}}</span>
            </template>
        </v-slider>
        <v-checkbox
            v-model="fixSpeed"
            class="pt-0"
            hide-details density="compact"
            label="Fixed"
            @update:model-value="onSpeedChange">
        </v-checkbox>

        <v-checkbox
            v-model="alwaysDash"
            class="pt-2"
            hide-details density="compact"
            label="Always Dash"
            @update:model-value="onAlwaysDashChange">
        </v-checkbox>

        <v-slider
            v-model="textSpeed"
            :min="minTextSpeed"
            :max="maxTextSpeed"
            :step="stepTextSpeed"
            class="mt-3"
            thumb-label
            thumb-color="red"
            hide-details
            @update:model-value="onTextSpeedChange">
            <template v-slot:prepend>
                <span class="text-grey-lighten-1 align-self-center mr-2 body-2" style="white-space: nowrap;">Text Speed</span>
                <v-icon color="grey-lighten-3" @click="addTextSpeed(-stepTextSpeed)">mdi-chevron-left</v-icon>
            </template>
            <template v-slot:append>
                <v-icon color="grey-lighten-3" @click="addTextSpeed(stepTextSpeed)">mdi-chevron-right</v-icon>
              <span class="text-grey-lighten-1 align-self-center ml-2">{{formatTextSpeedLabel(textSpeed)}}</span>
            </template>
        </v-slider>
          <div class="text-caption text-grey-lighten-1 mt-1 ml-1">
            0 = instant, 1 = default, 20 = very slow
          </div>

        <v-slider
            v-model="gameSpeed"
            :min="minGameSpeed"
            :max="maxGameSpeed"
            :step="stepGameSpeed"
            class="mt-3"
            thumb-label
            thumb-color="red"
            hide-details
            @update:model-value="onGameSpeedChange">
            <template v-slot:prepend>
                <span class="text-grey-lighten-1 align-self-center mr-2 d-inline-block body-2" style="white-space: nowrap;">Game Speed</span>
                <v-icon color="grey-lighten-3" @click="addGameSpeed(-stepGameSpeed)">mdi-chevron-left</v-icon>
            </template>
            <template v-slot:append>
                <v-icon color="grey-lighten-3" @click="addGameSpeed(stepGameSpeed)">mdi-chevron-right</v-icon>
                <span class="text-grey-lighten-1 align-self-center ml-2 mr-2">x{{gameSpeed.toFixed(1)}}</span>
                <v-icon size="16" color="grey-lighten-3 ml-2" @click="setGameSpeed()">mdi-restore</v-icon>
            </template>
        </v-slider>

        <v-checkbox
            v-model="applyAllForGameSpeed"
            class="d-inline-flex pt-0"
            hide-details density="compact"
            label="All"
            @update:model-value="onApplyAllForGameSpeedChange">
        </v-checkbox>
        <v-checkbox
            v-model="applyBattleForGameSpeed"
            class="d-inline-flex ml-2 pt-0 mb-0"
            hide-details density="compact"
            label="Battle"
            @update:model-value="onApplyBattleForGameSpeedChange">
        </v-checkbox>
    </v-card-text>

    <v-card-subtitle class="mt-3 font-weight-bold">Quick Actions</v-card-subtitle>

    <v-card-text class="py-0">
        <v-btn size="small"
            @click="gotoTitle">
            To Title
        </v-btn>
    </v-card-text>

    <v-card-text>
        <v-btn size="small"
            class="mr-1"
            @click="toggleSaveScene">
            Open Save
        </v-btn>
        <v-btn size="small"
            @click="toggleLoadScene">
            Open Load
        </v-btn>
    </v-card-text>

    <cheat-tooltip location="bottom">
        <span>Reload from game data</span>
        <template v-slot:activator="{ props: activatorProps }">
            <v-btn class="cheat-refresh" variant="elevated"

                color="pink" aria-label="Reload from game data" size="small" icon
                v-bind="activatorProps"

                @click="initializeVariables">
                <v-icon>mdi-refresh</v-icon>
            </v-btn>
        </template>
    </cheat-tooltip>
</v-card>
    `,

    data() {
        return {
            godMode: false,
            dimOverlayWhenNotHovered: getOverlayDimWhenNotHovered(),
            launcher: { ...getOverlayLauncherSettings() },
            showTextQuestionAnswers: getShowTextQuestionAnswers(),
            launcherCorners: OVERLAY_LAUNCHER_CORNERS,
            noClip: false,
            gold: 0,
            speed: 0,
            fixSpeed: false,
            alwaysDash: false,
            textSpeed: 1,

            rootWindow: null,
            rootWindowManager: null,
            rootMainComponent: null,

            cheatApi: {
                GeneralCheat,
                GameSpeedCheat,
                SpeedCheat,
                SceneCheat,
                AlwaysDashCheat,
                TextSpeedCheat,
            },

            openInSeparateWindow: CHEAT_WINDOW_MANAGER.isSeparateWindowEnabled(),

            minSpeed: 1,
            maxSpeed: 10,
            stepSpeed: 0.5,

            minTextSpeed: 0,
            maxTextSpeed: 20,
            stepTextSpeed: 1,

            gameSpeed: 1,
            minGameSpeed: 0.1,
            maxGameSpeed: 10,
            stepGameSpeed: 0.1,
            applyAllForGameSpeed: false,
            applyBattleForGameSpeed: false,

            cheatVersion: 'unknown',
            rpgMakerName: 'unknown',
            nwjsNodeWebkitVersion: 'unknown',
            nwjsFlavor: 'unknown',
        };
    },

    created() {
        this.unsubscribeAppearance = subscribeRootWindowEvent(OVERLAY_APPEARANCE_EVENT, () => {
            this.dimOverlayWhenNotHovered = getOverlayDimWhenNotHovered();
        });
        this.unsubscribeLauncher = subscribeRootWindowEvent(OVERLAY_LAUNCHER_EVENT, () => {
            this.launcher = { ...getOverlayLauncherSettings() };
        });
        this.unsubscribeTextQuestionSettings = subscribeRootWindowEvent(
            TEXT_QUESTION_SETTINGS_EVENT,
            (enabled) => {
                this.showTextQuestionAnswers = enabled;
            }
        );
        const root =
            window.__CHEAT_EXTERNAL_WINDOW__ && window.opener && !window.opener.closed
                ? window.opener
                : window;
        this.rootWindow = root;
        this.rootWindowManager = root.__CHEAT_WINDOW_MANAGER__ || CHEAT_WINDOW_MANAGER;
        this.rootMainComponent = root.__CHEAT_MAIN_COMPONENT__ || null;
        this.cheatApi = {
            GeneralCheat: root.GeneralCheat || GeneralCheat,
            GameSpeedCheat: root.GameSpeedCheat || GameSpeedCheat,
            SpeedCheat: root.SpeedCheat || SpeedCheat,
            SceneCheat: root.SceneCheat || SceneCheat,
            AlwaysDashCheat: root.AlwaysDashCheat || AlwaysDashCheat,
            TextSpeedCheat: root.TextSpeedCheat || TextSpeedCheat,
        };

        this.refreshRuntimeInfo();
        this.initializeVariables();
    },

    beforeUnmount() {
        this.unsubscribeAppearance?.();
        this.unsubscribeLauncher?.();
        this.unsubscribeTextQuestionSettings?.();
    },
    methods: {
        onOverlayAppearanceChange() {
            setOverlayDimWhenNotHovered(this.dimOverlayWhenNotHovered);
        },
        onLauncherChange() {
            setOverlayLauncherSettings(this.launcher);
        },
        onShowTextQuestionAnswersChange(enabled) {
            setShowTextQuestionAnswers(enabled);
        },
        getRootWindow() {
            const root = this.rootWindow;
            if (root && root.closed !== true) {
                return root;
            }
            return window;
        },

        refreshRuntimeInfo() {
            const root = this.getRootWindow();

            this.rpgMakerName = getRpgMakerName() || 'unknown';

            const versions =
                root && root.process && root.process.versions ? root.process.versions : null;
            this.nwjsNodeWebkitVersion =
                versions && versions['node-webkit'] ? versions['node-webkit'] : 'unknown';
            this.nwjsFlavor = versions && versions['nw-flavor'] ? versions['nw-flavor'] : 'unknown';

            const mainComponent = this.rootMainComponent || root.__CHEAT_MAIN_COMPONENT__;
            if (mainComponent && typeof mainComponent.getCurrentCheatVersion === 'function') {
                const version = mainComponent.getCurrentCheatVersion();
                this.cheatVersion = version || 'unknown';
                return;
            }

            this.cheatVersion = 'unknown';
        },

        initializeVariables() {
            const root = this.getRootWindow();
            const gamePlayer = root.$gamePlayer;
            const gameParty = root.$gameParty;
            const speedCheat = this.cheatApi.SpeedCheat;
            const gameSpeedCheat = this.cheatApi.GameSpeedCheat || GameSpeedCheat;
            const alwaysDashCheat = this.cheatApi.AlwaysDashCheat;
            const textSpeedCheat = this.cheatApi.TextSpeedCheat;

            this.noClip = gamePlayer ? gamePlayer._through : false;
            this.speed =
                gamePlayer && typeof gamePlayer.moveSpeed === 'function'
                    ? gamePlayer.moveSpeed()
                    : 0;
            this.fixSpeed = speedCheat && speedCheat.isFixed ? speedCheat.isFixed() : false;
            this.gold = gameParty ? gameParty._gold : 0;
            this.alwaysDash = alwaysDashCheat ? alwaysDashCheat.getAlwaysDash() : false;
            this.textSpeed = textSpeedCheat ? textSpeedCheat.getTextSpeed() : 1;

            const manager = this.rootWindowManager || CHEAT_WINDOW_MANAGER;
            this.openInSeparateWindow = manager.isSeparateWindowEnabled();

            this.gameSpeed =
                gameSpeedCheat && gameSpeedCheat.getRate ? gameSpeedCheat.getRate() : 1;
            const gameSpeedSceneOption =
                gameSpeedCheat && gameSpeedCheat.getSceneOption
                    ? gameSpeedCheat.getSceneOption()
                    : null;
            const options =
                gameSpeedCheat && gameSpeedCheat.sceneOptions
                    ? gameSpeedCheat.sceneOptions()
                    : { all: null, battle: null };
            this.applyAllForGameSpeed = gameSpeedSceneOption === options.all;
            this.applyBattleForGameSpeed = gameSpeedSceneOption === options.battle;

            this.refreshRuntimeInfo();
        },

        onNoClipChange() {
            if (this.cheatApi.GeneralCheat && this.cheatApi.GeneralCheat.toggleNoClip) {
                this.cheatApi.GeneralCheat.toggleNoClip();
            }
            this.initializeVariables();
        },

        onOpenInSeparateWindowChange() {
            const manager = this.rootWindowManager || CHEAT_WINDOW_MANAGER;
            manager.setSeparateWindowEnabled(this.openInSeparateWindow);

            if (this.openInSeparateWindow) {
                if (this.rootMainComponent) {
                    this.rootMainComponent.show = false;
                } else {
                    this.$root.show = false;
                }
                setTimeout(() => {
                    manager.openExternalWindow();
                }, 0);
            } else {
                manager.closeExternalWindow();
                setTimeout(() => {
                    if (this.rootMainComponent) {
                        this.rootMainComponent.show = true;
                    } else {
                        this.$root.show = true;
                    }
                }, 0);
            }
        },

        onSpeedChange() {
            const speedCheat = this.cheatApi.SpeedCheat;
            if (speedCheat && speedCheat.setSpeed) {
                speedCheat.setSpeed(this.speed, this.fixSpeed);
            }
            if (speedCheat && speedCheat.__writeSettings) {
                speedCheat.__writeSettings(this.speed, this.fixSpeed);
            }
            this.initializeVariables();
        },

        addSpeed(amount) {
            this.speed = Math.min(Math.max(this.speed + amount, this.minSpeed), this.maxSpeed);
            this.onSpeedChange();
        },

        onGoldChange() {
            if (isNaN(this.gold) || !Number.isInteger(Number(this.gold)) || this.gold < 0) {
                return;
            }

            const root = this.getRootWindow();
            const gameParty = root.$gameParty;
            if (!gameParty) {
                return;
            }

            const diff = this.gold - gameParty._gold;

            if (diff < 0) {
                gameParty.loseGold(-diff);
            } else if (diff > 0) {
                gameParty.gainGold(diff);
            }

            this.gold = gameParty._gold;
            this.initializeVariables();
        },

        gotoTitle() {
            if (this.cheatApi.SceneCheat && this.cheatApi.SceneCheat.gotoTitle) {
                this.cheatApi.SceneCheat.gotoTitle();
            }
        },

        toggleSaveScene() {
            if (this.cheatApi.SceneCheat && this.cheatApi.SceneCheat.toggleSaveScene) {
                this.cheatApi.SceneCheat.toggleSaveScene();
            }
        },

        toggleLoadScene() {
            if (this.cheatApi.SceneCheat && this.cheatApi.SceneCheat.toggleLoadScene) {
                this.cheatApi.SceneCheat.toggleLoadScene();
            }
        },

        onGameSpeedChange() {
            const gameSpeedCheat = this.cheatApi.GameSpeedCheat || GameSpeedCheat;
            const options =
                gameSpeedCheat && gameSpeedCheat.sceneOptions
                    ? gameSpeedCheat.sceneOptions()
                    : { all: null, battle: null };

            let sceneOption = null;
            if (this.applyAllForGameSpeed) {
                sceneOption = options.all;
            } else if (this.applyBattleForGameSpeed) {
                sceneOption = options.battle;
            }

            if (gameSpeedCheat && gameSpeedCheat.setGameSpeed) {
                gameSpeedCheat.setGameSpeed(this.gameSpeed, sceneOption);
            }
            if (gameSpeedCheat && gameSpeedCheat.__writeSettings) {
                gameSpeedCheat.__writeSettings(this.gameSpeed, sceneOption);
            }
            this.initializeVariables();
        },

        addGameSpeed(amount) {
            this.gameSpeed = Math.min(
                Math.max(this.gameSpeed + amount, this.minGameSpeed),
                this.maxGameSpeed
            );
            this.onGameSpeedChange();
        },

        setGameSpeed() {
            this.gameSpeed = 1;
            this.onGameSpeedChange();
        },

        onApplyAllForGameSpeedChange() {
            if (this.applyAllForGameSpeed) {
                this.applyBattleForGameSpeed = false;
            } else {
                this.applyBattleForGameSpeed = true;
            }

            this.onGameSpeedChange();
        },

        onApplyBattleForGameSpeedChange() {
            if (this.applyBattleForGameSpeed) {
                this.applyAllForGameSpeed = false;
            } else {
                this.applyAllForGameSpeed = true;
            }

            this.onGameSpeedChange();
        },

        onAlwaysDashChange() {
            const alwaysDashCheat = this.cheatApi.AlwaysDashCheat;
            if (alwaysDashCheat && alwaysDashCheat.setAlwaysDash) {
                alwaysDashCheat.setAlwaysDash(this.alwaysDash);
            }
            if (alwaysDashCheat && alwaysDashCheat.__writeSettings) {
                alwaysDashCheat.__writeSettings(this.alwaysDash);
            }
            this.initializeVariables();
        },

        onTextSpeedChange() {
            const textSpeedCheat = this.cheatApi.TextSpeedCheat;
            if (textSpeedCheat && textSpeedCheat.setTextSpeed) {
                this.textSpeed = textSpeedCheat.setTextSpeed(this.textSpeed);
            }
            this.initializeVariables();
        },

        addTextSpeed(amount) {
            this.textSpeed = Math.min(
                Math.max(this.textSpeed + amount, this.minTextSpeed),
                this.maxTextSpeed
            );
            this.onTextSpeedChange();
        },

        formatTextSpeedLabel(value) {
            if (value === 0) {
                return 'Instant';
            }

            if (value === 1) {
                return '1 (Default)';
            }

            return String(value);
        },
    },
};
