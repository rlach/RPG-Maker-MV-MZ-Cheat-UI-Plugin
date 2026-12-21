import {
    ensureImageTranslationRuntime,
    IMAGE_TRANSLATION_EVENT,
} from '../js/ImageTranslationRuntime.js';
import KeyInputField from '../components/KeyInputField.js';
import { Alert } from '../js/AlertHelper.js';
import { copyTextToClipboard } from '../js/ClipboardText.js';
import { ConfirmDialog } from '../js/DialogHelper.js';
import { GLOBAL_SHORTCUT } from '../js/GlobalShortcut.js';
import {
    ensureImageExporterRuntime,
    onImageExporterRuntimeUpdated,
} from '../js/ImageExporterRuntime.js';
import { onTranslateCacheRuntimeChanged } from '../js/TranslateCacheRuntime.js';
import { ensureTranslationRuntime } from '../js/translation-runtime/TranslationRuntime.js';
import { Key } from '../js/KeyCodes.js';
import { KEY_VALUE_STORAGE } from '../js/KeyValueStorage.js';
import {
    getRootWindow,
    notifyRootWindowEvent,
    subscribeRootWindowEvent,
} from '../js/RootWindowState.js';
import { ensureScreenDumpRuntime, SCREEN_DUMPS_CHANGED } from '../js/ScreenDumpRuntime.js';

const FOLDERS_SETTING = 'screenDump.visibleImageFolders';
const FOLDERS_CHANGED = 'screen-dump-folders-changed';
const DUMP_SHORTCUTS = ['dumpCurrentScreen'];

export default {
    name: 'ScreenDumpsPanel',
    emits: ['open-cached-image'],
    components: { KeyInputField },

    template: `
<v-card flat class="ma-0 pa-0 fill-height d-flex flex-column">
    <v-card-title class="d-flex align-center justify-space-between">
        Dumps
        <div v-if="dumps.length" class="d-flex align-center">
            <v-btn icon="mdi-delete-outline" variant="text" size="small"
                aria-label="Delete all dumps" title="Delete all dumps"
                :disabled="deleting.length > 0" @click="confirmDeleteAll" />
            <v-checkbox v-model="hideCachedImages" label="Hide pictures in cache"
                density="compact" hide-details />
            <v-menu :close-on-content-click="false" location="bottom end">
                <template #activator="{ props }">
                    <v-btn v-bind="props" icon="mdi-cog" variant="text" size="small"
                        aria-label="Choose visible image folders" title="Choose visible image folders" />
                </template>
                <v-card min-width="200" max-height="min(60vh, 360px)" class="overflow-y-auto pa-2">
                    <div class="text-subtitle-2 px-2">Visible image folders</div>
                    <v-checkbox v-for="folder in availableFolders" :key="folder" :label="imageFolderLabel(folder)"
                        :model-value="visibleFolders.includes(folder)"
                        @update:model-value="toggleFolder(folder, $event)" density="compact" hide-details />
                    <div v-if="!availableFolders.length" class="text-caption px-2">No image folders found.</div>
                </v-card>
            </v-menu>
        </div>
    </v-card-title>

    <v-card-text v-if="loadError">{{ loadError }}</v-card-text>
    <v-card-text v-else-if="!dumps.length">
        <p>Press a shortcut in the game to save the current screen. You can edit the shortcut here.</p>
        <div v-for="item in shortcuts" :key="item.id" class="mt-3" style="max-width: 22rem;">
            <key-input-field :label="item.label" :shortcut="item.key"
                outlined dense hide-details deletable @change="changeShortcut(item, $event)" />
        </div>
    </v-card-text>

    <div v-else class="d-flex flex-grow-1 overflow-hidden" style="min-height: 0;">
        <nav class="overflow-y-auto pa-2" aria-label="Saved dumps" style="flex: 0 0 min(42%, 17rem);">
            <div v-for="id in dumps" :key="id" class="d-flex align-center">
                <v-btn :active="id === selectedId" :aria-pressed="id === selectedId"
                    variant="text" class="text-none flex-grow-1" style="min-width: 0;"
                    @click="selectDump(id)" :title="formatTimestamp(id)">
                    <span class="text-truncate">{{ formatTimestamp(id) }}</span>
                </v-btn>
                <v-btn icon="mdi-delete-outline" size="x-small" variant="text"
                    :aria-label="'Delete dump from ' + formatTimestamp(id)" title="Delete dump"
                    :disabled="deleting.includes(id)" @click="deleteDumps([id])" />
            </div>
        </nav>

        <v-divider vertical />
        <section class="flex-grow-1 overflow-y-auto pa-3" style="min-width: 0;" aria-label="Dump details">
            <div v-if="detailError">{{ detailError }}</div>
            <template v-else-if="snapshot">
                <div>Scene: {{ snapshot.sceneName || '—' }}</div>
                <div>Map: {{ snapshot.mapId ? '#' + snapshot.mapId : '—' }}<template v-if="snapshot.mapName"> ({{ snapshot.mapName }})</template></div>

                <h3 class="text-subtitle-1 mt-4">Rendered texts</h3>
                <div v-if="!renderedTexts.length" class="text-caption">No rendered texts.</div>
                <div v-for="(text, index) in renderedTexts" :key="index">
                    <span style="white-space: pre-wrap; overflow-wrap: anywhere;">{{ text }}</span>
                    <v-btn icon="mdi-content-copy" size="x-small" variant="text"
                        class="ms-1" style="vertical-align: middle;" aria-label="Copy text" title="Copy text" @click="copy(text)" />
                </div>

                <h3 class="text-subtitle-1 mt-4">Rendered images</h3>
                <div v-if="!snapshot.images.length" class="text-caption">No rendered images.</div>
                <div v-for="(image, index) in visibleImages" :key="index" class="mb-2">
                    <div>
                        <span style="overflow-wrap: anywhere;">{{ image.displayPath }}</span>
                        <v-btn icon="mdi-content-copy" size="x-small" variant="text"
                            class="ms-1" style="vertical-align: middle;" aria-label="Copy image path" title="Copy image path"
                            @click="copy(image.displayPath)" />
                        <v-btn v-if="cachedImages.has(image.logicalRelativePath)" icon="mdi-check"
                            color="success" size="x-small" variant="text" style="vertical-align: middle;"
                            title="Open in Image Cache" aria-label="Open in Image Cache"
                            @click="$emit('open-cached-image', cachedImages.get(image.logicalRelativePath))" />
                        <v-btn v-else-if="image.logicalRelativePath" icon="mdi-send" size="x-small" variant="text"
                            style="vertical-align: middle;" title="Add to translation cache"
                            aria-label="Add to translation cache" :loading="sendingImages.has(image.logicalRelativePath)"
                            @click="sendImage(image.logicalRelativePath)" />
                        <v-btn v-if="image.logicalRelativePath" icon="mdi-file-export-outline" size="x-small" variant="text"
                            title="Export image to file" aria-label="Export image to file" :loading="exportingImages.has(image.logicalRelativePath)" @click="exportImage(image.logicalRelativePath)" />
                    </div>
                    <img v-if="image.previewUrl" :src="image.previewUrl" :alt="image.displayPath"
                        loading="lazy" style="display: block; max-width: 100%; height: auto;" />
                </div>
                <div v-if="hiddenImageCount" class="text-caption">
                    {{ visibleImages.length ? '' : 'No rendered images match the filters. ' }}{{ hiddenImageCount }} {{ hiddenImageCount === 1 ? 'image' : 'images' }} hidden.
                </div>
            </template>
        </section>
    </div>
</v-card>
    `,

    data() {
        return {
            dumps: [],
            selectedId: null,
            deleting: [],
            snapshot: null,
            cachedImages: new Map(),
            hideCachedImages: false,
            sendingImages: new Set(),
            exportingImages: new Set(),
            folders: [],
            visibleFolders: ['pictures'],
            shortcuts: [],
            loadError: '',
            detailError: '',
        };
    },

    computed: {
        renderedTexts() {
            return this.snapshot?.textSections.flatMap((section) => section.lines) || [];
        },
        imageCounts() {
            const counts = new Map();
            for (const { folder } of this.snapshot?.images || []) {
                counts.set(folder, (counts.get(folder) ?? 0) + 1);
            }
            return counts;
        },
        availableFolders() {
            return [...new Set([...this.folders, ...this.imageCounts.keys()])];
        },
        hiddenImageCount() {
            return (this.snapshot?.images.length || 0) - this.visibleImages.length;
        },
        visibleImages() {
            return (
                this.snapshot?.images.filter(
                    (image) =>
                        this.visibleFolders.includes(image.folder) &&
                        (!this.hideCachedImages ||
                            !this.cachedImages.has(image.logicalRelativePath))
                ) || []
            );
        },
    },

    created() {
        this.runtime = ensureScreenDumpRuntime();
        this.imageExporter = ensureImageExporterRuntime();
        this.translationRuntime = ensureTranslationRuntime();
        this.unsubscribeLanguages = onTranslateCacheRuntimeChanged(({ reason }) => {
            if (reason === 'settings-language') this.refreshCachedImages();
        });
        this.unsubscribeExporter = onImageExporterRuntimeUpdated(({ reason }) => {
            if (['image-sent', 'image-removed', 'completed', 'failed'].includes(reason))
                this.refreshCachedImages();
        });
        this.unsubscribeRegistry = subscribeRootWindowEvent(IMAGE_TRANSLATION_EVENT, () =>
            this.refreshCachedImages()
        );
        this.shortcutApi = getRootWindow().GLOBAL_SHORTCUT || GLOBAL_SHORTCUT;
        this.unsubscribeDumps = subscribeRootWindowEvent(SCREEN_DUMPS_CHANGED, () =>
            this.refresh()
        );
        this.unsubscribeFolders = subscribeRootWindowEvent(FOLDERS_CHANGED, (folders) => {
            this.visibleFolders = folders;
        });
        try {
            const savedFolders = KEY_VALUE_STORAGE.getItem(FOLDERS_SETTING);
            if (Array.isArray(savedFolders))
                this.visibleFolders = savedFolders.filter((folder) => typeof folder === 'string');
            this.folders = this.runtime.listImageFolders();
        } catch (error) {
            Alert.error('Could not load dump image folders', error);
        }
        this.refresh();
    },

    activated() {
        this.refresh();
    },

    beforeUnmount() {
        this.unsubscribeExporter();
        this.unsubscribeRegistry();
        this.unsubscribeLanguages();
        this.unsubscribeDumps();
        this.unsubscribeFolders();
    },

    methods: {
        formatTimestamp(id) {
            const [date, time] = id.split('_');
            return date + ' ' + time.split('-').slice(0, 3).join(':');
        },
        refresh() {
            this.loadError = '';
            try {
                this.dumps = this.runtime.listDumps();
                if (!this.dumps.includes(this.selectedId)) this.selectDump(this.dumps[0] || null);
                this.refreshCachedImages();
                if (!this.dumps.length) {
                    this.shortcuts = DUMP_SHORTCUTS.map((id) => ({
                        id,
                        label: this.shortcutApi.shortcutConfig[id].name,
                        key: Key.fromKey(this.shortcutApi.getShortcut(id)),
                    }));
                }
            } catch (error) {
                this.loadError = 'Could not load dumps. ' + error.message;
            }
        },
        selectDump(id) {
            this.selectedId = id;
            this.snapshot = null;
            this.detailError = '';
            if (!id) return;
            try {
                this.snapshot = this.runtime.readDump(id);
                this.refreshCachedImages();
            } catch (error) {
                this.detailError = 'Could not read dump. ' + error.message;
            }
        },
        getCacheRoot() {
            return this.imageExporter.getCacheRoot(
                this.translationRuntime.getSplitCacheDirectoryPath(),
                this.translationRuntime.targetLang || 'en'
            );
        },
        refreshCachedImages() {
            if (!this.snapshot || !this.getCacheRoot()) {
                this.cachedImages = new Map();
                return;
            }
            const worker = ensureImageTranslationRuntime();
            const store = worker.store(this.translationRuntime);
            const cached = new Map();
            for (const { logicalRelativePath } of this.snapshot.images) {
                const key = worker.cachedImageKey(store, logicalRelativePath);
                if (key) cached.set(logicalRelativePath, key);
            }
            this.cachedImages = cached;
        },
        async sendImage(logicalPath) {
            if (this.sendingImages.has(logicalPath)) return;
            this.sendingImages.add(logicalPath);
            try {
                await ensureImageTranslationRuntime().sendDumpImageToCache(
                    this.translationRuntime,
                    logicalPath
                );
                this.refreshCachedImages();
            } catch (error) {
                Alert.error('Could not send image to translation cache', error);
            } finally {
                this.sendingImages.delete(logicalPath);
            }
        },
        async exportImage(key) {
            if (this.exportingImages.has(key)) return;
            this.exportingImages.add(key);
            try {
                const worker = ensureImageTranslationRuntime();
                if (worker.resetting) throw new Error('Image cache maintenance is running');
                worker.store(this.translationRuntime);
                await this.imageExporter.sendImageToCache(this.getCacheRoot(), key);
                Alert.success('Image exported to file');
            } catch (error) {
                Alert.error('Could not export image', error);
            } finally {
                this.exportingImages.delete(key);
            }
        },
        changeShortcut(item, key) {
            try {
                this.shortcutApi.setShortcut(item.id, key);
            } catch (error) {
                Alert.error(error.message);
            }
            item.key = Key.fromKey(this.shortcutApi.getShortcut(item.id));
        },
        imageFolderLabel(folder) {
            const name = folder || 'Images without a folder';
            return this.snapshot ? name + ' (' + (this.imageCounts.get(folder) ?? 0) + ')' : name;
        },
        toggleFolder(folder, enabled) {
            const selection = this.visibleFolders.filter((value) => value !== folder);
            if (enabled) selection.push(folder);
            try {
                KEY_VALUE_STORAGE.setItem(FOLDERS_SETTING, selection);
                notifyRootWindowEvent(FOLDERS_CHANGED, selection);
            } catch (error) {
                Alert.error('Could not save visible image folders', error);
            }
        },
        confirmDeleteAll() {
            ConfirmDialog.show({
                message: 'Delete all dumps and their exported images?',
                actions: [
                    { label: 'Cancel', action: ConfirmDialog.close },
                    {
                        label: 'Delete all dumps',
                        icon: 'mdi-delete-outline',
                        color: 'error',
                        action: () => {
                            ConfirmDialog.close();
                            return this.deleteDumps(this.dumps);
                        },
                    },
                ],
            });
        },
        async deleteDumps(ids) {
            const pending = ids.filter((id) => !this.deleting.includes(id));
            this.deleting.push(...pending);
            try {
                await this.runtime.deleteDumps(pending);
            } catch (error) {
                Alert.error('Could not delete the selected dumps', error);
            } finally {
                this.deleting = this.deleting.filter((id) => !pending.includes(id));
            }
        },
        async copy(text) {
            try {
                await copyTextToClipboard(text, window);
            } catch (error) {
                Alert.error('Could not copy to clipboard', error);
            }
        },
    },
};
