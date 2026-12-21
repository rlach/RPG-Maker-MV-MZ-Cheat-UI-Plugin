import {
    rectangleBetween,
    rotationStem,
    editorHandle,
    transformRegion,
} from '../js/ImageEditorGeometry.js';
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
    spineSectionRotation,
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
    <div v-if="cacheView" class="d-flex align-center ga-1">
<v-btn size="small" variant="text" :prepend-icon="treeHidden?'mdi-file-tree':'mdi-chevron-left'" title="Toggle file tree" @click="treeHidden=!treeHidden">Images ({{ cachedKeys.length }})</v-btn>
<v-btn size="small" :active="filtersOpen" variant="text" prepend-icon="mdi-filter-outline" @click="filtersOpen=!filtersOpen">Filters</v-btn>
        <v-btn size="small" :variant="bulkMode ? 'tonal' : 'text'" :aria-pressed="bulkMode"
            @click="toggleBulkMode">Bulk</v-btn>
<v-btn v-if="!treeHidden" size="small" prepend-icon="mdi-gesture-swipe-horizontal" :aria-pressed="swipeMode" :variant="swipeMode ? 'tonal' : 'text'" :color="swipeMode ? 'primary' : undefined" title="Swipe mode · ← Incorrect · → Correct · ↑ Previous · ↓ Skip" @click="toggleSwipeMode">Swipe</v-btn>
<v-icon v-if="swipeMode && swipeDecisions.has(selectedKey)" :icon="swipeDecisions.get(selectedKey)==='correct'?'mdi-thumb-up':'mdi-thumb-down'" :color="swipeDecisions.get(selectedKey)==='correct'?'success':'error'" :aria-label="swipeDecisions.get(selectedKey)" />
<span class="text-truncate text-caption">{{selectedKey}}</span>
</div>
<v-card-title v-else>{{ cacheView ? 'Image Cache (' + cachedKeys.length + ')' : 'Image Translation' }}</v-card-title>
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
        <v-select :model-value="selectedFolders" :items="countedFolders" multiple
            label="Image folders" :disabled="running" :error-messages="folderSelectionError || countError" @update:model-value="saveFolderSelection">
            <template #selection="{ index }">
                <span v-if="index === 0">{{ selectedFolders.length }} of {{ folderOptions.length }} selected</span>
            </template>
        </v-select>
        <v-switch v-model="removeNumberOnly" label="Remove number-only groups" density="compact"
            hide-details :disabled="running" @update:model-value="saveSettings" />
        <v-switch v-model="allowLlmSections" label="Allow LLM to create sections" density="compact"
            hide-details :disabled="running" @update:model-value="saveSettings" />
        <v-switch :model-value="overlayModifiedImages" label="Overlay text on modified image files" density="compact" hide-details :disabled="running" @update:model-value="setOverlayModifiedImages" />
        <p class="text-caption">Files in the image cache override game images. Remove redundant copies to use automatic overlays on original images.</p>
        <v-btn size="small" variant="outlined" :loading="removingRedundant" :disabled="running || clearingCache || removingRedundant" @click="confirmRemoveRedundant">Remove redundant image files</v-btn>
        <v-switch v-model="repeatUntilSuccess" label="Repeat until success" density="compact"
            hide-details :disabled="running" />
        <p class="mb-3">Vision model: {{ visionModel || 'Select a model in translation settings' }} · {{ target }}</p>
        <v-btn color="primary" :disabled="running || clearingCache || removingRedundant" @click="start" :title="imageCounts?.alwaysIncluded ? imageCounts.alwaysIncluded + ' pending cached images are included regardless of folder selection' : undefined">Start / Resume ({{ pendingTotal }})</v-btn>
        <v-btn class="ml-2" :disabled="!running" @click="stop">Stop</v-btn>
        <v-btn class="ml-2" color="error" variant="outlined" :disabled="running || clearingCache"
            @click="confirmClearImageCache">Clear image cache</v-btn>
        <div v-if="paddleStandby" class="d-flex align-center ga-2 mt-2">
            <v-btn size="small" variant="tonal" @click="worker.unloadPaddle()">Unload PaddleOCR</v-btn>
            <span class="text-caption">Ready for reuse. Automatically unloads after 5 minutes of inactivity.</span>
        </div>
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
    <div v-if="cacheView && filtersOpen" class="d-flex flex-wrap align-center ga-2 mx-2" style="max-height:28%;overflow:auto;flex:none">
        <v-text-field v-model="imageSearch" label="Image name" density="compact" hide-details clearable
            style="flex: 2 1 16rem; min-width: 12rem;" />
        <v-text-field style="flex: 0 1 9rem; min-width: 8rem;" v-model="confidenceFilter" label="Confidence below" density="compact" hide-details inputmode="decimal"
            @keydown.up.prevent="stepConfidence('confidenceFilter', 1)" @keydown.down.prevent="stepConfidence('confidenceFilter', -1)" />
        <v-text-field style="flex: 0 1 10rem; min-width: 9rem;" v-model="warningThreshold" label="Warning threshold" density="compact" hide-details inputmode="decimal"
            @keydown.up.prevent="stepConfidence('warningThreshold', 1)" @keydown.down.prevent="stepConfidence('warningThreshold', -1)" />
        <v-select v-model="acceptanceFilter" :items="acceptanceOptions" label="Image acceptance"
            density="compact" hide-details />

        <v-checkbox v-model="unreadableOnly" label="Unreadable" density="compact" hide-details />
        <v-checkbox v-model="llmCreatedOnly" label="LLM created" density="compact" hide-details />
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
    <v-card-text v-if="cacheView" class="d-flex" style="flex:1 1 0; min-height:0; overflow:hidden; gap:6px;padding:4px;">
<div v-if="treeHidden" class="d-flex flex-column" style="flex:none;width:30px">
<v-spacer/>
<v-btn size="28" icon="mdi-gesture-swipe-horizontal" aria-label="Swipe mode" :aria-pressed="swipeMode" :variant="swipeMode ? 'tonal' : 'text'" :color="swipeMode ? 'primary' : undefined" title="Swipe mode · ← Incorrect · → Correct · ↑ Previous · ↓ Skip" @click="toggleSwipeMode"/>
<v-btn v-for="step in [-1,1]" :key="step" variant="text" size="28" :icon="step<0?'mdi-chevron-up':'mdi-chevron-down'" :title="step<0?'Previous image':'Next image'" :disabled="!neighbor(step)" @click="selectNeighbor(step)"/>
<v-spacer/>
<template v-if="swipeMode">
<v-progress-circular :model-value="swipeProgress.value" size="30" width="2" color="primary" class="mb-1" style="font-size:9px;flex:none" aria-label="Swipe progress" :title="swipeProgress.swiped + '/' + swipeProgress.total + ' swiped'">{{swipeProgress.percent}}%</v-progress-circular>
<v-btn size="28" icon="mdi-check-all" color="success" variant="text" :disabled="!swipeGroups.correct.length" aria-label="Accept correct" :title="'Accept correct (' + swipeGroups.correct.length + ')'" @click="confirmBulkAction('accept', swipeGroups.correct)"/>
<v-btn size="28" icon="mdi-delete-outline" color="error" variant="text" :disabled="!swipeGroups.incorrect.length" aria-label="Delete incorrect" :title="'Delete incorrect (' + swipeGroups.incorrect.length + ')'" @click="confirmBulkAction('delete', swipeGroups.incorrect)"/></template>
</div>
        <div v-else class="d-flex flex-column" style="width:18%;max-width:230px; min-width:0; min-height:0;">
            <nav ref="cacheTree" aria-label="Cached images" style="flex:1 1 0; min-height:0; overflow-y:auto; overflow-x:hidden;" @wheel.stop
                @keydown.up.prevent.stop="selectNeighbor(-1)" @keydown.down.prevent.stop="selectNeighbor(1)">
                <div v-for="row in rows" :key="row.key" class="d-flex align-center" :style="{paddingLeft: row.depth * 12 + 'px'}">
                    <v-icon v-if="swipeMode && !row.folder && swipeDecisions.has(row.key)" size="x-small" :icon="swipeDecisions.get(row.key)==='correct'?'mdi-thumb-up':'mdi-thumb-down'" :color="swipeDecisions.get(row.key)==='correct'?'success':'error'" :aria-label="swipeDecisions.get(row.key)" />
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
            <div v-if="swipeMode" class="d-flex flex-wrap ga-1 pt-2" style="flex:none;">
<div class="d-flex align-center justify-center flex-wrap ga-1" style="width:100%;min-width:0">
<v-progress-circular :model-value="swipeProgress.value" size="30" width="2" color="primary" style="font-size:9px;flex:none" aria-label="Swipe progress">{{swipeProgress.percent}}%</v-progress-circular>
<span style="font-size:11px">{{swipeProgress.swiped}}/{{swipeProgress.total}} swiped</span>
</div>
<v-btn style="width:100%;min-width:0;padding:0 2px;font-size:11px;letter-spacing:normal;text-transform:none" size="small" color="success" variant="tonal" :disabled="!swipeGroups.correct.length" aria-label="Accept correct" :title="'Accept correct (' + swipeGroups.correct.length + ')'" @click="confirmBulkAction('accept', swipeGroups.correct)">Accept correct ({{swipeGroups.correct.length}})</v-btn>
<v-btn style="width:100%;min-width:0;padding:0 2px;font-size:11px;letter-spacing:normal;text-transform:none" size="small" color="error" variant="tonal" :disabled="!swipeGroups.incorrect.length" aria-label="Delete incorrect" :title="'Delete incorrect (' + swipeGroups.incorrect.length + ')'" @click="confirmBulkAction('delete', swipeGroups.incorrect)">Delete incorrect ({{swipeGroups.incorrect.length}})</v-btn></div>
            <div v-if="bulkMode && bulkSelection.size" class="d-flex flex-wrap ga-2 pt-2" style="flex:none">
                <v-btn size="small" color="success" @click="confirmBulkAction('accept')">Accept selected</v-btn>
                <v-btn size="small" color="error" variant="outlined" @click="confirmBulkAction('delete')">Delete selected</v-btn>
            </div>
        </div>
        <section ref="cacheEditor" style="min-width:0; min-height:0; flex:1; display:flex; flex-direction:column;overflow:hidden;" @wheel.stop>
            <template v-if="current">
                <div class="d-flex flex-wrap ga-1" style="max-height:28%;overflow:auto;flex:none">
                    <v-btn size="small" :disabled="imageBusy || current.imageReviewStage === 'detect'"
                        title="Replace all regions with new Paddle detections"
                        @click="reviewImageAgain">Review image again</v-btn>
<v-btn size="small" :disabled="imageBusy || !selection.length" @click="markReview">Review selected region(s)</v-btn>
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
            </template>
<div v-if="current || undoHistory.length" class="d-flex ga-1 mt-1" style="flex:1;min-height:0">
<div class="d-flex flex-column" style="flex:1;min-width:0">
<div style="position:relative;flex:1;min-height:0;background:#11151b;overflow:hidden">
<div v-if="current" :ref="observePreview" style="position:absolute;top:0;right:0;bottom:0;left:0;touch-action:none;overflow:hidden;user-select:none" :style="{cursor:editorCursor}" @wheel.stop.prevent="wheelZoom" @contextmenu.prevent="cancelPolygon" @pointerdown="beginDrag" @pointermove="moveDrag" @pointerup="endDrag" @pointerleave="leaveImage" @pointercancel="cancelDrag">
<div v-if="current" :style="{width:previewWidth+'px',height:previewHeight+'px',transform:previewTransform,transformOrigin:'0 0',position:'relative',left:'calc(50% - '+previewWidth/2+'px)',top:'calc(50% + 6px - '+previewHeight/2+'px)'}">
<canvas :key="selectedKey" ref="preview" :width="current.width" :height="current.height" style="display:block;position:absolute;top:0;left:0;width:100%;height:100%;margin:0;transform:none"></canvas>
<svg preserveAspectRatio="none" :viewBox="'0 0 '+current.width+' '+current.height" style="position:absolute;top:0;right:0;bottom:0;left:0;width:100%;height:100%;pointer-events:none;overflow:visible" fill="none" stroke="#ff8398" :stroke-width="unit*1.6">
<polygon v-for="box in outlines" :key="box.id" :points="points(previewPolygon(box))" :fill="selection.includes(box.id)?'#ff839819':'none'"/>
<polygon v-if="drag?.draft" :points="points(drag.polygon)" fill="#68bdfa26" stroke="#68bdfa" :stroke-dasharray="4*unit"/>
<polyline v-if="polygonPoints?.length" :points="points(polygonPoints)"/>
<template v-if="handles.length">
<polyline v-if="tool==='v'" :points="points(stem)"/>
<rect v-for="([x,y],i) in handles" :key="i" :x="x-4*unit" :y="y-4*unit" :width="8*unit" :height="8*unit" fill="#ff8398" stroke="white" :stroke-width="unit"/>
</template>
</svg>
</div>
</div>
<div class="d-flex rounded-lg pa-1 elevation-4" style="position:absolute;top:6px;left:6px;background:#25272df2;max-width:95%;flex-wrap:wrap">
<v-btn v-for="t in tools" :key="t.key" size="30" :icon="'mdi-'+t.icon" :active="tool===t.key" :color="tool===t.key?'primary':'white'" variant="text" :disabled="!current" :title="t.label+' ('+t.key.toUpperCase()+')'" :aria-label="t.label" @click="chooseTool(t.key)"/>
<v-divider vertical class="mx-1"/>
<v-btn size="30" icon="mdi-undo" variant="text" color="white" title="Undo (Ctrl+Z)" aria-label="Undo" aria-keyshortcuts="Control+Z" :disabled="!undoHistory.length || imageBusy" @click="undo"/>
</div>
</div>
<div v-if="current" class="d-flex align-center ga-2 px-1">
<input type="range" min="0.25" max="16" step="0.01" :value="imageZoom" style="min-width:0;flex:1;accent-color:#f47f91" aria-label="Zoom" @input="zoomPreview(Number($event.target.value)/imageZoom)"/>
<small>{{zoomPercent}}%</small><v-btn icon="mdi-restore" size="26" variant="text" title="Reset zoom to fit" @click="resetPreviewZoom"/>
</div>
</div>
<aside v-if="current" class="d-flex flex-column" style="width:clamp(168px,32%,380px);min-height:0">
<div class="d-flex mb-1" style="flex:none">
<v-btn v-for="mode in viewModes" :key="mode.value" size="x-small" style="flex:1;min-width:0;padding:0;letter-spacing:0" :variant="viewMode===mode.value?'tonal':'text'" color="primary" @click="viewMode=mode.value">{{mode.title}}</v-btn>
</div>
<div ref="regionList" style="overflow:auto;flex:1">
<div v-for="(box,i) in current.boxes" :key="selectedKey+':'+box.id" :data-region="box.id" class="d-flex ga-1 rounded-lg pa-1 mb-1" :style="{background:selection.includes(box.id)?'#f6788f32':'#8881'}" @pointerdown="focusRegion(box.id)" @focusin="focusRegion(box.id)">
<div class="d-flex flex-column align-center" style="width:28px">
<span class="rounded-circle text-center" style="background:#fa8799;color:#24151b;min-width:22px;font-size:12px" :title="boxOptions[i].title">{{box.id}}</span>
<template v-if="selection.includes(box.id)">
<v-btn icon="mdi-text-recognition" size="24" variant="text" title="OCR" :disabled="imageBusy || locked(box,'key') || !sourcePreview" @click="runRegion(box,true)"/>
<v-btn icon="mdi-translate" size="24" variant="text" title="Translate" :disabled="imageBusy || !box.detectedText?.trim() || locked(box,'text')" @click="runRegion(box,false)"/>
</template>
</div>
<div class="d-flex flex-column ga-1" style="flex:1;min-width:0">
<div class="d-flex align-center">
<textarea placeholder="Source text" aria-label="Source text" :style="fieldStyle" :rows="textRows(box.detectedText)" :value="drafts[box.id+'key']??(box.detectedText||'')" @input="drafts[box.id+'key']=$event.target.value" :disabled="imageBusy||locked(box,'key')" @blur="delete drafts[box.id+'key']" @change="updateSource(box,$event.target.value)"></textarea>
<v-menu :close-on-content-click="false">
<template #activator="{props}"><v-btn v-bind="props" :icon="lockIcon(box)" variant="text" size="24" title="Region locks" :disabled="imageBusy"/></template>
<v-card class="pa-2"><v-checkbox v-for="opt in lockOptions" :key="opt.value" density="compact" hide-details :label="opt.title" :model-value="locked(box,opt.value)" @update:model-value="toggleLock(box,opt.value,$event)"/></v-card>
</v-menu>
</div>
<textarea placeholder="Translation" aria-label="Translation" :style="fieldStyle" :rows="textRows(boxText(box))" :value="drafts[box.id+'text']??(boxText(box))" @input="drafts[box.id+'text']=$event.target.value" :disabled="imageBusy||!box.detectedText?.trim()||locked(box,'text')" @blur="delete drafts[box.id+'text']" @change="updateText(box,$event.target.value)"></textarea>
</div>
</div>
</div>
</aside>
</div>
            <template v-if="current">
<p v-if="imageBusy" class="text-caption">{{regionJob || 'This image is in the active translation queue.'}}</p>
<p v-if="translationSaveError" role="alert" class="text-error text-caption">{{translationSaveError}}</p>
            </template>
            <div v-if="swipeMode" class="text-caption text-center" style="flex:none">← Incorrect · → Correct · ↑ Previous · ↓ Skip</div>
            <p role="status">{{ editorMessage }}</p>
            <v-snackbar v-model="swipeNotice" :timeout="2200">All images swiped</v-snackbar>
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
                swipeMode: false,
                swipeNotice: false,
                swipeFinished: false,
                swipeRevision: 0,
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
                sourcePreview: null,
                drag: null,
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
                imageCounts: null,
                selectedFolders: [],
                folderSelectionError: '',
                countError: '',
                models: ['PP-OCRv6_medium_det', 'PP-OCRv5_server_det'],
                expanded: new Set(),
                selectedKey: '',
                selectedId: null,
                translationDraft: '',
                tool: 'v',
                tools: [
                    { key: 'h', label: 'Pan', icon: 'hand-back-right-outline' },
                    { key: 'k', label: 'Add rectangle', icon: 'vector-rectangle' },
                    { key: 'v', label: 'Select', icon: 'cursor-default-outline' },
                    { key: 'p', label: 'Add polygon', icon: 'vector-polygon' },
                ],
                drafts: {},
                treeHidden: false,
                filtersOpen: false,
                group: [],
                hoverId: null,
                hoverCursor: '',
                regionJob: '',
                fieldStyle: {
                    border: '1px solid #8886',
                    borderRadius: '9px',
                    padding: '5px',
                    background: '#8881',
                    color: 'inherit',
                    width: '100%',
                    minWidth: 0,
                    minHeight: '35px',
                    resize: 'vertical',
                    fontSize: '13px',
                    lineHeight: '19px',
                },
                regionKeyDraft: '',
                editingRegionKey: false,
                translationDraftBaseline: '',
                sharedCacheRevision: 0,
                translationSaveError: '',
                polygonPoints: null,
                revision: 0,
                cachedLanguage: null,
                overlayModifiedImages: false,
                removingRedundant: false,
                cachedKeys: [],
                legacyRecord: null,
                device: 'auto',
                minScore: 0.65,
                lockedThreshold: DEFAULT_IMAGE_LOCKED_THRESHOLD,
                repeatUntilSuccess: false,
                removeNumberOnly: false,
                allowLlmSections: false,
                lockOptions: [
                    { title: 'Geometry', value: 'geometry' },
                    { title: 'Translation key', value: 'key' },
                    { title: 'Translation text', value: 'text' },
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
            paddleStandby() {
                this.revision;
                return Boolean(this.worker.idlePaddle?.worker.alive);
            },
            countedFolders() {
                return this.folderOptions.map(({ title, value }) => ({
                    value,
                    title:
                        title +
                        ' (' +
                        (this.imageCounts ? this.imageCounts.byFolder.get(value) || 0 : '…') +
                        ')',
                }));
            },
            pendingTotal() {
                const counts = this.imageCounts;
                if (!counts) return '…';
                return this.selectedFolders.reduce(
                    (sum, folder) => sum + (counts.selectable.get(folder) || 0),
                    counts.alwaysIncluded
                );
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
                    !!this.regionJob ||
                    (!!this.selectedKey &&
                        this.worker.isImageBusy(this.worker.store(this.runtime), this.selectedKey))
                );
            },
            current() {
                this.revision;
                if (!this.selectedKey) return null;
                const record = this.worker.store(this.runtime).entries.get(this.selectedKey);
                return record?.inCache && record.width && record.height
                    ? record
                    : this.legacyRecord;
            },
            previewHeight() {
                return this.current
                    ? (this.previewWidth * this.current.height) / this.current.width
                    : 0;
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
            selection() {
                return this.group.length ? this.group : this.selectedBox ? [this.selectedId] : [];
            },
            unit() {
                return (
                    this.current.width / (this.previewWidth || this.current.width) / this.imageZoom
                );
            },
            editorCursor() {
                return this.tool === 'h' || this.imageBusy
                    ? this.panDrag
                        ? 'grabbing'
                        : 'grab'
                    : this.tool === 'v'
                      ? this.hoverCursor || 'default'
                      : 'crosshair';
            },
            outlines() {
                return this.current.boxes.filter(
                    (b) => this.selection.includes(b.id) || b.id === this.hoverId
                );
            },
            activePolygon() {
                return this.drag?.id ? this.drag.polygon : this.selectedBox?.polygon;
            },
            stem() {
                return rotationStem(this.activePolygon, this.unit);
            },
            handles() {
                if (this.tool === 'p') return this.polygonPoints || [];
                if (
                    this.tool !== 'v' ||
                    this.group.length ||
                    !this.selectedBox ||
                    this.locked(this.selectedBox, 'geometry') ||
                    this.imageBusy
                )
                    return [];
                return [...this.activePolygon, this.stem[1]];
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
            swipeDecisions() {
                this.swipeRevision;
                this.cachedLanguage;
                return this.worker.store(this.runtime).swipes;
            },
            swipeProgress() {
                const total = this.cachedKeys.length;
                const swiped = this.cachedKeys.filter((key) => this.swipeDecisions.has(key)).length;
                const value = total ? (swiped * 100) / total : 0;
                return { swiped, total, value, percent: Math.floor(value) };
            },
            swipeGroups() {
                const groups = { correct: [], incorrect: [] };
                for (const key of this.cachedKeys) {
                    const decision = this.swipeDecisions.get(key);
                    if (
                        decision === 'incorrect' ||
                        (decision === 'correct' && !this.isImageAccepted(key))
                    )
                        groups[decision].push(key);
                }
                return groups;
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
            this.overlayModifiedImages = Boolean(settings.overlayModifiedImages);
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
                this.unsubscribeExport = onImageExporterRuntimeUpdated(({ reason }) => {
                    if (['image-sent', 'image-removed', 'completed'].includes(reason))
                        this.scheduleImageCounts();
                });
                this.unsubscribeLanguage = onTranslateCacheRuntimeChanged(() => {
                    if (this.folderSelectionLanguage !== this.runtime.targetLang) {
                        this.restoreFolderSelection();
                        this.overlayModifiedImages = Boolean(
                            this.worker.store(this.runtime).settings.overlayModifiedImages
                        );
                        this.scheduleImageCounts();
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
                ({ cacheChanged, cacheCleared, swipesChanged, queueFinished }) => {
                    this.overlayModifiedImages = Boolean(
                        this.worker.store(this.runtime).settings.overlayModifiedImages
                    );
                    if (swipesChanged || cacheCleared) this.swipeRevision++;
                    if (swipesChanged) return;
                    this.revision++;
                    if (!cacheView && (cacheChanged !== undefined || cacheCleared || queueFinished))
                        this.scheduleImageCounts();
                    if (cacheView && cacheCleared) this.undoHistory = [];
                    if (cacheView && cacheChanged) this.refreshCache();
                    this.$nextTick(() => this.draw());
                }
            );
        },
        mounted() {
            if (!cacheView) this.scheduleImageCounts();
        },
        activated() {
            if (!cacheView) this.scheduleImageCounts();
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
            clearTimeout(this.countTimer);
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
                if (event.ctrlKey && key === 'z') {
                    if (!this.undoHistory.length || this.imageBusy) return;
                    if (!event.repeat) this.undo();
                } else if (
                    this.swipeMode &&
                    !event.ctrlKey &&
                    ['arrowleft', 'arrowright', 'arrowup', 'arrowdown'].includes(key)
                ) {
                    if (
                        this.showConfidenceChart ||
                        this.$el?.ownerDocument?.querySelector(
                            '.v-overlay--active [role="dialog"], .v-dialog.v-overlay--active'
                        )
                    )
                        return;
                    if (key === 'arrowup') this.selectNeighbor(-1);
                    else if (key === 'arrowdown') this.advanceSwipe(false);
                    else if (!event.repeat)
                        this.decideSwipe(key === 'arrowright' ? 'correct' : 'incorrect');
                } else if (!event.ctrlKey && this.tools?.some((t) => t.key === key)) {
                    this.chooseTool(key);
                } else if (key === 'escape' && this.tool === 'p') {
                    this.cancelPolygon();
                } else if (this.tool && this.tool !== 'v') return;
                else if (
                    key === 'delete' &&
                    !event.ctrlKey &&
                    this.selectedBox &&
                    !this.imageBusy
                ) {
                    if (!event.repeat) this.removeBox();
                } else if (key === 'c' && event.ctrlKey && this.selectedBox) {
                    const copy = ({ polygon, shape, detectedText }, translation) => ({
                        polygon: polygon.map((p) => [...p]),
                        shape,
                        detectedText,
                        translation,
                    });
                    this.worker.regionClipboard = this.group?.length
                        ? this.current.boxes
                              .filter((b) => this.group.includes(b.id))
                              .map((b) => copy(b, this.boxText(b)))
                        : copy(this.selectedBox, this.selectedTranslation);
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
                const regions = Array.isArray(region) ? region : [region];
                const points = regions.flatMap((r) => r.polygon);
                const offsets = [width, height].map((size, axis) => {
                    const coordinates = points.map((point) => point[axis]);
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
                    let id = Math.max(0, ...boxes.map((b) => b.id));
                    const copies = regions.map((item) => ({
                        ...item,
                        id: ++id,
                        polygon: imagePolygon(
                            item.polygon.map(([x, y]) => [x + offsets[0], y + offsets[1]]),
                            width,
                            height
                        ),
                        origin: 'human',
                        lock: 'geometry',
                        review: false,
                        manualOcr: item.detectedText?.trim() ? 'done' : 'paddle',
                    }));
                    this.save([...boxes, ...copies]);
                    if (copies.length === 1) this.selectBox(id);
                    else this.selectMany(copies.map((b) => b.id));
                    this.editorMessage = '';
                } catch (error) {
                    this.editorMessage = error.message;
                }
            },
            scheduleImageCounts() {
                clearTimeout(this.countTimer);
                if (this.running) return;
                this.countTimer = setTimeout(() => {
                    if (this.running) return;
                    try {
                        this.countError = '';
                        this.imageCounts = this.worker.pendingImageCounts(
                            this.worker.store(this.runtime),
                            this.folderOptions.map(({ value }) => value)
                        );
                    } catch (error) {
                        this.imageCounts = null;
                        this.countError = error.message;
                    }
                }, 50);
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
            setOverlayModifiedImages(enabled) {
                const store = this.worker.store(this.runtime);
                this.worker.saveSettings(store, {
                    ...store.settings,
                    overlayModifiedImages: Boolean(enabled),
                });
                this.overlayModifiedImages = Boolean(enabled);
            },
            confirmRemoveRedundant() {
                ConfirmDialog.show({
                    message:
                        'Remove only image files identical to the original game images? All registered images, regions, translations and review decisions will be kept.',
                    actions: [
                        { label: 'Cancel', action: ConfirmDialog.close },
                        {
                            label: 'Remove redundant files',
                            action: async () => {
                                ConfirmDialog.close();
                                this.removingRedundant = true;
                                try {
                                    const result = await this.worker.removeRedundantImages(
                                        this.worker.store(this.runtime)
                                    );
                                    this.worker.updateStatus({
                                        running: false,
                                        message: `Removed ${result.removed} redundant files (${result.skipped} could not be compared).`,
                                    });
                                } catch (error) {
                                    this.worker.updateStatus({
                                        running: false,
                                        message: error.message,
                                    });
                                } finally {
                                    this.removingRedundant = false;
                                }
                            },
                        },
                    ],
                });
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
                        if (entry.group?.length) this.selectMany(entry.group);
                        else this.selectBox(entry.region);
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
                this.group = [];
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
                if (this.cachedLanguage !== this.runtime.targetLang) {
                    this.bulkSelection.clear();
                    this.swipeMode = false;
                    this.swipeNotice = false;
                }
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
                    this.group = [];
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

                const images = this.cacheImageFiles();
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
                        'Permanently clear the image registry, regions, review progress and image translations for all languages? Physical replacement files are kept by default.',
                    checkboxLabel: 'Also delete all physical replacement files',
                    actions: [
                        { label: 'No', action: ConfirmDialog.close },
                        {
                            label: 'Yes',
                            color: 'error',
                            action: async (_event, deleteFiles = false) => {
                                ConfirmDialog.close();
                                this.clearingCache = true;
                                try {
                                    await this.worker.clearImageCache(this.runtime, {
                                        deleteFiles,
                                    });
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
            toggleSwipeMode() {
                this.swipeMode = !this.swipeMode;
                this.swipeNotice = false;
                this.swipeFinished = false;
                if (!this.swipeMode) return;
                this.bulkMode = false;
                this.bulkSelection.clear();
                const files = this.cacheImageFiles();
                if (
                    files.some((row) => row.key === this.selectedKey) &&
                    !this.swipeDecisions.has(this.selectedKey)
                )
                    return;
                const first = files.find((row) => !this.swipeDecisions.has(row.key));
                if (first) this.navigateToImage(first);
                else if (files.length) {
                    if (!files.some((row) => row.key === this.selectedKey))
                        this.navigateToImage(files[0]);
                    this.swipeFinished = true;
                    this.swipeNotice = this.cachedKeys.every((key) => this.swipeDecisions.has(key));
                }
            },
            decideSwipe(decision) {
                if (!this.selectedKey || !this.cachedKeys.includes(this.selectedKey)) return;
                try {
                    this.worker.swipeImage(
                        this.worker.store(this.runtime),
                        this.selectedKey,
                        decision
                    );
                    this.advanceSwipe(true);
                } catch (error) {
                    this.editorMessage = error.message;
                }
            },
            advanceSwipe(decided) {
                const files = this.cacheImageFiles();
                const index = files.findIndex((row) => row.key === this.selectedKey);
                for (let offset = 1; offset <= files.length; offset++) {
                    const row = files[(index + offset) % files.length];
                    if (this.swipeDecisions.has(row.key)) continue;
                    this.swipeFinished = false;
                    this.swipeNotice = false;
                    if (row.key !== this.selectedKey) this.navigateToImage(row);
                    return;
                }
                if (decided && !this.swipeFinished) {
                    this.swipeFinished = true;
                    this.swipeNotice = this.cachedKeys.every((key) => this.swipeDecisions.has(key));
                } else this.selectNeighbor(1);
            },
            toggleBulkMode() {
                if (this.swipeMode) this.toggleSwipeMode();
                this.bulkMode = !this.bulkMode;
                this.bulkSelection.clear();
            },
            setBulkSelection(key, selected) {
                if (selected) this.bulkSelection.add(key);
                else this.bulkSelection.delete(key);
            },
            confirmBulkAction(action, swipeKeys) {
                const keys = [...(swipeKeys || this.bulkSelection)];
                if (!keys.length) return;
                const store = this.worker.store(this.runtime);
                const deleting = action === 'delete';
                const count =
                    keys.length +
                    (swipeKeys ? (deleting ? ' incorrect' : ' correct') : '') +
                    (keys.length === 1 ? ' image' : ' images') +
                    (swipeKeys ? ' across all folders' : '');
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
                                if (swipeKeys) {
                                    const current = new Set(
                                        deleting
                                            ? this.swipeGroups.incorrect
                                            : this.swipeGroups.correct
                                    );
                                    if (keys.some((key) => !current.has(key))) {
                                        this.editorMessage =
                                            'Swipe decisions changed. Please confirm again.';
                                        return;
                                    }
                                }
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
                    message:
                        'Remove this image and its regions from the translation cache? Modified image files will be kept.',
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
                                    const region = this.selectedId;
                                    this.deleteAndSelectNeighbor([key], () =>
                                        this.worker.deleteCachedImage(store, key)
                                    );
                                    this.rememberUndo({ key, record, region });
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
                this.drag = null;
                this.panDrag = null;
                this.leaveImage();
                this.drafts = {};
                this.selectedKey = row.key;
                this.measurePreview?.();
                const boxes = this.current?.boxes || [];
                const region = boxes.some(({ id }) => id === view?.region)
                    ? view.region
                    : this.swipeMode
                      ? null
                      : boxes[0]?.id;
                this.selectBox(region ?? null);
                this.editorMessage = '';
                const image = new (getRootWindow().Image)();
                image.onload = () => {
                    if (this.selectedKey !== row.key) return;
                    this.sourcePreview = image;
                    this.$nextTick(() => this.measurePreview?.());
                    if (!this.current) {
                        this.legacyRecord = {
                            ...this.worker.store(this.runtime).entries.get(row.key),
                            inCache: true,
                            width: image.naturalWidth,
                            height: image.naturalHeight,
                            boxes:
                                this.worker.store(this.runtime).entries.get(row.key)?.boxes ?? [],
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
                const boxes = this.current.boxes.map((box) => {
                    const polygon = this.previewPolygon(box);
                    return polygon === box.polygon ? box : { ...box, polygon };
                });
                if (this.viewMode === 'preview') {
                    const store = this.worker.store(this.runtime);
                    paintTranslatedImageRegions(
                        context,
                        this.worker.resolveImageBoxes(store, {
                            boxes,
                            spineSections: this.current.spineSections,
                        }),
                        store.settings.mode,
                        store.settings.outlineWidth
                    );
                } else if (this.viewMode === 'numbers')
                    paintNumberedImageRegions(context, boxes, {
                        selectedId: this.selectedId,
                        translucent: true,
                        warningThreshold: this.warningLimit,
                    });
            },
            points(p) {
                return p.map((a) => a.join(',')).join(' ');
            },
            cacheImageFiles() {
                const files = [];
                this.iterateFiles(this.cacheTree, files);
                return files;
            },
            neighbor(step) {
                const files = this.cacheImageFiles();
                const index = files.findIndex((r) => r.key === this.selectedKey);
                return files[index < 0 ? (step > 0 ? 0 : files.length - 1) : index + step];
            },
            selectNeighbor(step) {
                this.navigateToImage(this.neighbor(step));
            },
            navigateToImage(row) {
                if (!row) return;
                this.expandCacheImageParents(this.findCacheImageParents(row.key));
                this.selectRow(row);
                this.$nextTick(() => {
                    this.$refs.cacheTree
                        ?.querySelector('[aria-current="true"]')
                        ?.scrollIntoView({ block: 'nearest' });
                });
            },
            iterateFiles(nodes, files) {
                for (const node of nodes)
                    if (node.children) this.iterateFiles(node.children, files);
                    else if (!node.folder) files.push(node);
            },
            chooseTool(key) {
                this.cancelDrag();
                this.cancelPolygon();
                this.leaveImage();
                this.tool = key;
                this.$refs.preview?.ownerDocument.activeElement?.blur();
            },
            selectMany(ids) {
                this.selectBox(ids[0] ?? null);
                if (ids.length > 1) this.group = ids;
            },
            focusRegion(id) {
                if (this.selectedId !== id || this.group.length) this.selectBox(id);
            },
            boxText(box) {
                this.sharedCacheRevision;
                return (
                    this.worker.resolveImageTranslation(this.worker.store(this.runtime), box) || ''
                );
            },
            locked(box, field) {
                if (field === 'text') return box.lockedText !== undefined;
                if (field === 'key') return imageRegionLock(box) === 'full';
                return box.geometryLocked ?? imageRegionLock(box) === 'full';
            },
            lockIcon(box) {
                const count = this.lockOptions.filter((o) => this.locked(box, o.value)).length;
                return count === 3
                    ? 'mdi-lock'
                    : count
                      ? 'mdi-lock-outline'
                      : 'mdi-lock-open-variant-outline';
            },
            toggleLock(box, field, value) {
                const geometryLocked = field === 'geometry' ? value : this.locked(box, 'geometry');
                const key = field === 'key' ? value : this.locked(box, 'key');
                const lockedText =
                    field === 'text' ? (value ? this.boxText(box) : undefined) : box.lockedText;
                this.save(
                    this.current.boxes.map((b) =>
                        b.id === box.id
                            ? {
                                  ...b,
                                  isLocked: undefined,
                                  geometryLocked,
                                  lockedText,
                                  lock: key ? 'full' : geometryLocked ? 'geometry' : 'none',
                                  review: key ? false : b.review,
                              }
                            : b
                    )
                );
            },
            updateSource(box, value) {
                if (this.locked(box, 'key')) return;
                this.selectBox(box.id);
                this.editingRegionKey = true;
                this.regionKeyDraft = value;
                this.saveRegionKey();
            },
            updateText(box, value) {
                if (this.locked(box, 'text')) return;
                this.selectBox(box.id);
                this.translationDraft = value;
                this.saveTranslation();
            },
            async translateRegion(box) {
                const value = box.detectedText;
                const cacheKey = this.worker.imageCacheKey(this.runtime, value);
                const result = await this.runtime.engine.batchTranslate([
                    { type: 'images', value, id: 'image_0', cacheKey },
                ]);
                if (!result.successes.length)
                    throw new Error(result.failures[0]?.rejectReason || 'Translation failed.');
                return result.successes[0].translated;
            },
            async runRegion(box, ocr) {
                if (
                    this.imageBusy ||
                    this.locked(box, ocr ? 'key' : 'text') ||
                    (!ocr && !box.detectedText?.trim()) ||
                    blockTranslationForServerError(this.runtime)
                )
                    return;
                const record = this.current;
                this.regionJob = ocr ? 'Reading region…' : 'Translating…';
                this.editorMessage = '';
                try {
                    const value = ocr
                        ? await this.worker.recognizeRegion(
                              this.runtime.engine,
                              this.sourcePreview,
                              box.polygon,
                              spineSectionRotation(box, record.spineSections)
                          )
                        : await this.translateRegion(box);
                    if (record !== this.current) return;
                    this.regionJob = '';
                    if (!value?.trim()) this.editorMessage = 'No text returned.';
                    else if (ocr) this.updateSource(box, value);
                    else this.updateText(box, value);
                } catch (error) {
                    this.editorMessage = error.message;
                } finally {
                    this.regionJob = '';
                }
            },
            textRows(text) {
                return Math.min(6, (text || '').split(/\r\n|\r|\n/).length);
            },
            selectBox(id) {
                this.group = [];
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
                    group: this.group,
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
                    const id = Math.max(0, ...boxes.map((b) => b.id)) + 1;
                    this.save(
                        [
                            ...boxes,
                            {
                                id,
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

                    this.selectBox(id);
                    this.editorMessage = '';
                } catch (error) {
                    this.editorMessage = error.message;
                    this.draw();
                }
            },
            removeBox() {
                this.save(this.current.boxes.filter((b) => !this.selection.includes(b.id)));
                this.selectBox(null);
            },
            markReview() {
                this.save(
                    this.current.boxes.map((box) => {
                        if (!this.selection.includes(box.id) || this.locked(box, 'key')) return box;
                        if (box.origin === 'human' && !box.detectedText?.trim())
                            return { ...box, review: false, manualOcr: 'paddle' };
                        return { ...box, review: true, selectedReview: true };
                    })
                );
                this.editorMessage = 'Selected regions queued for review.';
            },
            previewPolygon(box, drag = this.drag) {
                if (drag?.offsets) {
                    const offset = drag.offsets.get(box.id);
                    return offset === undefined
                        ? box.polygon
                        : drag.polygon.slice(offset, offset + 4);
                }
                return box.id === drag?.id ? drag.polygon : box.polygon;
            },
            commitDrag(drag) {
                try {
                    const { boxes, width, height } = this.current;
                    const next = boxes.map((box) => {
                        const points = this.previewPolygon(box, drag);
                        if (
                            points === box.polygon ||
                            points.every(
                                ([x, y], i) => x === box.polygon[i][0] && y === box.polygon[i][1]
                            )
                        )
                            return box;
                        return { ...box, polygon: imagePolygon(points, width, height) };
                    });
                    if (next.some((box, i) => box !== boxes[i])) this.save(next);
                    else this.draw();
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
                                      lock: region.lock ?? (region.isLocked ? 'full' : 'geometry'),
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
            observePreview(element) {
                if (element === this.previewViewport) return;
                this.previewObserver?.disconnect();
                this.previewViewport = element;
                this.measurePreview = null;
                if (!element) return;
                const measure = () => {
                    if (element.clientWidth && this.current) {
                        this.previewWidth = Math.min(
                            this.current.width,
                            Math.max(1, element.clientWidth - 16),
                            (Math.max(1, element.clientHeight - 84) * this.current.width) /
                                this.current.height
                        );
                    }
                };
                this.measurePreview = measure;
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
                const pan = this.imagePan.map(
                    (offset, axis) =>
                        anchor[axis] - (anchor[axis] - offset) * (next / this.imageZoom)
                );
                this.imagePan =
                    next > 1
                        ? pan.map((n) => Math.max(0.1 - next, Math.min(0.9, n)))
                        : constrainImagePan(pan, next);
                this.imageZoom = next;
            },
            limitPan(pan, zoom = this.imageZoom) {
                return pan.map((n) => Math.max(0.1 - zoom, Math.min(0.9, n)));
            },
            wheelZoom(event) {
                if (this.drag || this.panDrag) return;
                const { width, height } = this.$refs.preview.getBoundingClientRect();
                if (!event.ctrlKey) {
                    const scale = event.deltaMode === 1 ? 16 : event.deltaMode === 2 ? height : 1;
                    this.imagePan = this.limitPan([
                        this.imagePan[0] -
                            ((event.deltaX || (event.shiftKey ? event.deltaY : 0)) *
                                scale *
                                this.imageZoom) /
                                width,
                        this.imagePan[1] -
                            ((event.shiftKey ? 0 : event.deltaY) * scale * this.imageZoom) / height,
                    ]);
                    return;
                }
                if (!event.deltaY) return;
                const p = this.pointer(event);
                this.zoomPreview(
                    event.deltaY < 0 ? 1.25 : 0.8,
                    p.map(
                        (n, i) =>
                            this.imagePan[i] +
                            (n * this.imageZoom) / (i ? this.current.height : this.current.width)
                    )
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
            leaveImage() {
                this.hoverId = null;
                this.hoverCursor = '';
            },
            hit(point) {
                const handle = this.handles.length
                    ? editorHandle(this.activePolygon, point, this.unit)
                    : null;
                const box = handle
                    ? this.selectedBox
                    : pickImageRegion(
                          this.$refs.preview.getContext('2d'),
                          this.current.boxes,
                          this.selectedBox,
                          ...point
                      );
                return { box, handle };
            },
            bounded([x, y]) {
                return [
                    Math.max(0, Math.min(x, this.current.width)),
                    Math.max(0, Math.min(y, this.current.height)),
                ];
            },
            beginDrag(event) {
                if (event.button !== 0 || !this.current || this.drag || this.panDrag) return;
                event.currentTarget.ownerDocument.activeElement?.blur();
                if (this.tool === 'h' || this.imageBusy) {
                    this.panDrag = { x: event.clientX, y: event.clientY, pan: this.imagePan };
                } else {
                    const start = this.pointer(event);
                    if (this.tool === 'p' || this.tool === 'k') {
                        if (this.bounded(start).some((n, i) => n !== start[i])) return;
                        if (this.tool === 'p') {
                            const points = [...(this.polygonPoints || []), start];
                            if (points.length === 4) {
                                this.polygonPoints = null;
                                this.addBox('polygon', points);
                            } else this.polygonPoints = points;
                            return;
                        }
                        this.drag = {
                            draft: 'rectangle',
                            start,
                            polygon: rectangleBetween(start, start),
                        };
                    } else {
                        const { box, handle } = this.hit(start);
                        const inGroup = box && this.group.includes(box.id);
                        if (!inGroup) this.selectBox(box?.id ?? null);
                        if (box) {
                            this.$refs.regionList
                                ?.querySelector('[data-region="' + box.id + '"]')
                                ?.scrollIntoView({ block: 'nearest' });
                            const members = inGroup
                                ? this.current.boxes.filter((b) => this.group.includes(b.id))
                                : [box];
                            if (members.some((b) => this.locked(b, 'geometry'))) {
                                if (inGroup)
                                    this.editorMessage =
                                        'Unlock geometry for all selected regions to move them together.';
                                return;
                            }
                            const original = inGroup
                                ? members.flatMap((b) => b.polygon)
                                : box.polygon;
                            this.drag = {
                                id: box.id,
                                start,
                                original,
                                polygon: original,
                                offsets: inGroup
                                    ? new Map(members.map((b, i) => [b.id, i * 4]))
                                    : null,
                                ...handle,
                            };
                        } else
                            this.drag = {
                                draft: 'selection',
                                start,
                                polygon: rectangleBetween(start, start),
                            };
                    }
                }
                event.currentTarget.setPointerCapture(event.pointerId);
            },
            moveDrag(event) {
                if (!this.current) return;
                if (this.panDrag) {
                    const { x, y, pan } = this.panDrag;
                    const { width, height } = this.$refs.preview.getBoundingClientRect();
                    this.imagePan = this.limitPan([
                        pan[0] + ((event.clientX - x) * this.imageZoom) / width,
                        pan[1] + ((event.clientY - y) * this.imageZoom) / height,
                    ]);
                    return;
                }
                const point = this.pointer(event);
                if (!this.drag) {
                    if (this.tool !== 'v' || this.imageBusy) return;
                    const { box, handle } = this.hit(point);
                    this.hoverId = box?.id;
                    this.hoverCursor =
                        handle?.cursor ||
                        (box && this.locked(box, 'geometry') ? 'pointer' : box ? 'move' : '');
                    return;
                }
                const { original, vertex, start, draft } = this.drag;
                if (draft) {
                    this.drag.polygon = rectangleBetween(start, this.bounded(point));
                    return;
                }
                const { width, height } = this.current;
                if (vertex >= 0)
                    this.drag.polygon =
                        this.selectedBox.shape === 'rectangle'
                            ? resizeImageRectangle(original, vertex, point, width, height)
                            : original.map((p, i) => (i === vertex ? this.bounded(point) : p));
                else this.drag.polygon = transformRegion(this.drag, point, width, height);
                this.draw();
            },
            endDrag(event) {
                this.panDrag = null;
                if (!this.drag) return;
                if (event) this.moveDrag(event);
                const drag = this.drag;
                const { original, polygon, draft, start } = drag;
                this.drag = null;
                if (draft) {
                    const [[l, t], , [r, b]] = polygon;
                    if (l === r || t === b) return;
                    if (draft === 'rectangle') this.addBox('rectangle', polygon);
                    else
                        this.selectMany(
                            this.current.boxes
                                .filter((box) =>
                                    box.polygon.every(
                                        ([x, y]) => x >= l && x <= r && y >= t && y <= b
                                    )
                                )
                                .map((box) => box.id)
                        );
                } else if (
                    event &&
                    this.pointer(event).some((n, i) => Math.abs(n - start[i]) > this.unit * 0.5)
                )
                    this.commitDrag(drag);
                else if (drag.offsets) this.selectBox(drag.id);
                else if (original !== polygon) this.draw();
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
