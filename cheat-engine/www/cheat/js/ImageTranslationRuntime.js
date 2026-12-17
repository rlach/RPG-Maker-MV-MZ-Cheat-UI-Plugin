import {
    buildSpineSectionTasks,
    cropSpineSection,
    discoverSpineAtlases,
    spineSectionBox,
    spineSectionOverlapsDetection,
} from './SpineSectionReview.js';
import { blockTranslationForServerError } from './translation-runtime/TranslationServerStatus.js';
import { recordImageReview, recordImageRegionRemovals } from './ImageTranslationConfidence.js';
import { translationTaskbarFor } from './TranslationTaskbar.js';
import { BatchSummaryReporter } from '../translate-engines/batch-manager/BatchSummaryReporter.js';
import { StreamJsonParser } from '../translate-engines/ai-engine/StreamJsonParser.js';
import { decodedCacheImageUrl } from './translation-runtime/TranslatedImageResource.js';
import {
    ensureImageExporterRuntime,
    ImageDecodeError,
    toLogicalRelativePath,
} from './ImageExporterRuntime.js';
import {
    getRootWindow,
    ensureRootWindowStateValue,
    notifyRootWindowEvent,
} from './RootWindowState.js';
import {
    imagePolygon,
    hasDistinctImageTranslation,
    paintTranslatedImageRegions,
} from './ImageTranslationGeometry.js';

import {
    addMissingOcrRegions,
    applyImageOcrCorrections,
    imageCorrectionSchema,
    parseImageCorrection,
    buildPaddleRegions,
    imageRegionLock,
} from './ImageOcrReview.js';

export const IMAGE_TRANSLATION_EVENT = 'cheat:image-translation';
const node = (name) => getRootWindow().require(name);
const manualOcrStage = (box) => {
    if (box.origin !== 'human' || box.detectedText?.trim() || imageRegionLock(box) === 'full')
        return null;
    return box.manualOcr ?? (box.textConfidence === undefined ? 'paddle' : null);
};
const needsManualPaddle = (box) => manualOcrStage(box) === 'paddle';
const needsManualLlm = (box) => manualOcrStage(box) === 'llm';
const needsManualOcr = (box) => needsManualPaddle(box) || needsManualLlm(box);
const needsRegionReview = (box) => box.review && !needsManualOcr(box);

export function imageTranslationFolder(key) {
    const separator = key.indexOf('/');
    return separator === -1 ? '' : key.slice(0, separator);
}

function indexImageKey(index, key) {
    const folded = key.toLowerCase();
    if (!index.has(folded)) index.set(folded, key);
    else if (index.get(folded) !== key) index.set(folded, null);
}

export function buildImageTranslationQueue(sourceKeys, cachedKeys, folders, entries) {
    const cached = new Set(cachedKeys);
    const selected = new Set(folders);
    const candidates = new Set([
        ...cached,
        ...sourceKeys.filter((key) => selected.has(imageTranslationFolder(key))),
    ]);
    return [...candidates].filter((key) => {
        const record = entries.get(key);
        return (
            !record ||
            (!record.accepted &&
                (record.provisional ||
                    !!record.imageReviewStage ||
                    record.boxes.some((box) => needsRegionReview(box) || needsManualOcr(box)))) ||
            (!record.cached && cached.has(key))
        );
    });
}

class PaddleWorkerError extends Error {}

export async function runImageTranslationPasses(
    queue,
    { signal, repeatUntilSuccess, attempt, onFailure, beforeRetry, beginPass, onSettled }
) {
    const failures = new Set();
    let undecodable = 0;
    let pending = queue;
    let completed = 0;
    for (let pass = 1; pending.length && !signal.aborted; pass++) {
        let errors = 0;
        beginPass?.(pending.length, pass);
        for (const [index, key] of pending.entries()) {
            if (signal.aborted) break;
            try {
                await attempt(key, { pass, index, total: pending.length });
                if (signal.aborted) break;
                failures.delete(key);
                completed++;
            } catch (error) {
                if (signal.aborted) break;
                if (error instanceof PaddleWorkerError) throw error;
                const retryable = !(error instanceof ImageDecodeError);
                if (retryable) failures.add(key);
                else {
                    failures.delete(key);
                    undecodable++;
                }
                errors++;
                onFailure?.(key, error, retryable);
            }
            onSettled?.(key, index + 1, errors);
        }
        if (!repeatUntilSuccess || !failures.size || signal.aborted) break;
        pending = [...failures];
        await beforeRetry?.(pending.length, pass + 1);
    }
    return { completed, failed: failures.size, ...(undecodable ? { undecodable } : {}) };
}

function waitForRetry(signal) {
    return new Promise((resolve) => {
        if (signal.aborted) {
            resolve();
            return;
        }
        const finish = () => {
            clearTimeout(timer);
            signal.removeEventListener('abort', finish);
            resolve();
        };
        const timer = setTimeout(finish, 2000);
        signal.addEventListener('abort', finish, { once: true });
    });
}

function paddleDeviceLabel(device) {
    return device.startsWith('gpu') ? 'GPU' : 'CPU';
}

function loadImage(dataUrl) {
    return new Promise((resolve, reject) => {
        const image = new (getRootWindow().Image)();
        image.onload = () => resolve(image);
        image.onerror = () => reject(new ImageDecodeError('Cannot decode image'));
        image.src = dataUrl;
    });
}

function startPaddle(python, model, device, minScore, onLoading) {
    const script = node('path').resolve(
        ensureImageExporterRuntime().getImageRootAbsolutePath(),
        '..',
        'cheat',
        'js',
        'image-translation-paddle.py'
    );
    if (!node('fs').existsSync(script))
        throw new Error('Paddle worker script not found: ' + script);
    const child = node('child_process').spawn(python, [script, model, device, String(minScore)], {
        windowsHide: true,
    });
    const output = node('readline').createInterface({ input: child.stdout });
    let pending;
    let failure;
    let diagnostics = '';
    let startup;
    const ready = new Promise((resolve, reject) => {
        startup = { resolve, reject };
    });
    function fail(error) {
        failure = new PaddleWorkerError(error.message);
        startup?.reject(failure);
        startup = null;
        pending?.reject(failure);
        pending = null;
    }
    child.stderr.on('data', (data) => {
        diagnostics = (diagnostics + data).slice(-2000);
    });
    child.on('error', fail);
    child.stdin.on('error', fail);
    child.on('close', (code) =>
        fail(new Error('Paddle exited (' + code + '). ' + diagnostics.trim()))
    );
    output.on('line', (line) => {
        try {
            const result = JSON.parse(line);
            if (result.event === 'loading') {
                onLoading(result.device);
                return;
            }
            if (result.event === 'ready') {
                startup?.resolve(result.device);
                startup = null;
                return;
            }
            if (result.error) throw new Error(result.error);
            pending?.resolve(result);
            pending = null;
        } catch (error) {
            if (startup) fail(error);
            else {
                pending?.reject(error);
                pending = null;
            }
        }
    });
    return {
        ready,
        detect(png, polygons, { detectOnly = false } = {}) {
            if (failure) return Promise.reject(failure);
            return new Promise((resolve, reject) => {
                pending = { resolve, reject };
                const image = png.toString('base64');
                child.stdin.write(
                    (polygons || detectOnly
                        ? JSON.stringify({ image, polygons, detectOnly })
                        : image) + '\n'
                );
            });
        },
        stop() {
            child.kill();
        },
    };
}

export const DEFAULT_IMAGE_LOCKED_THRESHOLD = 0.9;
const OCR_BACKGROUND_COLOR = '#ff00ff';

const needsInitialOcr = (box) =>
    !box.detectedText &&
    box.textConfidence === undefined &&
    box.manualOcr === undefined &&
    imageRegionLock(box) !== 'full' &&
    !needsManualOcr(box);

function manualRegionImage(image, polygon) {
    const xs = polygon.map(([x]) => x);
    const ys = polygon.map(([, y]) => y);
    const x = Math.floor(Math.min(...xs));
    const y = Math.floor(Math.min(...ys));
    const width = Math.max(1, Math.ceil(Math.max(...xs)) - x);
    const height = Math.max(1, Math.ceil(Math.max(...ys)) - y);
    const canvas = getRootWindow().document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    try {
        const context = canvas.getContext('2d');
        context.fillStyle = OCR_BACKGROUND_COLOR;
        context.fillRect(0, 0, width, height);
        context.beginPath();
        polygon.forEach(([px, py], index) =>
            index ? context.lineTo(px - x, py - y) : context.moveTo(px - x, py - y)
        );
        context.closePath();
        context.clip();
        context.drawImage(image, x, y, width, height, 0, 0, width, height);
        return canvas.toDataURL('image/png');
    } finally {
        canvas.width = canvas.height = 0;
    }
}

async function readManualRegionWithLlm(engine, imageUrl, signal) {
    const { text } = await engine.requestChatCompletion(
        {
            stream: true,
            max_tokens: 1024,
            messages: [
                {
                    role: 'user',
                    content: [
                        {
                            type: 'text',
                            text: 'Transcribe only the visible writing in this cropped region in its original language and line order. Do not translate or guess. Return {"text":""} if there is no readable writing.',
                        },
                        { type: 'image_url', image_url: { url: imageUrl } },
                    ],
                },
            ],
        },
        {
            signal,
            recoverableConnectionError: true,
            exclusiveOwner: true,
            monitorJson: false,
            responseSchema: {
                type: 'object',
                properties: { text: { type: 'string' } },
                required: ['text'],
                additionalProperties: false,
            },
        }
    );
    if (signal.aborted) return '';
    const response = StreamJsonParser.parseObjectStrict(
        text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')
    );
    if (typeof response.text !== 'string' || Object.keys(response).length !== 1)
        throw new Error('Invalid region transcription');
    return response.text.trim();
}

async function recognizeUnseededRegions(paddle, png, boxes, minScore) {
    const pending = boxes.filter(needsInitialOcr);
    if (!pending.length) return boxes;
    const { texts, textScores } = await paddle.detect(
        png,
        pending.map((box) => box.polygon)
    );
    const updates = new Map(
        pending.map((box, index) => {
            const detectedText = texts[index]?.trim() || '';
            const textConfidence = textScores[index] ?? 0;
            return [
                box.id,
                {
                    ...box,
                    detectedText,
                    textConfidence,
                    isUnreadable: !detectedText || textConfidence < minScore,
                },
            ];
        })
    );
    return boxes.map((box) => updates.get(box.id) ?? box);
}

async function reviewImage(
    engine,
    image,
    boxes,
    signal,
    { removeNumberOnly, lockedThreshold, allowLlmSections = false, animationSheet = false }
) {
    const manual = new Map(
        boxes
            .filter((box) => box.origin === 'human' && box.manualOcr && !needsRegionReview(box))
            .map((box) => [box.id, { ...box, review: false }])
    );
    const restoreManual = (regions) => regions.map((box) => manual.get(box.id) ?? box);
    boxes = boxes.map((box) => (manual.has(box.id) ? { ...box, lock: 'full' } : box));
    const document = getRootWindow().document;
    const source = document.createElement('canvas');
    const width = (source.width = image.naturalWidth || image.width);
    const height = (source.height = image.naturalHeight || image.height);
    const drawing = source.getContext('2d');
    drawing.fillStyle = OCR_BACKGROUND_COLOR;
    drawing.fillRect(0, 0, width, height);
    drawing.drawImage(image, 0, 0);
    const sourceImage = source.toDataURL('image/png');
    source.width = source.height = 0;

    const proposals = boxes.map((box) => ({
        id: box.id,
        detectedText: box.detectedText || '',
        isUnreadable: box.isUnreadable || !box.detectedText,
        polygon: box.polygon.map(([x, y]) => [
            Math.round((x * 1000) / width),
            Math.round((y * 1000) / height),
        ]),
        lock:
            imageRegionLock(box) === 'none' && box.confidence > lockedThreshold
                ? 'geometry'
                : imageRegionLock(box),
    }));
    const candidates = boxes.filter((box) => imageRegionLock(box) !== 'full');
    if (!candidates.length && (boxes.length || !allowLlmSections))
        return restoreManual(
            applyImageOcrCorrections(boxes, {}, { removeNumberOnly, lockedThreshold })
        );
    if (signal.aborted) return [];
    const ids = candidates.map(({ id }) => id);
    const allowAdditions = allowLlmSections;
    const prompt = [
        'First inspect the whole SOURCE image and output "type" as the first key in the JSON object. Use "text" if it is entirely or almost entirely writing, "mixed" if it combines illustration with intentional writing such as readable labels, onomatopoeia, speech bubbles, or signage in the background, and "image-only" if it contains no intentional writing.',
        'For image-only, return exactly {"type":"image-only"} and stop. Omit all regions and additions, even when OCR proposes them or a region is locked.',
        'OCR guesses are unverified and do not establish that text exists. Repeated sprites, sparks, feathers, weapons, patterns, particles, outlines and their fragments are artwork even when they resemble glyphs. Do not name icons, caption artwork or infer missing glyphs.',
        'For text or mixed, continue after "type" with exactly the region keys specified below. For each requested region use {"action":"keep","text":""} or action unreadable, remove, or correct. Supply text only for correct. Never return translations, explanations, or kbase.',
        ...(animationSheet
            ? [
                  'SOURCE is an animation sprite sheet. Judge each polygon in the context of the whole sheet. Repeated shapes across frames are visual effects unless they form clearly intentional writing.',
              ]
            : []),
        'All proposals, including normalized coordinates: ' + JSON.stringify(proposals),
        ids.length
            ? 'Required region keys: ' +
              ids.map((id) => 'r' + id).join(', ') +
              '. Remove unlocked proposals unless you can positively identify intentional writing inside their polygons. Use unreadable for real writing you cannot transcribe or a protected region with no readable writing. Keep a complete word or meaningful label when its visible text matches the OCR. Padding is acceptable. Use correct to transcribe actual visible glyphs when the OCR differs. Never change geometry or swap IDs.'
            : 'No OCR regions were proposed.',
        'For text or mixed, geometry locks protect regions from removal but allow text corrections. If a geometry-locked region has no text, classify it as unreadable. Full locks protect the region and its text.',
        ...(removeNumberOnly
            ? [
                  'Remove unlocked regions containing only digits. For geometry-locked regions, transcribe the digits.',
              ]
            : []),
        allowAdditions
            ? 'Include an add array. Add only clearly readable missing words, meaningful labels or lines. Require at least two visible letters or digits, except for a single CJK ideograph (for example 火) that is visibly printed and stands on its own as a complete word or label. Never add a fragment of a word, an isolated letter, an all-digit string, decoration, or a guess based on OCR. Return add:[] unless you can point to the exact inscription in SOURCE. Use {"text":"exact source","bbox":[xMin,yMin,xMax,yMax]} in coordinates 0–1000 relative to SOURCE. Never overlap a kept region or another addition.'
            : 'Only review the requested regions.',
    ].join('\n');
    const { text } = await engine.requestChatCompletion(
        {
            stream: true,
            max_tokens: 4096,
            messages: [
                {
                    role: 'system',
                    content:
                        'You correct OCR in its source language. Output only the requested OCR edit object. There is no knowledge-base or translation task.',
                },
                {
                    role: 'user',
                    content: [
                        { type: 'text', text: prompt },
                        { type: 'image_url', image_url: { url: sourceImage } },
                    ],
                },
            ],
        },
        {
            signal,
            recoverableConnectionError: true,
            exclusiveOwner: true,
            monitorJson: false,
            responseSchema: imageCorrectionSchema(ids, allowAdditions),
        }
    );
    if (signal.aborted) return [];
    const delta = parseImageCorrection(text, ids, allowAdditions);
    if (delta.type === 'image-only') return manual.size ? [...manual.values()] : null;
    const verified = candidates.filter((box) => delta.keep.includes(box.id));
    const empty = verified.find((box) => !box.detectedText?.trim());
    if (empty) throw new Error('Empty region cannot be kept: ' + empty.id);
    const corrections = {
        ...Object.fromEntries(
            verified.filter((box) => box.isUnreadable).map((box) => [box.id, box.detectedText])
        ),
        ...Object.fromEntries(delta.remove.map((id) => [id, null])),
        ...Object.fromEntries(delta.correct.map(({ id, text }) => [id, text])),
    };
    const unreadableIds = new Set(delta.unreadable);
    const kept = applyImageOcrCorrections(boxes, corrections, {
        removeNumberOnly,
        lockedThreshold,
        unreadableIds,
    });
    const allowAnimationAdditions = kept.some(
        (box) => !box.isUnreadable && box.detectedText?.trim()
    );
    return restoreManual(
        addMissingOcrRegions(
            kept,
            allowAdditions && (!animationSheet || allowAnimationAdditions) ? delta.add : [],
            boxes,
            width,
            height
        )
    );
}

class ImageTranslationRuntime {
    stores = new Map();
    variants = new WeakMap();
    status = { running: false, message: '' };

    store(runtime) {
        const language = runtime.targetLang;
        if (!/^[\w-]+$/.test(language)) throw new Error('Invalid target language');
        const base = runtime.getSplitCacheDirectoryPath();
        if (!base) throw new Error('Translation cache is unavailable');
        const dir = node('path').join(base, 'image-translation', language);
        if (!this.stores.has(dir)) {
            const fs = node('fs');
            const recordsDir = node('path').join(dir, 'records');
            const entries = new Map();
            const caseInsensitive = node('process').platform === 'win32';
            const recordKeys = new Map();
            const readRecords = (directory, prefix = '') => {
                for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
                    const path = node('path').join(directory, entry.name);
                    if (entry.isDirectory()) readRecords(path, prefix + entry.name + '/');
                    else if (entry.isFile() && entry.name.endsWith('.json')) {
                        const key = prefix + entry.name.slice(0, -5);
                        entries.set(key, JSON.parse(fs.readFileSync(path, 'utf8')));
                        if (caseInsensitive) indexImageKey(recordKeys, key);
                    }
                }
            };
            if (fs.existsSync(recordsDir)) readRecords(recordsDir);
            const path = node('path');
            const settingsPath = path.join(
                path.dirname(base),
                `image-translation.${language}.json`
            );
            const settings = fs.existsSync(settingsPath)
                ? JSON.parse(fs.readFileSync(settingsPath, 'utf8'))
                : {};
            this.stores.set(dir, {
                dir,
                recordsDir,
                entries,
                caseInsensitive,
                recordKeys,
                settingsPath,
                settings,
                runtime,
                base,
                language,
            });
        }
        return this.stores.get(dir);
    }

    defaultPython(saved) {
        const path = node('path');
        const root = path.join(node('process').env.APPDATA || '', 'RpgMakerImageOCR');
        const cpu = path.join(root, '.venv', 'Scripts', 'python.exe');
        const gpuRoot = path.join(root, '.venv-gpu');
        const gpu = path.join(gpuRoot, 'Scripts', 'python.exe');
        if (saved && path.normalize(saved).toLowerCase() !== cpu.toLowerCase()) return saved;
        return node('fs').existsSync(
            path.join(gpuRoot, 'Lib', 'site-packages', 'paddle', '__init__.py')
        )
            ? gpu
            : cpu;
    }

    updateStatus(status) {
        this.status = status;
        notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT);
    }

    saveSettings(store, settings) {
        const fs = node('fs');
        fs.mkdirSync(node('path').dirname(store.settingsPath), { recursive: true });
        fs.writeFileSync(store.settingsPath + '.tmp', JSON.stringify(settings));
        fs.renameSync(store.settingsPath + '.tmp', store.settingsPath);
        store.settings = settings;
        this.variants = new WeakMap();
        notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT);
    }

    saveRecord(store, key, record, { notify = true } = {}) {
        const fs = node('fs');
        const recordPath = ensureImageExporterRuntime()
            .getCacheImagePath(store.recordsDir, key)
            .replace(/\.png$/, '.json');
        if (!recordPath) throw new Error('Invalid image record path');
        fs.mkdirSync(node('path').dirname(recordPath), { recursive: true });
        const normalizeLock = (box) =>
            box.isLocked ? { ...box, lock: imageRegionLock(box) } : box;
        const serialized = JSON.stringify(
            { ...record, boxes: record.boxes.map(normalizeLock) },
            (field, value) => (field === 'translation' || field === 'isLocked' ? undefined : value)
        );
        fs.writeFileSync(recordPath + '.tmp', serialized);
        fs.renameSync(recordPath + '.tmp', recordPath);
        const cacheChanged = Boolean(store.entries.get(key)?.cached) !== Boolean(record.cached);
        store.entries.set(key, JSON.parse(serialized));
        if (store.caseInsensitive) indexImageKey(store.recordKeys, key);
        if (notify) notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { cacheChanged });
    }

    pngPath(store, key) {
        return ensureImageExporterRuntime().getCacheImagePath(
            ensureImageExporterRuntime().getCacheRoot(store.base, store.language),
            key
        );
    }

    cachedImageRoots(store) {
        const path = node('path');
        return [
            path.join(store.base, store.language),
            path.join(store.dir, 'assets'),
            ensureImageExporterRuntime().getCacheRoot(store.base, store.language),
        ];
    }

    isImageBusy(store, key) {
        const batch = this.activeBatch;
        return (
            batch?.store === store &&
            (batch.pending.has(key) ||
                batch.atlasTaskKeys?.get(key)?.some((task) => batch.pending.has(task)))
        );
    }

    assertEditable(store, key) {
        if (this.isImageBusy(store, key))
            throw new Error('Image is in the active translation queue');
    }

    saveImageEdits(store, key, record, translationRegion) {
        this.assertEditable(store, key);
        const previous = store.entries.get(key);
        if (record.accepted && record.boxes.some((box) => box.review || needsManualOcr(box)))
            record = { ...record, accepted: false };
        if (translationRegion !== undefined) {
            const boxes = record.boxes.filter(({ id }) => id === translationRegion);
            this.indexRecord(store, { boxes }, true, true);
        }
        this.indexRecord(store, record);
        this.saveRecord(store, key, record);
        this.removeUnusedImageKeys(store, previous, record);
    }

    deleteCachedImage(store, key) {
        this.deleteCachedImages(store, [key]);
    }

    deleteCachedImages(store, keys) {
        for (const key of keys) this.assertEditable(store, key);
        const removedBoxes = [];
        try {
            ensureImageExporterRuntime().deleteCachedImages(
                this.cachedImageRoots(store),
                keys,
                (key) => {
                    const previous = store.entries.get(key);
                    store.cachedFiles?.delete(key);
                    this.saveRecord(
                        store,
                        key,
                        {
                            cached: false,
                            boxes: [],
                            ...(key.startsWith('spines/') ? { spineDeleted: true } : {}),
                            ...(previous?.boxes?.length || previous?.confidenceStats
                                ? { confidenceStats: recordImageRegionRemovals(previous, []) }
                                : {}),
                        },
                        { notify: false }
                    );
                    for (const detectedText of this.imageSources(previous))
                        removedBoxes.push({ detectedText });
                }
            );
        } finally {
            this.removeUnusedImageKeys(store, { boxes: removedBoxes }, { boxes: [] });
            notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { cacheChanged: true });
        }
    }

    async clearImageCache(runtime) {
        const exporter = ensureImageExporterRuntime();
        if (
            this.status.running ||
            this.resetting ||
            exporter.isExportInProgress() ||
            runtime.isNonOtfTranslationProcessActive()
        )
            throw new Error(
                'Stop active translation and image export jobs before clearing the image cache.'
            );

        const fs = node('fs');
        const path = node('path');
        const base = this.store(runtime).base;
        const directories = (parent) =>
            fs.existsSync(parent) && fs.lstatSync(parent).isDirectory()
                ? fs
                      .readdirSync(parent, { withFileTypes: true })
                      .filter((entry) => entry.isDirectory())
                      .map((entry) => path.join(parent, entry.name))
                : [];
        const translationRoot = path.join(base, 'image-translation');
        const imageRoot = path.join(base, 'img');
        const languageDirs = directories(translationRoot);
        const removeRecords = (directory) => {
            if (!fs.existsSync(directory) || !fs.lstatSync(directory).isDirectory()) return;
            for (const entry of fs.readdirSync(directory, { withFileTypes: true })) {
                const file = path.join(directory, entry.name);
                if (entry.isDirectory()) removeRecords(file);
                else if (entry.isFile() && /\.json(?:\.tmp)?$/.test(entry.name))
                    fs.unlinkSync(file);
            }
        };
        this.resetting = true;
        try {
            for (const directory of languageDirs) removeRecords(path.join(directory, 'records'));
            const imageRoots = [
                ...directories(imageRoot),
                ...languageDirs.map((directory) => path.join(directory, 'assets')),
                ...directories(base).filter(
                    (directory) =>
                        /^[a-z]{2,3}(?:[-_][a-z0-9]+)*$/i.test(path.basename(directory)) &&
                        directory !== imageRoot
                ),
            ];
            exporter.clearCachedImageFiles(
                imageRoots.filter(
                    (directory) => fs.existsSync(directory) && fs.lstatSync(directory).isDirectory()
                )
            );

            for (const [key] of runtime.translationCache) {
                if (key.startsWith('images:'))
                    runtime.deleteCacheValue(key, { persist: false, notify: false });
            }
            for (const store of this.stores.values()) {
                if (store.base !== base) continue;
                store.entries.clear();
                store.recordKeys.clear();
                store.cachedFiles?.clear();
                delete store.editorView;
            }
            this.variants = new WeakMap();
            runtime.persistCache();
            while (runtime.saving) await new Promise((resolve) => setTimeout(resolve, 25));
            await runtime.flush();
            runtime.notifyCacheRuntime('image-cache-cleared');
            this.status = { running: false, message: 'Image cache cleared.' };
            notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, {
                cacheChanged: true,
                cacheCleared: true,
            });
        } finally {
            this.resetting = false;
        }
    }

    setImageAccepted(store, key, record, accepted) {
        this.assertEditable(store, key);
        const next = this.withAcceptance(record, accepted);
        this.saveRecord(store, key, next);
        this.removeUnusedImageKeys(store, record, next);
    }

    withAcceptance(record, accepted) {
        if (!accepted) return { ...record, accepted };
        return {
            ...record,
            accepted,
            imageReviewStage: undefined,
            provisional: undefined,
            reviewSources: undefined,
            boxes: record.boxes.map((box) => ({ ...box, review: false })),
            spineSections:
                record.spineSections &&
                Object.fromEntries(
                    Object.keys(record.spineSections).map((id) => [id, { complete: true }])
                ),
        };
    }

    acceptCachedImages(store, keys) {
        const cached = new Set(this.listCachedImages(store));
        const records = keys.map((key) => {
            this.assertEditable(store, key);
            if (!cached.has(key)) throw new Error('Cached image is missing: ' + key);
            const record = store.entries.get(key);
            if (record?.cached) return record;
            const png = this.readCachedImage(store, key);
            if (png.length < 24) throw new ImageDecodeError('Incomplete PNG data: ' + key);
            return {
                ...record,
                cached: true,
                baseFromCache: true,
                width: png.readUInt32BE(16),
                height: png.readUInt32BE(20),
                boxes: record?.boxes ?? [],
            };
        });
        try {
            for (const [index, key] of keys.entries()) {
                const record = records[index];
                const next = this.withAcceptance(record, true);
                this.saveRecord(store, key, next, { notify: false });
                this.removeUnusedImageKeys(store, record, next);
            }
        } finally {
            notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { cacheChanged: true });
        }
    }

    queueImageReview(store, key, record) {
        this.assertEditable(store, key);
        this.saveRecord(store, key, {
            ...record,
            accepted: false,
            spineDeleted: false,
            spineSections: undefined,
            imageReviewStage: 'detect',
        });
    }

    async sendDumpImageToCache(runtime, key) {
        const store = this.store(runtime);
        this.listCachedImages(store);
        key = this.cachedImageKey(store, key) ?? this.recordImageKey(store, key) ?? key;
        this.assertEditable(store, key);
        await this.cacheImage(store, key);
        const record = store.entries.get(key);
        const png = this.readCachedImage(store, key);
        if (png.length < 24) throw new ImageDecodeError('Incomplete PNG data: ' + key);
        this.queueImageReview(store, key, {
            ...record,
            cached: true,
            baseFromCache: true,
            manuallyAdded: true,
            width: png.readUInt32BE(16),
            height: png.readUInt32BE(20),
            boxes: record?.boxes || [],
        });
    }

    listCachedImages(store) {
        const path = node('path');
        const exporter = ensureImageExporterRuntime();
        const files = new Map();
        const assets = path.join(store.dir, 'assets');
        for (const root of this.cachedImageRoots(store)) {
            for (const file of exporter.collectSourceImageFiles(root)) {
                const key = toLogicalRelativePath(file);
                if (root === assets && store.entries.get(key)?.cached === false) continue;
                files.set(key, path.join(root, file));
            }
        }
        store.cachedFiles = files;
        store.cachedKeysByCase = new Map();
        if (store.caseInsensitive) {
            for (const key of files.keys()) indexImageKey(store.cachedKeysByCase, key);
        }
        return [...files.keys()].sort();
    }

    cachedImageKey(store, key) {
        if (store.cachedFiles.has(key)) return key;
        return store.cachedKeysByCase.get(key.toLowerCase()) ?? null;
    }

    recordImageKey(store, key) {
        if (store.entries.has(key)) return key;
        return store.recordKeys.get(key.toLowerCase()) ?? null;
    }

    readCachedImage(store, key) {
        const fs = node('fs');
        const asset = this.pngPath(store, key);
        let file = fs.existsSync(asset) ? asset : store.cachedFiles?.get(key);
        if (!file || !fs.existsSync(file)) {
            this.listCachedImages(store);
            file = store.cachedFiles.get(key);
        }
        if (!file) throw new Error('Cached image is missing: ' + key);
        const bytes = fs.readFileSync(file);
        if (/\.(rpgmvp|png_)$/i.test(file)) {
            return node('buffer').Buffer.from(
                decodedCacheImageUrl(bytes, getRootWindow()).split(',')[1],
                'base64'
            );
        }
        return bytes;
    }

    preview(store, key) {
        return 'data:image/png;base64,' + this.readCachedImage(store, key).toString('base64');
    }

    async decodeImage(key) {
        const exporter = ensureImageExporterRuntime();
        const fs = node('fs');
        const source = exporter.resolveExistingImageSource(
            fs,
            node('path'),
            exporter.getImageRootAbsolutePath(),
            {
                logicalRelativePath: key,
            }
        );
        if (source && fs.statSync(source.filePath).size === 0)
            throw new ImageDecodeError('Image file is empty: ' + key);
        const bitmap = await exporter.loadBitmapByUrl(
            'img/' + exporter.encodeRelativeLogicalPath(key) + '.png'
        );
        try {
            return exporter.bitmapToPngBuffer(bitmap);
        } finally {
            bitmap.destroy?.();
        }
    }

    cacheImage(store, key, png) {
        const exporter = ensureImageExporterRuntime();
        const root = exporter.getCacheRoot(store.base, store.language);
        return exporter.sendImageToCache(root, key, png);
    }

    async readSpinePage(key) {
        const exporter = ensureImageExporterRuntime();
        const fs = node('fs');
        const source = exporter.resolveExistingImageSource(
            fs,
            node('path'),
            exporter.getImageRootAbsolutePath(),
            {
                logicalRelativePath: key,
            }
        );
        const png =
            source?.kind === 'plain'
                ? fs.readFileSync(source.filePath)
                : await this.decodeImage(key);
        if (png.length < 24 || png.readUInt32BE(16) * png.readUInt32BE(20) > 33554432)
            throw new ImageDecodeError('Invalid or oversized Spine atlas page: ' + key);
        return png;
    }

    async processSpineSection(
        store,
        task,
        {
            engine,
            signal,
            phase,
            pageCache,

            removeNumberOnly,
            allowLlmSections,
            lockedThreshold,
            minScore,
        }
    ) {
        const { key, section } = task;
        const root = getRootWindow();
        const previous = store.entries.get(key) || {
            cached: store.cachedFiles?.has(key) || false,
            baseFromCache: store.cachedFiles?.has(key) || false,
            boxes: [],
        };
        if (pageCache.key !== key) {
            pageCache.key = null;
            pageCache.image = null;
            pageCache.png = null;
            const png =
                previous.cached || store.cachedFiles?.has(key)
                    ? this.readCachedImage(store, key)
                    : await this.readSpinePage(key);
            if (signal.aborted) return;
            const url = root.URL.createObjectURL(new root.Blob([png], { type: 'image/png' }));
            try {
                pageCache.image = await loadImage(url);
            } finally {
                root.URL.revokeObjectURL(url);
            }
            pageCache.key = key;
            pageCache.png = png;
        }
        if (signal.aborted) return;
        const { image, png } = pageCache;
        let crop;
        try {
            crop = cropSpineSection(root.document, image, section);
        } catch (error) {
            throw new ImageDecodeError(error.message + ': ' + section.name);
        }
        const { canvas, fromAtlas, toAtlas } = crop;
        const { width, height } = canvas;
        try {
            const state = previous.spineSections?.[section.id];
            const activeBoxes = previous.boxes.filter((box) => spineSectionBox(section, box));
            const toCrop = (box) => ({ ...box, polygon: box.polygon.map(fromAtlas) });
            let boxes = state?.proposals ?? activeBoxes.map(toCrop);
            if (phase === 'detect') {
                const bytes = node('buffer').Buffer.from(
                    canvas.toDataURL('image/png').split(',')[1],
                    'base64'
                );
                if (!state?.proposals && !state?.complete && !state?.detected) {
                    const locked = activeBoxes
                        .filter((box) => imageRegionLock(box) !== 'none')
                        .map(toCrop);
                    boxes = buildPaddleRegions(
                        await this.paddle.detect(bytes),
                        width,
                        height,
                        minScore,
                        locked
                    );
                }
                if (!signal.aborted && boxes.some(needsInitialOcr))
                    boxes = await recognizeUnseededRegions(this.paddle, bytes, boxes, minScore);
                if (signal.aborted) return;
            }

            const reviewed =
                phase === 'detect' || !boxes.length
                    ? boxes
                    : await reviewImage(engine, canvas, boxes, signal, {
                          removeNumberOnly,
                          allowLlmSections,
                          lockedThreshold,
                      });
            if (signal.aborted) return;

            const update =
                phase === 'detect'
                    ? { boxes, confidenceStats: previous.confidenceStats }
                    : recordImageReview(previous, boxes, reviewed ?? []);
            const unaffected = previous.boxes.filter((box) => !spineSectionBox(section, box));
            const existingIds = new Set(activeBoxes.map(({ id }) => id));
            let nextId = previous.boxes.reduce((maximum, box) => Math.max(maximum, box.id), 0) + 1;
            const mapped = update.boxes.map((box) => ({
                ...box,
                id: existingIds.has(box.id) ? box.id : nextId++,
                polygon: imagePolygon(
                    box.polygon.map(toAtlas),
                    image.naturalWidth,
                    image.naturalHeight
                ),
                review: phase === 'detect',
                spineSection: section.id,
            }));
            const retained = previous.cached || store.cachedFiles?.has(key) || mapped.length > 0;
            if (retained && !previous.cached && !store.cachedFiles?.has(key))
                await this.cacheImage(store, key, png);
            const record = {
                ...previous,
                boxes: [...unaffected, ...mapped],
                confidenceStats: update.confidenceStats,
                width: image.naturalWidth,
                height: image.naturalHeight,
                cached: retained,
                accepted: false,
                imageReviewStage: undefined,
                spineSections: {
                    ...previous.spineSections,
                    [section.id]:
                        phase === 'detect' && mapped.length
                            ? { detected: true }
                            : { complete: true },
                },
            };
            const pending = Object.values(record.spineSections).some((state) => !state.complete);
            record.reviewSources = pending ? [...this.imageSources(previous)] : undefined;
            this.saveRecord(store, key, record);
            this.removeUnusedImageKeys(store, previous, record);
        } finally {
            canvas.width = canvas.height = 0;
        }
    }

    commitImageReview(store, key, previous, record) {
        const retain = Boolean(record.boxes.length || record.manuallyAdded || record.baseFromCache);
        if (!retain && (previous?.cached || store.cachedFiles?.has(key))) {
            ensureImageExporterRuntime().deleteCachedImages(
                this.cachedImageRoots(store),
                [key],
                () => store.cachedFiles?.delete(key)
            );
        }
        this.saveRecord(store, key, { ...record, cached: retain });
        this.removeUnusedImageKeys(store, previous, record);
    }

    async processManualRegions(store, key, phase, engine, signal) {
        let record = store.entries.get(key);
        const needsWork = phase === 'detect' ? needsManualPaddle : needsManualLlm;
        const pending = record?.boxes.filter(needsWork);
        if (!pending?.length) return;
        const png = this.readCachedImage(store, key);
        const image = await loadImage('data:image/png;base64,' + png.toString('base64'));
        for (const box of pending) {
            if (signal.aborted) return;
            const crop = manualRegionImage(image, box.polygon);
            let detectedText;
            if (phase === 'detect') {
                const bytes = node('buffer').Buffer.from(crop.split(',')[1], 'base64');
                const result = await this.paddle.detect(bytes);
                detectedText = (result.texts ?? [])
                    .map((text) => text.trim())
                    .filter(Boolean)
                    .join('\n');
            } else {
                detectedText = await readManualRegionWithLlm(engine, crop, signal);
            }
            if (signal.aborted) return;
            const updated = {
                ...box,
                detectedText,
                isUnreadable: !detectedText,
                review: false,
                manualOcr: !detectedText && phase === 'detect' ? 'llm' : 'done',
            };
            const next = {
                ...record,
                boxes: record.boxes.map((entry) => (entry.id === box.id ? updated : entry)),
            };
            this.indexRecord(store, { boxes: [updated] }, false, true);
            this.saveRecord(store, key, next);
            record = next;
        }
    }

    async processImage(
        store,
        key,
        { engine, signal, phase, minScore, removeNumberOnly, allowLlmSections, lockedThreshold }
    ) {
        const saved = store.entries.get(key);
        const cached = saved?.cached || store.cachedFiles?.has(key);
        const png = cached ? this.readCachedImage(store, key) : await this.decodeImage(key);
        if (signal.aborted) return;
        if (png.length < 24) throw new ImageDecodeError('Incomplete PNG data: ' + key);
        const width = png.readUInt32BE(16);
        const height = png.readUInt32BE(20);
        const baseFromCache = saved?.baseFromCache ?? Boolean(cached && !saved?.provisional);
        let boxes = saved?.boxes;
        if (phase === 'detect') {
            if (!saved || saved.imageReviewStage === 'detect')
                boxes = buildPaddleRegions(
                    await this.paddle.detect(png),
                    width,
                    height,
                    minScore,
                    boxes
                );
            if (!signal.aborted && boxes.some(needsInitialOcr))
                boxes = await recognizeUnseededRegions(this.paddle, png, boxes, minScore);
            if (signal.aborted) return;
            if (boxes.length && !cached) await this.cacheImage(store, key, png);
            const pending =
                boxes.length || ((saved?.manuallyAdded || baseFromCache) && allowLlmSections);
            this.commitImageReview(store, key, saved, {
                ...saved,
                width,
                height,
                boxes,
                baseFromCache,
                provisional: undefined,
                imageReviewStage: pending ? 'llm' : undefined,
                reviewSources: pending ? [...this.imageSources(saved)] : undefined,
            });
            return;
        }
        const image = await loadImage('data:image/png;base64,' + png.toString('base64'));
        if (signal.aborted) return;
        const reviewed = await reviewImage(engine, image, boxes, signal, {
            removeNumberOnly,
            allowLlmSections,
            lockedThreshold,
            animationSheet: imageTranslationFolder(key).toLowerCase() === 'animations',
        });
        if (signal.aborted) return;
        if (reviewed === null) {
            this.commitImageReview(store, key, saved, {
                width,
                height,
                ...recordImageReview(saved, boxes, []),
            });
            return;
        }
        this.commitImageReview(store, key, saved, {
            ...saved,
            ...recordImageReview(saved, boxes, reviewed),
            provisional: undefined,
            imageReviewStage: undefined,
            reviewSources: undefined,
        });
    }

    collectImageTranslationItems(store, includeTranslated = false) {
        const items = new Map();
        const { runtime } = store;
        for (const record of store.entries.values()) {
            if (
                !record.cached ||
                (!record.accepted && (record.imageReviewStage || record.provisional))
            )
                continue;
            for (const box of record.boxes) {
                if (
                    !box.detectedText?.trim() ||
                    box.isUnreadable ||
                    (!record.accepted && box.review)
                )
                    continue;
                const cacheKey = this.imageCacheKey(runtime, box.detectedText);
                if (!includeTranslated && runtime.hasUsableCacheValue(cacheKey)) continue;
                if (!items.has(cacheKey))
                    items.set(cacheKey, {
                        type: 'images',
                        id: 'image_' + items.size,
                        value: box.detectedText,
                        cacheKey,
                    });
            }
        }
        return [...items.values()];
    }

    stop() {
        this.controller?.abort();
        this.paddle?.stop();
    }

    async start(
        runtime,
        {
            python,
            model,
            device,
            minScore,
            folders = [],
            repeatUntilSuccess,

            removeNumberOnly = false,
            allowLlmSections = false,
            lockedThreshold = DEFAULT_IMAGE_LOCKED_THRESHOLD,
        }
    ) {
        if (this.status.running || this.resetting || blockTranslationForServerError(runtime))
            return;
        const store = this.store(runtime);
        const engine = runtime.engine;
        if (!engine?.requestChatCompletion || !runtime.aiSelectedModel)
            throw new Error(
                'Select the AI translation engine and a vision-capable model in translation settings'
            );
        if (!Number.isFinite(minScore) || minScore < 0 || minScore > 1)
            throw new Error('Minimum detection score must be between 0 and 1');
        if (!Number.isFinite(lockedThreshold) || lockedThreshold < 0 || lockedThreshold > 1)
            throw new Error('Locked threshold must be between 0 and 1');
        const exporter = ensureImageExporterRuntime();
        const signal = (this.controller = new AbortController()).signal;
        if (
            runtime.beginNonOtfTranslationProcess?.('image translation', {
                exclusive: true,
                abort: () => this.stop(),
            }) === false
        ) {
            this.controller = null;
            throw new Error('Another translation process is active');
        }
        const taskbar = translationTaskbarFor(runtime);
        const finishTaskbar = taskbar.begin('image');
        const hud = runtime.getProgressUiAdapter?.();
        hud?.showSpinner();
        const recent = [];
        let lastFailure = '';
        let passTotal = 0;
        let passStarted = Date.now();
        let settled = 0;
        let errors = 0;
        let current;
        const publish = (message = '', running = true) =>
            this.updateStatus({
                running,
                message,
                lastFailure,
                recent: recent.map((item) => ({ ...item, stages: [...item.stages] })),
            });
        const showProgress = (position) => {
            const remainingSeconds = settled
                ? Math.ceil(((Date.now() - passStarted) / 1000 / settled) * (passTotal - settled))
                : null;
            const eta =
                remainingSeconds === null
                    ? 'Estimating ETA…'
                    : 'ETA ' +
                      (runtime.formatEtaFromSeconds?.(remainingSeconds) ??
                          Math.floor(remainingSeconds / 60) + 'm ' + (remainingSeconds % 60) + 's');
            const report = BatchSummaryReporter.buildProgress({
                title: 'Image translation',
                processed: position,
                total: passTotal,
                currentStepErrors: errors,
                currentStepProcessed: settled,
                totalCompletionLine: eta,
                progressLabel: 'processed',
            });
            hud?.updateProgressBox(
                report.title,
                report.message,
                eta,
                report.currentErrorsLine || 'current phase errors: 0'
            );
        };
        this.updateStatus({ running: true, message: 'Finding images…', lastFailure });
        const pageCache = {};
        try {
            const sourceKeys = exporter
                .collectSourceImageFiles(exporter.getImageRootAbsolutePath())
                .map(toLogicalRelativePath);
            const cachedKeys = this.listCachedImages(store);
            const sourceRoot = exporter.getImageRootAbsolutePath();
            const candidates = new Set([
                ...cachedKeys,
                ...sourceKeys.filter((key) => folders.includes(imageTranslationFolder(key))),
            ]);
            const atlases = discoverSpineAtlases(node('fs'), node('path'), sourceRoot, candidates);
            const atlasTasks = buildSpineSectionTasks(atlases, store.entries, needsRegionReview);
            const atlasTaskKeys = new Map();
            for (const [taskKey, { key }] of atlasTasks) {
                if (!atlasTaskKeys.has(key)) atlasTaskKeys.set(key, []);
                atlasTaskKeys.get(key).push(taskKey);
            }
            const atlasPages = new Set(atlases.flatMap(({ pages }) => pages.map(({ key }) => key)));
            const queue = [
                ...buildImageTranslationQueue(
                    sourceKeys,
                    cachedKeys,
                    folders,
                    store.entries
                ).filter(
                    (key) =>
                        !atlasPages.has(key) || store.entries.get(key)?.boxes.some(needsManualOcr)
                ),
                ...atlasTasks.keys(),
            ];
            this.activeBatch = { store, pending: new Set(queue), atlasTaskKeys };
            const needsDetection = (key) => {
                const task = atlasTasks.get(key);
                if (task) {
                    const record = store.entries.get(task.key);
                    const state = record?.spineSections?.[task.section.id];
                    return (
                        (!state?.complete && !state?.proposals && !state?.detected) ||
                        (
                            state?.proposals ??
                            record?.boxes.filter((box) => spineSectionBox(task.section, box))
                        )?.some(needsInitialOcr)
                    );
                }
                const record = store.entries.get(key);
                return (
                    record?.boxes.some(needsManualPaddle) ||
                    (!atlasPages.has(key) &&
                        (record?.imageReviewStage === 'detect' ||
                            record?.boxes.some(needsInitialOcr) ||
                            !record))
                );
            };
            const detectionQueue = queue.filter((key) => {
                if (needsDetection(key)) return true;
                const task = atlasTasks.get(key);
                const record = store.entries.get(task?.key ?? key);
                return task
                    ? !record?.cached &&
                          Boolean(record?.spineSections?.[task.section.id]?.proposals)
                    : Boolean(record?.provisional);
            });
            if (detectionQueue.some(needsDetection)) {
                if (!python || !node('fs').existsSync(python))
                    throw new Error('Select the Python executable from the PaddleOCR installation');
                const reportLoading = (activeDevice) => {
                    const label =
                        activeDevice === 'auto'
                            ? 'detecting device'
                            : paddleDeviceLabel(activeDevice);
                    const autodetected =
                        device === 'auto' && activeDevice !== 'auto' ? ' · autodetected' : '';
                    this.updateStatus({
                        running: true,
                        message: 'Loading model (' + label + autodetected + ')…',
                    });
                };
                reportLoading(device);
                this.paddle = startPaddle(python, model, device, minScore, reportLoading);
                await this.paddle.ready;
            }
            let scannedPages = 0;
            const pagesToScan = [];
            for (const [key, taskKeys] of atlasTaskKeys) {
                const record = store.entries.get(key);
                const unselected = taskKeys.filter((taskKey) => {
                    const { section } = atlasTasks.get(taskKey);
                    return (
                        !record?.spineSections?.[section.id] &&
                        !record?.boxes.some((box) => spineSectionBox(section, box))
                    );
                });
                if (unselected.length) pagesToScan.push({ key, unselected });
            }
            for (const { key, unselected } of pagesToScan) {
                if (signal.aborted) break;
                publish(
                    'Scanning Spine atlas page ' +
                        ++scannedPages +
                        '/' +
                        pagesToScan.length +
                        ' · ' +
                        key
                );
                let detection;
                try {
                    const png = await this.readSpinePage(key);
                    if (signal.aborted) break;
                    detection = await this.paddle.detect(png, undefined, { detectOnly: true });
                } catch (error) {
                    if (signal.aborted) break;
                    console.warn(
                        '[ImageTranslation] Spine preselection failed, scanning sections individually:',
                        key,
                        error
                    );
                    continue;
                }
                if (signal.aborted) break;
                const polygons = detection.polygons.filter(
                    (_, index) => detection.scores[index] >= minScore
                );
                const record = store.entries.get(key) || {
                    cached: store.cachedFiles?.has(key) || false,
                    baseFromCache: store.cachedFiles?.has(key) || false,
                    boxes: [],
                };
                const spineSections = { ...record.spineSections };
                const rejected = [];
                for (const taskKey of unselected) {
                    const { section } = atlasTasks.get(taskKey);
                    if (spineSectionOverlapsDetection(section, polygons)) {
                        spineSections[section.id] = { preselected: true };
                    } else {
                        spineSections[section.id] = { complete: true };
                        rejected.push(taskKey);
                    }
                }
                this.saveRecord(store, key, {
                    ...record,
                    spineSections,
                    imageReviewStage: undefined,
                });
                for (const taskKey of rejected) this.activeBatch.pending.delete(taskKey);
            }
            const attempt = async (phase, key, { pass, index, total }) => {
                const task = atlasTasks.get(key);
                const stage = phase === 'detect' ? 0 : 1;
                current = {
                    key: task ? task.name + ' - ' + task.section.name : key,
                    taskId: key,
                    pass,
                    index: index + 1,
                    total,
                    stages: phase === 'detect' ? ['active', 'waiting'] : ['done', 'active'],
                };
                recent.unshift(current);
                if (recent.length > 3) recent.pop();
                publish(phase === 'detect' ? 'Paddle detection' : 'LLM cleanup');
                showProgress(index + 1);
                if (task) {
                    await this.processSpineSection(store, task, {
                        engine,
                        signal,
                        phase,
                        pageCache,
                        minScore,
                        removeNumberOnly,
                        allowLlmSections,
                        lockedThreshold,
                    });
                    if (!signal.aborted) {
                        const record = store.entries.get(task.key);
                        if (
                            !record.boxes.length &&
                            atlasTaskKeys
                                .get(task.key)
                                .every(
                                    (taskKey) =>
                                        record.spineSections?.[atlasTasks.get(taskKey).section.id]
                                            ?.complete
                                )
                        )
                            this.commitImageReview(store, task.key, record, record);
                    }
                } else {
                    await this.processManualRegions(store, key, phase, engine, signal);
                    const record = store.entries.get(key);
                    if (
                        !signal.aborted &&
                        !atlasPages.has(key) &&
                        (phase === 'detect'
                            ? !record ||
                              record.provisional ||
                              record.imageReviewStage === 'detect' ||
                              record.boxes.some(needsInitialOcr)
                            : record?.provisional ||
                              record?.imageReviewStage === 'llm' ||
                              record?.boxes.some(needsRegionReview))
                    ) {
                        await this.processImage(store, key, {
                            engine,
                            signal,
                            phase,
                            minScore,
                            removeNumberOnly,
                            allowLlmSections,
                            lockedThreshold,
                        });
                    }
                }
                current.stages[stage] = 'done';
                publish(phase === 'detect' ? 'Paddle detection' : 'LLM cleanup');
                if (!signal.aborted) this.activeBatch.pending.delete(key);
            };
            const runPhase = (phase, keys) => {
                this.activeBatch.pending = new Set(keys);
                return runImageTranslationPasses(keys, {
                    signal,
                    repeatUntilSuccess,
                    attempt: (key, progress) => attempt(phase, key, progress),
                    beginPass: (total) => {
                        passTotal = total;
                        passStarted = Date.now();
                        settled = errors = 0;
                        showProgress(0);
                        taskbar.update('image', { processedChars: 0, totalChars: total });
                    },
                    onSettled: (key, position, failures) => {
                        settled = position;
                        errors = failures;
                        if (!repeatUntilSuccess) this.activeBatch.pending.delete(key);
                        taskbar.update('image', { processedChars: settled, totalChars: passTotal });
                        showProgress(position);
                    },
                    onFailure: (key, error, retryable) => {
                        if (!retryable) this.activeBatch.pending.delete(key);
                        lastFailure = current.key + ' · ' + (error.detail || error.message);
                        const active = current.stages.indexOf('active');
                        if (active !== -1) current.stages[active] = 'failed';
                        console.warn(
                            retryable
                                ? '[ImageTranslation] Image left pending:'
                                : '[ImageTranslation] Skipped undecodable image:',
                            key,
                            error
                        );
                        if (error.detail) taskbar.sync(true);
                        publish(current.pass > 1 ? 'Retry pass ' + current.pass : '');
                    },
                    beforeRetry: async (count, pass) => {
                        publish(
                            'Retry pass ' +
                                pass +
                                ' · ' +
                                count +
                                (atlasTasks.size ? ' pending items' : ' pending images')
                        );
                        await waitForRetry(signal);
                    },
                });
            };
            const detection = await runPhase(
                'detect',
                detectionQueue.filter((key) => this.activeBatch.pending.has(key))
            );
            this.paddle?.stop();
            this.paddle = null;

            const cleanupQueue = queue.filter((key) => {
                const task = atlasTasks.get(key);
                const record = store.entries.get(task?.key ?? key);
                if (!record || record.accepted || needsDetection(key)) return false;
                if (!task)
                    return (
                        record.cached &&
                        (record.boxes.some(needsManualLlm) ||
                            (!atlasPages.has(key) &&
                                (record.provisional ||
                                    record.imageReviewStage === 'llm' ||
                                    (!record.imageReviewStage &&
                                        record.boxes.some(needsRegionReview)))))
                    );
                const state = record.spineSections?.[task.section.id];
                return (
                    state?.detected ||
                    state?.proposals ||
                    (state?.complete &&
                        record.boxes.some(
                            (box) => needsRegionReview(box) && spineSectionBox(task.section, box)
                        ))
                );
            });
            const cleanup = await runPhase('cleanup', cleanupQueue);
            let translated;
            if (!signal.aborted && this.collectImageTranslationItems(store).length) {
                publish('LLM translation');
                hud?.hideProgressBox();
                translated = await runtime.batchManager.runBatchedTranslation(
                    [{ kind: 'images', repeatUntilSuccess }],
                    {
                        backgroundJob: false,
                        showSummary: false,
                        requestOptions: {
                            signal,
                            exclusiveOwner: true,
                            recoverableConnectionError: true,
                        },
                    }
                );
            }
            const failed = detection.failed + cleanup.failed + (translated?.failures.length || 0);
            const undecodable = (detection.undecodable || 0) + (cleanup.undecodable || 0);
            publish(
                (signal.aborted ? 'Stopped' : 'Complete') +
                    ' · ' +
                    detection.completed +
                    ' detected, ' +
                    cleanup.completed +
                    ' reviewed, ' +
                    (translated?.successes.length || 0) +
                    ' keys translated' +
                    (failed ? ' · ' + failed + ' failed, still pending' : '') +
                    (undecodable ? ' · ' + undecodable + ' skipped due to decoding errors' : ''),
                false
            );
        } catch (error) {
            publish(signal.aborted ? 'Stopped' : error.message, false);
        } finally {
            this.paddle?.stop();
            pageCache.image = pageCache.png = null;
            this.paddle = null;
            this.controller = null;
            this.activeBatch = null;
            hud?.hideSpinner();
            hud?.hideProgressBox();
            finishTaskbar();
            runtime.endNonOtfTranslationProcess?.();
        }
    }

    imageCacheKey(runtime, source) {
        return (
            runtime.getCacheKey?.(source, 'images') ??
            'images:' + runtime.sourceLang + '-' + runtime.targetLang + '-' + source
        );
    }

    indexRecord(store, record, overwrite = false, includeEmpty = false) {
        const { runtime } = store;
        if (!runtime.translationCache || !runtime.setCacheValue) return;
        const changed = [];
        for (const box of record.boxes) {
            const allowEmpty = includeEmpty || box.origin === 'human';
            if (!box.detectedText?.trim() || (!box.translation && !allowEmpty) || box.isUnreadable)
                continue;
            const translation = box.translation || '';
            const key = this.imageCacheKey(runtime, box.detectedText);
            if (
                (!overwrite && runtime.translationCache.has(key)) ||
                runtime.translationCache.get(key) === translation
            )
                continue;
            runtime.setCacheValue(key, translation, {
                persist: false,
                notify: false,
                allowEmpty,
            });
            changed.push(key);
        }
        if (changed.length) {
            runtime.persistCache?.(changed);
            runtime.notifyCacheRuntime?.('updated');
        }
    }

    imageSources(record) {
        return new Set([
            ...(record?.reviewSources || []),
            ...(record?.boxes || []).map(({ detectedText }) => detectedText).filter(Boolean),
        ]);
    }

    removeUnusedImageKeys(store, previous, record) {
        const { runtime } = store;
        if (!runtime.deleteCacheValue || !previous) return;
        const sources = this.imageSources(record);
        const unused = this.imageSources(previous);
        for (const source of sources) unused.delete(source);
        for (const current of store.entries.values()) {
            if (!unused.size) return;
            for (const { detectedText } of current.boxes) unused.delete(detectedText);
            for (const source of current.reviewSources || []) unused.delete(source);
        }
        for (const source of unused) {
            if (source)
                runtime.deleteCacheValue(this.imageCacheKey(runtime, source), { persist: true });
        }
    }

    resolveImageTranslation(store, box) {
        if (box.isUnreadable || !box.detectedText) return '';
        const key = this.imageCacheKey(store.runtime, box.detectedText);
        return store.runtime.translationCache?.get(key) ?? '';
    }

    resolveImageBoxes(store, record) {
        return record.boxes.map((box) => ({
            ...box,
            translation: this.resolveImageTranslation(store, box),
        }));
    }

    findReplacement(runtime, folder, filename) {
        if (!folder?.startsWith('img/') || !filename || !runtime.getSplitCacheDirectoryPath()) {
            return null;
        }
        const store = this.store(runtime);
        const key = this.recordImageKey(store, toLogicalRelativePath(folder.slice(4) + filename));
        const record = store.entries.get(key);
        return record && this.resolveImageBoxes(store, record).some(hasDistinctImageTranslation)
            ? { key, record, mode: store.settings.mode ?? 'outline', store }
            : null;
    }

    paintReplacement(context, { record, mode, store }) {
        const boxes = this.resolveImageBoxes(store, record);
        paintTranslatedImageRegions(context, boxes, mode, store.settings.outlineWidth);
        for (const box of boxes) {
            if (hasDistinctImageTranslation(box))
                store.runtime.trackCacheKeyUsage?.(
                    this.imageCacheKey(store.runtime, box.detectedText),
                    { imageReplacement: true, harvestMissing: false }
                );
        }
    }

    translatedBitmap({ key, record, mode, store }, hue, smooth, original) {
        const previous = this.variants.get(original);
        const translations = JSON.stringify(
            record.boxes.map((box) => this.resolveImageTranslation(store, box))
        );
        if (previous?.record === record && previous.translations === translations)
            return previous.bitmap;
        const root = getRootWindow();
        const source = record.baseFromCache
            ? this.preview(store, key)
            : 'img/' + ensureImageExporterRuntime().encodeRelativeLogicalPath(key) + '.png';
        const encryptionOwner = root.Utils?.hasEncryptedImages ? root.Utils : root.Decrypter;
        const encryptionField =
            encryptionOwner === root.Utils ? '_hasEncryptedImages' : 'hasEncryptedImages';
        const encrypted = encryptionOwner?.[encryptionField];
        let bitmap;
        try {
            if (record.baseFromCache && encrypted) encryptionOwner[encryptionField] = false;
            bitmap = root.Bitmap.load(source);
        } finally {
            if (record.baseFromCache && encrypted) encryptionOwner[encryptionField] = encrypted;
        }
        if (smooth !== undefined) bitmap.smooth = smooth;
        bitmap.addLoadListener(() => {
            if (bitmap.width !== record.width || bitmap.height !== record.height) return;
            this.paintReplacement(bitmap.context, { record, mode, store });
            if (hue && bitmap.rotateHue) bitmap.rotateHue(hue);
            if (bitmap._setDirty) bitmap._setDirty();
            else bitmap.baseTexture.update();
        });
        this.variants.set(original, { record, translations, bitmap });
        return bitmap;
    }
}

export function ensureImageTranslationRuntime() {
    return ensureRootWindowStateValue(
        '__CHEAT_IMAGE_TRANSLATION__',
        () => new ImageTranslationRuntime()
    );
}
