import { translateOnTheFlyCacheMethods } from '../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyCacheMethods.js';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { mkdirSync, mkdtempSync, rmSync, unlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import {
    ensureImageTranslationRuntime,
    buildImageTranslationQueue,
    runImageTranslationPasses,
} from '../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js';

const requireNode = createRequire(import.meta.url);
let cache;
afterEach(() => {
    vi.unstubAllGlobals();
    if (cache) rmSync(cache, { force: true, recursive: true });
});

describe('image cache tree', () => {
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
        await worker.cacheImage(store, 'pictures/new', png);
        expect(worker.pngPath(store, 'pictures/new')).toBe(join(cache, 'img/en/pictures/new.png'));
        await worker.cacheImage(store, 'pictures/new', Buffer.from('do not overwrite'));
        expect(worker.preview(store, 'pictures/new')).toBe(
            'data:image/png;base64,' + png.toString('base64')
        );
        unlinkSync(join(cache, 'img/en/pictures/new.png'));
        unlinkSync(join(cache, 'en/pictures/new.png'));
        expect(() => worker.preview(store, 'pictures/new')).toThrow(
            'Cached image is missing: pictures/new'
        );
    });
});

describe('image translation queue', () => {
    it('includes exported cache images outside selected folders and retries marked images', () => {
        const entries = new Map([
            ['special/done', { cached: true, boxes: [] }],
            ['special/review', { cached: true, boxes: [{ review: true }] }],
            ['special/exported-later', { cached: false, boxes: [] }],
            ['pictures/no-text', { cached: false, boxes: [] }],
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
    it('deletes cached copies and regions while keeping the source image marked complete', () => {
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
        worker.queueImageReview(store, 'pictures/menu', { cached: true, boxes: [box] });
        expect(store.entries.get('pictures/menu')).toMatchObject({
            imageReviewStage: 'detect',
            boxes: [box],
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
            cached: false, boxes: [], confidenceStats: { removedByOrigin: { unknown: 1 } },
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

        const edit = { cached: true, boxes: [{ id: 1, translation: 'Edited' }] };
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

it('indexes existing image translations without overwriting migrated cache values', () => {
    cache = mkdtempSync(join(tmpdir(), 'rpg-image-index-'));
    vi.stubGlobal('require', requireNode);
    vi.stubGlobal('window', { require: requireNode });
    const translationCache = new Map([['images:ja-en-existing', 'Migrated']]);
    const runtime = {
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache,
        getSplitCacheDirectoryPath: () => cache,
        setCacheValue: (key, value) => translationCache.set(key, value),
        persistCache: vi.fn(),
        notifyCacheRuntime: vi.fn(),
    };
    const worker = ensureImageTranslationRuntime();
    const store = worker.store(runtime);
    store.entries.set('pictures/menu', {
        boxes: [
            { detectedText: 'existing', translation: 'Old' },
            { detectedText: 'new', translation: 'New' },
        ],
    });
    worker.indexCache(runtime);
    expect(translationCache.get('images:ja-en-existing')).toBe('Migrated');
    expect(translationCache.get('images:ja-en-new')).toBe('New');
    expect(runtime.persistCache).toHaveBeenCalledWith(['images:ja-en-new']);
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

it('runs image translation as one progress phase and releases the shared job on completion', async () => {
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
                getContext: () => ({ fillRect() {}, drawImage() {} }),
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
        engine: { requestChatCompletion: vi.fn().mockResolvedValue({ text: '{"regions":[]}' }) },
        showTranslationTaskbarProgress: true,
        flashTaskbarOnTranslationComplete: true,
        beginNonOtfTranslationProcess: vi.fn().mockReturnValue(true),
        endNonOtfTranslationProcess: vi.fn(),
        getProgressUiAdapter: () => progress,
    };
    const worker = ensureImageTranslationRuntime();
    worker
        .store(runtime)
        .entries.set('pictures/menu', { cached: true, imageReviewStage: 'llm', boxes: [] });

    try {
        await worker.start(runtime, { python: process.execPath, folders: [], minScore: 0.65 });
        expect(worker.status.message).toContain('1 images processed');
        expect(runtime.beginNonOtfTranslationProcess).toHaveBeenCalledWith(
            'image translation',
            expect.objectContaining({ exclusive: true })
        );
        expect(runtime.endNonOtfTranslationProcess).toHaveBeenCalledOnce();
        expect(progress.showSpinner).toHaveBeenCalledOnce();
        expect(progress.hideProgressBox).toHaveBeenCalledOnce();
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
