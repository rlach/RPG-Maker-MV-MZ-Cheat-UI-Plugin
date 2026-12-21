import { it, expect, vi, afterEach } from 'vitest';
import path from 'node:path';
import { NoreSpriteSheetTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/NoreSpriteSheetTranslator.js';
import {
    discoverSpineAtlases,
    buildSpineSectionTasks,
} from '../cheat-engine/www/cheat/js/SpineSectionReview.js';
import { normalizeImageResourceUrl } from '../cheat-engine/www/cheat/js/ScreenDumpCollector.js';
import {
    ensureImageExporterRuntime,
    toLogicalRelativePath,
} from '../cheat-engine/www/cheat/js/ImageExporterRuntime.js';
import { imageDimensions } from '../cheat-engine/www/cheat/js/ImageTranslationRuntime.js';

afterEach(() => vi.unstubAllGlobals());

it('recognizes JSON frames only with an enabled Nore loader and discovers Spine WebP pages outside spines', () => {
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('__CHEAT_ATLAS_READERS__', undefined);
    vi.stubGlobal('$plugins', [{ name: 'Nore_EroImg', status: false }]);
    const translator = new NoreSpriteSheetTranslator();
    expect(translator.detectPlugin()).toBe(false);
    const frame = { frame: { x: 1, y: 2, w: 30, h: 20 }, rotated: true };
    const files = {
        'a.json': JSON.stringify({
            frames: { label: frame, alias: frame },
            meta: { image: 'a.webp' },
        }),
        'extra.json': '{}',
        'b.atlas': 'b.webp\nitem\nbounds: 1,2,3,4',
    };
    const fs = {
        existsSync: () => true,
        readdirSync: () => Object.keys(files),
        readFileSync: (file) => files[path.basename(file)],
    };
    const scan = () => discoverSpineAtlases(fs, path, 'img', new Set(['ero/a', 'ero/b']));
    expect(scan().map((a) => a.name)).toEqual(['b']);
    $plugins[0].status = true;
    expect(translator.detectPlugin()).toBe(true);
    expect(translator.enablePluginTranslation()).toBe(true);
    const tasks = [...buildSpineSectionTasks(scan(), new Map()).values()];
    expect(tasks).toHaveLength(2);
    expect(tasks[0]).toMatchObject({
        key: 'ero/a',
        section: { width: 30, height: 20, rotation: 270 },
    });
    expect(tasks[1].key).toBe('ero/b');
});

it('keeps WebP dump exports and sends decoded PNG to the same extensionless cache key', async () => {
    vi.stubGlobal('window', {});
    const files = new Map([['/game/img/ero/test.webp', 'source']]);
    const fs = {
        existsSync: (f) => files.has(f),
        mkdirSync: vi.fn(),
        writeFileSync: (f, b) => files.set(f, b),
    };
    const worker = ensureImageExporterRuntime();
    worker.getNodeRequire = () => (name) => (name === 'fs' ? fs : path.posix);
    worker.getImageRootAbsolutePath = () => '/game/img';
    const entry = normalizeImageResourceUrl('img/ero/test.webp');
    expect(entry.exportRelativePath).toBe('ero/test.webp');
    expect(toLogicalRelativePath('ero/test.WEBP')).toBe('ero/test');
    worker.loadBitmapByUrl = vi.fn(async () => ({}));
    worker.bitmapToPngBuffer = () => Buffer.from('png');
    await worker.sendImageToCache('/cache', entry.logicalRelativePath);
    expect(worker.loadBitmapByUrl).toHaveBeenCalledWith('img/ero/test.webp');
    expect(files.get('/cache/ero/test.png').toString()).toBe('png');
    const bytes = Buffer.alloc(30);
    bytes.write('RIFF');
    bytes.write('WEBPVP8X', 8);
    bytes.writeUIntLE(4095, 24, 3);
    bytes.writeUIntLE(511, 27, 3);
    expect(imageDimensions(bytes)).toEqual({ width: 4096, height: 512 });
});
