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
import {
    decodedCacheImageUrl,
    createTranslatedImagePathResolver,
    findTranslatedImagePath,
    usePaintedBitmapForComposition,
} from './translation-runtime/TranslatedImageResource.js';
import {
    ensureImageExporterRuntime,
    ImageDecodeError,
    onImageExporterRuntimeUpdated,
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
    spineSectionRotation,
} from './ImageTranslationGeometry.js';

import {
    addMissingOcrRegions,
    applyImageOcrCorrections,
    applyImageOcrDecisions,
    imageCorrectionSchema,
    parseImageCorrection,
    buildPaddleRegions,
    imageRegionLock,
} from './ImageOcrReview.js';

export const IMAGE_CACHE_VERSION = 2;
export const IMAGE_TRANSLATION_EVENT = 'cheat:image-translation';
const node = (name) => getRootWindow().require(name);
const MODIFIED_IMAGE_EXTENSIONS = ['.png', '.webp', '.rpgmvp', '.png_'];
const createModifiedPathResolver = () =>
    createTranslatedImagePathResolver({ extensions: MODIFIED_IMAGE_EXTENSIONS });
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

function isWebp(bytes) {
    return (
        bytes.length >= 12 &&
        bytes.toString('ascii', 0, 4) === 'RIFF' &&
        bytes.toString('ascii', 8, 12) === 'WEBP'
    );
}
function imageMime(bytes) {
    return isWebp(bytes) ? 'image/webp' : 'image/png';
}
function imageDataUrl(bytes) {
    return 'data:' + imageMime(bytes) + ';base64,' + bytes.toString('base64');
}
export function samePremultipliedPixels(first, second) {
    if (first.length !== second.length) return false;
    for (let i = 0; i < first.length; i += 4) {
        const alpha = first[i + 3];
        if (alpha !== second[i + 3]) return false;
        if (alpha === 0) continue;
        for (let channel = i; channel < i + 3; channel++) {
            if (first[channel] === second[channel]) continue;
            if (
                alpha === 255 ||
                Math.round((first[channel] * alpha) / 255) !==
                    Math.round((second[channel] * alpha) / 255)
            )
                return false;
        }
    }
    return true;
}
export function imageDimensions(bytes, key) {
    if (bytes.length < 24) throw new ImageDecodeError('Incomplete PNG data: ' + key);
    if (!isWebp(bytes)) return { width: bytes.readUInt32BE(16), height: bytes.readUInt32BE(20) };
    const type = bytes.toString('ascii', 12, 16);
    if (type === 'VP8X' && bytes.length >= 30)
        return { width: 1 + bytes.readUIntLE(24, 3), height: 1 + bytes.readUIntLE(27, 3) };
    if (type === 'VP8 ' && bytes.length >= 30)
        return { width: bytes.readUInt16LE(26) & 16383, height: bytes.readUInt16LE(28) & 16383 };
    if (type === 'VP8L' && bytes.length >= 25) {
        const bits = bytes.readUInt32LE(21);
        return { width: 1 + (bits & 16383), height: 1 + ((bits >>> 14) & 16383) };
    }
    throw new ImageDecodeError('Invalid WebP: ' + key);
}

export function buildImageTranslationQueue(
    sourceKeys,
    cachedKeys,
    folders,
    entries,
    modified = () => false
) {
    const cached = new Set(cachedKeys);
    const selected = new Set(folders);
    const candidates = new Set([
        ...cached,
        ...sourceKeys.filter((key) => selected.has(imageTranslationFolder(key))),
    ]);
    return [...candidates].filter((key) => {
        const record = entries.get(key);
        if (modified(key) && !record?.forceImageReview && !record?.boxes.some(needsManualOcr))
            return false;
        return (
            !record ||
            (!record.accepted &&
                (record.provisional ||
                    !!record.imageReviewStage ||
                    record.boxes.some((box) => needsRegionReview(box) || needsManualOcr(box)))) ||
            (!record.inCache && cached.has(key))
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
                onLoading?.(result.device);
                return;
            }
            if (result.event === 'ready') {
                onLoading = null;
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
        get alive() {
            return !failure && !child.killed && child.exitCode === null;
        },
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

function manualRegionImage(image, polygon, rotation = 0) {
    const xs = polygon.map(([x]) => x);
    const ys = polygon.map(([, y]) => y);
    const x = Math.floor(Math.min(...xs));
    const y = Math.floor(Math.min(...ys));
    const width = Math.max(1, Math.ceil(Math.max(...xs)) - x);
    const height = Math.max(1, Math.ceil(Math.max(...ys)) - y);
    const angle = [90, 180, 270].includes(rotation) ? rotation : 0;
    const turned = angle === 90 || angle === 270;
    const canvas = getRootWindow().document.createElement('canvas');
    canvas.width = turned ? height : width;
    canvas.height = turned ? width : height;
    try {
        const context = canvas.getContext('2d');
        context.fillStyle = OCR_BACKGROUND_COLOR;
        context.fillRect(0, 0, canvas.width, canvas.height);
        if (angle) {
            const transforms = {
                90: [0, 1, -1, 0, canvas.width, 0],
                180: [-1, 0, 0, -1, canvas.width, canvas.height],
                270: [0, -1, 1, 0, 0, canvas.height],
            };
            context.setTransform(...transforms[angle]);
        }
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
    if (boxes.some((box) => box.selectedReview && box.review)) {
        const pending = boxes
            .filter((box) => box.selectedReview && box.review)
            .map(({ selectedReview, ...box }) => box);
        const reviewed = await reviewImage(engine, image, pending, signal, {
            removeNumberOnly,
            lockedThreshold,
            allowLlmSections: false,
            animationSheet,
        });
        const byId = new Map((reviewed || []).map((box) => [box.id, box]));
        return boxes.flatMap((box) =>
            box.selectedReview && box.review ? (byId.get(box.id) ?? []) : box
        );
    }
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
    if (delta.type === 'image-only') {
        const retained = boxes.filter(
            (b) =>
                manual.has(b.id) ||
                b.geometryLocked ||
                b.lockedText !== undefined ||
                imageRegionLock(b) === 'full'
        );
        return retained.length
            ? restoreManual(retained.map((b) => ({ ...b, review: false })))
            : null;
    }
    const kept = applyImageOcrDecisions(boxes, delta, {
        removeNumberOnly,
        lockedThreshold,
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
    modifiedPathResolver = createModifiedPathResolver();
    status = { running: false, message: '' };

    constructor() {
        onImageExporterRuntimeUpdated(({ reason }) => {
            if (['image-sent', 'image-removed', 'completed'].includes(reason)) {
                this.variants = new WeakMap();
                this.modifiedPathResolver = createModifiedPathResolver();
            }
        });
    }

    store(runtime, language = runtime.targetLang) {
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
            const settingsPath = path.join(dir, 'settings.json');
            const legacySettings = path.join(
                path.dirname(base),
                `image-translation.${language}.json`
            );
            const inputSettings = fs.existsSync(settingsPath) ? settingsPath : legacySettings;
            const settings = fs.existsSync(inputSettings)
                ? JSON.parse(fs.readFileSync(inputSettings, 'utf8'))
                : {};
            if (inputSettings !== settingsPath) delete settings.cacheVersion;
            const swipeFile = path.join(dir, 'swipes.json');
            const swipes = new Map();
            if (fs.existsSync(swipeFile)) {
                for (const [key, value] of Object.entries(
                    JSON.parse(fs.readFileSync(swipeFile, 'utf8'))
                )) {
                    if (value === 'correct' || value === 'incorrect') swipes.set(key, value);
                }
            }
            this.stores.set(dir, {
                swipeFile,
                swipes,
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
        const store = this.stores.get(dir);
        if (store.settings.cacheVersion !== IMAGE_CACHE_VERSION) {
            this.migrateRegistry(store);
        }
        return store;
    }

    migrateRegistry(store) {
        const physical = this.listPhysicalImages(store);
        for (const [key, record] of store.entries) {
            const { cached, ...rest } = record;
            delete rest.baseFromCache;
            this.saveRecord(
                store,
                key,
                {
                    ...rest,
                    inCache: Boolean(record.inCache || cached || physical.has(key)),
                },
                { notify: false }
            );
        }
        for (const key of physical.keys()) {
            const existing = this.recordImageKey(store, key);
            if (existing) {
                const record = store.entries.get(existing);
                if (!record.inCache)
                    this.saveRecord(
                        store,
                        existing,
                        { ...record, inCache: true },
                        { notify: false }
                    );
            } else {
                this.saveRecord(
                    store,
                    key,
                    { inCache: true, boxes: [], manuallyAdded: true, provisional: true },
                    { notify: false }
                );
            }
        }
        this.saveSettings(store, { ...store.settings, cacheVersion: IMAGE_CACHE_VERSION }, false);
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
        const queueFinished = this.status.running && !status.running;
        this.status = status;
        notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { queueFinished });
    }

    saveSwipes(store, decisions) {
        const fs = node('fs');
        fs.mkdirSync(store.dir, { recursive: true });
        const tmp = store.swipeFile + '.tmp';
        fs.writeFileSync(tmp, JSON.stringify(Object.fromEntries(decisions)));
        fs.renameSync(tmp, store.swipeFile);
        store.swipes = decisions;
        notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { swipesChanged: true });
    }

    swipeImage(store, key, decision) {
        if (!store.entries.get(key)?.inCache || !['correct', 'incorrect'].includes(decision))
            throw new Error('Invalid image swipe');
        if (store.swipes.get(key) !== decision)
            this.saveSwipes(store, new Map(store.swipes).set(key, decision));
    }

    saveSettings(store, settings, notify = true) {
        const fs = node('fs');
        fs.mkdirSync(node('path').dirname(store.settingsPath), { recursive: true });
        fs.writeFileSync(
            store.settingsPath + '.tmp',
            JSON.stringify({ ...settings, cacheVersion: IMAGE_CACHE_VERSION })
        );
        fs.renameSync(store.settingsPath + '.tmp', store.settingsPath);
        store.settings = { ...settings, cacheVersion: IMAGE_CACHE_VERSION };
        this.variants = new WeakMap();
        if (notify) {
            store.runtime.notifyCacheRuntime?.('updated');
            notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { settingsChanged: true });
        }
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
        const cacheChanged = Boolean(store.entries.get(key)?.inCache) !== Boolean(record.inCache);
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
        if (record.provisional && record.boxes.length)
            record = { ...record, provisional: undefined };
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
        const remainingSwipes = new Map(store.swipes);
        const atlasKeys = new Set(
            discoverSpineAtlases(
                node('fs'),
                node('path'),
                ensureImageExporterRuntime().getImageRootAbsolutePath(),
                new Set(keys)
            ).flatMap((atlas) => atlas.pages.map((page) => page.key))
        );
        try {
            for (const key of keys) {
                const previous = store.entries.get(key);
                remainingSwipes.delete(key);
                this.saveRecord(
                    store,
                    key,
                    {
                        inCache: false,
                        boxes: [],
                        ...(atlasKeys.has(key) || previous?.spineSections
                            ? { spineDeleted: true }
                            : {}),
                        ...(previous?.boxes?.length || previous?.confidenceStats
                            ? { confidenceStats: recordImageRegionRemovals(previous, []) }
                            : {}),
                    },
                    { notify: false }
                );
                for (const detectedText of this.imageSources(previous))
                    removedBoxes.push({ detectedText });
            }
        } finally {
            if (remainingSwipes.size !== store.swipes.size) this.saveSwipes(store, remainingSwipes);
            this.removeUnusedImageKeys(store, { boxes: removedBoxes }, { boxes: [] });
            notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { cacheChanged: true });
        }
    }

    async clearImageCache(runtime, { deleteFiles = false } = {}) {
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
        const legacyRoots = directories(base).filter(
            (directory) =>
                /^[a-z]{2,3}(?:[-_][a-z0-9]+)*$/i.test(path.basename(directory)) &&
                directory !== imageRoot
        );
        const languages = new Set(
            [...directories(translationRoot), ...directories(imageRoot), ...legacyRoots].map(
                (directory) => path.basename(directory)
            )
        );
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
            // Mark every existing language as migrated before clearing its registry.
            // Otherwise a subsequent language switch would register its preserved mods again.
            for (const language of languages) this.store(runtime, language);
            const languageDirs = directories(translationRoot);
            for (const directory of languageDirs) {
                removeRecords(path.join(directory, 'records'));
                const file = path.join(directory, 'swipes.json');
                if (fs.existsSync(file)) fs.unlinkSync(file);
            }
            if (deleteFiles) {
                const imageRoots = [
                    ...directories(imageRoot),
                    ...languageDirs.map((directory) => path.join(directory, 'assets')),
                    ...legacyRoots,
                ];
                exporter.clearCachedImageFiles(
                    imageRoots.filter(
                        (directory) =>
                            fs.existsSync(directory) && fs.lstatSync(directory).isDirectory()
                    )
                );
            }

            for (const [key] of runtime.translationCache) {
                if (key.startsWith('images:'))
                    runtime.deleteCacheValue(key, { persist: false, notify: false });
            }
            for (const store of this.stores.values()) {
                if (store.base !== base) continue;
                store.entries.clear();
                store.swipes.clear();
                store.recordKeys.clear();

                delete store.editorView;
            }
            this.variants = new WeakMap();
            this.modifiedPathResolver = createModifiedPathResolver();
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
            forceImageReview: undefined,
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
        for (const key of keys) {
            this.assertEditable(store, key);
            if (!store.entries.get(key)?.inCache)
                throw new Error('Image is not registered: ' + key);
        }
        for (const key of keys) {
            const record = store.entries.get(key);
            const next = this.withAcceptance(record, true);
            this.saveRecord(store, key, next, { notify: false });
            this.removeUnusedImageKeys(store, record, next);
        }
        notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { cacheChanged: true });
    }

    queueImageReview(store, key, record) {
        this.assertEditable(store, key);
        this.saveRecord(store, key, {
            ...record,
            accepted: false,
            spineDeleted: false,
            spineSections: undefined,
            imageReviewStage: 'detect',
            forceImageReview: true,
            manuallyAdded: true,
            boxes: record.boxes.map(({ selectedReview, ...box }) => box),
        });
    }

    addImagesToCache(runtime, keys, language = runtime.targetLang) {
        const store = this.store(runtime, language);
        for (const source of new Set(keys)) {
            const key = this.recordImageKey(store, source) ?? source;
            this.assertEditable(store, key);
            const record = store.entries.get(key);
            if (record?.inCache) continue;
            this.saveRecord(
                store,
                key,
                {
                    ...record,
                    inCache: true,
                    manuallyAdded: true,
                    accepted: false,
                    spineDeleted: false,
                    provisional: true,
                    boxes: record?.boxes ?? [],
                },
                { notify: false }
            );
        }
        notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { cacheChanged: true });
    }

    sendDumpImageToCache(runtime, key) {
        this.addImagesToCache(runtime, [key]);
    }

    listPhysicalImages(store) {
        const path = node('path');
        const exporter = ensureImageExporterRuntime();
        const files = new Map();
        for (const root of this.cachedImageRoots(store)) {
            for (const file of exporter.collectSourceImageFiles(root)) {
                files.set(toLogicalRelativePath(file), path.join(root, file));
            }
        }
        return files;
    }

    listCachedImages(store) {
        return [...store.entries]
            .filter(([, record]) => record.inCache)
            .map(([key]) => key)
            .sort();
    }

    cachedImageKey(store, key) {
        const canonical = this.recordImageKey(store, key);
        return store.entries.get(canonical)?.inCache ? canonical : null;
    }

    recordImageKey(store, key) {
        if (typeof key !== 'string' || !key) return null;
        if (store.entries.has(key)) return key;
        return store.recordKeys.get(key.toLowerCase()) ?? null;
    }

    modifiedImagePath(store, key, cached = false) {
        const path = node('path');
        const exporter = ensureImageExporterRuntime();
        for (const root of this.cachedImageRoots(store).reverse()) {
            const png = exporter.getCacheImagePath(root, key);
            if (!png) return null;
            const directory = path.dirname(png);
            const basename = path.basename(png, '.png');
            const file = cached
                ? this.modifiedPathResolver(directory, basename)
                : findTranslatedImagePath(
                      node('fs'),
                      path,
                      directory,
                      basename,
                      MODIFIED_IMAGE_EXTENSIONS
                  );
            if (file) return file;
        }
        return null;
    }

    readImageFile(file) {
        const bytes = node('fs').readFileSync(file);
        return /\.(rpgmvp|png_)$/i.test(file)
            ? node('buffer').Buffer.from(
                  decodedCacheImageUrl(bytes, getRootWindow()).split(',')[1],
                  'base64'
              )
            : bytes;
    }

    readOriginalImage(key) {
        const exporter = ensureImageExporterRuntime();
        const source = exporter.resolveExistingImageSource(
            node('fs'),
            node('path'),
            exporter.getImageRootAbsolutePath(),
            { logicalRelativePath: key }
        );
        if (!source) throw new ImageDecodeError('Original image is missing: ' + key);
        return this.readImageFile(source.filePath);
    }

    preview(store, key) {
        const mod = this.modifiedImagePath(store, key);
        return imageDataUrl(mod ? this.readImageFile(mod) : this.readOriginalImage(key));
    }

    async readProcessingImage(store, key) {
        const mod = this.modifiedImagePath(store, key);
        return mod ? this.readImageFile(mod) : await this.decodeImage(key);
    }

    async removeRedundantImages(store) {
        if (
            this.status.running ||
            this.resetting ||
            ensureImageExporterRuntime().isExportInProgress()
        )
            throw new Error('Stop image jobs first');
        this.resetting = true;
        let removed = 0;
        let skipped = 0;
        let checked = 0;
        try {
            const fs = node('fs');
            for (const root of this.cachedImageRoots(store)) {
                for (const file of ensureImageExporterRuntime().collectSourceImageFiles(root)) {
                    if (++checked % 20 === 0)
                        await new Promise((resolve) => setTimeout(resolve, 0));
                    const key = toLogicalRelativePath(file);
                    const full = node('path').join(root, file);
                    try {
                        const original = this.readOriginalImage(key);
                        const copy = this.readImageFile(full);
                        if (!original.equals(copy) && !(await this.sameImagePixels(original, copy)))
                            continue;
                        // Recheck the file so a concurrent external edit cannot be lost.
                        if (!copy.equals(this.readImageFile(full))) continue;
                        fs.unlinkSync(full);
                        removed++;
                    } catch (error) {
                        skipped++;
                        console.warn('[ImageTranslation] Cannot compare image:', key, error);
                    }
                }
            }
            return { removed, skipped };
        } finally {
            this.resetting = false;
            this.variants = new WeakMap();
            this.modifiedPathResolver = createModifiedPathResolver();
            notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT, { cacheChanged: true });
            store.runtime.notifyCacheRuntime?.('updated');
        }
    }

    async sameImagePixels(a, b) {
        const [first, second] = await Promise.all([
            loadImage(imageDataUrl(a)),
            loadImage(imageDataUrl(b)),
        ]);
        if (
            first.naturalWidth !== second.naturalWidth ||
            first.naturalHeight !== second.naturalHeight
        )
            return false;
        const canvas = getRootWindow().document.createElement('canvas');
        canvas.width = first.naturalWidth;
        canvas.height = first.naturalHeight;
        const context = canvas.getContext('2d');
        context.drawImage(first, 0, 0);
        const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
        context.clearRect(0, 0, canvas.width, canvas.height);
        context.drawImage(second, 0, 0);
        const other = context.getImageData(0, 0, canvas.width, canvas.height).data;
        return samePremultipliedPixels(pixels, other);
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
        const bitmap = await exporter.loadBitmapByUrl(exporter.sourceUrl(key));
        try {
            return exporter.bitmapToPngBuffer(bitmap);
        } finally {
            bitmap.destroy?.();
        }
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
            source?.kind === 'plain' && !/\.webp$/i.test(source.filePath)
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
            inCache: false,
            boxes: [],
        };
        if (pageCache.key !== key) {
            pageCache.key = null;
            pageCache.image = null;
            pageCache.png = null;
            const mod = this.modifiedImagePath(store, key);
            const png = mod ? this.readImageFile(mod) : await this.readSpinePage(key);
            if (signal.aborted) return;
            const url = root.URL.createObjectURL(new root.Blob([png], { type: imageMime(png) }));
            try {
                pageCache.image = await loadImage(url);
            } finally {
                root.URL.revokeObjectURL(url);
            }
            pageCache.key = key;
            pageCache.png = png;
        }
        if (signal.aborted) return;
        const { image } = pageCache;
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
                        .filter(
                            (box) => imageRegionLock(box) !== 'none' || box.lockedText !== undefined
                        )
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
            const retained = previous.inCache || mapped.length > 0;
            const record = {
                ...previous,
                boxes: [...unaffected, ...mapped],
                confidenceStats: update.confidenceStats,
                width: image.naturalWidth,
                height: image.naturalHeight,
                inCache: retained,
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
            if (!pending) {
                record.modReviewed =
                    (record.forceImageReview && Boolean(this.modifiedImagePath(store, key))) ||
                    record.modReviewed;
                record.forceImageReview = undefined;
                record.provisional = undefined;
            }
            this.saveRecord(store, key, record);
            this.removeUnusedImageKeys(store, previous, record);
        } finally {
            canvas.width = canvas.height = 0;
        }
    }

    commitImageReview(store, key, previous, record) {
        const retain = Boolean(record.boxes.length || record.manuallyAdded);
        this.saveRecord(store, key, { ...record, inCache: retain });
        this.removeUnusedImageKeys(store, previous, record);
    }

    async recognizeRegion(engine, image, polygon, rotation = 0) {
        return await readManualRegionWithLlm(
            engine,
            manualRegionImage(image, polygon, rotation),
            new AbortController().signal
        );
    }
    async processManualRegions(store, key, phase, engine, signal) {
        let record = store.entries.get(key);
        const needsWork = phase === 'detect' ? needsManualPaddle : needsManualLlm;
        const pending = record?.boxes.filter(needsWork);
        if (!pending?.length) return;
        const png = await this.readProcessingImage(store, key);
        const image = await loadImage(imageDataUrl(png));
        for (const box of pending) {
            if (signal.aborted) return;
            const crop = manualRegionImage(
                image,
                box.polygon,
                spineSectionRotation(box, record.spineSections)
            );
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
        const png = await this.readProcessingImage(store, key);
        if (signal.aborted) return;
        const { width, height } = imageDimensions(png, key);

        let boxes = saved?.boxes;
        if (phase === 'detect') {
            if (!saved || saved.provisional || saved.imageReviewStage === 'detect')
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
            const pending = boxes.length || (saved?.manuallyAdded && allowLlmSections);
            this.commitImageReview(store, key, saved, {
                ...saved,
                width,
                height,
                boxes,
                provisional: undefined,
                imageReviewStage: pending ? 'llm' : undefined,
                forceImageReview: pending ? saved?.forceImageReview : undefined,
                modReviewed:
                    (saved?.forceImageReview && Boolean(this.modifiedImagePath(store, key))) ||
                    saved?.modReviewed,
                reviewSources: pending ? [...this.imageSources(saved)] : undefined,
            });
            return;
        }
        const image = await loadImage(imageDataUrl(png));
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
                ...saved,
                width,
                height,
                ...recordImageReview(saved, boxes, []),
                forceImageReview: undefined,
                imageReviewStage: undefined,
                provisional: undefined,
            });
            return;
        }
        this.commitImageReview(store, key, saved, {
            ...saved,
            ...recordImageReview(saved, boxes, reviewed),
            provisional: undefined,
            imageReviewStage: undefined,
            forceImageReview: undefined,
            reviewSources: undefined,
        });
    }

    collectImageTranslationItems(store, includeTranslated = false) {
        const items = new Map();
        const { runtime } = store;
        for (const [key, record] of store.entries) {
            if (
                !record.inCache ||
                (!record.accepted && (record.imageReviewStage || record.provisional))
            )
                continue;
            const modified = this.modifiedImagePath(store, key);
            for (const box of record.boxes) {
                if (
                    (modified && !record.modReviewed && box.origin !== 'human') ||
                    !box.detectedText?.trim() ||
                    box.isUnreadable ||
                    (!record.accepted && box.review)
                )
                    continue;
                const cacheKey = this.imageCacheKey(runtime, box.detectedText);
                if (box.lockedText !== undefined) continue;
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

    takePaddle({ python, model, device, minScore }, reportLoading) {
        const key = JSON.stringify([python, model, device, minScore]);
        const idle = this.idlePaddle;
        if (idle?.key === key && idle.worker.alive) {
            getRootWindow().clearTimeout(idle.timer);
            this.idlePaddle = null;
            this.paddle = idle.worker;
        } else {
            this.unloadPaddle();
            reportLoading(device);
            this.paddle = startPaddle(python, model, device, minScore, reportLoading);
        }
        this.paddleKey = key;
    }

    parkPaddle() {
        const worker = this.paddle;
        if (!worker) return;
        this.paddle = null;
        if (!worker.alive) {
            worker.stop();
            return;
        }
        const timer = getRootWindow().setTimeout(() => this.unloadPaddle(), 5 * 60 * 1000);
        this.idlePaddle = { worker, timer, key: this.paddleKey };
        notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT);
    }

    unloadPaddle() {
        const idle = this.idlePaddle;
        if (!idle) return;
        this.idlePaddle = null;
        getRootWindow().clearTimeout(idle.timer);
        idle.worker.stop();
        notifyRootWindowEvent(IMAGE_TRANSLATION_EVENT);
    }

    stop() {
        this.unloadPaddle();
        this.controller?.abort();
        this.paddle?.stop();
    }

    imagePlan(store, folders) {
        const exporter = ensureImageExporterRuntime();
        const sourceRoot = exporter.getImageRootAbsolutePath();
        const sourceKeys = exporter.collectSourceImageFiles(sourceRoot).map((file) => {
            const key = toLogicalRelativePath(file);
            return this.recordImageKey(store, key) ?? key;
        });
        const cachedKeys = this.listCachedImages(store);
        const candidates = new Set([
            ...cachedKeys,
            ...sourceKeys.filter((key) => folders.includes(imageTranslationFolder(key))),
        ]);
        const physical = new Set(
            [...this.listPhysicalImages(store).keys()].map((key) =>
                store.caseInsensitive ? key.toLowerCase() : key
            )
        );
        const modified = (key) => physical.has(store.caseInsensitive ? key.toLowerCase() : key);
        const atlases = discoverSpineAtlases(node('fs'), node('path'), sourceRoot, candidates);
        const atlasTasks = buildSpineSectionTasks(atlases, store.entries, needsRegionReview);
        for (const [taskKey, { key }] of atlasTasks) {
            if (modified(key) && !store.entries.get(key)?.forceImageReview)
                atlasTasks.delete(taskKey);
        }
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
                store.entries,
                modified
            ).filter(
                (key) => !atlasPages.has(key) || store.entries.get(key)?.boxes.some(needsManualOcr)
            ),
            ...atlasTasks.keys(),
        ];
        return { queue, atlasPages, atlasTasks, atlasTaskKeys, cachedKeys };
    }

    pendingImageCounts(store, folders) {
        const { queue, atlasTasks, cachedKeys } = this.imagePlan(store, folders);
        const cached = new Set(cachedKeys);
        const byFolder = new Map();
        const selectable = new Map();
        let alwaysIncluded = 0;
        for (const key of new Set(queue.map((id) => atlasTasks.get(id)?.key ?? id))) {
            const folder = imageTranslationFolder(key);
            byFolder.set(folder, (byFolder.get(folder) || 0) + 1);
            if (cached.has(key)) alwaysIncluded++;
            else selectable.set(folder, (selectable.get(folder) || 0) + 1);
        }
        return { byFolder, selectable, alwaysIncluded };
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
            const { queue, atlasPages, atlasTasks, atlasTaskKeys } = this.imagePlan(store, folders);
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
                            record?.provisional ||
                            record?.boxes.some(needsInitialOcr) ||
                            !record))
                );
            };
            const detectionQueue = queue.filter((key) => {
                if (needsDetection(key)) return true;
                const task = atlasTasks.get(key);
                const record = store.entries.get(task?.key ?? key);
                return task
                    ? !record?.inCache &&
                          Boolean(record?.spineSections?.[task.section.id]?.proposals)
                    : Boolean(record?.provisional);
            });
            if (detectionQueue.some(needsDetection)) {
                if (!python || !node('fs').existsSync(python))
                    throw new Error('Select the Python executable from the PaddleOCR installation');
                const reportLoading = (activeDevice) => {
                    const label =
                        activeDevice === 'auto'
                            ? 'starting Python, auto device'
                            : paddleDeviceLabel(activeDevice);
                    const autodetected =
                        device === 'auto' && activeDevice !== 'auto' ? ' · autodetected' : '';
                    this.updateStatus({
                        running: true,
                        message: 'Loading model (' + label + autodetected + ')…',
                    });
                };
                this.takePaddle({ python, model, device, minScore }, reportLoading);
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
                    const mod = this.modifiedImagePath(store, key);
                    const png = mod ? this.readImageFile(mod) : await this.readSpinePage(key);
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
                    inCache: false,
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
            if (!signal.aborted) this.parkPaddle();

            const cleanupQueue = queue.filter((key) => {
                const task = atlasTasks.get(key);
                const record = store.entries.get(task?.key ?? key);
                if (!record || record.accepted || needsDetection(key)) return false;
                if (!task)
                    return (
                        record.inCache &&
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
        if (box.lockedText !== undefined) return box.lockedText;
        if (box.isUnreadable || !box.detectedText) return '';
        const key = this.imageCacheKey(store.runtime, box.detectedText);
        return store.runtime.translationCache?.get(key) ?? '';
    }

    resolveImageBoxes(store, record) {
        return record.boxes.map((box) => ({
            ...box,
            translation: this.resolveImageTranslation(store, box),
            spineRotation: spineSectionRotation(box, record.spineSections),
        }));
    }

    findReplacement(runtime, folder, filename) {
        if (!folder?.startsWith('img/') || !filename || !runtime.getSplitCacheDirectoryPath()) {
            return null;
        }
        const store = this.store(runtime);
        const key = this.recordImageKey(store, toLogicalRelativePath(folder.slice(4) + filename));
        const record = store.entries.get(key);
        if (
            !record?.inCache ||
            (this.modifiedImagePath(store, key, true) && !store.settings.overlayModifiedImages)
        )
            return null;
        return this.resolveImageBoxes(store, record).some(hasDistinctImageTranslation)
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
        if (
            previous?.record === record &&
            previous.translations === translations &&
            previous.modified === this.modifiedImagePath(store, key, true)
        )
            return previous.bitmap;
        const root = getRootWindow();
        const modified = this.modifiedImagePath(store, key, true);
        const source = modified
            ? this.preview(store, key)
            : ensureImageExporterRuntime().sourceUrl(key);
        const encryptionOwner = root.Utils?.hasEncryptedImages ? root.Utils : root.Decrypter;
        const encryptionField =
            encryptionOwner === root.Utils ? '_hasEncryptedImages' : 'hasEncryptedImages';
        const encrypted = encryptionOwner?.[encryptionField];
        let bitmap;
        try {
            if ((modified || /\.webp$/i.test(source)) && encrypted)
                encryptionOwner[encryptionField] = false;
            bitmap = (root.Bitmap._translateOriginalLoad || root.Bitmap.load).call(
                root.Bitmap,
                source
            );
        } finally {
            if ((modified || /\.webp$/i.test(source)) && encrypted)
                encryptionOwner[encryptionField] = encrypted;
        }
        if (smooth !== undefined) bitmap.smooth = smooth;
        bitmap.addLoadListener(() => {
            if (bitmap.width !== record.width || bitmap.height !== record.height) return;
            this.paintReplacement(bitmap.context, { record, mode, store });
            usePaintedBitmapForComposition(root.Bitmap, bitmap);
            if (hue && bitmap.rotateHue) bitmap.rotateHue(hue);
            if (bitmap._setDirty) bitmap._setDirty();
            else bitmap.baseTexture.update();
        });
        this.variants.set(original, { record, translations, bitmap, modified });
        return bitmap;
    }
}

export function ensureImageTranslationRuntime() {
    return ensureRootWindowStateValue(
        '__CHEAT_IMAGE_TRANSLATION__',
        () => new ImageTranslationRuntime()
    );
}
