import { imageRegionLock } from '../js/ImageOcrReview.js';
import { blockTranslationForServerError } from '../js/translation-runtime/TranslationServerStatus.js';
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
    DEFAULT_IMAGE_LOCKED_THRESHOLD,
} from '../js/ImageTranslationRuntime.js';
import {
    imagePolygon,
    paintNumberedImageRegions,
    pickImageRegion,
    paintTranslatedImageRegions,
    resizeImageRectangle,
} from '../js/ImageTranslationGeometry.js';

const excludedFolders = new Set([
    'animations',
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
<v-card flat class="ma-0 pa-0 fill-height" :class="cacheView ? 'd-flex flex-column' : 'overflow-y-auto'"
    :style="cacheView ? 'min-height:0; overflow:hidden;' : ''" @wheel.stop @keydown.stop @keydown.esc="cancelPolygon">
    <v-card-text v-if="!cacheView" class="pb-0" style="flex:0 0 auto;">
        <translation-connection always-configure />
    </v-card-text>
    <v-card-title>{{ cacheView ? 'Image Cache (' + cachedKeys.length + ')' : 'Image Translation' }}</v-card-title>
    <v-card-text v-if="!cacheView">
        <v-text-field v-model="python" label="PaddleOCR Python executable" :disabled="running" />
        <v-select v-model="model" :items="models" label="Paddle detector" :disabled="running" />
        <v-select v-model="device" :items="deviceOptions" label="Paddle device" :disabled="running" />
        <div class="d-flex flex-wrap ga-3">
        <v-text-field v-model="minScore" type="number" min="0" max="1" step="0.01"
            label="Minimum detection score" :disabled="running" style="flex: 1 1 12rem;" />
        <v-text-field v-model="lockedThreshold" type="number" min="0" max="1" step="0.01"
            label="Locked threshold" :disabled="running" style="flex: 1 1 12rem;" />
        </div>
        <v-select :model-value="selectedFolders" :items="folderOptions" multiple
            label="Image folders" :disabled="running" :error-messages="folderSelectionError" @update:model-value="saveFolderSelection">
            <template #selection="{ index }">
                <span v-if="index === 0">{{ selectedFolders.length }} of {{ folderOptions.length }} selected</span>
            </template>
        </v-select>
        <v-switch v-model="removeNumberOnly" label="Remove number-only groups" density="compact"
            hide-details :disabled="running" @update:model-value="saveSettings" />
        <v-switch v-model="allowLlmSections" label="Allow LLM to create sections" density="compact"
            hide-details :disabled="running" @update:model-value="saveSettings" />
        <v-switch v-model="repeatUntilSuccess" label="Repeat until success" density="compact"
            hide-details :disabled="running" />
        <p class="mb-3">Vision model: {{ visionModel || 'Select a model in translation settings' }} · {{ target }}</p>
        <v-btn color="primary" :disabled="running || clearingCache" @click="start">Start / Resume</v-btn>
        <v-btn class="ml-2" :disabled="!running" @click="stop">Stop</v-btn>
        <v-btn class="ml-2" color="error" variant="outlined" :disabled="running || clearingCache"
            @click="confirmClearImageCache">Clear image cache</v-btn>
        <p role="status" class="mt-3">{{ message }}</p>
        <div v-for="item in recentProgress" :key="item.pass + ':' + (item.taskId || item.key)" class="text-caption py-1">
            Processing {{ item.index }}/{{ item.total }} · {{ item.key }} ·
            <template v-for="(label, index) in progressStages" :key="label">
                <span :class="item.stages[index] === 'active' ? 'text-primary' : ''"
                    :title="item.stages[index] === 'reused' ? 'Reused saved regions. Paddle did not run for this image.' : undefined">
                    {{ label }} <span style="display:inline-block;width:1em;">
                        <v-icon v-if="item.stages[index] === 'reused'"
                            icon="mdi-recycle" size="x-small" role="img" aria-label="Saved regions reused" />
                        <template v-else>{{ stageSymbols[item.stages[index]] }}</template>
                    </span>
                </span>
                <span v-if="index < progressStages.length - 1"> · </span>
            </template>
        </div>
        <p v-if="lastFailure" class="text-caption mt-2">Last failure: {{ lastFailure }}</p>
    </v-card-text>
    <div v-if="cacheView" class="d-flex flex-wrap align-center ga-2 mx-4">
        <v-text-field v-model="imageSearch" label="Image name" density="compact" hide-details clearable
            style="flex: 2 1 16rem; min-width: 12rem;" />
        <v-text-field style="flex: 0 1 9rem; min-width: 8rem;" v-model="confidenceFilter" label="Confidence below" density="compact" hide-details inputmode="decimal"
            @keydown.up.prevent="stepConfidence('confidenceFilter', 1)" @keydown.down.prevent="stepConfidence('confidenceFilter', -1)" />
        <v-text-field style="flex: 0 1 10rem; min-width: 9rem;" v-model="warningThreshold" label="Warning threshold" density="compact" hide-details inputmode="decimal"
            @keydown.up.prevent="stepConfidence('warningThreshold', 1)" @keydown.down.prevent="stepConfidence('warningThreshold', -1)" />
        <v-select v-model="acceptanceFilter" :items="acceptanceOptions" label="Image acceptance"
            density="compact" hide-details />
        <v-btn size="small" :variant="bulkMode ? 'tonal' : 'text'" :aria-pressed="bulkMode"
            @click="toggleBulkMode">Bulk</v-btn>
        <v-checkbox v-model="unreadableOnly" label="Unreadable" density="compact" hide-details />
        <v-checkbox v-model="llmCreatedOnly" label="LLM created" density="compact" hide-details />
        <v-btn-toggle v-model="viewMode" mandatory density="compact" color="primary" aria-label="Region display">
            <v-btn v-for="mode in viewModes" :key="mode.value" :value="mode.value" size="small">{{ mode.title }}</v-btn>
        </v-btn-toggle>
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
        <div class="d-flex flex-column" style="width:28%; min-width:0; min-height:0;">
            <nav ref="cacheTree" aria-label="Cached images" style="flex:1 1 0; min-height:0; overflow-y:auto; overflow-x:hidden;" @wheel.stop>
                <div v-for="row in rows" :key="row.key" class="d-flex align-center" :style="{paddingLeft: row.depth * 12 + 'px'}">
                    <v-checkbox-btn v-if="bulkMode && !row.folder" density="compact" style="flex:none;"
                        :model-value="bulkSelection.has(row.key)" :aria-label="'Select ' + row.name"
                        @update:model-value="setBulkSelection(row.key, $event)" />
                    <v-btn size="small" :variant="!row.folder && row.key === selectedKey ? 'tonal' : 'text'" :active="!row.folder && row.key === selectedKey"
                        :color="!row.folder && row.key === selectedKey ? 'primary' : undefined"
                        :aria-current="!row.folder && row.key === selectedKey ? 'true' : undefined"
                        style="flex-shrink:1; min-width:0; max-width:100%; overflow:hidden; grid-template-columns:auto minmax(0, 1fr) auto;" :title="row.name" @click="selectRow(row)">
                        <span class="text-truncate" style="min-width:0;">
                            {{ row.folder ? (isRowExpanded(row) ? '− ' : '+ ') : '' }}{{ row.name }}{{ row.folder ? ' (' + row.count + ')' : '' }}
                        </span>
                        <v-icon v-if="!row.folder && isImageAccepted(row.key)" icon="mdi-check" color="success"
                            size="small" class="ms-1" role="img" aria-label="Accepted" />
                    </v-btn>
                    <v-btn v-if="row.folder && !row.synthetic"
                        icon="mdi-delete-outline" size="x-small" color="error" variant="outlined" style="flex:none;"
                        :title="'Delete cached images in ' + row.name"
                        :aria-label="'Delete cached images in ' + row.name"
                        @click.stop="confirmDeleteFolder(row)" />
                </div>
                <p v-if="!rows.length">{{ cachedKeys.length ? 'No cached images match the filters.' : 'No images in the translation cache.' }}</p>
            </nav>
            <div v-if="bulkMode && bulkSelection.size" class="d-flex flex-wrap ga-2 pt-2" style="flex:none">
                <v-btn size="small" color="success" @click="confirmBulkAction('accept')">Accept selected</v-btn>
                <v-btn size="small" color="error" variant="outlined" @click="confirmBulkAction('delete')">Delete selected</v-btn>
            </div>
        </div>
        <section ref="cacheEditor" style="min-width:0; min-height:0; flex:1; overflow-y:scroll; overflow-x:hidden;" @wheel.stop>
            <template v-if="current">
                <div class="d-flex flex-wrap ga-2 mb-2">
                    <v-btn size="small" :disabled="imageBusy || current.imageReviewStage === 'detect'"
                        title="Replace all regions with new Paddle detections"
                        @click="reviewImageAgain">Review image again</v-btn>
                    <v-btn v-if="!current.accepted" size="small" color="success" :disabled="imageBusy"
                        @click="setAccepted(true)">Accept</v-btn>
                    <span v-else class="d-inline-flex align-center ga-1">
                        <v-icon icon="mdi-checkbox-marked" color="success" size="small" aria-hidden="true" />
                        Accepted
                        <v-btn icon="mdi-close" size="x-small" variant="text" aria-label="Revoke acceptance"
                            title="Revoke acceptance" :disabled="imageBusy" @click="setAccepted(false)" />
                    </span>
                    <v-btn size="small" class="ms-auto" color="error" variant="outlined" :disabled="imageBusy"
                        @click="confirmDeleteImage">Delete from cache</v-btn>
                </div>
                <p v-if="current.imageReviewStage" class="text-caption mt-2">Full image review pending.</p>
                <div :ref="observePreview" :style="{ width: 'min(100%, ' + current.width + 'px)' }" style="overflow:hidden;"
                    @wheel.stop.prevent="wheelZoom">
                    <canvas :key="selectedKey" ref="preview" :width="current.width" :height="current.height"
                        :style="{ transform: previewTransform, cursor: panDrag ? 'grabbing' : imageZoom > 1 ? 'grab' : undefined }"
                        style="display:block; width:100%; height:auto; touch-action:none; transform-origin:0 0;"
                        @pointerdown="beginDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointercancel="cancelDrag"></canvas>
                </div>
                <p v-if="imageBusy" class="text-caption mt-2">This image is in the active translation queue.</p>
                <div class="d-flex flex-wrap ga-2 my-2">
                    <v-text-field v-model="newRegionId" label="New region ID" placeholder="Automatic"
                        type="number" min="1" step="1" density="compact" hide-details
                        :disabled="imageBusy" style="max-width: 9rem;" />
                    <v-btn size="small" :disabled="imageBusy" @click="addRectangle">Add rectangle</v-btn>
                    <v-btn size="small" :disabled="imageBusy" @click="beginPolygon">Add polygon</v-btn>
                    <v-btn v-if="polygonPoints" size="small" @click="cancelPolygon">Cancel polygon</v-btn>
                    <v-btn size="small" prepend-icon="mdi-rotate-left" :disabled="!selectedBox || imageBusy"
                        aria-label="Rotate 15 degrees left" @click="rotateBox(-1)">15° left</v-btn>
                    <v-btn size="small" prepend-icon="mdi-rotate-right" :disabled="!selectedBox || imageBusy"
                        aria-label="Rotate 15 degrees right" @click="rotateBox(1)">15° right</v-btn>
                    <div class="d-inline-flex align-center ga-1" role="group" aria-label="Image zoom">
                        <v-icon icon="mdi-magnify" size="small" aria-hidden="true" />
                        <v-btn icon="mdi-minus" size="x-small" variant="text" aria-label="Zoom out"
                            :disabled="imageZoom <= 0.25" @click="zoomPreview(0.8)" />
                        <span class="text-body-2 text-center" style="min-width:3.5em;">{{ zoomPercent }}%</span>
                        <v-btn icon="mdi-plus" size="x-small" variant="text" aria-label="Zoom in"
                            :disabled="imageZoom >= 16" @click="zoomPreview(1.25)" />
                        <v-btn icon="mdi-restore" size="x-small" variant="text" title="Reset zoom to fit"
                            aria-label="Reset zoom to fit" @click="resetPreviewZoom" />
                    </div>
                </div>
                <v-select :model-value="selectedId" :items="boxOptions" label="Region" @update:model-value="selectBox" />
                <template v-if="selectedBox">
                    <div class="d-flex ga-2 align-start">
                        <v-textarea :model-value="editingRegionKey ? regionKeyDraft : selectedBox.detectedText"
                            label="Key" variant="outlined" :readonly="!editingRegionKey" :disabled="imageBusy"
                            auto-grow :rows="textRows(editingRegionKey ? regionKeyDraft : selectedBox.detectedText)"
                            style="flex: 1; min-width: 0;" @update:model-value="regionKeyDraft = $event"
                            @keydown.esc.stop="editingRegionKey = false" />
                        <v-btn v-if="editingRegionKey" icon="mdi-check" color="success" variant="text"
                            aria-label="Save key" title="Save key" :disabled="imageBusy" @click="saveRegionKey" />
                        <v-btn v-else icon="mdi-pencil" variant="text" aria-label="Edit key" title="Edit key"
                            :disabled="imageBusy" @click="editRegionKey" />
                        <v-textarea id="image-cache-translation" v-model="translationDraft" label="Translation"
                            variant="outlined" :disabled="imageBusy || !selectedBox.detectedText?.trim()"
                            style="flex: 1; min-width: 0;" auto-grow :rows="textRows(translationDraft)" @blur="saveTranslation" />
                    </div>
                    <p v-if="translationSaveError" role="alert" class="text-error text-caption">{{ translationSaveError }}</p>
                    <div class="d-flex flex-wrap ga-2 mb-2">
                        <v-btn size="small" color="error" variant="outlined" :disabled="imageBusy" @click="removeBox">Delete region</v-btn>
                        <v-btn size="small" :disabled="imageBusy" @click="markReview">Review again</v-btn>
                        <v-select :model-value="selectedLock" :items="lockOptions" label="Region lock"
                            density="compact" hide-details :disabled="imageBusy" style="max-width: 13rem;"
                            @update:model-value="setRegionLock" />
                    </div>
                </template>
            </template>
            <p role="status">{{ editorMessage }}</p>
        </section>
    </v-card-text>
</v-card>`,
        data() {
            return {
                cacheView,
                clearingCache: false,
                progressStages: ['Paddle detection', 'LLM cleanup'],
                stageSymbols: { done: '✓', skipped: '–', failed: '×', active: '…', waiting: '' },
                imageSearch: '',
                acceptanceFilter: 'all',
                bulkMode: false,
                bulkSelection: new Set(),
                acceptanceOptions: [
                    { title: 'All', value: 'all' },
                    { title: 'Accepted', value: 'accepted' },
                    { title: 'Accept pending', value: 'pending' },
                ],
                searchCollapsed: new Set(),
                handledImageRequest: null,
                confidenceFilter: '',
                warningThreshold: '',
                unreadableOnly: false,
                llmCreatedOnly: false,
                viewMode: 'numbers',
                imageZoom: 1,
                imagePan: [0, 0],
                previewWidth: 0,
                panDrag: null,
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
                newRegionId: '',
                regionKeyDraft: '',
                editingRegionKey: false,
                translationDraftBaseline: '',
                sharedCacheRevision: 0,
                translationSaveError: '',
                polygonPoints: null,
                revision: 0,
                cachedKeys: [],
                legacyRecord: null,
                device: 'auto',
                minScore: 0.65,
                lockedThreshold: DEFAULT_IMAGE_LOCKED_THRESHOLD,
                repeatUntilSuccess: false,
                removeNumberOnly: false,
                allowLlmSections: false,
                lockOptions: [
                    { title: 'None', value: 'none' },
                    { title: 'Geometry', value: 'geometry' },
                    { title: 'Full', value: 'full' },
                ],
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
            previewTransform() {
                const [x, y] = this.imagePan;
                return (
                    'translate(' + x * 100 + '%, ' + y * 100 + '%) scale(' + this.imageZoom + ')'
                );
            },
            zoomPercent() {
                const width = this.current?.width;
                const fit = width && this.previewWidth ? this.previewWidth / width : 1;
                return Math.round(fit * this.imageZoom * 100);
            },
            selectedLock() {
                return this.selectedBox ? imageRegionLock(this.selectedBox) : 'none';
            },
            selectedBox() {
                return this.current?.boxes.find(({ id }) => id === this.selectedId);
            },
            selectedTranslation() {
                this.sharedCacheRevision;
                const box = this.selectedBox;
                return box
                    ? this.worker.resolveImageTranslation(this.worker.store(this.runtime), box) ||
                          ''
                    : '';
            },
            boxOptions() {
                return (this.current?.boxes || []).map((box) => {
                    const { id, detectedText, origin, confidence } = box;
                    return {
                        title:
                            '#' +
                            id +
                            (imageRegionLock(box) !== 'none' ? ' 🔒' : '') +
                            (origin === 'llm' ? ' 🤖' : '') +
                            (Number.isFinite(confidence) &&
                            this.warningLimit !== null &&
                            confidence < this.warningLimit
                                ? ' ⚠️'
                                : '') +
                            ' · ' +
                            (Number.isFinite(confidence) ? confidence.toFixed(2) + ' · ' : '') +
                            (detectedText?.trim().replace(/\s+/g, ' ') || '(empty key)'),
                        value: id,
                    };
                });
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
                const acceptance = this.acceptanceFilter;
                if (
                    limit === null &&
                    !this.unreadableOnly &&
                    !this.llmCreatedOnly &&
                    acceptance === 'all'
                )
                    return buildImageCacheTree(matching);
                this.revision;
                const { entries } = this.worker.store(this.runtime);
                const keys = matching.filter((key) => {
                    const record = entries.get(key);
                    if (
                        acceptance !== 'all' &&
                        (record?.accepted === true) !== (acceptance === 'accepted')
                    )
                        return false;
                    const boxes = record?.boxes || [];
                    return (
                        (limit === null ||
                            boxes.some(
                                ({ confidence }) =>
                                    Number.isFinite(confidence) && confidence < limit
                            )) &&
                        (!this.unreadableOnly || boxes.some(({ isUnreadable }) => isUnreadable)) &&
                        (!this.llmCreatedOnly || boxes.some(({ origin }) => origin === 'llm'))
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
            this.lockedThreshold = settings.lockedThreshold ?? DEFAULT_IMAGE_LOCKED_THRESHOLD;
            this.removeNumberOnly = Boolean(settings.removeNumberOnly);
            this.allowLlmSections = Boolean(settings.allowLlmSections);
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
                this.$watch('selectedTranslation', (text) => {
                    if (this.translationDraft === this.translationDraftBaseline)
                        this.setTranslationDraft(text);
                });
                this.restoreCacheView();
                this.unsubscribeExport = onImageExporterRuntimeUpdated(({ reason }) => {
                    if (['image-sent', 'image-removed', 'completed'].includes(reason))
                        this.refreshCache();
                });
                this.unsubscribeLanguage = onTranslateCacheRuntimeChanged(({ reason, key }) => {
                    if (this.cachedLanguage !== this.runtime.targetLang) {
                        this.rememberCacheView();
                        this.restoreCacheView();
                    } else if (reason !== 'seen-updated' && (!key || key.startsWith('images:'))) {
                        this.sharedCacheRevision++;
                        this.$nextTick(() => this.draw());
                    }
                });
            }
            this.unsubscribe = subscribeRootWindowEvent(
                IMAGE_TRANSLATION_EVENT,
                ({ cacheChanged, cacheCleared }) => {
                    this.revision++;
                    if (cacheView && cacheCleared) this.undoHistory = [];
                    if (cacheView && cacheChanged) this.refreshCache();
                    this.$nextTick(() => this.draw());
                }
            );
        },
        activated() {
            if (cacheView) {
                this.openRequestedImage();
                const document = this.$el?.ownerDocument;
                document?.addEventListener('keydown', this.handleRegionShortcut, true);
                document?.addEventListener('pointermove', this.rememberRegionPointer, true);
            }
        },
        deactivated() {
            this.removeRegionShortcutListeners();
        },
        beforeUnmount() {
            this.previewObserver?.disconnect();
            this.removeRegionShortcutListeners();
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
            removeRegionShortcutListeners() {
                if (!cacheView) return;
                const document = this.$el?.ownerDocument;
                document?.removeEventListener('keydown', this.handleRegionShortcut, true);
                document?.removeEventListener('pointermove', this.rememberRegionPointer, true);
            },
            rememberRegionPointer({ clientX, clientY }) {
                this.regionPointer = { clientX, clientY };
            },
            handleRegionShortcut(event) {
                const { target } = event;
                if (
                    event.altKey ||
                    event.shiftKey ||
                    event.metaKey ||
                    target?.isContentEditable ||
                    target?.closest?.(
                        'input, textarea, select, [role="textbox"], [role="combobox"], [role="dialog"]'
                    )
                )
                    return;
                const key = event.key.toLowerCase();
                if (key === 'delete' && !event.ctrlKey && this.selectedBox && !this.imageBusy) {
                    if (!event.repeat) this.removeBox();
                } else if (key === 'c' && event.ctrlKey && this.selectedBox) {
                    const { polygon, shape, detectedText } = this.selectedBox;
                    this.worker.regionClipboard = {
                        polygon: polygon.map(([x, y]) => [x, y]),
                        shape,
                        detectedText,
                        translation: this.selectedTranslation,
                    };
                } else if (
                    key === 'v' &&
                    event.ctrlKey &&
                    this.worker.regionClipboard &&
                    this.current &&
                    !this.imageBusy
                ) {
                    if (!event.repeat) this.pasteRegion(this.worker.regionClipboard);
                } else {
                    return;
                }
                event.preventDefault();
                event.stopPropagation();
            },
            pasteRegion(region) {
                const { width, height, boxes } = this.current;
                const canvas = this.$refs.preview;
                const pointer = canvas && this.regionPointer && this.pointer(this.regionPointer);
                const viewport = this.previewViewport?.getBoundingClientRect();
                const cursor = this.regionPointer;
                const center =
                    pointer &&
                    viewport &&
                    cursor.clientX >= viewport.left &&
                    cursor.clientX <= viewport.right &&
                    cursor.clientY >= viewport.top &&
                    cursor.clientY <= viewport.bottom &&
                    pointer[0] >= 0 &&
                    pointer[0] <= width &&
                    pointer[1] >= 0 &&
                    pointer[1] <= height
                        ? pointer
                        : [width / 2, height / 2];
                const offsets = [width, height].map((size, axis) => {
                    const coordinates = region.polygon.map((point) => point[axis]);
                    const minimum = Math.min(...coordinates);
                    const maximum = Math.max(...coordinates);
                    const originalCenter =
                        coordinates.reduce((sum, value) => sum + value, 0) / coordinates.length;
                    return Math.max(
                        -minimum,
                        Math.min(size - maximum, center[axis] - originalCenter)
                    );
                });
                try {
                    const polygon = imagePolygon(
                        region.polygon.map(([x, y]) => [x + offsets[0], y + offsets[1]]),
                        width,
                        height
                    );
                    const id = Math.max(0, ...boxes.map((box) => box.id)) + 1;
                    this.save([
                        ...boxes,
                        {
                            ...region,
                            id,
                            polygon,
                            origin: 'human',
                            lock: 'geometry',
                            review: false,
                            manualOcr: region.detectedText?.trim() ? 'done' : 'paddle',
                        },
                    ]);
                    this.selectBox(id);
                    this.editorMessage = '';
                } catch (error) {
                    this.editorMessage = error.message;
                }
            },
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
                    lockedThreshold:
                        this.lockedThreshold === '' ? NaN : Number(this.lockedThreshold),
                    repeatUntilSuccess: this.repeatUntilSuccess,
                    removeNumberOnly: this.removeNumberOnly,
                    allowLlmSections: this.allowLlmSections,
                });
            },
            async start() {
                if (blockTranslationForServerError(this.runtime)) return;
                try {
                    this.saveSettings();
                    await this.worker.start(this.runtime, {
                        python: this.python.trim(),
                        model: this.model,
                        device: this.device,
                        minScore: this.minScore === '' ? NaN : Number(this.minScore),
                        lockedThreshold:
                            this.lockedThreshold === '' ? NaN : Number(this.lockedThreshold),
                        repeatUntilSuccess: this.repeatUntilSuccess,
                        removeNumberOnly: this.removeNumberOnly,
                        allowLlmSections: this.allowLlmSections,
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
                    this.worker.saveImageEdits(
                        store,
                        entry.key,
                        entry.record,
                        entry.translationRegion
                    );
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
            findCacheImageParents(key, nodes = this.cacheTree) {
                for (const node of nodes) {
                    if (!node.folder && node.key === key) return [];
                    const chain = node.children && this.findCacheImageParents(key, node.children);
                    if (chain) return [node.key, ...chain];
                }
                return null;
            },
            expandCacheImageParents(parents) {
                for (const key of parents || []) {
                    this.expanded.add(key);
                    this.searchCollapsed.delete(key);
                }
            },
            openRequestedImage() {
                const request = this.imageRequest;
                if (!request || request === this.handledImageRequest) return;
                this.handledImageRequest = request;
                this.refreshCache();
                if (!this.cachedKeys.includes(request.key)) return;

                let parents = this.findCacheImageParents(request.key);
                if (!parents) {
                    this.imageSearch = '';
                    this.acceptanceFilter = 'all';
                    this.confidenceFilter = '';
                    this.unreadableOnly = false;
                    this.llmCreatedOnly = false;
                    parents = this.findCacheImageParents(request.key);
                }
                this.expandCacheImageParents(parents);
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
                    acceptanceFilter: this.acceptanceFilter,
                    confidenceFilter: this.confidenceFilter,
                    warningThreshold: this.warningThreshold,
                    unreadableOnly: this.unreadableOnly,
                    llmCreatedOnly: this.llmCreatedOnly,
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
                this.acceptanceFilter = view?.acceptanceFilter || 'all';
                this.confidenceFilter = view?.confidenceFilter || '';
                this.warningThreshold = view?.warningThreshold || '';
                this.unreadableOnly = !!view?.unreadableOnly;
                this.llmCreatedOnly = !!view?.llmCreatedOnly;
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
                if (this.cachedLanguage !== this.runtime.targetLang) this.bulkSelection.clear();
                this.cachedLanguage = this.runtime.targetLang;
                this.cachedKeys = this.worker.listCachedImages(this.worker.store(this.runtime));
                if (this.bulkSelection.size) {
                    const cached = new Set(this.cachedKeys);
                    for (const key of this.bulkSelection) {
                        if (!cached.has(key)) this.bulkSelection.delete(key);
                    }
                }
                if (this.selectedKey && !this.cachedKeys.includes(this.selectedKey)) {
                    this.selectedKey = '';
                    this.selectedId = null;
                    this.sourcePreview = null;
                    this.legacyRecord = null;
                    this.polygonPoints = null;
                }
            },
            deleteAndSelectNeighbor(keys, remove) {
                if (!keys.includes(this.selectedKey)) {
                    remove();
                    return;
                }

                const images = this.rows.filter((row) => !row.folder);
                const index = images.findIndex(({ key }) => key === this.selectedKey);
                remove();
                this.refreshCache();

                if (this.selectedKey) return;
                const candidates = images
                    .slice(index + 1)
                    .concat(images.slice(0, Math.max(0, index)).reverse());
                const cached = new Set(this.cachedKeys);
                for (const row of candidates) {
                    if (!cached.has(row.key)) continue;
                    const parents = this.findCacheImageParents(row.key);
                    if (!parents) continue;
                    this.expandCacheImageParents(parents);
                    this.selectRow(row, undefined, true);
                    break;
                }
            },
            isImageAccepted(key) {
                this.revision;
                return this.worker.store(this.runtime).entries.get(key)?.accepted === true;
            },
            setAccepted(accepted) {
                if (!this.current || this.imageBusy) return;
                try {
                    const store = this.worker.store(this.runtime);
                    this.worker.setImageAccepted(store, this.selectedKey, this.current, accepted);
                    this.revision++;
                    this.editorMessage = '';
                } catch (error) {
                    this.editorMessage = error.message;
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
            confirmClearImageCache() {
                ConfirmDialog.show({
                    message:
                        'Permanently clear this game’s image cache for all languages? This deletes cached images, their regions, review progress, and image translations.',
                    actions: [
                        { label: 'No', action: ConfirmDialog.close },
                        {
                            label: 'Yes',
                            color: 'error',
                            action: async () => {
                                ConfirmDialog.close();
                                this.clearingCache = true;
                                try {
                                    await this.worker.clearImageCache(this.runtime);
                                } catch (error) {
                                    this.worker.updateStatus({
                                        running: this.running,
                                        message: error.message,
                                    });
                                } finally {
                                    this.clearingCache = false;
                                }
                            },
                        },
                    ],
                });
            },
            toggleBulkMode() {
                this.bulkMode = !this.bulkMode;
                this.bulkSelection.clear();
            },
            setBulkSelection(key, selected) {
                if (selected) this.bulkSelection.add(key);
                else this.bulkSelection.delete(key);
            },
            confirmBulkAction(action) {
                const keys = [...this.bulkSelection];
                if (!keys.length) return;
                const store = this.worker.store(this.runtime);
                const deleting = action === 'delete';
                const count = keys.length + (keys.length === 1 ? ' image' : ' images');
                ConfirmDialog.show({
                    message: deleting
                        ? 'Delete ' +
                          count +
                          ' and their regions from the image cache? This cannot be undone.'
                        : 'Mark ' + count + ' as accepted?',
                    actions: [
                        { label: 'No', action: ConfirmDialog.close },
                        {
                            label: 'Yes',
                            color: deleting ? 'error' : 'primary',
                            action: () => {
                                ConfirmDialog.close();
                                if (this.runtime.targetLang !== store.language) return;
                                try {
                                    if (deleting) {
                                        this.deleteAndSelectNeighbor(keys, () =>
                                            this.worker.deleteCachedImages(store, keys)
                                        );
                                        const removed = new Set(keys);
                                        this.undoHistory = this.undoHistory.filter(
                                            ({ key }) => !removed.has(key)
                                        );
                                    } else this.worker.acceptCachedImages(store, keys);
                                    this.bulkSelection.clear();
                                    this.editorMessage = deleting
                                        ? 'Deleted ' + count + '.'
                                        : 'Accepted ' + count + '.';
                                } catch (error) {
                                    this.editorMessage = error.message;
                                } finally {
                                    this.refreshCache();
                                }
                            },
                        },
                    ],
                });
            },
            confirmDeleteFolder(row) {
                const store = this.worker.store(this.runtime);
                const prefix = row.key + '/';
                const folderKeys = this.worker
                    .listCachedImages(store)
                    .filter((key) => key.startsWith(prefix));
                if (!folderKeys.length) return;
                ConfirmDialog.show({
                    message:
                        'Delete cached images in ' +
                        row.key +
                        ', including subfolders and images hidden by filters? Accepted images are kept by default. This cannot be undone.',
                    checkboxLabel: 'Also remove accepted images',
                    actions: [
                        { label: 'No', action: ConfirmDialog.close },
                        {
                            label: 'Yes',
                            color: 'error',
                            action: (_event, removeAccepted = false) => {
                                ConfirmDialog.close();
                                if (this.runtime.targetLang !== store.language) return;
                                const keys = removeAccepted
                                    ? folderKeys
                                    : folderKeys.filter(
                                          (key) => store.entries.get(key)?.accepted !== true
                                      );
                                if (!keys.length) {
                                    this.editorMessage = 'No unaccepted folder images to remove.';
                                    return;
                                }
                                try {
                                    this.deleteAndSelectNeighbor(keys, () =>
                                        this.worker.deleteCachedImages(store, keys)
                                    );
                                    const removed = new Set(keys);
                                    this.undoHistory = this.undoHistory.filter(
                                        ({ key }) => !removed.has(key)
                                    );
                                    this.editorMessage =
                                        'Removed ' +
                                        keys.length +
                                        ' cached image(s) from the folder.';
                                } catch (error) {
                                    this.editorMessage = error.message;
                                } finally {
                                    this.refreshCache();
                                }
                            },
                        },
                    ],
                });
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
                                    const current = store.entries.get(key) || this.current;
                                    const record = {
                                        ...current,
                                        boxes: this.worker.resolveImageBoxes(store, current),
                                    };
                                    const png = this.worker.readCachedImage(store, key);
                                    const region = this.selectedId;
                                    this.deleteAndSelectNeighbor([key], () =>
                                        this.worker.deleteCachedImage(store, key)
                                    );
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
                if (this.selectedKey !== row.key) {
                    if (!preserveHistory) this.undoHistory = [];
                    this.resetPreviewZoom();
                }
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
            textRows(text) {
                return Math.min(6, (text || '').split(/\r\n|\r|\n/).length);
            },
            selectBox(id) {
                this.selectedId = id;
                this.editingRegionKey = false;
                this.translationSaveError = '';
                this.setTranslationDraft(this.selectedTranslation);
                this.draw();
            },
            setTranslationDraft(text) {
                this.translationDraft = text;
                this.translationDraftBaseline = text;
            },
            editRegionKey() {
                this.regionKeyDraft = this.selectedBox.detectedText || '';
                this.editingRegionKey = true;
            },
            saveRegionKey() {
                const box = this.selectedBox;
                if (!box || this.imageBusy || !this.editingRegionKey) return;
                const detectedText = this.regionKeyDraft.trim();
                try {
                    if (
                        detectedText !== (box.detectedText || '') ||
                        (detectedText &&
                            !this.runtime.translationCache?.has(
                                this.worker.imageCacheKey(this.runtime, detectedText)
                            ))
                    ) {
                        this.save(
                            this.current.boxes.map((region) =>
                                region.id === box.id
                                    ? {
                                          ...region,
                                          detectedText,
                                          origin: 'human',
                                          isUnreadable: !detectedText,
                                          review: false,
                                          manualOcr: detectedText ? 'done' : 'paddle',
                                      }
                                    : region
                            )
                        );
                    }
                    this.selectBox(box.id);
                } catch (error) {
                    this.editorMessage = error.message;
                }
            },
            save(boxes, previousRegion = this.selectedId, translationRegion) {
                if (this.imageBusy) return;
                const store = this.worker.store(this.runtime);
                const record = this.current;
                const snapshot = {
                    key: this.selectedKey,
                    record: { ...record, boxes: this.worker.resolveImageBoxes(store, record) },
                    region: previousRegion,
                    translationRegion,
                };
                this.worker.saveImageEdits(
                    store,
                    this.selectedKey,
                    {
                        ...record,
                        ...(record.accepted ? { accepted: false } : {}),
                        boxes,
                        confidenceStats: recordImageRegionRemovals(record, boxes),
                    },
                    translationRegion
                );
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
                    const requestedId = String(this.newRegionId ?? '').trim();
                    const id = requestedId
                        ? Number(requestedId)
                        : Math.max(0, ...boxes.map(({ id }) => id)) + 1;
                    if (!Number.isSafeInteger(id) || id < 1 || boxes.some((box) => box.id === id))
                        throw new Error('Region ID must be a unique positive integer');
                    this.selectedId = id;
                    this.save(
                        [
                            ...boxes,
                            {
                                id: this.selectedId,
                                review: false,
                                manualOcr: 'paddle',
                                lock: 'geometry',
                                origin: 'human',
                                shape,
                                polygon,
                            },
                        ],
                        previousRegion
                    );
                    this.newRegionId = '';
                    this.selectBox(id);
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
            setRegionLock(lock) {
                this.save(
                    this.current.boxes.map((box) =>
                        box.id === this.selectedId ? { ...box, lock } : box
                    )
                );
            },
            markReview() {
                this.save(
                    this.current.boxes.map((box) => {
                        if (box.id !== this.selectedId) return box;
                        if (box.origin === 'human' && !box.detectedText?.trim())
                            return { ...box, review: false, manualOcr: 'paddle' };
                        return { ...box, review: true };
                    })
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
                                ? { ...box, polygon: normalized, lock: 'geometry' }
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
                if (!box?.detectedText?.trim() || this.imageBusy) return;
                const translation = this.translationDraft;
                const hasText = Boolean(translation.trim());
                if (translation === this.translationDraftBaseline) return;
                if (translation === this.selectedTranslation) {
                    this.setTranslationDraft(translation);
                    return;
                }
                try {
                    this.save(
                        this.current.boxes.map((region) =>
                            region.id === box.id
                                ? {
                                      ...region,
                                      translation,
                                      lock: 'geometry',
                                      ...(hasText && region.isUnreadable
                                          ? { isUnreadable: false }
                                          : {}),
                                  }
                                : region
                        ),
                        box.id,
                        box.id
                    );
                    this.setTranslationDraft(translation);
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
            observePreview(element) {
                if (element === this.previewViewport) return;
                this.previewObserver?.disconnect();
                this.previewViewport = element;
                if (!element) return;
                const measure = () => {
                    if (element.clientWidth) this.previewWidth = element.clientWidth;
                };
                measure();
                const Observer = element.ownerDocument.defaultView.ResizeObserver;
                if (Observer) {
                    this.previewObserver = new Observer(measure);
                    this.previewObserver.observe(element);
                }
            },
            resetPreviewZoom() {
                this.imageZoom = 1;
                this.imagePan = [0, 0];
                this.panDrag = null;
            },
            zoomPreview(factor, anchor = [0.5, 0.5]) {
                if (this.drag || this.panDrag) return;
                const next = Math.min(16, Math.max(0.25, this.imageZoom * factor));
                this.imagePan = constrainImagePan(
                    this.imagePan.map(
                        (offset, axis) =>
                            anchor[axis] - (anchor[axis] - offset) * (next / this.imageZoom)
                    ),
                    next
                );
                this.imageZoom = next;
            },
            wheelZoom(event) {
                if (!event.deltaY) return;
                const { left, top, width, height } = event.currentTarget.getBoundingClientRect();
                this.zoomPreview(event.deltaY < 0 ? 1.25 : 0.8, [
                    (event.clientX - left) / width,
                    (event.clientY - top) / height,
                ]);
            },
            beginPan(event) {
                if (this.imageZoom <= 1) return;
                this.panDrag = { x: event.clientX, y: event.clientY, pan: this.imagePan };
                event.currentTarget.setPointerCapture(event.pointerId);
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
                if (event.button !== 0 || !this.current) return;
                if (event.shiftKey || this.imageBusy || this.viewMode !== 'numbers') {
                    this.beginPan(event);
                    return;
                }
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
                const threshold =
                    (this.current.width / this.$refs.preview.getBoundingClientRect().width) * 10;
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
                if (!box) {
                    this.beginPan(event);
                    return;
                }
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
                if (this.panDrag) {
                    const { x, y, pan } = this.panDrag;
                    const { width, height } = this.previewViewport.getBoundingClientRect();
                    this.imagePan = constrainImagePan(
                        [
                            pan[0] + (event.clientX - x) / width,
                            pan[1] + (event.clientY - y) / height,
                        ],
                        this.imageZoom
                    );
                    return;
                }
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
                this.panDrag = null;
                if (!this.drag) return;
                const { original, polygon } = this.drag;
                this.drag = null;
                if (original !== polygon) this.changePolygon(polygon);
            },
            cancelDrag() {
                this.panDrag = null;
                this.drag = null;
                this.draw();
            },
        },
    };
}

export function constrainImagePan(pan, zoom) {
    return pan.map((offset) =>
        zoom <= 1 ? (1 - zoom) / 2 : Math.max(1 - zoom, Math.min(0, offset))
    );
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
                synthetic: true,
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
