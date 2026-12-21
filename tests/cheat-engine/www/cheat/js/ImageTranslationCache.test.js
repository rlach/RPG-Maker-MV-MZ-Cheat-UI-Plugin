import { ImageDecodeError } from '../../../../../cheat-engine/www/cheat/js/ImageExporterRuntime.js';
import { Images } from '../../../../../cheat-engine/www/cheat/translate-engines/translation-phases/Images.js';
import { translateOnTheFlyCacheMethods } from '../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyCacheMethods.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import {
    ensureImageTranslationRuntime,
    buildImageTranslationQueue,
    runImageTranslationPasses,
    samePremultipliedPixels,
} from '../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js';

const requireNode = createRequire(import.meta.url);
let cache;
afterEach(() => {
    vi.unstubAllGlobals();
    if (cache) rmSync(cache, { force: true, recursive: true });
});

describe('image cache tree', () => {
    it('compares exact premultiplied RGBA without tolerating visible mods', () => {
        const original = Uint8ClampedArray.of(255, 0, 0, 0, 100, 120, 10, 128, 50, 60, 70, 255);
        const exported = Uint8ClampedArray.of(0, 0, 0, 0, 99, 119, 9, 128, 50, 60, 70, 255);
        expect(samePremultipliedPixels(original, exported)).toBe(true);
        for (const [index, value] of [[4, 97], [7, 127], [8, 51], [3, 1]]) {
            const mod = exported.slice();
            mod[index] = value;
            expect(samePremultipliedPixels(original, mod)).toBe(false);
        }
        expect(samePremultipliedPixels(original, exported.slice(0, 4))).toBe(false);
    });
    it('sends only unique reviewed or accepted regions to the Images mass translation phase', () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-image-phase-'));
        vi.stubGlobal('require', requireNode);
        vi.stubGlobal('window', { require: requireNode });
        const runtime = {
            targetLang: 'en',
            getSplitCacheDirectoryPath: () => cache,
            getCacheKey: (value, type) => type + ':' + value,
            hasUsableCacheValue: (key) => key === 'images:done',
        };
        const worker = ensureImageTranslationRuntime();
        const store = worker.store(runtime);
        const box = (detectedText, extra = {}) => ({ detectedText, ...extra });
        worker.saveRecord(store, 'pictures/reviewed', {
            inCache: true,
            boxes: [box('shared'), box('done'), box('skip', { isUnreadable: true })],
        });
        worker.saveRecord(store, 'pictures/accepted', worker.withAcceptance({
            inCache: true, imageReviewStage: 'detect', boxes: [box('shared'), box('accepted', { review: true })],
        }, true));
        worker.saveRecord(store, 'pictures/pending', {
            inCache: true, imageReviewStage: 'llm', boxes: [box('pending')],
        });
        worker.saveRecord(store, 'pictures/deleted', { inCache: false, boxes: [box('deleted')] });
        const phase = new Images();
        expect(phase.countAmountSync({ runtime })).toMatchObject({ total: 3, left: 2 });
        expect(phase.collectUntranslated({ runtime }).map(({ cacheKey }) => cacheKey))
            .toEqual(['images:shared', 'images:accepted']);
        expect(store.entries.get('pictures/accepted')).toMatchObject({
            accepted: true,
            boxes: [{ review: false }, { review: false }],
        });
        expect(store.entries.get('pictures/accepted').imageReviewStage).toBeUndefined();
    });

    it('keeps manually added registrations when cleanup leaves no regions without deleting physical mods', () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-image-review-'));
        vi.stubGlobal('require', requireNode);
        vi.stubGlobal('window', { require: requireNode });
        const runtime = { targetLang: 'en', getSplitCacheDirectoryPath: () => cache };
        const worker = ensureImageTranslationRuntime();
        const store = worker.store(runtime);
        for (const manuallyAdded of [true, false]) {
            const key = 'pictures/' + manuallyAdded;
            const file = join(cache, 'img/en', key + '.png');
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, '');
            const previous = { inCache: true, manuallyAdded, boxes: [{ detectedText: 'rejected' }] };
            const confidenceStats = { samples: [{ score: 0.6, outcome: 'rejected' }] };
            worker.saveRecord(store, key, previous);
            worker.commitImageReview(store, key, previous, { manuallyAdded, boxes: [], confidenceStats });
            expect(existsSync(file)).toBe(true);
            expect(store.entries.get(key)).toMatchObject({ inCache: manuallyAdded, confidenceStats });
        }
    });

    it('persists newly detected regions before cleanup and excludes them from translation until accepted', async () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-image-detection-'));
        vi.stubGlobal('require', requireNode);
        vi.stubGlobal('window', { require: requireNode });
        const runtime = {
            targetLang: 'en',
            getSplitCacheDirectoryPath: () => cache,
            hasUsableCacheValue: () => false,
        };
        const worker = ensureImageTranslationRuntime();
        const store = worker.store(runtime);
        const key = 'pictures/new';
        const png = Buffer.alloc(24);
        png.writeUInt32BE(64, 16);
        png.writeUInt32BE(64, 20);
        vi.spyOn(worker, 'decodeImage').mockResolvedValue(png);
        worker.paddle = {
            detect: vi.fn().mockResolvedValue({
                polygons: [[[1, 1], [41, 1], [41, 21], [1, 21]]],
                scores: [0.95],
                texts: ['Menu'],
                textScores: [0.95],
            }),
        };
        const engine = { requestChatCompletion: vi.fn() };
        await worker.processImage(store, key, {
            engine, phase: 'detect', minScore: 0.65, signal: new AbortController().signal,
        });

        expect(worker.listCachedImages(store)).toEqual([key]);
        expect(existsSync(worker.pngPath(store, key))).toBe(false);
        expect(store.entries.get(key)).toMatchObject({
            inCache: true, imageReviewStage: 'llm', boxes: [{ detectedText: 'Menu' }],
        });
        expect(engine.requestChatCompletion).not.toHaveBeenCalled();
        expect(worker.collectImageTranslationItems(store)).toEqual([]);
        worker.setImageAccepted(store, key, store.entries.get(key), true);
        expect(worker.collectImageTranslationItems(store)).toMatchObject([{ value: 'Menu' }]);
    });
    it('matches Windows runtime and dump paths to the existing cache spelling', () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-image-case-'));
        const key = 'titles2/command_1';
        const record = join(cache, 'image-translation/en/records', key + '.json');
        const png = join(cache, 'img/en', key + '.png');
        mkdirSync(dirname(record), { recursive: true });
        mkdirSync(dirname(png), { recursive: true });
        writeFileSync(record, JSON.stringify({ boxes: [{ detectedText: 'つづきから' }] }));
        writeFileSync(png, '');
        const requireWindows = (name) =>
            name === 'process' ? { platform: 'win32' } : requireNode(name);
        vi.stubGlobal('require', requireWindows);
        vi.stubGlobal('window', { require: requireWindows });
        const worker = ensureImageTranslationRuntime();
        const runtime = { targetLang: 'en', getSplitCacheDirectoryPath: () => cache };
        const store = worker.store(runtime);
        expect(worker.listCachedImages(store)).toEqual([key]);
        expect(worker.cachedImageKey(store, 'titles2/Command_1')).toBe(key);
        expect(worker.cachedImageKey(store, null)).toBeNull();
        expect(worker.recordImageKey(store, null)).toBeNull();
        worker.saveSettings(store, { ...store.settings, overlayModifiedImages: true });
        const resolve = vi.spyOn(worker, 'resolveImageTranslation').mockReturnValue('Continue');
        try {
            expect(worker.findReplacement(runtime, 'img/titles2/', 'Command_1')?.key).toBe(key);
        } finally {
            resolve.mockRestore();
        }
    });

    it('includes existing and new images for only the selected language', async () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-image-cache-'));
        const png = Buffer.from('cached preview');
        const files = [
            'en/system/bd_ether/hud_bg.png',
            'img/en/pictures/menu.png',
            'image-translation/en/assets/pictures/new.png',
            'en/pictures/new.png',
            'ja/system/other.png',
            'en/notes.json',
        ];
        for (const relativePath of files) {
            const file = join(cache, relativePath);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, png);
        }
        vi.stubGlobal('require', requireNode);
        vi.stubGlobal('window', { require: requireNode });
        const worker = ensureImageTranslationRuntime();
        const store = worker.store({ targetLang: 'en', getSplitCacheDirectoryPath: () => cache });
        expect(worker.listCachedImages(store)).toEqual([
            'pictures/menu',
            'pictures/new',
            'system/bd_ether/hud_bg',
        ]);
        expect(worker.preview(store, 'system/bd_ether/hud_bg')).toBe(
            'data:image/png;base64,' + png.toString('base64')
        );
        unlinkSync(join(cache, 'image-translation/en/assets/pictures/new.png'));
        expect(worker.preview(store, 'pictures/new')).toBe(
            'data:image/png;base64,' + png.toString('base64')
        );
        unlinkSync(join(cache, 'en/pictures/new.png'));
        expect(worker.listCachedImages(store)).toContain('pictures/new');
        const newFile = join(cache, 'img/en/pictures/export-only.png');
        writeFileSync(newFile, png);
        expect(worker.listCachedImages(store)).not.toContain('pictures/export-only');
        vi.stubGlobal('window', { require: requireNode });
        const restarted = ensureImageTranslationRuntime();
        const restored = restarted.store({ targetLang: 'en', getSplitCacheDirectoryPath: () => cache });
        expect(restarted.listCachedImages(restored)).toEqual(['pictures/menu', 'pictures/new', 'system/bd_ether/hud_bg']);
        expect(restored.settings.cacheVersion).toBe(2);
    });
});

describe('image translation queue', () => {
    it('includes exported cache images outside selected folders and retries marked images', () => {
        const entries = new Map([
            ['special/done', { inCache: true, boxes: [] }],
            ['special/review', { inCache: true, boxes: [{ review: true }] }],
            ['special/exported-later', { inCache: false, boxes: [] }],
            ['pictures/no-text', { inCache: false, boxes: [] }],
        ]);
        const cached = ['special/new', 'special/done', 'special/review', 'special/exported-later'];
        const sources = ['pictures/menu', 'special/new', 'special/excluded', 'pictures/no-text'];
        expect(buildImageTranslationQueue(sources, cached, ['pictures'], entries)).toEqual([
            'special/new',
            'special/review',
            'special/exported-later',
            'pictures/menu',
        ]);
    });

    it('can process only cached images when no folders are selected', () => {
        expect(
            buildImageTranslationQueue(['pictures/menu'], ['external/menu'], [], new Map())
        ).toEqual(['external/menu']);
    });
});

describe('image translation passes', () => {
    it('continues past invalid IDs and polygons then retries only the failures', async () => {
        const attempts = [];
        const onFailure = vi.fn();
        const beforeRetry = vi.fn();
        const beginPass = vi.fn();
        const onSettled = vi.fn();
        const result = await runImageTranslationPasses(['invalid-id', 'clean', 'invalid-polygon'], {
            signal: new AbortController().signal,
            repeatUntilSuccess: true,
            onFailure,
            beforeRetry,
            beginPass,
            onSettled,
            async attempt(key, { pass }) {
                attempts.push([pass, key]);
                if (pass === 1 && key === 'invalid-id') throw new Error('Invalid or repeated ID');
                if (pass === 1 && key === 'invalid-polygon')
                    throw new Error('Polygon vertex is outside the image');
            },
        });
        expect(attempts).toEqual([
            [1, 'invalid-id'],
            [1, 'clean'],
            [1, 'invalid-polygon'],
            [2, 'invalid-id'],
            [2, 'invalid-polygon'],
        ]);
        expect(onFailure).toHaveBeenCalledTimes(2);
        expect(beforeRetry).toHaveBeenCalledWith(2, 2);
        expect(beginPass.mock.calls).toEqual([[3, 1], [2, 2]]);
        expect(onSettled.mock.calls).toEqual([
            ['invalid-id', 1, 1], ['clean', 2, 1], ['invalid-polygon', 3, 2],
            ['invalid-id', 1, 0], ['invalid-polygon', 2, 0],
        ]);
        expect(result).toEqual({ completed: 3, failed: 0 });
    });

    it('returns pending failures without retry when repeat is disabled', async () => {
        const attempt = vi.fn().mockRejectedValueOnce(new Error('Invalid response'));
        expect(
            await runImageTranslationPasses(['bad', 'good'], {
                signal: new AbortController().signal,
                repeatUntilSuccess: false,
                attempt,
            })
        ).toEqual({ completed: 1, failed: 1 });
        expect(attempt).toHaveBeenCalledTimes(2);
    });

    it('stops cleanly when cancelled before a retry pass', async () => {
        const controller = new AbortController();
        const attempt = vi.fn().mockRejectedValue(new Error('Invalid response'));
        expect(
            await runImageTranslationPasses(['bad'], {
                signal: controller.signal,
                repeatUntilSuccess: true,
                attempt,
                beforeRetry: () => controller.abort(),
            })
        ).toEqual({ completed: 0, failed: 1 });
        expect(attempt).toHaveBeenCalledOnce();
    });
});

describe('whole-image cache actions', () => {
    it('deletes a batch of cached images while preserving translations used outside the batch', async () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-folder-cache-'));
        vi.stubGlobal('require', requireNode);
        vi.stubGlobal('window', { require: requireNode });
        const runtime = {
            sourceLang: 'ja',
            targetLang: 'en',
            getSplitCacheDirectoryPath: () => cache,
            deleteCacheValue: vi.fn(),
        };
        const worker = ensureImageTranslationRuntime();
        const store = worker.store(runtime);
        const keys = ['pictures/menu', 'pictures/sub/extra', 'pictures2/menu'];
        for (const [index, key] of keys.entries()) {
            worker.saveRecord(store, key, {
                inCache: true,
                boxes: [{ detectedText: index === 1 ? 'unused' : 'shared' }],
            });
        }
        worker.deleteCachedImages(store, keys.slice(0, 2));
        expect(worker.listCachedImages(store)).toEqual([keys[2]]);
        expect(store.entries.get(keys[0])).toMatchObject({ inCache: false, boxes: [] });
        expect(runtime.deleteCacheValue).toHaveBeenCalledExactlyOnceWith(
            'images:ja-en-unused',
            { persist: true }
        );
    });

    it('schedules a full review when a dump image already has a scan record', async () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-dump-review-'));
        vi.stubGlobal('require', requireNode);
        vi.stubGlobal('window', { require: requireNode });
        const runtime = { targetLang: 'en', getSplitCacheDirectoryPath: () => cache };
        const worker = ensureImageTranslationRuntime();
        const store = worker.store(runtime);
        const previouslyScanned = 'pictures/scanned';
        const fresh = 'pictures/fresh';
        worker.saveRecord(store, previouslyScanned, { inCache: false, boxes: [] });
        const decode = vi.spyOn(worker, 'decodeImage');
        await worker.sendDumpImageToCache(runtime, previouslyScanned);
        await worker.sendDumpImageToCache(runtime, fresh);
        expect(decode).not.toHaveBeenCalled();
        expect(existsSync(worker.pngPath(store, fresh))).toBe(false);
        expect(store.entries.get(previouslyScanned)).toMatchObject({ inCache: true, provisional: true });
        expect(store.entries.get(fresh)).toMatchObject({
            inCache: true,
            manuallyAdded: true,
            provisional: true,
        });
    });

    it('unregisters images and regions while keeping the source image marked complete', () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-image-actions-'));
        const runtime = { targetLang: 'en', getSplitCacheDirectoryPath: () => cache };
        const copies = [
            'en/pictures/menu.rpgmvp',
            'img/en/pictures/menu.png',
            'image-translation/en/assets/pictures/menu.png_',
            'img/ja/pictures/menu.png',
        ];
        for (const relativePath of copies) {
            const file = join(cache, relativePath);
            mkdirSync(dirname(file), { recursive: true });
            writeFileSync(file, 'fixture');
        }
        vi.stubGlobal('require', requireNode);
        vi.stubGlobal('window', { require: requireNode });
        let worker = ensureImageTranslationRuntime();
        let store = worker.store(runtime);
        const box = {
            id: 1,
            polygon: [
                [0, 0],
                [1, 0],
                [1, 1],
                [0, 1],
            ],
            isLocked: true,
        };
        worker.setImageAccepted(store, 'pictures/menu', { inCache: true, boxes: [box] }, true);
        vi.stubGlobal('window', { require: requireNode });
        worker = ensureImageTranslationRuntime();
        store = worker.store(runtime);
        expect(store.entries.get('pictures/menu').accepted).toBe(true);
        worker.queueImageReview(store, 'pictures/menu', store.entries.get('pictures/menu'));
        expect(store.entries.get('pictures/menu')).toMatchObject({
            imageReviewStage: 'detect',
            accepted: false,
            boxes: [{ id: box.id, polygon: box.polygon, lock: 'full' }],
        });
        expect(
            buildImageTranslationQueue([], worker.listCachedImages(store), [], store.entries)
        ).toEqual(['pictures/menu']);
        worker.deleteCachedImage(store, 'pictures/menu');
        expect(worker.listCachedImages(store)).toEqual([]);
        expect(worker.listCachedImages(worker.store({ ...runtime, targetLang: 'ja' }))).toEqual([
            'pictures/menu',
        ]);

        vi.stubGlobal('window', { require: requireNode });
        worker = ensureImageTranslationRuntime();
        store = worker.store(runtime);
        expect(store.entries.get('pictures/menu')).toMatchObject({
            inCache: false, boxes: [], confidenceStats: { removedByOrigin: { unknown: 1 } },
        });
        expect(
            buildImageTranslationQueue(['pictures/menu'], [], ['pictures'], store.entries)
        ).toEqual([]);
    });
});

describe('editing images during translation', () => {
    it('protects queued images while allowing edits to other images and languages', () => {
        cache = mkdtempSync(join(tmpdir(), 'rpg-image-editing-'));
        vi.stubGlobal('require', requireNode);
        vi.stubGlobal('window', { require: requireNode });
        const worker = ensureImageTranslationRuntime();
        const getSplitCacheDirectoryPath = () => cache;
        const english = worker.store({ targetLang: 'en', getSplitCacheDirectoryPath });
        const german = worker.store({ targetLang: 'de', getSplitCacheDirectoryPath });
        const pending = new Set(['pictures/queued']);
        worker.activeBatch = { store: english, pending };
        worker.updateStatus({ running: true });

        const edit = { inCache: true, boxes: [{ id: 1, lock: 'geometry' }] };
        expect(() => worker.saveImageEdits(english, 'pictures/queued', edit)).toThrow(
            'active translation queue'
        );
        expect(() => worker.queueImageReview(english, 'pictures/queued', edit)).toThrow(
            'active translation queue'
        );
        expect(() => worker.deleteCachedImage(english, 'pictures/queued')).toThrow(
            'active translation queue'
        );

        worker.saveImageEdits(english, 'pictures/finished', edit);
        worker.saveImageEdits(german, 'pictures/queued', edit);
        expect(english.entries.get('pictures/finished')).toEqual(edit);
        expect(german.entries.get('pictures/queued')).toEqual(edit);

        pending.delete('pictures/queued');
        worker.saveImageEdits(english, 'pictures/queued', edit);
        expect(english.entries.get('pictures/queued')).toEqual(edit);
    });
});

it('records painted image text as seen when live text translation is disabled', () => {
    const runtime = {
        enableImageReplacement: true,
        shouldTrackRealtimeCacheUsage: () => false,
        lastSeenByCacheKey: new Map(),
        parseCompositeCacheKey: () => ({ textKey: 'menu' }),
        notifyCacheRuntime: vi.fn(),
    };
    translateOnTheFlyCacheMethods.trackCacheKeyUsage.call(runtime, 'images:ja-en-menu', {
        imageReplacement: true,
        harvestMissing: false,
    });
    expect(runtime.lastSeenByCacheKey.has('images:ja-en-menu')).toBe(true);
    expect(runtime.notifyCacheRuntime).toHaveBeenCalledWith('seen-updated', 'images:ja-en-menu');
});

it.each(['mixed', 'image-only'])('resumes cleanup without Paddle for %s images', async (type) => {
    cache = mkdtempSync(join(tmpdir(), 'rpg-image-progress-'));
    const imagePath = join(cache, 'img/en/pictures/menu.png');
    mkdirSync(dirname(imagePath), { recursive: true });
    const data = Buffer.alloc(24);
    data.writeUInt32BE(64, 16);
    data.writeUInt32BE(64, 20);
    writeFileSync(imagePath, data);
    const taskbar = { setProgressBar: vi.fn(), requestAttention: vi.fn() };
    const listeners = new Map();
    const progress = {
        showSpinner: vi.fn(),
        hideSpinner: vi.fn(),
        updateProgressBox: vi.fn(),
        hideProgressBox: vi.fn(),
    };
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', {
        require: requireNode,
        addEventListener: (event, callback) => listeners.set(event, callback),
        nw: { Window: { get: () => taskbar } },
        document: {
            hasFocus: () => false,
            createElement: () => ({
                getContext: () => ({ fillRect() {}, drawImage() {}, fillText() {} }),
                toDataURL: () => 'data:image/png;base64,fixture',
            }),
        },
        Image: class {
            naturalWidth = 64;
            naturalHeight = 64;
            set src(_value) {
                this.onload();
            }
        },
    });
    const runtime = {
        sourceLang: 'ja',
        targetLang: 'en',
        aiSelectedModel: 'vision',
        getSplitCacheDirectoryPath: () => cache,
        hasUsableCacheValue: () => false,
        batchManager: {
            runBatchedTranslation: vi.fn(async () => ({
                successes: new Images().collectUntranslated({ runtime }),
                failures: [],
            })),
        },
        engine: {
            requestChatCompletion: vi.fn().mockResolvedValue({
                text: JSON.stringify({ type, ...Object.fromEntries(Array.from({ length: 25 }, (_, index) => [
                    'r' + (index + 1),
                    index === 0 ? { action: 'correct', text: 'Menu' } : { action: 'remove', text: '' },
                ])) }),
            }),
            translateImageRegions: vi.fn(),
        },
        showTranslationTaskbarProgress: true,
        flashTaskbarOnTranslationComplete: true,
        beginNonOtfTranslationProcess: vi.fn().mockReturnValue(true),
        endNonOtfTranslationProcess: vi.fn(),
        getProgressUiAdapter: () => progress,
    };
    const worker = ensureImageTranslationRuntime();
    const polygon = [[1, 1], [41, 1], [41, 21], [1, 21]];
    worker.store(runtime).entries.set('pictures/menu', {
        inCache: true, imageReviewStage: 'llm',
        manuallyAdded: true, forceImageReview: true, modReviewed: true,
        boxes: [
            { id: 1, polygon, detectedText: 'Manu', isUnreadable: true },
            ...Array.from({ length: 24 }, (_, index) => ({ id: index + 2, polygon, detectedText: 'Noise' })),
        ],
    });

    try {
        await worker.start(runtime, { python: '', folders: [], minScore: 0.65 });
        expect(worker.status.message).toContain('Complete');
        expect(runtime.engine.requestChatCompletion).toHaveBeenCalledOnce();
        for (const [request] of runtime.engine.requestChatCompletion.mock.calls) {
            expect(request.stream).toBe(true);
            const content = request.messages[1].content;
            expect(content.filter(({ type }) => type === 'image_url')).toEqual([
                { type: 'image_url', image_url: { url: 'data:image/png;base64,fixture' } },
            ]);
            expect(content[0].text).toContain('normalized coordinates');
            expect(content[0].text).not.toMatch(/second image|magnified crops/i);
        }
        expect(runtime.engine.requestChatCompletion.mock.calls[0][1].responseSchema.anyOf[1]).toMatchObject({
            required: ['type', ...Array.from({ length: 25 }, (_, index) => 'r' + (index + 1))], additionalProperties: false,
        });
        const [lastRequest] = runtime.engine.requestChatCompletion.mock.calls[0];
        expect(lastRequest.messages[1].content[0].text).not.toMatch(/\badd\b|missing words|xMin/);
        expect(runtime.engine.translateImageRegions).not.toHaveBeenCalled();
        if (type === 'image-only') {
            expect(existsSync(imagePath)).toBe(true);
            expect(worker.store(runtime).entries.get('pictures/menu')).toMatchObject({
                inCache: true,
                boxes: [],
            });
            expect(runtime.batchManager.runBatchedTranslation).not.toHaveBeenCalled();
            return;
        }
        expect(runtime.batchManager.runBatchedTranslation).toHaveBeenCalledWith(
            [{ kind: 'images', repeatUntilSuccess: undefined }],
            expect.objectContaining({ requestOptions: expect.objectContaining({ exclusiveOwner: true }) })
        );
        expect((await runtime.batchManager.runBatchedTranslation.mock.results[0].value).successes)
            .toMatchObject([{ type: 'images', value: 'Menu' }]);
        expect(runtime.beginNonOtfTranslationProcess).toHaveBeenCalledWith(
            'image translation',
            expect.objectContaining({ exclusive: true })
        );
        expect(runtime.endNonOtfTranslationProcess).toHaveBeenCalledOnce();
        expect(progress.showSpinner).toHaveBeenCalledOnce();
        expect(progress.hideProgressBox).toHaveBeenCalled();
        expect(
            progress.updateProgressBox.mock.calls
                .slice(1)
                .every(([label]) => label === 'Image translation')
        ).toBe(true);
        expect(taskbar.setProgressBar.mock.calls).toEqual([[0], [0.999], [-1]]);
        expect(taskbar.requestAttention).toHaveBeenCalledWith(true);
    } finally {
        listeners.get('focus')?.();
    }
});

it('retries temporary failures but skips images that cannot be decoded', async () => {
    const attempts = [];
    const result = await runImageTranslationPasses(['empty', 'transient'], {
        signal: new AbortController().signal,
        repeatUntilSuccess: true,
        async attempt(key, { pass }) {
            attempts.push([key, pass]);
            if (key === 'empty') throw new ImageDecodeError('Empty image');
            if (pass === 1) throw new Error('Temporary service error');
        },
    });
    expect(attempts).toEqual([['empty', 1], ['transient', 1], ['transient', 2]]);
    expect(result).toEqual({ completed: 1, failed: 0, undecodable: 1 });
});

it('keeps shared image translations current without publishing stale values from geometry edits', () => {
    cache = mkdtempSync(join(tmpdir(), 'rpg-image-sync-'));
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', { require: requireNode });
    const translationCache = new Map([
        ['images:ja-en-menu', 'Talkie'],
        ['images:ja-en-close', 'Close the menu'],
    ]);
    const runtime = {
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache,
        getSplitCacheDirectoryPath: () => cache,
        setCacheValue: (key, value) => translationCache.set(key, value),
    };
    const worker = ensureImageTranslationRuntime();
    const store = worker.store(runtime);
    const key = 'pictures/menu';
    const record = {
        inCache: true,
        boxes: [
            { id: 1, detectedText: 'menu', translation: 'Talk' },
            { id: 2, detectedText: 'close', translation: 'Close' },
        ],
    };
    const metadata = { ...record, boxes: record.boxes.map(({ translation, ...box }) => box) };
    worker.saveImageEdits(store, key, metadata);
    expect(store.entries.get(key)).toEqual(metadata);
    const withManualKey = {
        ...metadata,
        boxes: [...metadata.boxes, { id: 3, detectedText: 'dupa', origin: 'human' }],
    };
    worker.saveImageEdits(store, key, withManualKey);
    expect(translationCache.get('images:ja-en-dupa')).toBe('');
    translationCache.set('images:ja-en-foobar', 'Existing translation');
    worker.saveImageEdits(store, key, {
        ...withManualKey,
        boxes: withManualKey.boxes.map((box) =>
            box.id === 3 ? { ...box, detectedText: 'foobar' } : box
        ),
    });
    expect(translationCache.get('images:ja-en-foobar')).toBe('Existing translation');
    worker.saveImageEdits(store, key, metadata);
    expect(JSON.parse(readFileSync(join(store.recordsDir, 'pictures', 'menu.json'), 'utf8'))).toEqual(metadata);
    translationCache.set('images:ja-en-menu', 'Talkie again');
    expect(worker.resolveImageBoxes(store, metadata).map(({ translation }) => translation))
        .toEqual(['Talkie again', 'Close the menu']);

    worker.saveImageEdits(store, key, { ...record, boxes: [{ ...record.boxes[0], isLocked: true }, record.boxes[1]] }, 1);
    expect(translationCache.get('images:ja-en-menu')).toBe('Talk');
    expect(translationCache.get('images:ja-en-close')).toBe('Close the menu');

    worker.saveImageEdits(store, key, { ...record, boxes: [{ ...record.boxes[0], translation: '' }, record.boxes[1]] }, 1);
    expect(worker.resolveImageTranslation(store, record.boxes[0])).toBe('');
});

it('clears image registrations and translation buckets for all languages, preserving mods unless requested', async () => {
    cache = mkdtempSync(join(tmpdir(), 'rpg-image-reset-'));
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', { require: requireNode });
    const splitCache = join(cache, 'translate-cache');
    const files = {
        'img/en/pictures/menu.png': 'image',
        'img/pl/pictures/menu.png': 'image',
        'en/system/hud.png_': 'image',
        'image-translation/en/assets/pictures/menu.png': 'image',
        'image-translation/en/records/pictures/menu.json': '{"boxes":[],"cached":true}',
        'image-translation/pl/records/pictures/menu.json': '{"boxes":[],"cached":true}',
        '../image-translation.en.json': '{"minScore":0.65}',
        'images.ja-en.cache.json': '{"Menu":"Menu"}',
        'images.ja-pl.cache.json': '{"Menu":"Menu"}',
        'dialogue.ja-en.cache.json': '{"Hello":"Hi"}',
        'en/notes.json': '{}',
    };
    for (const [file, contents] of Object.entries(files)) {
        const path = join(splitCache, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, contents);
    }
    const { translateOnTheFlyCoreMethods } = await import('../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyCoreMethods.js');
    const runtime = {
        ...translateOnTheFlyCoreMethods,
        ...translateOnTheFlyCacheMethods,
        targetLang: 'en',
        translationCache: new Map(),
        lastSeenByCacheKey: new Map([['images:ja-en-Menu', 1]]),
        nonOtfTranslationProcess: { active: true },
        getSplitCacheDirectoryPath: () => splitCache,
    };
    runtime.loadSplitCacheFromDisk();
    const worker = ensureImageTranslationRuntime();
    const store = worker.store(runtime);
    expect(store.entries.size).toBe(2);
    try {
        await expect(worker.clearImageCache(runtime)).rejects.toThrow('Stop active translation');
        expect(existsSync(join(splitCache, 'img/en/pictures/menu.png'))).toBe(true);
        runtime.nonOtfTranslationProcess.active = false;
        await worker.clearImageCache(runtime);
        expect(worker.listCachedImages(store)).toEqual([]);
        expect(store.entries.size).toBe(0);
        expect(store.settings.minScore).toBe(0.65);
        worker.saveSettings(store, { ...store.settings, python: 'local-python.exe' });
        expect(JSON.parse(readFileSync(join(store.dir, 'settings.json'), 'utf8')))
            .toMatchObject({ python: 'local-python.exe', minScore: 0.65 });
        expect(existsSync(join(store.dir, 'settings.json'))).toBe(true);
        expect([...runtime.translationCache]).toEqual([['dialogue:ja-en-Hello', 'Hi']]);
        expect(runtime.lastSeenByCacheKey.size).toBe(0);
        expect(existsSync(join(splitCache, 'img/en/pictures/menu.png'))).toBe(true);
        expect(existsSync(join(splitCache, 'img/pl/pictures/menu.png'))).toBe(true);
        expect(worker.listCachedImages(worker.store(runtime, 'pl'))).toEqual([]);
        await worker.clearImageCache(runtime, { deleteFiles: true });
        expect(Object.keys(files).filter((file) => existsSync(join(splitCache, file)))).toEqual([
            '../image-translation.en.json',
            'dialogue.ja-en.cache.json',
            'en/notes.json',
        ]);
    } finally {
        clearTimeout(runtime.flushTimer);
    }
}, 30000);

it('checks new and existing image translations and remembers accepted warnings', async () => {
    cache = mkdtempSync(join(tmpdir(), 'rpg-image-suspicions-'));
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', { require: requireNode });
    const { translateOnTheFlyCoreMethods } = await import(
        '../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyCoreMethods.js'
    );
    const legacy = 'images:ja-en-正正';
    const fresh = 'images:ja-en-正正止';
    const runtime = {
        ...translateOnTheFlyCoreMethods,
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache: new Map([[legacy, '正正']]),
        isTranslatedCacheValue: (value) => Boolean(value),
        getSplitCacheDirectoryPath: () => cache,
        notifyCacheRuntime: vi.fn(),
    };
    const reasonIds = (key) => runtime.getTranslationSuspicions(key).map(({ id }) => id);
    const expected = ['identical-translation', 'foreign-characters'];
    expect(reasonIds(legacy)).toEqual(expect.arrayContaining(expected));
    runtime.setCacheValue(fresh, '正正止', { persist: false, notify: false });
    expect(reasonIds(fresh)).toEqual(expect.arrayContaining(expected));
    expect(runtime.getTranslationSuspicionStore().get(fresh, '正正止').map(({ id }) => id))
        .toEqual(expect.arrayContaining(expected));

    runtime.acceptTranslationSuspicions([legacy]);
    runtime.translationSuspicionStore = null;
    expect(reasonIds(legacy)).toEqual([]);
    runtime.setCacheValue(legacy, '正', { persist: false, notify: false });
    expect(reasonIds(legacy)).toContain('foreign-characters');
    expect(reasonIds(legacy)).not.toContain('identical-translation');
});

it('resumes manually drawn and pasted regions using only their individual crops', async () => {
    cache = mkdtempSync(join(tmpdir(), 'rpg-image-manual-'));
    const key = 'pictures/menu';
    const imagePath = join(cache, 'img/en', key + '.png');
    mkdirSync(dirname(imagePath), { recursive: true });
    const data = Buffer.alloc(24);
    data.writeUInt32BE(64, 16);
    data.writeUInt32BE(64, 20);
    writeFileSync(imagePath, data);
    const drawImage = vi.fn();
    const backgrounds = [];
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', {
        require: requireNode,
        document: {
            createElement: () => ({
                getContext: () => ({
                    fillRect(...bounds) { backgrounds.push([this.fillStyle, ...bounds]); },
                    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, clip() {}, drawImage,
                }),
                toDataURL() {
                    return 'data:image/png;base64,' + Buffer.from(this.width + 'x' + this.height).toString('base64');
                },
            }),
        },
        Image: class {
            set src(_value) { this.onload(); }
        },
    });
    const translationCache = new Map();
    const runtime = {
        sourceLang: 'ja',
        targetLang: 'en',
        aiSelectedModel: 'vision',
        getSplitCacheDirectoryPath: () => cache,
        getCacheKey: (value, type) => type + ':' + value,
        translationCache,
        setCacheValue: (key, value) => translationCache.set(key, value),
        hasUsableCacheValue: () => false,
        engine: {
            requestChatCompletion: vi.fn().mockResolvedValue({ text: '{"text":"LLM text"}' }),
        },
        beginNonOtfTranslationProcess: () => true,
        endNonOtfTranslationProcess() {},
        batchManager: {
            runBatchedTranslation: vi.fn(async () => ({
                successes: new Images().collectUntranslated({ runtime }),
                failures: [],
            })),
        },
    };
    const worker = ensureImageTranslationRuntime();
    const store = worker.store(runtime);
    const rectangle = (x, y, w, h) => [[x,y], [x+w,y], [x+w,y+h], [x,y+h]];
    const boxes = [
        { id: 1, polygon: rectangle(4, 5, 15, 8), origin: 'human', lock: 'geometry' },
        { id: 2, polygon: rectangle(20, 8, 24, 10), origin: 'human', lock: 'geometry', manualOcr: 'paddle' },
        { id: 3, polygon: rectangle(8, 20, 20, 10), origin: 'human', lock: 'geometry', detectedText: 'Typed key', manualOcr: 'done' },
    ];
    worker.saveImageEdits(store, key, { inCache: true, boxes });
    expect(buildImageTranslationQueue([], [key], [], store.entries)).toEqual([key]);
    const detect = vi.fn().mockResolvedValueOnce({ texts: ['First', 'Second'] }).mockResolvedValueOnce({ texts: [''] });
    worker.paddle = { detect };
    await worker.processManualRegions(store, key, 'detect', runtime.engine, new AbortController().signal);
    worker.paddle = null;
    expect(detect.mock.calls.map(([bytes]) => bytes.toString())).toEqual(['15x8', '24x10']);
    expect(drawImage.mock.calls.map((args) => args.slice(1, 5))).toEqual([[4, 5, 15, 8], [20, 8, 24, 10]]);
    expect(store.entries.get(key).boxes.map(({ manualOcr }) => manualOcr)).toEqual(['done', 'llm', 'done']);
    expect(store.entries.get(key).imageReviewStage).toBeUndefined();
    expect(runtime.engine.requestChatCompletion).not.toHaveBeenCalled();

    await worker.start(runtime, { python: '', folders: [], minScore: 0.65 });
    expect(worker.status.message).toContain('Complete');
    expect(runtime.engine.requestChatCompletion).toHaveBeenCalledOnce();
    const [request, options] = runtime.engine.requestChatCompletion.mock.calls[0];
    expect(request.messages[0].content[1].image_url.url)
        .toBe('data:image/png;base64,' + Buffer.from('24x10').toString('base64'));
    expect(backgrounds).toEqual([
        ['#ff00ff', 0, 0, 15, 8],
        ['#ff00ff', 0, 0, 24, 10],
        ['#ff00ff', 0, 0, 24, 10],
    ]);
    expect(Object.keys(options.responseSchema.properties)).toEqual(['text']);
    expect(store.entries.get(key).boxes.map(({ polygon }) => polygon)).toEqual(boxes.map(({ polygon }) => polygon));
    expect(buildImageTranslationQueue([], [key], [], store.entries)).toEqual([]);
    const result = await runtime.batchManager.runBatchedTranslation.mock.results[0].value;
    expect(result.successes.map(({ value }) => value)).toEqual(['First\nSecond', 'LLM text', 'Typed key']);
});

it('rotates manual region OCR crops using the largest overlapping Spine atlas section', async () => {
    cache = mkdtempSync(join(tmpdir(), 'rpg-image-spine-manual-'));
    const key = 'spines/menu';
    const imagePath = join(cache, 'img/en', key + '.png');
    mkdirSync(dirname(imagePath), { recursive: true });
    const data = Buffer.alloc(24);
    data.writeUInt32BE(64, 16);
    data.writeUInt32BE(64, 20);
    writeFileSync(imagePath, data);
    const setTransform = vi.fn();
    const backgrounds = [];
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', {
        require: requireNode,
        document: {
            createElement: () => ({
                getContext: () => ({
                    fillRect(...bounds) { backgrounds.push(bounds); },
                    setTransform,
                    beginPath() {}, moveTo() {}, lineTo() {}, closePath() {}, clip() {}, drawImage() {},
                }),
                toDataURL() {
                    return 'data:image/png;base64,' + Buffer.from(this.width + 'x' + this.height).toString('base64');
                },
            }),
        },
        Image: class {
            set src(_value) { this.onload(); }
        },
    });
    const translationCache = new Map();
    const runtime = {
        sourceLang: 'ja',
        targetLang: 'en',
        getSplitCacheDirectoryPath: () => cache,
        getCacheKey: (value, type) => type + ':' + value,
        translationCache,
        setCacheValue: (k, v) => translationCache.set(k, v),
        engine: {
            requestChatCompletion: vi.fn().mockResolvedValue({ text: '{"text":"アイテム"}' }),
        },
    };
    const worker = ensureImageTranslationRuntime();
    const rect = [[10, 10], [22, 10], [22, 50], [10, 50]];
    expect(await worker.recognizeRegion(runtime.engine, {}, rect, 90)).toBe('アイテム');
    expect(setTransform).toHaveBeenCalledWith(0, 1, -1, 0, 40, 0);
    expect(backgrounds[0]).toEqual([0, 0, 40, 12]);
    const [singleReq] = runtime.engine.requestChatCompletion.mock.calls[0];
    expect(singleReq.messages[0].content[1].image_url.url)
        .toBe('data:image/png;base64,' + Buffer.from('40x12').toString('base64'));

    setTransform.mockClear();
    backgrounds.length = 0;
    const store = worker.store(runtime);
    const spineSections = {
        '0,0,12,12,0': { complete: true },
        '12,12,38,14,90': { complete: true },
    };
    worker.saveImageEdits(store, key, {
        inCache: true,
        spineSections,
        boxes: [{ id: 1, polygon: rect, origin: 'human', lock: 'geometry', manualOcr: 'llm' }],
    });
    await worker.processManualRegions(store, key, 'translate', runtime.engine, new AbortController().signal);
    expect(setTransform).toHaveBeenCalledWith(0, 1, -1, 0, 40, 0);
    expect(backgrounds[0]).toEqual([0, 0, 40, 12]);
    expect(store.entries.get(key).boxes[0].detectedText).toBe('アイテム');
});


it('keeps one compatible Paddle worker warm, evicts it on changes, exit, stop and idle timeout', async () => {
    vi.useFakeTimers();
    try {
        const { PassThrough } = await import('node:stream');
        const { EventEmitter } = await import('node:events');
        const spawn = vi.fn(() => {
            const child = Object.assign(new EventEmitter(), {
                stdout: new PassThrough(), stderr: new PassThrough(), stdin: new PassThrough(),
                exitCode: null, kill: vi.fn(),
            });
            child.stdout.write(JSON.stringify({event:'ready', device:'gpu:0'})+'\n');
            return child;
        });
        vi.stubGlobal('window', {
            setTimeout, clearTimeout,
            __CheatImageExporterRuntime: {getImageRootAbsolutePath:()=>join(process.cwd(),'cheat-engine','www','img')},
            require: name=>name==='child_process'?{spawn}:requireNode(name),
        });
        const runtime=ensureImageTranslationRuntime();
        const config={python:'python',model:'medium',device:'auto',minScore:0.65};
        const start=async ()=>{
            runtime.takePaddle(config,vi.fn());
            await runtime.paddle.ready;
            return spawn.mock.results[spawn.mock.results.length-1].value;
        };
        const first=await start();
        runtime.parkPaddle();
        vi.advanceTimersByTime(299999);
        expect(await start()).toBe(first);
        vi.advanceTimersByTime(5000);
        expect(first.kill).not.toHaveBeenCalled();
        runtime.parkPaddle();
        config.minScore=0.8;
        const second=await start();
        expect(first.kill).toHaveBeenCalledOnce();
        runtime.parkPaddle();
        second.emit('close',1);
        const third=await start();
        expect(third).not.toBe(second);
        runtime.parkPaddle();
        vi.advanceTimersByTime(300000);
        expect(third.kill).toHaveBeenCalledOnce();
        const last=await start();
        runtime.parkPaddle();
        runtime.stop();
        expect(last.kill).toHaveBeenCalledOnce();
        expect(runtime.idlePaddle).toBeNull();
    } finally {
        vi.useRealTimers();
    }
});

it('persists swipe decisions separately from OCR and acceptance, and drops them on deletion', () => {
    cache = mkdtempSync(join(tmpdir(), 'rpg-image-swipes-'));
    const runtime = { targetLang: 'en', getSplitCacheDirectoryPath: () => cache };
    const key = 'pictures/example';
    const file = join(cache, 'img/en/pictures/example.png');
    mkdirSync(dirname(file), { recursive: true });
    writeFileSync(file, 'example');
    vi.stubGlobal('require', requireNode);
    const restart = () => {
        vi.stubGlobal('window', { require: requireNode });
        const worker = ensureImageTranslationRuntime();
        const store = worker.store(runtime);
        worker.listCachedImages(store);
        return { worker, store };
    };
    const first = restart();
    first.worker.swipeImage(first.store, key, 'correct');
    expect(first.store.entries.get(key).inCache).toBe(true);
    expect(restart().store.swipes.get(key)).toBe('correct');
    first.worker.swipeImage(first.store, key, 'incorrect');
    const { worker, store } = restart();
    expect(store.swipes.get(key)).toBe('incorrect');
    expect(worker.store({ ...runtime, targetLang: 'pl' }).swipes.size).toBe(0);
    expect(existsSync(file)).toBe(true);
    worker.deleteCachedImage(store, key);
    expect(restart().store.swipes.size).toBe(0);
});

it('counts pending files once per folder including multi-region atlases and cached reviews', async () => {
    cache = mkdtempSync(join(tmpdir(), 'pending-image-counts-'));
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', { require: requireNode });
    const { ensureImageExporterRuntime } = await import('../../../../../cheat-engine/www/cheat/js/ImageExporterRuntime.js');
    const exporter = ensureImageExporterRuntime();
    exporter.getImageRootAbsolutePath = () => join(cache, 'img');
    const worker = ensureImageTranslationRuntime();
    const store = worker.store({ targetLang: 'en', getSplitCacheDirectoryPath: () => join(cache, 'cache') });
    const add = (file, content = '') => {
        const path = join(cache, file);
        mkdirSync(dirname(path), { recursive: true });
        writeFileSync(path, content);
    };
    add('img/menu.webp');
    add('img/pictures/nested/new.png_');
    add('img/pictures/done.png');
    add('img/pictures/sheet.webp');
    add('img/pictures/sheet.atlas', 'sheet.webp\nfirst\nbounds: 0,0,10,10\nsecond\nbounds: 10,0,10,10');
    add('img/system/review.png');
    add('cache/img/en/system/review.png');
    add('cache/img/en/system/accepted.png');
    store.entries.set('pictures/done', { inCache: false, boxes: [] });
    store.entries.set('system/accepted', { inCache: true, accepted: true, boxes: [] });
    store.entries.set('system/review', { inCache: true, forceImageReview: true, boxes: [{ review: true }] });
    const folders = ['', 'pictures', 'system'];
    const counts = worker.pendingImageCounts(store, folders);
    expect(Object.fromEntries(counts.byFolder)).toEqual({ '': 1, pictures: 2, system: 1 });
    expect(counts.alwaysIncluded).toBe(1);
    expect(Object.fromEntries(counts.selectable)).toEqual({ '': 1, pictures: 2 });
    expect(worker.imagePlan(store, []).queue).toEqual(['system/review']);
    store.entries.set('pictures/sheet', { accepted: true, inCache: true, boxes: [] });
    expect(worker.pendingImageCounts(store, folders).byFolder.get('pictures')).toBe(1);
});


it('keeps legacy metadata and translations when redundant copies are removed and never registers newly exported files', async () => {
    cache = mkdtempSync(join(tmpdir(), 'image-registry-migration-'));
    const base = join(cache, 'translate-cache');
    const key = 'pictures/menu';
    const put = (file, value) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, value); };
    const original = Buffer.from('original');
    put(join(base, 'image-translation/en/records', key + '.json'), JSON.stringify({ cached: true, baseFromCache: false, accepted: true, boxes: [{ detectedText: 'Menu' }] }));
    put(join(base, 'img/en', key + '.png'), original);
    put(join(base, 'img/en/pictures/mod.png'), 'modified');
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', { require: requireNode });
    const runtime = { targetLang: 'en', getSplitCacheDirectoryPath: () => base, translationCache: new Map([['images:Menu', 'Options']]), getCacheKey: (value, type) => type + ':' + value };
    const worker = ensureImageTranslationRuntime();
    const store = worker.store(runtime);
    expect(store.entries.get(key)).toMatchObject({ inCache: true, accepted: true, boxes: [{ detectedText: 'Menu' }] });
    expect(worker.findReplacement(runtime, 'img/pictures/', 'menu')).toBeNull();
    worker.saveSettings(store, { ...store.settings, overlayModifiedImages: true });
    expect(worker.findReplacement(runtime, 'img/pictures/', 'menu')?.key).toBe(key);
    worker.saveSettings(store, { ...store.settings, overlayModifiedImages: false });
    vi.spyOn(worker, 'readOriginalImage').mockReturnValue(original);
    vi.spyOn(worker, 'sameImagePixels').mockResolvedValue(false);
    expect(await worker.removeRedundantImages(store)).toEqual({ removed: 1, skipped: 0 });
    expect(worker.listCachedImages(store)).toEqual([key, 'pictures/mod']);
    expect(worker.findReplacement(runtime, 'img/pictures/', 'menu')?.key).toBe(key);
    expect(worker.preview(store, key)).toBe('data:image/png;base64,' + original.toString('base64'));
    expect(runtime.translationCache.get('images:Menu')).toBe('Options');
    expect(existsSync(join(base, 'img/en/pictures/mod.png'))).toBe(true);
    expect(existsSync(join(base, 'img/en', key + '.png'))).toBe(false);
});

it('skips modified images even when registered, except for explicit review or manual regions', () => {
    const entries = new Map([
        ['pictures/mod', { inCache: true, provisional: true, boxes: [] }],
        ['pictures/review', { inCache: true, forceImageReview: true, imageReviewStage: 'detect', boxes: [] }],
        ['pictures/manual', { inCache: true, boxes: [{ origin: 'human', manualOcr: 'paddle' }] }],
    ]);
    expect(buildImageTranslationQueue(['pictures/unregistered', ...entries.keys()], [...entries.keys()], ['pictures'], entries, () => true)).toEqual(['pictures/review', 'pictures/manual']);
});
