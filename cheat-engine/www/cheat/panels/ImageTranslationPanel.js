import {
    recordImageRegionRemovals,
    summarizeImageConfidence,
} from '../js/ImageTranslationConfidence.js';
import TranslationConnection, { CONNECTION_CHANGED } from '../components/TranslationConnection.js';
import { ConfirmDialog } from '../js/DialogHelper.js';
import { onTranslateCacheRuntimeChanged } from '../js/TranslateCacheRuntime.js';
import { onImageExporterRuntimeUpdated } from '../js/ImageExporterRuntime.js';
import { ensureScreenDumpRuntime } from '../js/ScreenDumpRuntime.js';
import { getRootWindow, subscribeRootWindowEvent } from '../js/RootWindowState.js';
import { ensureTranslationRuntime } from '../js/translation-runtime/TranslationRuntime.js';
import {
    ensureImageTranslationRuntime,
    IMAGE_TRANSLATION_EVENT,
} from '../js/ImageTranslationRuntime.js';
import {
    imagePolygon,
    paintNumberedImageRegions,
    pickImageRegion,
    paintTranslatedImageRegions,
    resizeImageRectangle,
} from '../js/ImageTranslationGeometry.js';

const excludedFolders = new Set([
    'characters',
    'enemies',
    'faces',
    'parallaxes',
    'paralaxes',
    'particles',
    'sv_actors',
    'sv_enemies',
    'system',
    'tilesets',
]);

function imageTranslationPanel(cacheView) {
    return {
        components: { TranslationConnection },
        template: `
<v-card flat class="ma-0 pa-0 fill-height d-flex flex-column" style="min-height:0; overflow:hidden;" @keydown.stop @keydown.esc="cancelPolygon">
    <v-card-text v-if="!cacheView" class="pb-0" style="flex:0 0 auto;">
        <translation-connection always-configure />
    </v-card-text>
    <v-card-title>{{ cacheView ? 'Image Cache (' + cachedKeys.length + ')' : 'Image Translation' }}</v-card-title>
    <v-card-text v-if="!cacheView" style="min-height:0; overflow-y:auto;" @wheel.stop>
        <v-text-field v-model="python" label="PaddleOCR Python executable" :disabled="running" />
        <v-select v-model="model" :items="models" label="Paddle detector" :disabled="running" />
        <v-select v-model="device" :items="deviceOptions" label="Paddle device" :disabled="running" />
        <v-text-field v-model="minScore" type="number" min="0" max="1" step="0.01"
            label="Minimum detection score" :disabled="running" />
        <v-select :model-value="selectedFolders" :items="folderOptions" multiple
            label="Image folders" :disabled="running" :error-messages="folderSelectionError" @update:model-value="saveFolderSelection">
            <template #selection="{ index }">
                <span v-if="index === 0">{{ selectedFolders.length }} of {{ folderOptions.length }} selected</span>
            </template>
        </v-select>
        <v-switch v-model="repeatUntilSuccess" label="Repeat until success" density="compact"
            hide-details :disabled="running" />
        <p class="mb-3">Vision model: {{ visionModel || 'Select a model in translation settings' }} · {{ target }}</p>
        <v-btn color="primary" :disabled="running" @click="start">Start / Resume</v-btn>
        <v-btn class="ml-2" :disabled="!running" @click="stop">Stop</v-btn>
        <p role="status" class="mt-3">{{ message }}</p>
        <div v-for="item in recentProgress" :key="item.pass + ':' + item.key" class="text-caption py-1">
            Processing {{ item.index }}/{{ item.total }} · {{ item.key }} ·
            <template v-for="(label, index) in progressStages" :key="label">
                <span :class="item.stages[index] === 'active' ? 'text-primary' : ''"
                    :title="index === 1 && item.stages[index] === 'skipped' ? 'Reused saved regions. Paddle did not run for this image.' : undefined">
                    {{ label }} <span style="display:inline-block;width:1em;">
                        {{ stageSymbols[item.stages[index]] }}
                    </span>
                </span>
                <span v-if="index < progressStages.length - 1"> · </span>
            </template>
        </div>
        <p v-if="recentProgress.some(item => item.stages[1] === 'skipped')" class="text-caption mt-2">Detecting – means saved regions were reused.</p>
        <p v-if="lastFailure" class="text-caption mt-2">Last failure: {{ lastFailure }}</p>
    </v-card-text>
    <div v-if="cacheView" class="d-flex flex-wrap align-center ga-2 mx-4">
        <v-text-field v-model="imageSearch" label="Image name" density="compact" hide-details clearable
            style="flex: 2 1 16rem; min-width: 12rem;" />
        <v-text-field style="flex: 0 1 9rem; min-width: 8rem;" v-model="confidenceFilter" label="Confidence below" density="compact" hide-details inputmode="decimal"
            @keydown.up.prevent="stepConfidence('confidenceFilter', 1)" @keydown.down.prevent="stepConfidence('confidenceFilter', -1)" />
        <v-text-field style="flex: 0 1 10rem; min-width: 9rem;" v-model="warningThreshold" label="Warning threshold" density="compact" hide-details inputmode="decimal"
            @keydown.up.prevent="stepConfidence('warningThreshold', 1)" @keydown.down.prevent="stepConfidence('warningThreshold', -1)" />
        <v-checkbox v-model="unreadableOnly" label="Unreadable" density="compact" hide-details />
        <v-select v-model="viewMode" :items="viewModes" label="Region display" density="compact" hide-details />
        <v-btn size="small" :disabled="!undoHistory.length || imageBusy" @click="undo">Undo</v-btn>
        <v-btn size="small" @click="showConfidenceChart = true">Confidence chart</v-btn>
    </div>
    <v-dialog v-if="cacheView" v-model="showConfidenceChart" max-width="760">
        <v-card title="Paddle confidence outcomes">
            <v-card-text style="max-height:65vh;overflow:auto;">
                <p class="mb-2">LLM-proposed regions: {{ confidenceSummary.llmAdded }} · Manual removals: {{ removedSummary }}</p>
                <p v-if="!confidenceSummary.bins.length">No reviewed Paddle confidence scores yet. Reviewing saved regions with the LLM keeps their existing scores. Use Review image again to run Paddle and collect new scores.</p>
                <p v-else class="text-caption mb-2">Green: accepted · Red: rejected by LLM · Amber: unreadable · Purple: removed by user</p>
                <div v-for="bin in confidenceSummary.bins" :key="bin.score" class="d-flex align-center ga-2 py-1"
                    :title="bin.accepted + ' accepted, ' + bin.rejected + ' rejected, ' + bin.unreadable + ' unreadable, ' + bin.removed + ' removed by user'">
                    <span style="width:7em">{{ (bin.score / 100).toFixed(2) }}–{{ ((bin.score + 1) / 100).toFixed(2) }}</span>
                    <div class="d-flex" style="flex:1;height:14px;">
                        <span v-for="outcome in confidenceOutcomes" :key="outcome.key"
                            :style="{width: (bin[outcome.key] / bin.total * 100) + '%', background: outcome.color}"></span>
                    </div>
                    <span style="width:13em">{{ Math.round((bin.accepted + bin.removedAfterAcceptance) / bin.total * 100) }}% LLM accepted · n={{ bin.total }}</span>
                </div>
            </v-card-text>
            <v-card-actions><v-spacer /><v-btn @click="showConfidenceChart = false">Close</v-btn></v-card-actions>
        </v-card>
    </v-dialog>
    <v-card-text v-if="cacheView" class="d-flex" style="flex:1 1 0; min-height:0; overflow:hidden; gap:16px;">
        <nav ref="cacheTree" aria-label="Cached images" style="width:28%; min-height:0; overflow:auto;" @wheel.stop>
            <div v-for="row in rows" :key="row.key" :style="{paddingLeft: row.depth * 12 + 'px'}">
                <v-btn size="small" :variant="!row.folder && row.key === selectedKey ? 'tonal' : 'text'" :active="!row.folder && row.key === selectedKey"
                    :color="!row.folder && row.key === selectedKey ? 'primary' : undefined"
                    :aria-current="!row.folder && row.key === selectedKey ? 'true' : undefined"
                    @click="selectRow(row)">
                    {{ row.folder ? (isRowExpanded(row) ? '− ' : '+ ') : '' }}{{ row.name }}{{ row.folder ? ' (' + row.count + ')' : '' }}
                </v-btn>
            </div>
            <p v-if="!rows.length">{{ cachedKeys.length ? 'No cached images match the filters.' : 'No images in the translation cache.' }}</p>
        </nav>
        <section ref="cacheEditor" style="min-width:0; min-height:0; flex:1; overflow:auto;" @wheel.stop>
            <template v-if="current">
                <canvas :key="selectedKey" ref="preview" style="max-width:100%; height:auto; touch-action:none;"
                    @pointerdown="beginDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="cancelDrag"></canvas>
                <p v-if="imageBusy" class="text-caption mt-2">This image is in the active translation queue.</p>
                <div class="d-flex flex-wrap ga-2 my-2">
                    <v-btn size="small" :disabled="imageBusy" @click="addRectangle">Add rectangle</v-btn>
                    <v-btn size="small" :disabled="imageBusy" @click="beginPolygon">Add polygon</v-btn>
                    <v-btn v-if="polygonPoints" size="small" @click="cancelPolygon">Cancel polygon</v-btn>
                    <v-btn size="small" :disabled="!selectedBox || imageBusy" @click="removeBox">Delete region</v-btn>
                    <v-btn size="small" :disabled="!selectedBox || imageBusy" @click="markReview">Review again</v-btn>
                    <v-btn size="small" prepend-icon="mdi-rotate-left" :disabled="!selectedBox || imageBusy"
                        aria-label="Rotate 15 degrees left" @click="rotateBox(-1)">15° left</v-btn>
                    <v-btn size="small" prepend-icon="mdi-rotate-right" :disabled="!selectedBox || imageBusy"
                        aria-label="Rotate 15 degrees right" @click="rotateBox(1)">15° right</v-btn>
                </div>
                <v-select :model-value="selectedId" :items="boxOptions" label="Region" @update:model-value="selectBox" />
                <template v-if="selectedBox">
                    <label class="d-block text-body-2 mb-1" for="image-cache-source">Source text</label>
                    <v-textarea id="image-cache-source" :model-value="selectedBox.detectedText || ''"
                        variant="outlined" readonly auto-grow rows="1" />
                    <label class="d-block text-body-2 mb-1" for="image-cache-translation">Translation</label>
                    <v-textarea id="image-cache-translation" v-model="translationDraft"
                        variant="outlined" :disabled="imageBusy" auto-grow rows="1" @blur="saveTranslation" />
                    <p v-if="translationSaveError" role="alert" class="text-error text-caption">{{ translationSaveError }}</p>
                </template>
                <div class="d-flex flex-wrap ga-2 mt-4">
                    <v-btn size="small" :disabled="imageBusy || current.imageReviewStage === 'detect'"
                        title="Replace all regions with new Paddle detections"
                        @click="reviewImageAgain">Review image again</v-btn>
                    <v-btn size="small" color="error" :disabled="imageBusy"
                        @click="confirmDeleteImage">Delete from cache</v-btn>
                </div>
                <p v-if="current.imageReviewStage" class="text-caption mt-2">Full image review pending.</p>
            </template>
            <p role="status">{{ editorMessage }}</p>
        </section>
    </v-card-text>
</v-card>`,
        data() {
            return {
                cacheView,
                progressStages: ['Decoding', 'Detecting', 'LLM text detection and translation'],
                stageSymbols: { done: '✓', skipped: '–', failed: '×', active: '…', waiting: '' },
                imageSearch: '',
                searchCollapsed: new Set(),
                handledImageRequest: null,
                confidenceFilter: '',
                warningThreshold: '',
                unreadableOnly: false,
                viewMode: 'numbers',
                viewModes: [
                    { title: 'Hidden', value: 'hidden' },
                    { title: 'Numbers', value: 'numbers' },
                    { title: 'Preview', value: 'preview' },
                ],
                undoHistory: [],
                showConfidenceChart: false,
                confidenceOutcomes: [
                    { key: 'accepted', color: '#58aa70' },
                    { key: 'rejected', color: '#dd6565' },
                    { key: 'unreadable', color: '#e5aa51' },
                    { key: 'removed', color: '#9474dc' },
                ],
                python: '',
                model: 'PP-OCRv6_medium_det',
                folderOptions: [],
                selectedFolders: [],
                folderSelectionError: '',
                models: ['PP-OCRv6_medium_det', 'PP-OCRv5_server_det'],
                expanded: new Set(),
                selectedKey: '',
                selectedId: null,
                translationDraft: '',
                translationSaveError: '',
                polygonPoints: null,
                revision: 0,
                cachedKeys: [],
                legacyRecord: null,
                device: 'auto',
                minScore: 0.65,
                repeatUntilSuccess: false,
                deviceOptions: [
                    { title: 'Automatic', value: 'auto' },
                    { title: 'NVIDIA GPU', value: 'gpu:0' },
                    { title: 'CPU', value: 'cpu' },
                ],
                editorMessage: '',
            };
        },
        computed: {
            target() {
                this.revision;
                return this.runtime.targetLang;
            },
            visionModel() {
                this.revision;
                return this.runtime.aiSelectedModel;
            },
            running() {
                this.revision;
                return this.worker.status.running;
            },
            message() {
                this.revision;
                return this.worker.status.message;
            },
            recentProgress() {
                this.revision;
                return this.worker.status.recent || [];
            },
            confidenceLimit() {
                return this.parseConfidence(this.confidenceFilter);
            },
            warningLimit() {
                return this.parseConfidence(this.warningThreshold);
            },
            confidenceSummary() {
                this.revision;
                return summarizeImageConfidence(this.worker.store(this.runtime).entries.values());
            },
            removedSummary() {
                return (
                    Object.entries(this.confidenceSummary.removed)
                        .map(([origin, count]) => origin + ' ' + count)
                        .join(', ') || '0'
                );
            },
            lastFailure() {
                this.revision;
                return this.worker.status.lastFailure;
            },
            imageBusy() {
                this.revision;
                return (
                    !!this.selectedKey &&
                    this.worker.isImageBusy(this.worker.store(this.runtime), this.selectedKey)
                );
            },
            current() {
                this.revision;
                if (!this.selectedKey) return null;
                const record = this.worker.store(this.runtime).entries.get(this.selectedKey);
                return record?.cached ? record : this.legacyRecord;
            },
            selectedBox() {
                return this.current?.boxes.find(({ id }) => id === this.selectedId);
            },
            boxOptions() {
                return (this.current?.boxes || []).map(
                    ({ id, review, isLocked, isUnreadable, origin, confidence }) => ({
                        title:
                            '#' +
                            id +
                            (isLocked ? ' 🔒' : '') +
                            (origin === 'llm' ? ' 🤖' : '') +
                            (Number.isFinite(confidence) &&
                            this.warningLimit !== null &&
                            confidence < this.warningLimit
                                ? ' ⚠️'
                                : '') +
                            (Number.isFinite(confidence) ? ' · ' + confidence.toFixed(2) : '') +
                            (review ? ' · Review pending' : isUnreadable ? ' · Unreadable' : ''),
                        value: id,
                    })
                );
            },
            cacheTree() {
                const search = (this.imageSearch || '').trim().toLowerCase();
                const matching = search
                    ? this.cachedKeys.filter((key) =>
                          key
                              .slice(key.lastIndexOf('/') + 1)
                              .toLowerCase()
                              .includes(search)
                      )
                    : this.cachedKeys;
                const limit = this.confidenceLimit;
                if (limit === null && !this.unreadableOnly) return buildImageCacheTree(matching);
                this.revision;
                const { entries } = this.worker.store(this.runtime);
                const keys = matching.filter((key) => {
                    const boxes = entries.get(key)?.boxes || [];
                    return (
                        (limit === null ||
                            boxes.some(
                                ({ confidence }) =>
                                    Number.isFinite(confidence) && confidence < limit
                            )) &&
                        (!this.unreadableOnly || boxes.some(({ isUnreadable }) => isUnreadable))
                    );
                });
                return buildImageCacheTree(keys);
            },
            rows() {
                const rows = [];
                const visit = (nodes, depth) => {
                    for (const { children, ...node } of nodes) {
                        rows.push({ ...node, depth });
                        if (children && this.isRowExpanded(node)) visit(children, depth + 1);
                    }
                };
                visit(this.cacheTree, 0);
                return rows;
            },
        },
        props: { imageRequest: Object },
        watch: {
            imageSearch() {
                this.searchCollapsed.clear();
            },
            viewMode() {
                this.draw();
            },
            warningLimit() {
                this.draw();
            },
        },
        created() {
            this.runtime = ensureTranslationRuntime();
            this.worker = ensureImageTranslationRuntime();
            const { settings } = this.worker.store(this.runtime);
            this.python = this.worker.defaultPython(settings.python);
            this.model = settings.model || this.model;
            this.device = settings.device || this.device;
            this.minScore = settings.minScore ?? this.minScore;
            this.repeatUntilSuccess = Boolean(settings.repeatUntilSuccess);
            if (!cacheView) {
                this.unsubscribeConnection = subscribeRootWindowEvent(CONNECTION_CHANGED, () => {
                    this.revision++;
                });
                this.folderOptions = [
                    ...ensureScreenDumpRuntime()
                        .listImageFolders()
                        .map((folder) => ({ title: folder, value: folder })),
                    { title: 'Images directly in img', value: '' },
                ];
                this.restoreFolderSelection();
                this.unsubscribeLanguage = onTranslateCacheRuntimeChanged(() => {
                    if (this.folderSelectionLanguage !== this.runtime.targetLang) {
                        this.restoreFolderSelection();
                    }
                });
            } else {
                this.$watch('selectedBox', (next, previous) => {
                    if (next?.id !== previous?.id || next?.translation !== previous?.translation) {
                        this.translationDraft = next?.translation || '';
                    }
                });
                this.restoreCacheView();
                this.unsubscribeExport = onImageExporterRuntimeUpdated(({ reason }) => {
                    if (['image-sent', 'image-removed', 'completed'].includes(reason))
                        this.refreshCache();
                });
                this.unsubscribeLanguage = onTranslateCacheRuntimeChanged(() => {
                    if (this.cachedLanguage !== this.runtime.targetLang) {
                        this.rememberCacheView();
                        this.restoreCacheView();
                    }
                });
            }
            this.unsubscribe = subscribeRootWindowEvent(
                IMAGE_TRANSLATION_EVENT,
                ({ cacheChanged }) => {
                    this.revision++;
                    if (cacheView && cacheChanged) this.refreshCache();
                    this.$nextTick(() => this.draw());
                }
            );
        },
        activated() {
            if (cacheView) this.openRequestedImage();
        },
        beforeUnmount() {
            if (cacheView) {
                this.saveTranslation();
                this.rememberCacheView();
            }
            this.unsubscribeConnection?.();
            this.unsubscribe?.();
            this.unsubscribeExport?.();
            this.unsubscribeLanguage?.();
        },
        methods: {
            restoreFolderSelection() {
                const { selectedFolders } = this.worker.store(this.runtime).settings;
                const available = this.folderOptions.map(({ value }) => value);
                this.selectedFolders = Array.isArray(selectedFolders)
                    ? selectedFolders.filter((folder) => available.includes(folder))
                    : available.filter((value) => {
                          const folder = value.toLowerCase();
                          return !folder.startsWith('battlebacks') && !excludedFolders.has(folder);
                      });
                this.folderSelectionLanguage = this.runtime.targetLang;
                this.folderSelectionError = '';
            },
            saveFolderSelection(folders) {
                try {
                    const store = this.worker.store(this.runtime);
                    this.worker.saveSettings(store, {
                        ...store.settings,
                        selectedFolders: [...folders],
                    });
                    this.selectedFolders = folders;
                    this.folderSelectionError = '';
                } catch (error) {
                    this.folderSelectionError = error.message;
                }
            },
            saveSettings() {
                const store = this.worker.store(this.runtime);
                this.worker.saveSettings(store, {
                    ...store.settings,
                    python: this.python.trim(),
                    model: this.model,
                    device: this.device,
                    minScore: this.minScore === '' ? NaN : Number(this.minScore),
                    repeatUntilSuccess: this.repeatUntilSuccess,
                });
            },
            async start() {
                try {
                    this.saveSettings();
                    await this.worker.start(this.runtime, {
                        python: this.python.trim(),
                        model: this.model,
                        device: this.device,
                        minScore: this.minScore === '' ? NaN : Number(this.minScore),
                        repeatUntilSuccess: this.repeatUntilSuccess,
                        folders: [...this.selectedFolders],
                    });
                } catch (error) {
                    this.worker.updateStatus({ running: false, message: error.message });
                }
            },
            stop() {
                this.worker.stop();
            },
            parseConfidence(value) {
                if (!value?.trim()) return null;
                const score = Number(value.replace(',', '.'));
                return score >= 0 && score <= 1 ? score : null;
            },
            stepConfidence(field, direction) {
                const current = this.parseConfidence(this[field]);
                const stepped =
                    current === null
                        ? direction > 0
                            ? 0
                            : 100
                        : Math.round(current * 100) + direction;
                this[field] = (Math.min(100, Math.max(0, stepped)) / 100).toFixed(2);
            },
            rememberUndo(entry) {
                this.undoHistory = [...this.undoHistory.slice(-9), entry];
            },
            async undo() {
                const entry = this.undoHistory[this.undoHistory.length - 1];
                if (!entry || this.imageBusy) return;
                const store = this.worker.store(this.runtime);
                try {
                    if (entry.png) await this.worker.cacheImage(store, entry.key, entry.png);
                    this.worker.saveImageEdits(store, entry.key, entry.record);
                    this.revision++;
                    this.undoHistory.pop();
                    if (this.selectedKey !== entry.key) {
                        this.selectRow(
                            { key: entry.key },
                            { region: entry.region, editorScroll: 0 },
                            true
                        );
                    } else {
                        this.selectBox(entry.region);
                    }
                    this.editorMessage = '';
                } catch (error) {
                    this.editorMessage = error.message;
                }
            },
            isRowExpanded(row) {
                if (this.imageSearch?.trim() && !row.key.startsWith('\0'))
                    return !this.searchCollapsed.has(row.key);
                return this.expanded.has(row.key);
            },
            openRequestedImage() {
                const request = this.imageRequest;
                if (!request || request === this.handledImageRequest) return;
                this.handledImageRequest = request;
                this.refreshCache();
                if (!this.cachedKeys.includes(request.key)) return;

                const find = (nodes) => {
                    for (const node of nodes) {
                        if (node.key === request.key) return [];
                        const chain = node.children && find(node.children);
                        if (chain) return [node.key, ...chain];
                    }
                    return null;
                };
                let parents = find(this.cacheTree);
                if (!parents) {
                    this.imageSearch = '';
                    this.confidenceFilter = '';
                    this.unreadableOnly = false;
                    parents = find(this.cacheTree);
                }
                for (const key of parents || []) {
                    this.expanded.add(key);
                    this.searchCollapsed.delete(key);
                }
                this.selectRow({ key: request.key });
                this.$nextTick(() => {
                    this.$refs.cacheTree
                        ?.querySelector('[aria-current="true"]')
                        ?.scrollIntoView({ block: 'nearest' });
                });
            },
            rememberCacheView() {
                if (!this.cacheViewStore) return;
                this.cacheViewStore.editorView = {
                    expanded: [...this.expanded],
                    viewMode: this.viewMode,
                    imageSearch: this.imageSearch,
                    confidenceFilter: this.confidenceFilter,
                    warningThreshold: this.warningThreshold,
                    unreadableOnly: this.unreadableOnly,
                    undoHistory: this.undoHistory,
                    key: this.selectedKey,
                    region: this.selectedId,
                    treeScroll: this.$refs.cacheTree?.scrollTop ?? 0,
                    editorScroll: this.$refs.cacheEditor?.scrollTop ?? 0,
                };
            },
            restoreCacheView() {
                this.cacheViewStore = this.worker.store(this.runtime);
                const view = this.cacheViewStore.editorView;
                this.expanded = new Set(view?.expanded);
                this.viewMode = view?.viewMode || 'numbers';
                this.imageSearch = view?.imageSearch || '';
                this.confidenceFilter = view?.confidenceFilter || '';
                this.warningThreshold = view?.warningThreshold || '';
                this.unreadableOnly = !!view?.unreadableOnly;
                this.undoHistory = view?.undoHistory || [];
                this.selectedKey = '';
                this.selectedId = null;
                this.sourcePreview = null;
                this.legacyRecord = null;
                this.polygonPoints = null;
                this.refreshCache();
                if (view?.key && this.cachedKeys.includes(view.key)) {
                    this.selectRow({ key: view.key }, view, true);
                }
                this.$nextTick(() => {
                    if (this.$refs.cacheTree)
                        this.$refs.cacheTree.scrollTop = view?.treeScroll ?? 0;
                });
            },
            refreshCache() {
                this.cachedLanguage = this.runtime.targetLang;
                this.cachedKeys = this.worker.listCachedImages(this.worker.store(this.runtime));
                if (this.selectedKey && !this.cachedKeys.includes(this.selectedKey)) {
                    this.selectedKey = '';
                    this.selectedId = null;
                    this.sourcePreview = null;
                    this.legacyRecord = null;
                    this.polygonPoints = null;
                }
            },
            reviewImageAgain() {
                try {
                    const store = this.worker.store(this.runtime);
                    const snapshot = {
                        key: this.selectedKey,
                        record: this.current,
                        region: this.selectedId,
                    };
                    this.worker.queueImageReview(store, this.selectedKey, this.current);
                    this.rememberUndo(snapshot);
                    this.editorMessage = 'Image queued for Paddle and LLM review.';
                } catch (error) {
                    this.editorMessage = error.message;
                }
            },
            confirmDeleteImage() {
                const key = this.selectedKey;
                const store = this.worker.store(this.runtime);
                ConfirmDialog.show({
                    message: 'Delete this image and all its regions from the translation cache?',
                    actions: [
                        { label: 'Cancel', action: ConfirmDialog.close },
                        {
                            label: 'Delete from cache',
                            color: 'error',
                            action: () => {
                                ConfirmDialog.close();
                                try {
                                    const record = store.entries.get(key) || this.current;
                                    const png = this.worker.readCachedImage(store, key);
                                    const region = this.selectedId;
                                    this.worker.deleteCachedImage(store, key);
                                    this.rememberUndo({ key, record, png, region });
                                    this.refreshCache();
                                    this.editorMessage = 'Image removed from the cache.';
                                } catch (error) {
                                    this.editorMessage = error.message;
                                }
                            },
                        },
                    ],
                });
            },
            selectRow(row, view, preserveHistory = false) {
                if (row.folder) {
                    const state =
                        this.imageSearch?.trim() && !row.key.startsWith('\0')
                            ? this.searchCollapsed
                            : this.expanded;
                    if (state.has(row.key)) state.delete(row.key);
                    else state.add(row.key);
                    return;
                }
                if (!preserveHistory && this.selectedKey !== row.key) this.undoHistory = [];
                this.polygonPoints = null;
                this.sourcePreview = null;
                this.legacyRecord = null;
                this.selectedKey = row.key;
                const boxes = this.current?.boxes || [];
                const region = boxes.some(({ id }) => id === view?.region)
                    ? view.region
                    : boxes[0]?.id;
                this.selectBox(region ?? null);
                this.editorMessage = '';
                const image = new (getRootWindow().Image)();
                image.onload = () => {
                    if (this.selectedKey !== row.key) return;
                    this.sourcePreview = image;
                    if (!this.current) {
                        this.legacyRecord = {
                            cached: true,
                            baseFromCache: true,
                            width: image.naturalWidth,
                            height: image.naturalHeight,
                            boxes: [],
                        };
                    }
                    this.$nextTick(() => {
                        this.draw();
                        if (view && this.selectedKey === row.key && this.$refs.cacheEditor) {
                            this.$refs.cacheEditor.scrollTop = view.editorScroll;
                        }
                    });
                };
                try {
                    image.src = this.worker.preview(this.worker.store(this.runtime), row.key);
                } catch (error) {
                    this.editorMessage = error.message;
                }
            },
            draw() {
                const canvas = this.$refs.preview;
                if (!canvas || !this.sourcePreview || !this.current) return;
                canvas.width = this.current.width;
                canvas.height = this.current.height;
                const context = canvas.getContext('2d');
                context.drawImage(this.sourcePreview, 0, 0);
                if (this.viewMode === 'hidden') return;
                if (this.viewMode === 'preview') {
                    const store = this.worker.store(this.runtime);
                    paintTranslatedImageRegions(
                        context,
                        this.worker.resolveImageBoxes(store, this.current),
                        store.settings.mode,
                        store.settings.outlineWidth
                    );
                    return;
                }
                const boxes = this.current.boxes.map((box) =>
                    box.id === this.drag?.id ? { ...box, polygon: this.drag.polygon } : box
                );
                paintNumberedImageRegions(context, boxes, {
                    selectedId: this.selectedId,
                    translucent: true,
                    warningThreshold: this.warningLimit,
                });
                const polygon =
                    this.polygonPoints || this.drag?.polygon || this.selectedBox?.polygon;
                if (this.polygonPoints?.length) {
                    context.beginPath();
                    this.polygonPoints.forEach(([x, y], i) =>
                        i ? context.lineTo(x, y) : context.moveTo(x, y)
                    );
                    context.strokeStyle = '#fff';
                    context.lineWidth = 2;
                    context.stroke();
                }
                if (!polygon) return;
                const size = Math.max(3, canvas.width / 180);
                context.fillStyle = '#fff';
                for (const [x, y] of polygon)
                    context.fillRect(x - size / 2, y - size / 2, size, size);
            },
            selectBox(id) {
                this.selectedId = id;
                this.translationSaveError = '';
                this.translationDraft = this.selectedBox?.translation || '';
                this.draw();
            },
            save(boxes, previousRegion = this.selectedId) {
                if (this.imageBusy) return;
                const snapshot = {
                    key: this.selectedKey,
                    record: this.current,
                    region: previousRegion,
                };
                this.worker.saveImageEdits(this.worker.store(this.runtime), this.selectedKey, {
                    ...this.current,
                    boxes,
                    confidenceStats: recordImageRegionRemovals(this.current, boxes),
                });
                this.rememberUndo(snapshot);
                this.revision++;
                this.draw();
            },
            addRectangle() {
                this.viewMode = 'numbers';
                const { width, height } = this.current;
                this.cancelPolygon();
                this.addBox('rectangle', [
                    [width * 0.35, height * 0.4],
                    [width * 0.65, height * 0.4],
                    [width * 0.65, height * 0.6],
                    [width * 0.35, height * 0.6],
                ]);
            },
            beginPolygon() {
                this.viewMode = 'numbers';
                this.polygonPoints = [];
                this.editorMessage = 'Click four corners in order.';
                this.draw();
            },
            cancelPolygon() {
                if (!this.polygonPoints) return;
                this.polygonPoints = null;
                this.editorMessage = '';
                this.draw();
            },
            addBox(shape, points) {
                try {
                    const { width, height, boxes } = this.current;
                    const polygon = imagePolygon(points, width, height);
                    const previousRegion = this.selectedId;
                    this.selectedId = Math.max(0, ...boxes.map(({ id }) => id)) + 1;
                    this.save(
                        [
                            ...boxes,
                            {
                                id: this.selectedId,
                                review: true,
                                isLocked: true,
                                origin: 'human',
                                shape,
                                polygon,
                            },
                        ],
                        previousRegion
                    );
                    this.editorMessage = '';
                } catch (error) {
                    this.editorMessage = error.message;
                    this.draw();
                }
            },
            removeBox() {
                const previousRegion = this.selectedId;
                const boxes = this.current.boxes.filter(({ id }) => id !== this.selectedId);
                this.selectedId = boxes[0]?.id ?? null;
                this.save(boxes, previousRegion);
            },
            markReview() {
                this.save(
                    this.current.boxes.map((box) =>
                        box.id === this.selectedId ? { ...box, review: true } : box
                    )
                );
            },
            changePolygon(polygon) {
                try {
                    const normalized = imagePolygon(
                        polygon,
                        this.current.width,
                        this.current.height
                    );
                    this.save(
                        this.current.boxes.map((box) =>
                            box.id === this.selectedId
                                ? { ...box, polygon: normalized, isLocked: true }
                                : box
                        )
                    );
                    this.editorMessage = '';
                } catch (error) {
                    this.editorMessage = error.message;
                    this.draw();
                }
            },
            saveTranslation() {
                const box = this.selectedBox;
                if (!box || this.imageBusy) return;
                const translation = this.translationDraft;
                const hasText = Boolean(translation.trim());
                if (translation === (box.translation || '')) return;
                try {
                    this.save(
                        this.current.boxes.map((region) =>
                            region.id === box.id
                                ? {
                                      ...region,
                                      translation,
                                      isLocked: true,
                                      ...(hasText && region.isUnreadable
                                          ? { isUnreadable: false }
                                          : {}),
                                  }
                                : region
                        )
                    );
                    this.translationSaveError = '';
                } catch (error) {
                    this.translationSaveError = error.message;
                }
            },
            rotateBox(direction) {
                const polygon = this.selectedBox.polygon;
                const cx = polygon.reduce((sum, [x]) => sum + x, 0) / 4;
                const cy = polygon.reduce((sum, [, y]) => sum + y, 0) / 4;
                const angle = (direction * Math.PI) / 12;
                this.changePolygon(
                    polygon.map(([x, y]) => [
                        cx + (x - cx) * Math.cos(angle) - (y - cy) * Math.sin(angle),
                        cy + (x - cx) * Math.sin(angle) + (y - cy) * Math.cos(angle),
                    ])
                );
            },
            pointer(event) {
                const canvas = this.$refs.preview;
                const rect = canvas.getBoundingClientRect();
                return [
                    ((event.clientX - rect.left) * canvas.width) / rect.width,
                    ((event.clientY - rect.top) * canvas.height) / rect.height,
                ];
            },
            beginDrag(event) {
                if (this.imageBusy || !this.current || this.viewMode !== 'numbers') return;
                const [x, y] = this.pointer(event);
                if (this.polygonPoints) {
                    this.polygonPoints.push([x, y]);
                    if (this.polygonPoints.length === 4) {
                        const points = this.polygonPoints;
                        this.polygonPoints = null;
                        this.addBox('polygon', points);
                    } else {
                        this.draw();
                    }
                    return;
                }
                const threshold = (this.current.width / this.$refs.preview.clientWidth) * 10;
                const vertex =
                    this.selectedBox?.polygon.findIndex(
                        ([px, py]) => Math.hypot(x - px, y - py) <= threshold
                    ) ?? -1;
                const box =
                    vertex >= 0
                        ? this.selectedBox
                        : pickImageRegion(
                              this.$refs.preview.getContext('2d'),
                              this.current.boxes,
                              this.selectedBox,
                              x,
                              y
                          );
                if (!box) return;
                if (box.id !== this.selectedId) this.selectBox(box.id);
                this.drag = {
                    id: box.id,
                    vertex,
                    start: [x, y],
                    original: box.polygon,
                    polygon: box.polygon,
                };
                event.currentTarget.setPointerCapture(event.pointerId);
            },
            moveDrag(event) {
                if (!this.drag) return;
                const [x, y] = this.pointer(event);
                const { original, vertex, start } = this.drag;
                const { width, height } = this.current;
                if (vertex >= 0 && this.selectedBox.shape === 'rectangle') {
                    this.drag.polygon = resizeImageRectangle(
                        original,
                        vertex,
                        [x, y],
                        width,
                        height
                    );
                } else if (vertex >= 0) {
                    this.drag.polygon = original.map((point, index) =>
                        index === vertex
                            ? [Math.min(width, Math.max(0, x)), Math.min(height, Math.max(0, y))]
                            : point
                    );
                } else {
                    const xs = original.map(([px]) => px);
                    const ys = original.map(([, py]) => py);
                    const dx = Math.max(
                        -Math.min(...xs),
                        Math.min(width - Math.max(...xs), x - start[0])
                    );
                    const dy = Math.max(
                        -Math.min(...ys),
                        Math.min(height - Math.max(...ys), y - start[1])
                    );
                    this.drag.polygon = original.map(([px, py]) => [px + dx, py + dy]);
                }
                this.draw();
            },
            endDrag() {
                if (!this.drag) return;
                const { original, polygon } = this.drag;
                this.drag = null;
                if (original !== polygon) this.changePolygon(polygon);
            },
            cancelDrag() {
                this.drag = null;
                this.draw();
            },
        },
    };
}

const IMAGE_CACHE_GROUP_SIZE = 50;
const imageNameOrder = new Intl.Collator('en', { numeric: true, sensitivity: 'base' });

export function buildImageCacheTree(keys) {
    const root = { key: '', folders: new Map(), images: [] };
    for (const key of keys) {
        const parts = key.split('/');
        const name = parts.pop();
        let parent = root;
        for (const part of parts) {
            if (!parent.folders.has(part)) {
                const path = parent.key ? parent.key + '/' + part : part;
                parent.folders.set(part, {
                    key: path,
                    name: part,
                    count: 0,
                    folders: new Map(),
                    images: [],
                });
            }
            parent = parent.folders.get(part);
            parent.count++;
        }
        parent.images.push({ key, name, folder: false });
    }

    const orderByName = (left, right) =>
        imageNameOrder.compare(left.name, right.name) || left.key.localeCompare(right.key);
    const childrenOf = ({ key, folders, images }) => {
        const nodes = [...folders.values()].sort(orderByName).map((folder) => ({
            key: folder.key,
            name: folder.name,
            count: folder.count,
            folder: true,
            children: childrenOf(folder),
        }));
        images.sort(orderByName);
        if (images.length <= IMAGE_CACHE_GROUP_SIZE) return nodes.concat(images);
        for (let start = 0; start < images.length; start += IMAGE_CACHE_GROUP_SIZE) {
            const children = images.slice(start, start + IMAGE_CACHE_GROUP_SIZE);
            const first = children[0];
            const last = children[children.length - 1];
            nodes.push({
                key: '\0' + key + '/' + first.name,
                name: first === last ? first.name : first.name + ' – ' + last.name,
                count: children.length,
                folder: true,
                children,
            });
        }
        return nodes;
    };
    return childrenOf(root);
}

export const ImageTranslationPanel = imageTranslationPanel(false);
export const ImageCachePanel = imageTranslationPanel(true);
