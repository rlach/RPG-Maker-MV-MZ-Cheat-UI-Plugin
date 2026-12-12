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
    renderOcrReviewSheet,
} from './ImageOcrReview.js';

export const IMAGE_TRANSLATION_EVENT = 'cheat:image-translation';
const node = (name) => getRootWindow().require(name);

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
            !!record.imageReviewStage ||
            record.boxes.some(({ review }) => review) ||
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

const needsInitialOcr = (box) =>
    !box.detectedText && box.textConfidence === undefined && imageRegionLock(box) !== 'full';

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
    const document = getRootWindow().document;
    const source = document.createElement('canvas');
    const width = (source.width = image.naturalWidth || image.width);
    const height = (source.height = image.naturalHeight || image.height);
    const drawing = source.getContext('2d');
    drawing.fillStyle = '#ff00ff';
    drawing.fillRect(0, 0, width, height);
    drawing.drawImage(image, 0, 0);
    const sourceImage = source.toDataURL('image/png');
    source.width = source.height = 0;

    const corrections = {};
    const unreadableIds = new Set();
    let additions = [];
    const history = [];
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
    const batches = candidates
        .filter((box) => box.isUnreadable || !box.detectedText)
        .map((box) => [box]);
    const readable = candidates.filter((box) => !box.isUnreadable && box.detectedText);
    for (let index = 0; index < readable.length; index += 12)
        batches.push(readable.slice(index, index + 12));
    for (const [index, batch] of batches.entries()) {
        if (signal.aborted) return [];
        const ids = batch.map(({ id }) => id);
        const allowAdditions = allowLlmSections && index === batches.length - 1;
        const prompt = [
            'Audit the source OCR. Return a JSON object using exactly the keys specified below. For each requested region use {"action":"keep","text":""} or action unreadable, remove, or correct. Supply text only for correct. Never return translations, explanations, or kbase.',
            'First inspect the whole SOURCE image for intentional writing. OCR guesses are unverified and do not establish that text exists. Repeated sprites, sparks, feathers, weapons, patterns, particles, outlines and their fragments are artwork even when they resemble glyphs. Do not name icons, caption artwork or infer missing glyphs.',
            ...(animationSheet
                ? [
                      'SOURCE is an animation sprite sheet. Judge each polygon in the context of the whole sheet. Repeated shapes across frames are visual effects unless they form clearly intentional writing.',
                  ]
                : [
                      'The second image contains magnified crops for inspecting small glyphs after checking their context in SOURCE. Crop headers are metadata. Use each crop only for its own ID.',
                  ]),
            'All proposals, including normalized coordinates: ' + JSON.stringify(proposals),
            'Required region keys: ' +
                ids.map((id) => 'r' + id).join(', ') +
                '. Remove unlocked proposals unless you can positively identify intentional writing inside their polygons. If SOURCE contains no writing, remove every unlocked proposal and mark geometry-locked proposals unreadable. Use unreadable for real writing you cannot transcribe or a protected region with no readable writing. Keep a complete word or meaningful label when its visible text matches the OCR. Padding is acceptable. Use correct to transcribe actual visible glyphs when the OCR differs. Never change geometry or swap IDs.',
            'Geometry locks protect regions from removal but allow text corrections. If a geometry-locked crop has no text, classify it as unreadable. Full locks protect the region and its text.',
            ...(removeNumberOnly
                ? [
                      'Remove unlocked regions containing only digits. For geometry-locked regions, transcribe the digits.',
                  ]
                : []),
            allowAdditions
                ? 'Include an add array. Add only clearly readable missing words, meaningful labels or lines. Require at least two visible letters or digits, except for a single CJK ideograph (for example 火) that is visibly printed and stands on its own as a complete word or label. Never add a fragment of a word, an isolated letter, an all-digit string, decoration, or a guess based on OCR. Return add:[] unless you can point to the exact inscription in SOURCE. Use {"text":"exact source","bbox":[xMin,yMin,xMax,yMax]} in coordinates 0–1000 relative to SOURCE. Never overlap a kept region or another addition. Regions removed in earlier batches: ' +
                  JSON.stringify(Object.keys(corrections).filter((id) => corrections[id] === null))
                : 'Only review the requested regions.',
        ].join('\n');
        const media = [
            { type: 'image_url', image_url: { url: sourceImage } },
            ...(animationSheet
                ? []
                : [
                      {
                          type: 'image_url',
                          image_url: { url: renderOcrReviewSheet(document, image, batch) },
                      },
                  ]),
        ];
        let feedback = '';
        for (let attempt = 0; attempt < 2; attempt++) {
            const { text } = await engine.requestChatCompletion(
                {
                    stream: false,
                    max_tokens: 4096,
                    messages: [
                        {
                            role: 'system',
                            content:
                                'You correct OCR in its source language. Output only the requested OCR edit object. There is no knowledge-base or translation task.',
                        },
                        {
                            role: 'user',
                            content: [{ type: 'text', text: prompt + feedback }, ...media],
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
            try {
                const delta = parseImageCorrection(text, ids, allowAdditions);
                const verified = batch.filter((box) => delta.keep.includes(box.id));
                const empty = verified.find((box) => !box.detectedText?.trim());
                if (empty) throw new Error('Empty region cannot be kept: ' + empty.id);
                for (const box of verified) {
                    if (box.isUnreadable) corrections[box.id] = box.detectedText;
                }
                for (const id of delta.unreadable) unreadableIds.add(id);
                for (const id of delta.remove) corrections[id] = null;
                for (const { id, text } of delta.correct) corrections[id] = text;
                if (allowAdditions) additions = delta.add;
                history.push(
                    {
                        role: 'user',
                        content: 'Review the source OCR for regions ' + ids.join(', ') + '.',
                    },
                    { role: 'assistant', content: JSON.stringify(delta) }
                );
                break;
            } catch (error) {
                if (attempt) {
                    if (batch.length === 1) throw error;
                    const middle = Math.ceil(batch.length / 2);
                    batches.splice(index + 1, 0, batch.slice(0, middle), batch.slice(middle));
                    break;
                }
                feedback =
                    '\nThe previous response was rejected: ' +
                    error.message +
                    '. Classify each requested ID explicitly.';
            }
        }
    }
    const kept = applyImageOcrCorrections(boxes, corrections, {
        removeNumberOnly,
        lockedThreshold,
        unreadableIds,
    });
    const allowAnimationAdditions = kept.some(
        (box) => !box.isUnreadable && box.detectedText?.trim()
    );
    const reviewed = addMissingOcrRegions(
        kept,
        animationSheet && !allowAnimationAdditions ? [] : additions,
        boxes,
        width,
        height
    );
    const translatable = reviewed.filter(
        (box) => !box.isUnreadable && imageRegionLock(box) !== 'full'
    );
    if (!translatable.length || signal.aborted) return reviewed;
    const translated = await engine.translateImageRegions(
        translatable,
        history,
        signal,
        sourceImage
    );
    const byId = new Map(translated.map((box) => [box.id, box]));
    return reviewed.map((box) => byId.get(box.id) ?? box);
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
                    removedBoxes.push(...(previous?.boxes || []));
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
        this.saveRecord(store, key, { ...record, accepted });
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
                this.saveRecord(
                    store,
                    key,
                    { ...records[index], accepted: true },
                    { notify: false }
                );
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
        if (record) this.queueImageReview(store, key, record);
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
            stage,
            pageCache,

            removeNumberOnly,
            allowLlmSections,
            lockedThreshold,
            minScore,
        }
    ) {
        const { key, section } = task;
        const root = getRootWindow();
        const previous = store.entries.get(key) || { cached: false, boxes: [] };
        if (pageCache.key !== key) {
            pageCache.key = null;
            pageCache.image = null;
            pageCache.png = null;
            const png = await this.readSpinePage(key);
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
            stage(0, 'done');
            const state = previous.spineSections?.[section.id];
            const activeBoxes = previous.boxes.filter((box) => spineSectionBox(section, box));
            let boxes = state?.proposals;
            if (state?.complete) {
                boxes = activeBoxes.map((box) => ({ ...box, polygon: box.polygon.map(fromAtlas) }));
            }
            if (boxes) {
                stage(1, 'reused');
            } else {
                stage(1, 'active');
                const bytes = node('buffer').Buffer.from(
                    canvas.toDataURL('image/png').split(',')[1],
                    'base64'
                );
                const locked = activeBoxes
                    .filter((box) => imageRegionLock(box) !== 'none')
                    .map((box) => ({
                        ...box,
                        lock: imageRegionLock(box),
                        polygon: box.polygon.map(fromAtlas),
                    }));
                boxes = buildPaddleRegions(
                    await this.paddle.detect(bytes),
                    width,
                    height,
                    minScore,
                    locked
                );
                if (signal.aborted) return;
                if (boxes.length)
                    this.saveRecord(store, key, {
                        ...previous,
                        imageReviewStage: undefined,
                        spineSections: {
                            ...previous.spineSections,
                            [section.id]: { proposals: boxes },
                        },
                    });
                stage(1, 'done');
            }

            let reviewed = [];
            if (boxes.length) {
                if (boxes.some(needsInitialOcr)) {
                    stage(1, 'active');
                    const bytes = node('buffer').Buffer.from(
                        canvas.toDataURL('image/png').split(',')[1],
                        'base64'
                    );
                    boxes = await recognizeUnseededRegions(this.paddle, bytes, boxes, minScore);
                    stage(1, 'done');
                }
                stage(2, 'active');
                reviewed = await reviewImage(engine, canvas, boxes, signal, {
                    removeNumberOnly,
                    allowLlmSections,
                    lockedThreshold,
                });
                stage(2, 'done');
            } else stage(2, 'skipped');
            if (signal.aborted) return;

            const update = recordImageReview(previous, boxes, reviewed);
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
                review: false,
                spineSection: section.id,
            }));
            const retained = previous.cached || store.cachedFiles?.has(key) || mapped.length > 0;
            if (retained && !previous.cached && !store.cachedFiles?.has(key))
                await this.cacheImage(store, key, png);
            this.indexRecord(store, { boxes: mapped }, true);
            const record = {
                ...previous,
                boxes: [...unaffected, ...mapped],
                confidenceStats: update.confidenceStats,
                width: image.naturalWidth,
                height: image.naturalHeight,
                cached: retained,
                accepted: false,
                imageReviewStage: undefined,
                spineSections: { ...previous.spineSections, [section.id]: { complete: true } },
            };
            this.saveRecord(store, key, record);
            this.removeUnusedImageKeys(store, previous, record);
        } finally {
            canvas.width = canvas.height = 0;
        }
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
        if (!node('fs').existsSync(python))
            throw new Error('Select the Python executable from the PaddleOCR installation');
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
            const cached = new Set(cachedKeys);
            const sourceRoot = exporter.getImageRootAbsolutePath();
            const candidates = new Set([
                ...cachedKeys,
                ...sourceKeys.filter((key) => folders.includes(imageTranslationFolder(key))),
            ]);
            const atlases = discoverSpineAtlases(node('fs'), node('path'), sourceRoot, candidates);
            const atlasTasks = buildSpineSectionTasks(atlases, store.entries);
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
                ).filter((key) => !atlasPages.has(key)),
                ...atlasTasks.keys(),
            ];
            this.activeBatch = { store, pending: new Set(queue), atlasTaskKeys };
            const needsDetection = (key) => {
                const task = atlasTasks.get(key);
                if (task) {
                    const record = store.entries.get(task.key);
                    const state = record?.spineSections?.[task.section.id];
                    return (
                        (!state?.complete && !state?.proposals) ||
                        (
                            state?.proposals ??
                            record?.boxes.filter((box) => spineSectionBox(task.section, box))
                        )?.some(needsInitialOcr)
                    );
                }
                const record = store.entries.get(key);
                return (
                    record?.imageReviewStage === 'detect' ||
                    record?.boxes.some(needsInitialOcr) ||
                    (!record?.cached && !record?.provisional)
                );
            };
            if (queue.some(needsDetection)) {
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
                const record = store.entries.get(key) || { cached: false, boxes: [] };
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
            const selectedQueue = queue.filter((key) => this.activeBatch.pending.has(key));
            const attempt = async (key, { pass, index, total }) => {
                const task = atlasTasks.get(key);
                current = {
                    key: task ? task.name + ' - ' + task.section.name : key,
                    taskId: key,
                    pass,
                    index: index + 1,
                    total,
                    stages: ['active', 'waiting', 'waiting'],
                };
                recent.unshift(current);
                if (recent.length > 3) recent.pop();
                const stage = (index, state) => {
                    current.stages[index] = state;
                    publish(pass > 1 ? 'Retry pass ' + pass : '');
                };
                showProgress(index + 1);
                if (task) {
                    await this.processSpineSection(store, task, {
                        engine,
                        signal,
                        stage,
                        pageCache,
                        minScore,

                        removeNumberOnly,
                        allowLlmSections,
                        lockedThreshold,
                    });
                    if (!signal.aborted) this.activeBatch.pending.delete(key);
                    return;
                }
                const saved = store.entries.get(key);
                const alreadyCached = cached.has(key);
                const baseFromCache = saved?.cached ? saved.baseFromCache : alreadyCached;
                const keepCachedImage = alreadyCached && !saved?.provisional;
                stage(0, 'active');
                const png = alreadyCached
                    ? this.readCachedImage(store, key)
                    : await this.decodeImage(key);
                if (signal.aborted) return;
                stage(0, 'done');
                if (png.length < 24) throw new ImageDecodeError('Incomplete PNG data: ' + key);
                const width = png.readUInt32BE(16);
                const height = png.readUInt32BE(20);
                const wholeImageReview = Boolean(saved?.imageReviewStage);
                const reuseRegions =
                    saved?.imageReviewStage !== 'detect' && (saved?.cached || saved?.provisional);
                let boxes = reuseRegions ? saved.boxes : null;
                if (!boxes) {
                    stage(1, 'active');
                    const detection = await this.paddle.detect(png);
                    stage(1, 'done');
                    boxes = buildPaddleRegions(detection, width, height, minScore, saved?.boxes);
                    if ((boxes.length || wholeImageReview) && !signal.aborted) {
                        this.saveRecord(store, key, {
                            cached: alreadyCached,
                            provisional: !keepCachedImage,
                            ...(wholeImageReview ? { imageReviewStage: 'llm' } : {}),
                            baseFromCache,
                            width,
                            height,
                            boxes,
                            confidenceStats: saved?.confidenceStats,
                        });
                    }
                }
                if (reuseRegions) stage(1, 'reused');
                if (signal.aborted) return;
                const shouldReview = boxes.length > 0;
                let reviewed = [];
                if (shouldReview) {
                    if (boxes.some(needsInitialOcr)) {
                        stage(1, 'active');
                        boxes = await recognizeUnseededRegions(this.paddle, png, boxes, minScore);
                        stage(1, 'done');
                    }
                    stage(2, 'active');
                    const image = await loadImage(
                        'data:image/png;base64,' + png.toString('base64')
                    );
                    reviewed = await reviewImage(engine, image, boxes, signal, {
                        removeNumberOnly,
                        allowLlmSections,
                        lockedThreshold,
                        animationSheet: imageTranslationFolder(key).toLowerCase() === 'animations',
                    });
                    stage(2, 'done');
                } else stage(2, 'skipped');
                if (signal.aborted) return;
                const review = recordImageReview(saved, boxes, reviewed);
                const retainImage = Boolean(reviewed.length || keepCachedImage);
                if (retainImage) await this.cacheImage(store, key, png);
                this.indexRecord(store, review, true);
                this.saveRecord(store, key, {
                    cached: retainImage,
                    width,
                    height,
                    ...review,
                    baseFromCache,
                });
                this.removeUnusedImageKeys(store, saved, store.entries.get(key));
                this.activeBatch.pending.delete(key);
            };
            const { completed, failed, undecodable } = await runImageTranslationPasses(
                selectedQueue,
                {
                    signal,
                    repeatUntilSuccess,
                    attempt,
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
                }
            );
            publish(
                (signal.aborted ? 'Stopped' : 'Complete') +
                    ' · ' +
                    completed +
                    (atlasTasks.size ? ' items processed' : ' images processed') +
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
            if (!box.detectedText || (!box.translation && !includeEmpty) || box.isUnreadable)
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
                allowEmpty: includeEmpty,
            });
            changed.push(key);
        }
        if (changed.length) {
            runtime.persistCache?.(changed);
            runtime.notifyCacheRuntime?.('updated');
        }
    }

    removeUnusedImageKeys(store, previous, record) {
        const { runtime } = store;
        if (!runtime.deleteCacheValue || !previous?.boxes?.length) return;
        const sources = new Set(record.boxes.map(({ detectedText }) => detectedText));
        const unused = new Set(previous.boxes.map(({ detectedText }) => detectedText));
        for (const source of sources) unused.delete(source);
        for (const { boxes } of store.entries.values()) {
            if (!unused.size) return;
            for (const { detectedText } of boxes) unused.delete(detectedText);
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
