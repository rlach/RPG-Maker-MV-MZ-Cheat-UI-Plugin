import { observeOverlaySize } from './js/OverlayResize.js';
import GeneralPanel from './panels/GeneralPanel.js';
import HealthSettingPanel from './panels/HealthSettingPanel.js';
import StatsSettingPanel from './panels/StatsSettingPanel.js';
import ItemSettingPanel from './panels/ItemSettingPanel.js';
import WeaponSettingPanel from './panels/WeaponSettingPanel.js';
import ArmorSettingPanel from './panels/ArmorSettingPanel.js';
import VariableSettingPanel from './panels/VariableSettingPanel.js';
import SwitchSettingPanel from './panels/SwitchSettingPanel.js';
import SaveRecallPanel from './panels/SaveRecallPanel.js';
import TeleportPanel from './panels/TeleportPanel.js';
import TextLogPanel from './panels/TextLogPanel.js';
import ShortcutPanel from './panels/ShortcutPanel.js';
import QuickTranslationPanel from './panels/QuickTranslationPanel.js';
import TranslateOnTheFlyPanel from './panels/TranslateOnTheFlyPanel.js';
import TranslateNamesPanel from './panels/TranslateNamesPanel.js';
import TranslateCacheManagerPanel from './panels/TranslateCacheManagerPanel.js';
import ScreenDumpsPanel from './panels/ScreenDumpsPanel.js';
import { ImageTranslationPanel, ImageCachePanel } from './panels/ImageTranslationPanel.js';
import TranslateImagesPanel from './panels/TranslateImagesPanel.js';
import TranslateKnowledgePanel from './panels/TranslateKnowledgePanel.js';
import TranslateTagManagerPanel from './panels/TranslateTagManagerPanel.js';
import TranslatePluginsPanel from './panels/TranslatePluginsPanel.js';
import HacksPanel from './panels/HacksPanel.js';
import { CHEAT_WINDOW_MANAGER } from './js/CheatWindowManager.js';

export default {
    name: 'CheatModal',

    components: {
        GeneralPanel,
        HealthSettingPanel,
        StatsSettingPanel,
        ItemSettingPanel,
        WeaponSettingPanel,
        ArmorSettingPanel,
        VariableSettingPanel,
        SwitchSettingPanel,
        SaveRecallPanel,
        TeleportPanel,
        TextLogPanel,
        ShortcutPanel,
        QuickTranslationPanel,
        TranslateOnTheFlyPanel,
        TranslateNamesPanel,
        TranslateCacheManagerPanel,
        TranslateImagesPanel,
        ImageTranslationPanel,
        ImageCachePanel,
        ScreenDumpsPanel,
        TranslateKnowledgePanel,
        TranslateTagManagerPanel,
        TranslatePluginsPanel,
        HacksPanel,
    },

    template: `
<v-card
    class="z-index-cheat-0 resizable-overlay"
    :width="overlayWidth"
    :height="overlayHeight">
    <v-row
        class="fill-height ma-0 pa-0">
        <div
            :style="'width: ' + navWidth + 'px;'"
            class="cheat-navigation fill-height pa-2 d-flex flex-column overflow-hidden">
            <div class="d-flex align-center" style="flex:none"
                :class="compactNav ? 'flex-column' : 'flex-row-reverse justify-space-between'">
                <v-btn v-if="showCloseButton" icon size="32" variant="text" aria-label="Close cheat overlay" title="Close cheat overlay"
                    @pointerdown.stop @mousedown.stop @touchstart.stop @click.stop.prevent="$emit('close')">
                    <v-icon size="20">mdi-close</v-icon>
                </v-btn>
                <v-btn size="32" variant="text" :icon="compactNav?'mdi-chevron-double-right':'mdi-chevron-double-left'"
                    :class="!showCloseButton && !compactNav ? 'me-auto' : ''"
                    :title="compactNav?'Expand navigation':'Collapse navigation'" @click="compactNav=!compactNav"/>
            </div>
            <div class="overflow-y-auto hide-scrollbar" style="min-height:0;flex:1">
                <div v-if="compactNav" class="d-flex flex-column align-center">
                    <v-btn v-for="item in componentNameToNavItem" :key="item.component" :icon="item.icon"
                        :active="currentComponentName===item.component" :title="item.name" :aria-label="item.name"
                        variant="text" size="32" style="flex:none" @click="onNavTreeUpdate([item])"/>
                </div>
                <v-treeview v-else
                    v-model:activated="navTreeModel"
                    transition
                    return-object
                    open-all density="compact" color="primary" selected-color="primary"
                    :items="navTreeItems"
                    activatable
                    item-value="name"
                    item-title="name"
                    open-on-click
                    @update:activated="onNavTreeUpdate">
                    <template v-slot:title="{item}">
                        <v-icon :icon="item.icon" size="small" class="mx-0 px-0 align-self-center"></v-icon>
                        <span class="text-subtitle-2">{{item.name}}</span>
                    </template>
                </v-treeview>
            </div>
        </div>
        <v-divider vertical></v-divider>
        <div
            :style="'width: calc(100% - ' + navWidth + 'px - 1px);'"
            class="cheat-panel-content fill-height pa-2 overflow-y-auto hide-scrollbar">
            <keep-alive>
                <component :is="currentComponentName"
                    v-bind="panelRequests"
                    @open-cached-image="openCachedImage"
                    @open-suspicious-translations="openSuspiciousTranslations"></component>
            </keep-alive>
        </div>
    </v-row>
</v-card>
    `,

    emits: ['update:currentComponentName', 'close'],

    props: {
        showCloseButton: Boolean,
        currentComponentName: {
            type: String,
        },
    },

    data() {
        const { width, height } = CHEAT_WINDOW_MANAGER.getOverlaySize();
        return {
            compactNav: false,

            navTreeModel: undefined,
            imageRequest: null,
            suspicionRequest: null,

            navTreeItems: [
                {
                    name: 'General',
                    icon: 'mdi-hammer-screwdriver',
                    component: 'general-panel',
                },
                {
                    name: 'Shortcuts',
                    icon: 'mdi-keyboard-outline',
                    component: 'shortcut-panel',
                },
                {
                    name: 'HP/MP/Battle',
                    icon: 'mdi-battery-70',
                    component: 'health-setting-panel',
                },
                {
                    name: 'Stats/Level',
                    icon: 'mdi-sword-cross',
                    component: 'stats-setting-panel',
                },
                {
                    name: 'Items',
                    icon: 'mdi-bag-personal-outline',
                    children: [
                        {
                            name: 'Item',
                            icon: 'mdi-flask-empty-plus',
                            component: 'item-setting-panel',
                        },
                        {
                            name: 'Weapon',
                            icon: 'mdi-sword',
                            component: 'weapon-setting-panel',
                        },
                        {
                            name: 'Armor',
                            icon: 'mdi-shield-plus',
                            component: 'armor-setting-panel',
                        },
                    ],
                },
                {
                    name: 'Variables',
                    icon: 'mdi-variable',
                    component: 'variable-setting-panel',
                },
                {
                    name: 'Switches',
                    icon: 'mdi-toggle-switch',
                    component: 'switch-setting-panel',
                },
                {
                    name: 'Save Locations',
                    icon: 'mdi-map-marker-plus',
                    component: 'save-recall-panel',
                },
                {
                    name: 'Teleport',
                    icon: 'mdi-run-fast',
                    component: 'teleport-panel',
                },
                {
                    name: 'Text Log',
                    icon: 'mdi-text-box-outline',
                    component: 'text-log-panel',
                },
                {
                    name: 'Translations',
                    icon: 'mdi-cog',
                    children: [
                        {
                            name: 'Quick Start',
                            icon: 'mdi-lightning-bolt',
                            component: 'quick-translation-panel',
                        },
                        {
                            name: 'Settings',
                            icon: 'mdi-translate',
                            component: 'translate-on-the-fly-panel',
                        },
                        {
                            name: 'Names Manager',
                            icon: 'mdi-account-edit',
                            component: 'translate-names-panel',
                        },
                        {
                            name: 'Tag Manager',
                            icon: 'mdi-tag-multiple',
                            component: 'translate-tag-manager-panel',
                        },
                        {
                            name: 'Cache Manager',
                            icon: 'mdi-table-search',
                            component: 'translate-cache-manager-panel',
                        },
                        {
                            name: 'Knowledge',
                            icon: 'mdi-book-open-variant',
                            component: 'translate-knowledge-panel',
                        },
                        {
                            name: 'Plugins',
                            icon: 'mdi-puzzle',
                            component: 'translate-plugins-panel',
                        },
                    ],
                },
                {
                    name: 'Images',
                    icon: 'mdi-folder-image',
                    children: [
                        {
                            name: 'Translation',
                            icon: 'mdi-image-text',
                            component: 'image-translation-panel',
                        },
                        {
                            name: 'Cache',
                            icon: 'mdi-folder-image',
                            component: 'image-cache-panel',
                        },
                        {
                            name: 'Dumps',
                            icon: 'mdi-file-document-multiple-outline',
                            component: 'screen-dumps-panel',
                        },
                        {
                            name: 'Exporter',
                            icon: 'mdi-export',
                            component: 'translate-images-panel',
                        },
                    ],
                },
                {
                    name: 'Hacks',
                    icon: 'mdi-wrench',
                    component: 'hacks-panel',
                },
            ],
            overlayWidth: width,
            overlayHeight: height,
            stopObservingOverlaySize: null,
        };
    },

    computed: {
        navWidth() {
            return this.compactNav ? 50 : 200;
        },
        panelRequests() {
            if (this.currentComponentName === 'image-cache-panel')
                return { imageRequest: this.imageRequest };
            if (this.currentComponentName === 'translate-cache-manager-panel')
                return { suspicionRequest: this.suspicionRequest };
            return {};
        },
        componentNameToNavItem() {
            const ret = {};
            this.iterateLeaf(this.navTreeItems, (item) => {
                ret[item.component] = item;
            });
            return ret;
        },
    },

    mounted() {
        if (!window.__CHEAT_EXTERNAL_WINDOW__) {
            this.stopObservingOverlaySize = observeOverlaySize(this.$el, (width, height) => {
                this.overlayWidth = width;
                this.overlayHeight = height;
                CHEAT_WINDOW_MANAGER.setOverlaySize(width, height);
            });
        }

        let navItem = this.componentNameToNavItem[this.currentComponentName];

        if (!navItem) {
            navItem = Object.values(this.componentNameToNavItem)[0];
            this.$emit('update:currentComponentName', navItem.component);
        }
        this.navTreeModel = [navItem];
    },

    methods: {
        openCachedImage(key) {
            this.imageRequest = { key };
            this.navigateToPanel('image-cache-panel');
        },

        openSuspiciousTranslations() {
            this.suspicionRequest = {};
            this.navigateToPanel('translate-cache-manager-panel');
        },

        navigateToPanel(component) {
            const item = this.componentNameToNavItem[component];
            this.navTreeModel = [item];
            this.$emit('update:currentComponentName', item.component);
        },

        onNavTreeUpdate(data) {
            if (data && data.length === 1) {
                this.$emit('update:currentComponentName', data[0].component);
            }
        },

        iterateLeaf(node, leafFunc) {
            if (Array.isArray(node)) {
                for (const item of node) {
                    this.iterateLeaf(item, leafFunc);
                }
            } else if (Object.hasOwnProperty.call(node, 'children')) {
                this.iterateLeaf(node.children, leafFunc);
            } else {
                leafFunc(node);
            }
        },
    },

    beforeUnmount() {
        this.stopObservingOverlaySize?.();
        this.stopObservingOverlaySize = null;
    },
};
