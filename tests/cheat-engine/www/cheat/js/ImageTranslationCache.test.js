import { ImageDecodeError } from '../../../../../cheat-engine/www/cheat/js/ImageExporterRuntime.js';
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
} from '../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js';

const requireNode = createRequire(import.meta.url);
let cache;
afterEach(() => {
    vi.unstubAllGlobals();
    if (cache) rmSync(cache, { force: true, recursive: true });
});

describe('image cache tree', () => {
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
            await worker.cacheImage(store, key, Buffer.from('cached fixture'));
            worker.saveRecord(store, key, {
                cached: true,
                boxes: [{ detectedText: index === 1 ? 'unused' : 'shared' }],
            });
        }
        worker.deleteCachedImages(store, keys.slice(0, 2));
        expect(worker.listCachedImages(store)).toEqual([keys[2]]);
        expect(store.entries.get(keys[0])).toMatchObject({ cached: false, boxes: [] });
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
        worker.saveRecord(store, previouslyScanned, { cached: false, boxes: [] });
        const exportImage = vi.spyOn(worker, 'cacheImage').mockResolvedValue();
        await worker.sendDumpImageToCache(runtime, previouslyScanned);
        await worker.sendDumpImageToCache(runtime, fresh);
        expect(exportImage).toHaveBeenCalledTimes(2);
        expect(store.entries.get(previouslyScanned)).toMatchObject({ imageReviewStage: 'detect' });
        expect(store.entries.has(fresh)).toBe(false);
    });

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
        worker.setImageAccepted(store, 'pictures/menu', { cached: true, boxes: [box] }, true);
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

        const edit = { cached: true, boxes: [{ id: 1, lock: 'geometry' }] };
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
        engine: {
            requestChatCompletion: vi.fn()
                .mockResolvedValueOnce({ text: '{"kbase":[{"key":"1","translation":"Menu"}]}' })
                .mockResolvedValueOnce({ text: '{"r1":{"action":"correct","text":"Menu"}}' })
                .mockResolvedValueOnce({ text: '{"r2":{"action":"keep","text":""}}' }),
            translateImageRegions: vi.fn(async (regions) =>
                regions.map((region) => ({ ...region, translation: 'Menu' }))
            ),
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
        cached: true, imageReviewStage: 'llm',
        boxes: [
            { id: 1, polygon, detectedText: 'Manu', isUnreadable: true },
            { id: 2, polygon, detectedText: '123', confidence: 0.95 },
        ],
    });

    try {
        await worker.start(runtime, { python: process.execPath, folders: [], minScore: 0.65 });
        expect(worker.status.message).toContain('1 images processed');
        expect(runtime.engine.requestChatCompletion).toHaveBeenCalledTimes(3);
        expect(runtime.engine.requestChatCompletion.mock.calls[0][1].responseSchema).toMatchObject({
            required: ['r1'], additionalProperties: false,
        });
        const [lastRequest, lastOptions] = runtime.engine.requestChatCompletion.mock.calls[2];
        expect(lastOptions.responseSchema.required).toEqual(['r2']);
        expect(lastRequest.messages[1].content[0].text).not.toMatch(/\badd\b|missing words|xMin/);
        expect(runtime.engine.translateImageRegions.mock.calls[0][1].every(({ content }) => typeof content === 'string')).toBe(true);
        expect(runtime.engine.translateImageRegions.mock.calls[0][3]).toBe('data:image/png;base64,fixture');

        expect(runtime.engine.translateImageRegions.mock.calls[0][0]).toMatchObject([
            { id: 1, detectedText: 'Menu', isUnreadable: false },
        ]);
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
        cached: true,
        boxes: [
            { id: 1, detectedText: 'menu', translation: 'Talk' },
            { id: 2, detectedText: 'close', translation: 'Close' },
        ],
    };
    const metadata = { ...record, boxes: record.boxes.map(({ translation, ...box }) => box) };
    worker.saveImageEdits(store, key, metadata);
    expect(store.entries.get(key)).toEqual(metadata);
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

it('clears image files, processing records and translation buckets for all languages', async () => {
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
    expect(store.entries.size).toBe(1);
    try {
        await expect(worker.clearImageCache(runtime)).rejects.toThrow('Stop active translation');
        expect(existsSync(join(splitCache, 'img/en/pictures/menu.png'))).toBe(true);
        runtime.nonOtfTranslationProcess.active = false;
        await worker.clearImageCache(runtime);
        expect(worker.listCachedImages(store)).toEqual([]);
        expect(store.entries.size).toBe(0);
        expect(store.settings.minScore).toBe(0.65);
        worker.saveSettings(store, { ...store.settings, python: 'local-python.exe' });
        expect(JSON.parse(readFileSync(join(cache, 'image-translation.en.json'), 'utf8')))
            .toMatchObject({ python: 'local-python.exe', minScore: 0.65 });
        expect(existsSync(join(store.dir, 'settings.json'))).toBe(false);
        expect([...runtime.translationCache]).toEqual([['dialogue:ja-en-Hello', 'Hi']]);
        expect(runtime.lastSeenByCacheKey.size).toBe(0);
        expect(Object.keys(files).filter((file) => existsSync(join(splitCache, file)))).toEqual([
            '../image-translation.en.json',
            'dialogue.ja-en.cache.json',
            'en/notes.json',
        ]);
    } finally {
        clearTimeout(runtime.flushTimer);
    }
});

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
