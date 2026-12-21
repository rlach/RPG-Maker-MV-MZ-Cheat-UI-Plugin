import { afterEach, describe, expect, it, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';
import { pathToFileURL } from 'url';
import {
    coalesceDrawnTextEntries,
    collectCurrentScreenSnapshot,
    formatDumpTimestamp,
    normalizeImageResourceUrl,
    pruneClearedTextEntries,
    rememberOriginalBitmapImageUrl,
} from '../cheat-engine/www/cheat/js/ScreenDumpCollector.js';
import {
    ensureScreenDumpRuntime,
    installScreenDumpTracking,
} from '../cheat-engine/www/cheat/js/ScreenDumpRuntime.js';
import { ensureImageExporterRuntime } from '../cheat-engine/www/cheat/js/ImageExporterRuntime.js';
import { Key } from '../cheat-engine/www/cheat/js/KeyCodes.js';

afterEach(() => {
    vi.unstubAllGlobals();
});

describe('ScreenDumpCollector', () => {
    it('formats dump timestamps as sortable filesystem-safe strings', () => {
        const ts = formatDumpTimestamp(new Date(2026, 11, 3, 9, 5, 7, 42));
        expect(ts).toBe('2026-12-03_09-05-07-042');
    });

    it('normalizes MV, MZ, encrypted, percent-encoded, and external image URLs', () => {
        expect(normalizeImageResourceUrl('D:\\Games\\#1\\cheat-settings\\translate-cache\\img\\en\\pictures\\Hero.png')).toMatchObject({
            logicalRelativePath: 'pictures/Hero',
        });
        expect(normalizeImageResourceUrl('img/pictures/CG_01.rpgmvp')).toMatchObject({
            key: 'img/pictures/CG_01',
            displayPath: 'img/pictures/CG_01.rpgmvp',
            logicalRelativePath: 'pictures/CG_01',
            exportRelativePath: 'pictures/CG_01.png',
        });

        expect(normalizeImageResourceUrl('./img/pictures/sub/CG_02.png_')).toMatchObject({
            key: 'img/pictures/sub/CG_02',
            logicalRelativePath: 'pictures/sub/CG_02',
            exportRelativePath: 'pictures/sub/CG_02.png',
        });

        expect(
            normalizeImageResourceUrl('file:///D:/Games/Test/www/img/faces/Hero%201.png?v=3')
        ).toMatchObject({
            key: 'img/faces/Hero 1',
            displayPath: 'img/faces/Hero 1.png',
            logicalRelativePath: 'faces/Hero 1',
            exportRelativePath: 'faces/Hero 1.png',
        });

        expect(normalizeImageResourceUrl('custom/overlay.png')).toMatchObject({
            key: 'custom/overlay.png',
            displayPath: 'custom/overlay.png',
            logicalRelativePath: null,
            exportRelativePath: '_external/custom/overlay.png',
        });

        expect(normalizeImageResourceUrl('blob:chrome-extension://abc/123')).toBeNull();
        expect(normalizeImageResourceUrl('data:image/png;base64,AAA')).toBeNull();
    });

    it('coalesces character-by-character drawTextEx calls while keeping columns separate', () => {
        const entries = [
            { text: 'こ', x: 0, y: 0, width: 28, fontSize: 28, order: 1 },
            { text: 'ん', x: 28, y: 0, width: 28, fontSize: 28, order: 2 },
            { text: 'に', x: 56, y: 0, width: 28, fontSize: 28, order: 3 },
            { text: 'ち', x: 84, y: 0, width: 28, fontSize: 28, order: 4 },
            { text: 'は', x: 112, y: 0, width: 28, fontSize: 28, order: 5 },
            {
                text: 'HP',
                x: 0,
                y: 40,
                width: 32,
                maxWidth: 100,
                align: 'left',
                fontSize: 24,
                order: 6,
            },
            {
                text: '120/120',
                x: 120,
                y: 40,
                width: 80,
                maxWidth: 120,
                align: 'right',
                fontSize: 24,
                order: 7,
            },
        ];

        expect(coalesceDrawnTextEntries(entries)).toEqual(['こんにちは', 'HP', '120/120']);
    });

    it('prunes text entries overlapping a cleared rectangle', () => {
        const entries = [
            { text: 'Item 1', x: 10, y: 10, width: 80, lineHeight: 32 },
            { text: 'Item 2', x: 10, y: 50, width: 80, lineHeight: 32 },
        ];

        const remaining = pruneClearedTextEntries(entries, 0, 0, 200, 44);
        expect(remaining.map((e) => e.text)).toEqual(['Item 2']);
    });

    it('collects rendered images and texts across MV/MZ containers and skips hidden nodes', () => {
        const bitmapMetaMap = new WeakMap();
        const canvasMetaMap = new WeakMap();

        class Scene_Map {}
        class Sprite_Picture {}
        class Window_Message {}
        class Tilemap {}
        class Text {}

        const picBitmap = { _url: 'img/pictures/Heroine.png', width: 400, height: 600 };
        const pictureSprite = Object.assign(new Sprite_Picture(), {
            _pictureId: 3,
            visible: true,
            alpha: 1,
            width: 400,
            height: 600,
            bitmap: picBitmap,
            children: [],
        });

        const hiddenSprite = Object.assign(new Sprite_Picture(), {
            _pictureId: 4,
            visible: false,
            alpha: 1,
            bitmap: { _url: 'img/pictures/Hidden.png' },
            children: [],
        });

        const windowskin = { _url: 'img/system/Window.png' };
        const msgContents = { _url: '', width: 800, height: 200 };
        bitmapMetaMap.set(msgContents, {
            texts: [
                { text: 'Hello', x: 0, y: 0, width: 60, fontSize: 28, order: 1 },
                { text: 'world!', x: 68, y: 0, width: 70, fontSize: 28, order: 2 },
            ],
            blittedImages: new Set(['img/faces/Actor1.png']),
        });
        const contentsChildSprite = {
            visible: true,
            alpha: 1,
            bitmap: msgContents,
            children: [],
        };
        const msgWindow = Object.assign(new Window_Message(), {
            _isWindow: true,
            visible: true,
            alpha: 1,
            openness: 255,
            opacity: 255,
            contentsOpacity: 255,
            windowskin,
            contents: msgContents,
            children: [contentsChildSprite],
        });

        const closedWindow = Object.assign(new Window_Message(), {
            _isWindow: true,
            visible: true,
            alpha: 1,
            openness: 0,
            windowskin: { _url: 'img/system/ClosedSkin.png' },
            children: [],
        });

        const tilemap = Object.assign(new Tilemap(), {
            visible: true,
            alpha: 1,
            _bitmaps: [{ _url: 'img/tilesets/Inside_A1.png_' }],
            children: [],
        });

        const pixiPluginSprite = {
            visible: true,
            alpha: 1,
            width: 128,
            height: 128,
            texture: {
                frame: { width: 128, height: 128 },
                baseTexture: {
                    resource: { url: 'img/pictures/PluginBadge.png' },
                },
            },
            children: [],
        };

        const pixiText = Object.assign(new Text(), {
            visible: true,
            alpha: 1,
            text: 'Score: 999',
            children: [],
        });

        const stage = Object.assign(new Scene_Map(), {
            visible: true,
            alpha: 1,
            children: [
                tilemap,
                pictureSprite,
                hiddenSprite,
                msgWindow,
                closedWindow,
                pixiPluginSprite,
                pixiText,
            ],
        });

        const snapshot = collectCurrentScreenSnapshot({
            stage,
            bitmapMetaMap,
            canvasMetaMap,
            makerName: 'MZ',
            mapId: 5,
            mapName: 'Town',
            timestamp: '2026-12-03_18-00-00-000',
        });

        expect(snapshot.images.map((img) => img.key)).toEqual([
            'img/tilesets/Inside_A1',
            'img/pictures/Heroine',
            'img/system/Window',
            'img/faces/Actor1',
            'img/pictures/PluginBadge',
        ]);

        // Contents text should appear once (not duplicated via child sprite)
        expect(snapshot.textSections).toEqual([
            { container: 'Window_Message', lines: ['Hello world!'] },
            { container: 'Text', lines: ['Score: 999'] },
        ]);
    });

    it('does not invoke throwing PIXI.Container width/height getters during traversal', () => {
        class BrokenContainer {
            constructor(children) {
                this.visible = true;
                this.alpha = 1;
                this.children = children;
            }
            get width() {
                throw new TypeError("Cannot read property 'x' of undefined");
            }
            get height() {
                throw new TypeError("Cannot read property 'y' of undefined");
            }
        }

        const childSprite = {
            visible: true,
            alpha: 1,
            _frame: { width: 320, height: 240 },
            bitmap: { _url: 'img/pictures/FloatingChoice.png', width: 320, height: 240 },
            children: [],
        };

        const stage = new BrokenContainer([new BrokenContainer([childSprite])]);
        const snapshot = collectCurrentScreenSnapshot({ stage });

        expect(snapshot.images.map((img) => img.key)).toEqual(['img/pictures/FloatingChoice']);
    });

    it('does not throw on PIXI v5 BaseTexture with resource=null and throwing source getter', () => {
        class PixiV5EmptyBaseTexture {
            constructor() {
                this.resource = null;
            }
            get source() {
                return this.resource.source;
            }
        }

        const emptySprite = {
            visible: true,
            renderable: true,
            alpha: 1,
            texture: {
                frame: { width: 1, height: 1 },
                baseTexture: new PixiV5EmptyBaseTexture(),
            },
            children: [],
        };

        const validSprite = {
            visible: true,
            renderable: true,
            alpha: 1,
            bitmap: { _url: 'img/titles1/Castle.png', width: 816, height: 624 },
            children: [],
        };

        const stage = { visible: true, alpha: 1, children: [emptySprite, validSprite] };
        const snapshot = collectCurrentScreenSnapshot({ stage });

        expect(snapshot.images.map((img) => img.key)).toEqual(['img/titles1/Castle']);
    });

    it('traverses PIXI v2 containers with renderable=false and normalizes chrome-extension URLs', () => {
        const bitmapMetaMap = new WeakMap();
        class Scene_Status {}
        class WindowLayer {}
        class Window_Status {}

        const statusContents = { _url: '', width: 600, height: 400 };
        bitmapMetaMap.set(statusContents, {
            texts: [
                { text: 'Iris', x: 10, y: 10, width: 60, fontSize: 28, order: 1 },
                { text: 'Lv15', x: 10, y: 46, width: 60, fontSize: 28, order: 2 },
            ],
            blittedImages: new Set(['img/faces/Iris.png']),
        });

        const statusWindow = Object.assign(new Window_Status(), {
            _isWindow: true,
            visible: true,
            renderable: false, // PIXI v2 default on DisplayObjectContainer
            alpha: 1,
            openness: 255,
            opacity: 255,
            contentsOpacity: 255,
            windowskin: { _url: 'img/system/Window.png' },
            contents: statusContents,
            children: [],
        });

        const spineSprite = {
            visible: true,
            renderable: true,
            alpha: 1,
            texture: {
                frame: { width: 256, height: 256 },
                baseTexture: {
                    imageUrl: 'img/spines/calltv/calltv.png',
                    source: {
                        src: 'chrome-extension://odlameecjipmbmbejkplpemijjgpljce/www/img/spines/calltv/calltv.png',
                    },
                    textureCacheIds: ['calltv_atlas_page_calltv.png'],
                },
            },
            children: [],
        };

        const stage = Object.assign(new Scene_Status(), {
            visible: true,
            renderable: false, // PIXI v2 default on PIXI.Stage
            alpha: 1,
            children: [
                Object.assign(new WindowLayer(), {
                    visible: true,
                    renderable: false,
                    alpha: 1,
                    children: [statusWindow],
                }),
                spineSprite,
            ],
        });

        const snapshot = collectCurrentScreenSnapshot({ stage, bitmapMetaMap });

        expect(snapshot.images.map((img) => img.key)).toEqual([
            'img/system/Window',
            'img/faces/Iris',
            'img/spines/calltv/calltv',
        ]);
        expect(snapshot.textSections).toEqual([
            { container: 'Window_Status', lines: ['Iris', 'Lv15'] },
        ]);
    });
});

describe('ScreenDumpRuntime tracking hooks', () => {
    it('tracks Bitmap drawText, clearRect, blt, and direct canvas fillText without duplicates', () => {
        class FakeCtx2D {
            constructor(canvas) {
                this.canvas = canvas;
                this.font = '24px sans-serif';
                this.textAlign = 'left';
            }
            fillText() {}
            clearRect() {}
            drawImage() {}
            measureText(str) {
                return { width: String(str).length * 10 };
            }
        }

        class FakeBitmap {
            constructor(url = '') {
                this._url = url;
                this.width = 400;
                this.height = 200;
                this.fontSize = 24;
                this._canvas = { id: '', width: 400, height: 200, getContext: () => this._context };
                this._context = new FakeCtx2D(this._canvas);
            }
            measureTextWidth(str) {
                return String(str).length * 12;
            }
            drawText(text, x, y) {
                // Simulate Bitmap.drawText internally calling context.fillText
                this._context.fillText(text, x, y);
            }
            clear() {
                this._context.clearRect(0, 0, this.width, this.height);
            }
            clearRect(x, y, w, h) {
                this._context.clearRect(x, y, w, h);
            }
            resize(w, h) {
                this.width = w;
                this.height = h;
            }
            blt() {}
            _createBaseTexture(source) {
                this._baseTexture = { resource: { source } };
            }
        }

        const rootWin = {
            Bitmap: FakeBitmap,
            CanvasRenderingContext2D: FakeCtx2D,
            Utils: { RPGMAKER_NAME: 'MV' },
        };
        vi.stubGlobal('window', rootWin);

        expect(installScreenDumpTracking()).toBe(true);
        // Second call is a no-op thanks to hook guard
        const patchedDrawText = FakeBitmap.prototype.drawText;
        expect(installScreenDumpTracking()).toBe(true);
        expect(FakeBitmap.prototype.drawText).toBe(patchedDrawText);

        const heading = new FakeBitmap('img/menus/6bujizhan/text.png');
        heading._createBaseTexture({ src: 'blob:encrypted-bitmap' });
        const rawSprite = {
            visible: true,
            texture: { baseTexture: heading._baseTexture, orig: { width: 1920, height: 1330 } },
        };
        expect(collectCurrentScreenSnapshot({ stage: rawSprite }).images)
            .toMatchObject([{ logicalRelativePath: 'menus/6bujizhan/text' }]);

        const bmp = new FakeBitmap();
        bmp.drawText('Old', 0, 0, 100, 32, 'left');
        bmp.clearRect(0, 0, 100, 32);
        bmp.drawText('A', 0, 0, 100, 32, 'left');
        bmp.drawText('B', 12, 0, 100, 32, 'left');

        const faceBmp = new FakeBitmap('img/faces/Hero.png');
        bmp.blt(faceBmp, 0, 0, 144, 144, 0, 0);

        const rawCanvas = { id: '', width: 200, height: 60, getContext: () => rawCtx };
        const rawCtx = new FakeCtx2D(rawCanvas);
        rawCtx.fillText('Raw Canvas Label', 10, 20);

        rootWin.SceneManager = {
            _scene: {
                visible: true,
                alpha: 1,
                children: [
                    { visible: true, alpha: 1, width: 400, height: 200, bitmap: bmp, children: [] },
                    {
                        visible: true,
                        alpha: 1,
                        width: 200,
                        height: 60,
                        texture: {
                            frame: { width: 200, height: 60 },
                            baseTexture: { source: rawCanvas },
                        },
                        children: [],
                    },
                ],
            },
        };

        const runtime = ensureScreenDumpRuntime();
        const snapshot = runtime.captureSnapshot('2026-12-03_18-10-00-000');

        expect(snapshot.images.map((img) => img.key)).toEqual(['img/faces/Hero']);
        expect(snapshot.textSections.flatMap((s) => s.lines)).toEqual(['AB', 'Raw Canvas Label']);
    });

    it('parses ctrl \\ and ctrl alt \\ shortcuts distinctly', () => {
        const dumpKey = Key.fromString('ctrl \\');
        const dumpWithImagesKey = Key.fromString('ctrl alt \\');

        expect(dumpKey.code).toBe(220);
        expect(dumpKey.ctrl).toBe(true);
        expect(dumpKey.alt).toBe(false);

        expect(dumpWithImagesKey.code).toBe(220);
        expect(dumpWithImagesKey.ctrl).toBe(true);
        expect(dumpWithImagesKey.alt).toBe(true);
        expect(dumpKey.equals(dumpWithImagesKey)).toBe(false);
    });

    it('exports unencrypted img/ PNGs directly without Bitmap.load, decodes encrypted files, and skips _external entries', async () => {
        const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'screen-dump-export-'));
        const imgRoot = path.join(tmpRoot, 'img');
        const dumpOut = path.join(tmpRoot, 'dump');

        try {
            fs.mkdirSync(path.join(imgRoot, 'spines', 'callcom'), { recursive: true });
            fs.mkdirSync(path.join(imgRoot, 'pictures'), { recursive: true });
            fs.writeFileSync(
                path.join(imgRoot, 'spines', 'callcom', 'callcom.png'),
                Buffer.from('RAW_PNG')
            );
            fs.writeFileSync(
                path.join(imgRoot, 'pictures', 'heya02.rpgmvp'),
                Buffer.from('ENC_BYTES')
            );

            vi.stubGlobal('window', {});
            vi.stubGlobal('require', (mod) => (mod === 'fs' ? fs : mod === 'path' ? path : null));

            const exporter = ensureImageExporterRuntime();
            const loadSpy = vi.spyOn(exporter, 'loadBitmapByUrl').mockResolvedValue({
                destroy: vi.fn(),
            });
            const bufferSpy = vi
                .spyOn(exporter, 'bitmapToPngBuffer')
                .mockReturnValue(Buffer.from('DECODED_PNG'));

            const result = await exporter.exportImageEntries(
                [
                    {
                        displayPath: 'img/spines/callcom/callcom.png',
                        logicalRelativePath: 'spines/callcom/callcom',
                        exportRelativePath: 'spines/callcom/callcom.png',
                    },
                    {
                        displayPath: 'img/pictures/heya02.png',
                        logicalRelativePath: 'pictures/heya02',
                        exportRelativePath: 'pictures/heya02.png',
                    },
                    {
                        displayPath: 'callcom_atlas_page_callcom.png',
                        logicalRelativePath: null,
                        exportRelativePath: '_external/callcom_atlas_page_callcom.png',
                    },
                    {
                        displayPath: 'img/pictures/missing.png',
                        logicalRelativePath: 'pictures/missing',
                        exportRelativePath: 'pictures/missing.png',
                    },
                ],
                dumpOut,
                { sourceRoot: imgRoot }
            );

            expect(result).toEqual({
                exportedCount: 2,
                failedCount: 0,
                skippedCount: 2,
                totalCount: 2,
            });
            // Unencrypted spine PNG must NOT trigger Bitmap.load (which would request .rpgmvp)
            expect(loadSpy).toHaveBeenCalledTimes(1);
            expect(loadSpy).toHaveBeenCalledWith('img/pictures/heya02.png');
            expect(bufferSpy).toHaveBeenCalledTimes(1);

            expect(
                fs.readFileSync(path.join(dumpOut, 'spines', 'callcom', 'callcom.png'), 'utf-8')
            ).toBe('RAW_PNG');
            expect(fs.readFileSync(path.join(dumpOut, 'pictures', 'heya02.png'), 'utf-8')).toBe(
                'DECODED_PNG'
            );
            expect(fs.existsSync(path.join(dumpOut, '_external'))).toBe(false);
        } finally {
            fs.rmSync(tmpRoot, { recursive: true, force: true });
        }
    });
});

describe('Saved screen dumps', () => {
    it('reads JSON dumps, resolves previews, and supports individual and bulk deletion', async () => {
        const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'saved-screen-dumps-'));
        const textOnlyId = '2026-12-03_09-05-07-042';
        const jsonId = '2026-12-03_09-05-08-042';
        const textOnly = {
            timestamp: textOnlyId,
            sceneName: 'Scene_Map',
            mapId: 41,
            mapName: "Knight's House-Bedroom-",
            images: [
                {
                    displayPath: 'img/pictures/部屋 #1.png_',
                    logicalRelativePath: 'pictures/部屋 #1',
                    sources: ['Sprite'],
                },
            ],
            textSections: [{ container: 'Window_Message', lines: ['Two\nlines'] }],
        };
        try {
            vi.stubGlobal('window', {});
            vi.stubGlobal('require', (name) => ({ fs, path, url: { pathToFileURL } })[name]);
            const runtime = ensureScreenDumpRuntime();
            vi.spyOn(runtime, 'getDumpsDirectory').mockReturnValue(directory);

            fs.writeFileSync(path.join(directory, textOnlyId + '.json'), JSON.stringify(textOnly));
            const json = { ...textOnly, timestamp: jsonId };
            fs.writeFileSync(path.join(directory, jsonId + '.json'), JSON.stringify(json));
            const preview = path.join(directory, jsonId, 'pictures', '部屋 #1.png');
            fs.mkdirSync(path.dirname(preview), { recursive: true });
            fs.writeFileSync(preview, 'PNG');

            expect(runtime.listDumps()).toEqual([jsonId, textOnlyId]);
            expect(runtime.readDump(textOnlyId)).toMatchObject({
                sceneName: textOnly.sceneName,
                mapId: 41,
                mapName: textOnly.mapName,
                textSections: textOnly.textSections,
                images: [
                    {
                        displayPath: textOnly.images[0].displayPath,
                        folder: 'pictures',
                        previewUrl: '',
                    },
                ],
            });
            expect(runtime.readDump(jsonId).images[0].previewUrl).toBe(pathToFileURL(preview).href);
            await runtime.deleteDumps([jsonId]);
            expect(runtime.listDumps()).toEqual([textOnlyId]);
            expect(fs.existsSync(preview)).toBe(false);
            fs.writeFileSync(path.join(directory, jsonId + '.json'), JSON.stringify(json));
            fs.writeFileSync(path.join(directory, 'notes.txt'), 'Keep this file');
            await runtime.deleteDumps(runtime.listDumps());
            expect(runtime.listDumps()).toEqual([]);
            expect(fs.readdirSync(directory)).toEqual(['notes.txt']);
        } finally {
            fs.rmSync(directory, { recursive: true, force: true });
        }
    });
});
describe('Screen dump serialization', () => {
    it.each([false, true])(
        'saves a scene with circular PixiJS objects (exportImages: %s)',
        async (exportImages) => {
            const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'screen-dump-serialization-'));
            const imageRoot = path.join(directory, 'img');
            const imageName = 'pictures/Example.png';
            const imagePath = path.join(imageRoot, imageName);
            const renderer = {};
            renderer.batch = { renderer };
            const legacyUrl = vi.fn();
            const baseTexture = {
                resource: { url: 'img/' + imageName, source: { renderer } },
                get imageUrl() {
                    return legacyUrl();
                },
            };

            try {
                fs.mkdirSync(path.dirname(imagePath), { recursive: true });
                fs.writeFileSync(imagePath, 'PNG');
                vi.stubGlobal('alert', vi.fn());
                vi.stubGlobal('require', (name) => ({ fs, path, url: { pathToFileURL } })[name]);
                vi.stubGlobal('window', {
                    SceneManager: {
                        _scene: {
                            children: [
                                {
                                    bitmap: { _url: 'img/' + imageName, renderer },
                                    texture: { baseTexture },
                                },
                            ],
                        },
                    },
                });
                const runtime = ensureScreenDumpRuntime();
                vi.spyOn(runtime, 'getDumpsDirectory').mockReturnValue(directory);
                vi.spyOn(ensureImageExporterRuntime(), 'getImageRootAbsolutePath').mockReturnValue(
                    imageRoot
                );

                const result = await runtime.dumpCurrentScreen({ exportImages });
                expect(result).not.toBeNull();
                expect(legacyUrl).not.toHaveBeenCalled();
                const [id] = runtime.listDumps();
                const [image] = runtime.readDump(id).images;
                expect(image.displayPath).toBe('img/' + imageName);
                expect(image.previewUrl).toBe(
                    pathToFileURL(imagePath).href
                );
                expect(fs.existsSync(path.join(directory, id))).toBe(false);
            } finally {
                fs.rmSync(directory, { recursive: true, force: true });
            }
        }
    );
});

it('collapses replacement aliases in existing dumps and previews the original game image', () => {
    const directory = fs.mkdtempSync(path.join(os.tmpdir(), 'screen-dump-original-'));
    try {
        const settings = path.join(directory, 'cheat-settings');
        const dumps = path.join(settings, 'dumps');
        const imageRoot = path.join(directory, 'img');
        const original = path.join(imageRoot, 'pictures', 'Example.png');
        const cached = path.join(settings, 'translate-cache', 'img', 'en', 'pictures', 'Example.png');
        const id = '2026-12-09_20-37-46-901';
        fs.mkdirSync(dumps, { recursive: true });
        fs.mkdirSync(path.dirname(original), { recursive: true });
        fs.writeFileSync(original, 'original PNG');
        fs.writeFileSync(path.join(dumps, id + '.json'), JSON.stringify({ images: [
            { displayPath: cached, rawUrl: cached, logicalRelativePath: null },
            { displayPath: 'img/en/pictures/Example.png', rawUrl: pathToFileURL(cached).href, logicalRelativePath: 'en/pictures/Example' },
        ] }));
        vi.stubGlobal('window', {});
        vi.stubGlobal('require', (name) => ({ fs, path, url: { pathToFileURL } })[name]);
        const runtime = ensureScreenDumpRuntime();
        vi.spyOn(runtime, 'getDumpsDirectory').mockReturnValue(dumps);
        vi.spyOn(ensureImageExporterRuntime(), 'getImageRootAbsolutePath').mockReturnValue(imageRoot);
        expect(runtime.readDump(id).images).toEqual([{
            displayPath: 'img/pictures/Example.png', folder: 'pictures',
            logicalRelativePath: 'pictures/Example', previewUrl: pathToFileURL(original).href,
        }]);
    } finally {
        fs.rmSync(directory, { recursive: true, force: true });
    }
});

it('collects an original image only once when replacement URLs and bitmap data URLs are present', () => {
    const bitmap = rememberOriginalBitmapImageUrl({ _url: 'data:image/png;base64,abc' }, 'img/pictures/Example.png');
    const stage = { children: [
        { bitmap },
        { bitmap: { _url: 'C:/Game/www/cheat-settings/translate-cache/img/en/pictures/Example.png' } },
        { bitmap: { _url: 'file:///C:/Game/www/cheat-settings/translate-cache/img/en/pictures/Example.png' } },
        { bitmap: { _url: 'img/en/pictures/Example.png' } },
    ] };
    expect(collectCurrentScreenSnapshot({ stage }).images.map(({ logicalRelativePath }) => logicalRelativePath))
        .toEqual(['pictures/Example', 'en/pictures/Example']);
});
