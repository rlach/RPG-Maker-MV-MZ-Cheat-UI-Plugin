import { HACKS_RUNTIME, HACKS_SETTINGS_EVENT } from '../js/HacksRuntime.js';
import { subscribeRootWindowEvent } from '../js/RootWindowState.js';
import { isRpgMakerMv } from '../js/RpgMakerRuntime.js';

export default {
    name: 'HacksPanel',

    template: `
<v-card flat class="ma-0 pa-0">
    <v-card-subtitle class="pb-0 font-weight-bold">Hacks</v-card-subtitle>
    <v-card-text class="pt-1 pb-0">
        These compatibility hacks can help when specific games/plugins break after runtime updates.
        Keep them OFF by default and enable only when you hit the related issue.
    </v-card-text>

    <v-card-subtitle class="mt-3 pb-0 font-weight-bold">Resource Loading</v-card-subtitle>
    <v-card-text class="py-0">
        <v-switch v-model="normalizeResourceUnicode"
            label="Normalize resource filenames (Unicode NFC)" density="compact" hide-details
            @click.self.stop @update:model-value="onNormalizeResourceUnicodeChange" />
    </v-card-text>
    <v-card-text class="pt-2 pb-0 caption text-grey-lighten-1">
        Fixes image and audio loading when visually identical Japanese filenames use different Unicode forms.
        Does not rename files. Restart the game after enabling if a resource has already failed to load.
    </v-card-text>
    <v-card-subtitle class="mt-3 pb-0 font-weight-bold">Bitmap / Canvas Fixes</v-card-subtitle>
    <v-card-text class="py-0">
        <v-switch
            v-model="improveFailedResourcesModal"
            label="Improve failed resources modal" density="compact" hide-details @click.self.stop
            @update:model-value="onImproveFailedResourcesModalChange">
        </v-switch>
    </v-card-text>
    <v-card-text class="pt-2 pb-0 caption text-grey-lighten-1">
        Adds Copy path and Cancel next to Retry. Copies the full decoded resource path.
        Cancel skips that file for this game session, using blank images or silent audio.
    </v-card-text>
    <v-card-text class="py-0">
        <v-switch
            v-model="bitmapGetPixelLongFix"
            label="Fix Bitmap.getPixel getImageData long-type crash" density="compact"
            hide-details
            @click.self.stop
            @update:model-value="onBitmapGetPixelLongFixChange">
        </v-switch>
    </v-card-text>
    <v-card-text class="pt-2 pb-0 caption text-grey-lighten-1">
        Fixes: TypeError: Failed to execute 'getImageData' on 'CanvasRenderingContext2D': Value is not of type 'long'.
        Seen in some plugins after NW.js updates (for example PicturePointColor.js call chains).
    </v-card-text>
    <v-card-text class="pt-1 pb-0 caption text-amber">
        Some games may require a restart before this change affects all plugin code paths.
    </v-card-text>

    <template v-if="isMv">
        <v-card-subtitle class="mt-3 pb-0 font-weight-bold">MV Save Path Fix</v-card-subtitle>
        <v-card-text class="py-0">
            <v-switch
                v-model="mvLocalSavePathFix"
                label="Fix StorageManager local save directory path" density="compact"
                hide-details
                @click.self.stop
                @update:model-value="onMvLocalSavePathFixChange">
            </v-switch>
        </v-card-text>
        <v-card-text class="pt-2 pb-0 caption text-grey-lighten-1">
            Replaces StorageManager.localFileDirectoryPath with a corrected version that resolves the save
            folder relative to the game executable. The oldest (unversioned) builds of RPG Maker MV store
            saves at the root of the C: drive (e.g. C:/save/) and mix save files across different games,
            which causes load/save errors. Enable this only if your saves are appearing in C:/save/ or
            another unexpected root-level folder instead of inside the game folder. This might also help when
            game crashes due to missing images when opening Save/Load screen.
        </v-card-text>
        <v-card-text class="pt-1 pb-0 caption text-amber">
            A game restart may be required for this fix to take effect on all save/load code paths.
        </v-card-text>
    </template>

    <template v-if="hasMessageSkipSkipSwitchConfig">
        <v-card-subtitle class="mt-3 pb-0 font-weight-bold">MessageSkip Compatibility</v-card-subtitle>
        <v-card-text class="py-0">
            <v-switch
                v-model="messageSkipForcedSkipEnabled"
                :label="messageSkipSwitchLabel"
                :disabled="messageSkipSwitchId <= 0" density="compact"
                hide-details
                @click.self.stop
                @update:model-value="onMessageSkipForcedSkipChange">
            </v-switch>
        </v-card-text>
        <v-card-text class="pt-2 pb-0 caption text-grey-lighten-1">
            If messages keep skipping even when you are not pressing the skip key, make sure the switch below is OFF.
        </v-card-text>
    </template>
</v-card>
    `,

    data() {
        return {
            normalizeResourceUnicode: false,
            improveFailedResourcesModal: false,
            bitmapGetPixelLongFix: false,
            mvLocalSavePathFix: false,
            isMv: false,
            hasMessageSkipSkipSwitchConfig: false,
            messageSkipSwitchId: 0,
            messageSkipForcedSkipEnabled: false,
        };
    },

    computed: {
        messageSkipSwitchLabel() {
            if (this.messageSkipSwitchId <= 0) {
                return 'MessageSkip forced skip switch (not a valid switch id)';
            }

            return `MessageSkip forced skip switch (${this.messageSkipSwitchId})`;
        },
    },

    created() {
        this.initializeVariables();
        this.unsubscribeHacks = subscribeRootWindowEvent(HACKS_SETTINGS_EVENT, () =>
            this.initializeVariables()
        );
    },

    beforeUnmount() {
        this.unsubscribeHacks?.();
    },

    methods: {
        initializeVariables() {
            this.normalizeResourceUnicode = HACKS_RUNTIME.isNormalizeResourceUnicodeEnabled();
            this.improveFailedResourcesModal = HACKS_RUNTIME.isImproveFailedResourcesModalEnabled();
            this.isMv = isRpgMakerMv();
            this.bitmapGetPixelLongFix = HACKS_RUNTIME.isBitmapGetPixelLongFixEnabled();
            this.mvLocalSavePathFix = HACKS_RUNTIME.isMvLocalSavePathFixEnabled();
            this.hasMessageSkipSkipSwitchConfig =
                HACKS_RUNTIME.hasMessageSkipConfiguredSkipSwitch();
            this.messageSkipSwitchId = HACKS_RUNTIME.getMessageSkipForcedSkipSwitchId();
            this.messageSkipForcedSkipEnabled = HACKS_RUNTIME.isMessageSkipForcedSkipEnabled();
        },

        onNormalizeResourceUnicodeChange(enabled) {
            HACKS_RUNTIME.setNormalizeResourceUnicodeEnabled(!!enabled);
        },

        onBitmapGetPixelLongFixChange(enabled) {
            HACKS_RUNTIME.setBitmapGetPixelLongFixEnabled(!!enabled);
        },

        onImproveFailedResourcesModalChange(enabled) {
            HACKS_RUNTIME.setImproveFailedResourcesModalEnabled(!!enabled);
        },

        onMvLocalSavePathFixChange(enabled) {
            HACKS_RUNTIME.setMvLocalSavePathFixEnabled(!!enabled);
        },

        onMessageSkipForcedSkipChange(enabled) {
            this.messageSkipForcedSkipEnabled =
                HACKS_RUNTIME.setMessageSkipForcedSkipEnabled(!!enabled);
        },
    },
};
