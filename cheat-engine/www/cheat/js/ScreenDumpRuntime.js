import { decodedCacheImageUrl } from './translation-runtime/TranslatedImageResource.js';
import { Alert } from './AlertHelper.js';
import { shouldApplyHook } from './HookGuardHelper.js';
import { ensureImageExporterRuntime } from './ImageExporterRuntime.js';
import {
    ensureRootWindowStateValue,
    getRootWindow,
    notifyRootWindowEvent,
} from './RootWindowState.js';
import { getRpgMakerName } from './RpgMakerRuntime.js';
import {
    collectCurrentScreenSnapshot,
    formatDumpTimestamp,
    originalBitmapImageUrl,
    normalizeImageResourceUrl,
    originalImagePathFromCache,
    pruneClearedTextEntries,
    trackBitmapTextureUrl,
} from './ScreenDumpCollector.js';

const ROOT_RUNTIME_KEY = '__CheatScreenDumpRuntime';
const ROOT_TRACKER_STATE_KEY = '__CheatScreenDumpTrackerState';
const HOOK_NAME = 'CHEAT_SCREEN_DUMP_TRACKER';
const DUMPS_RELATIVE_DIR = './www/cheat-settings/dumps';
export const SCREEN_DUMPS_CHANGED = 'screen-dumps-changed';

const DUMP_ID = /^\d{4}-\d{2}-\d{2}_\d{2}-\d{2}-\d{2}-\d{3}$/;
const MAX_ENTRIES_PER_SURFACE = 2000;

function createTrackerState() {
    return {
        bitmapMetaMap: new WeakMap(),
        canvasMetaMap: new WeakMap(),
        bitmapOpDepth: 0,
        orderCounter: 0,
    };
}

function ensureTrackerState() {
    return ensureRootWindowStateValue(ROOT_TRACKER_STATE_KEY, createTrackerState);
}

function getOrCreateBitmapMeta(state, bitmap) {
    let meta = state.bitmapMetaMap.get(bitmap);
    if (!meta) {
        meta = { texts: [], blittedImages: new Set() };
        state.bitmapMetaMap.set(bitmap, meta);
    }
    return meta;
}

function getOrCreateCanvasMeta(state, canvas) {
    let meta = state.canvasMetaMap.get(canvas);
    if (!meta) {
        meta = { texts: [], drawnImages: new Set() };
        state.canvasMetaMap.set(canvas, meta);
    }
    return meta;
}

function clearBitmapMetadata(state, bitmap) {
    const meta = state.bitmapMetaMap.get(bitmap);
    if (meta) {
        meta.texts = [];
        meta.blittedImages.clear();
    }

    const canvas = bitmap && bitmap._canvas;
    if (canvas) {
        const canvasMeta = state.canvasMetaMap.get(canvas);
        if (canvasMeta) {
            canvasMeta.texts = [];
            canvasMeta.drawnImages.clear();
        }
    }
}

function parseCanvasFontSize(fontString) {
    if (typeof fontString !== 'string') {
        return 24;
    }
    const match = fontString.match(/(\d+(?:\.\d+)?)px/i);
    return match ? Number(match[1]) : 24;
}

function isGameMainCanvas(canvas) {
    if (!canvas || typeof canvas !== 'object') {
        return false;
    }
    const id = String(canvas.id || '').toLowerCase();
    return id === 'gamecanvas';
}

function recordBlitTransfer(state, dest, source, sx, sy, sw, sh, dx, dy) {
    if (!dest || !source || typeof source !== 'object') {
        return;
    }

    const destMeta = getOrCreateBitmapMeta(state, dest);
    const sourceUrl =
        originalBitmapImageUrl(source) ||
        (typeof source._url === 'string' && source._url) ||
        (typeof source.url === 'string' && source.url) ||
        (source._image && typeof source._image.src === 'string' ? source._image.src : '');
    if (sourceUrl) {
        destMeta.blittedImages.add(sourceUrl);
    }

    const sourceMeta = state.bitmapMetaMap.get(source);
    if (sourceMeta) {
        for (const imgUrl of sourceMeta.blittedImages) {
            destMeta.blittedImages.add(imgUrl);
        }

        if (sourceMeta.texts.length > 0 && destMeta.texts.length < MAX_ENTRIES_PER_SURFACE) {
            const srcRight = sx + sw;
            const srcBottom = sy + sh;
            const offsetX = dx - sx;
            const offsetY = dy - sy;
            for (const entry of sourceMeta.texts) {
                const ex = Number.isFinite(entry.x) ? entry.x : 0;
                const ey = Number.isFinite(entry.y) ? entry.y : 0;
                if (ex >= sx && ex <= srcRight && ey >= sy && ey <= srcBottom) {
                    destMeta.texts.push({
                        ...entry,
                        x: ex + offsetX,
                        y: ey + offsetY,
                        order: ++state.orderCounter,
                    });
                    if (destMeta.texts.length >= MAX_ENTRIES_PER_SURFACE) {
                        break;
                    }
                }
            }
        }
    }
}

export function installScreenDumpTracking() {
    const root = getRootWindow();
    const BitmapCtor = root && root.Bitmap;
    if (!BitmapCtor || !BitmapCtor.prototype) {
        return false;
    }

    if (!shouldApplyHook(HOOK_NAME)) {
        return true;
    }

    const state = ensureTrackerState();
    const proto = BitmapCtor.prototype;

    if (typeof proto._createBaseTexture === 'function') {
        const createBaseTexture = proto._createBaseTexture;
        proto._createBaseTexture = function (...args) {
            const result = createBaseTexture.apply(this, args);
            trackBitmapTextureUrl(this);
            return result;
        };
    }

    if (typeof proto.drawText === 'function') {
        const origDrawText = proto.drawText;
        proto.drawText = function (text, x, y, maxWidth, lineHeight, align) {
            state.bitmapOpDepth += 1;
            try {
                if (text !== undefined && text !== null) {
                    const str = String(text);
                    if (str.length > 0) {
                        const meta = getOrCreateBitmapMeta(state, this);
                        if (meta.texts.length < MAX_ENTRIES_PER_SURFACE) {
                            let width;
                            try {
                                if (typeof this.measureTextWidth === 'function') {
                                    width = this.measureTextWidth(str);
                                }
                            } catch (_err) {
                                width = undefined;
                            }
                            meta.texts.push({
                                text: str,
                                x: Number.isFinite(x) ? x : 0,
                                y: Number.isFinite(y) ? y : 0,
                                maxWidth: Number.isFinite(maxWidth) ? maxWidth : undefined,
                                lineHeight: Number.isFinite(lineHeight)
                                    ? lineHeight
                                    : this.fontSize,
                                align: align || 'left',
                                width,
                                fontSize: Number.isFinite(this.fontSize) ? this.fontSize : 24,
                                order: ++state.orderCounter,
                            });
                        }
                    }
                }
                return origDrawText.apply(this, arguments);
            } finally {
                state.bitmapOpDepth -= 1;
            }
        };
    }

    if (typeof proto.clear === 'function') {
        const origClear = proto.clear;
        proto.clear = function () {
            clearBitmapMetadata(state, this);
            state.bitmapOpDepth += 1;
            try {
                return origClear.apply(this, arguments);
            } finally {
                state.bitmapOpDepth -= 1;
            }
        };
    }

    if (typeof proto.resize === 'function') {
        const origResize = proto.resize;
        proto.resize = function () {
            clearBitmapMetadata(state, this);
            state.bitmapOpDepth += 1;
            try {
                return origResize.apply(this, arguments);
            } finally {
                state.bitmapOpDepth -= 1;
            }
        };
    }

    if (typeof proto.clearRect === 'function') {
        const origClearRect = proto.clearRect;
        proto.clearRect = function (x, y, width, height) {
            const meta = state.bitmapMetaMap.get(this);
            if (meta) {
                meta.texts = pruneClearedTextEntries(meta.texts, x, y, width, height);
                if (x <= 0 && y <= 0 && width >= this.width && height >= this.height) {
                    meta.blittedImages.clear();
                }
            }

            const canvas = this && this._canvas;
            if (canvas) {
                const canvasMeta = state.canvasMetaMap.get(canvas);
                if (canvasMeta) {
                    canvasMeta.texts = pruneClearedTextEntries(
                        canvasMeta.texts,
                        x,
                        y,
                        width,
                        height
                    );
                    if (x <= 0 && y <= 0 && width >= this.width && height >= this.height) {
                        canvasMeta.drawnImages.clear();
                    }
                }
            }

            state.bitmapOpDepth += 1;
            try {
                return origClearRect.apply(this, arguments);
            } finally {
                state.bitmapOpDepth -= 1;
            }
        };
    }

    for (const methodName of ['blt', 'bltImage']) {
        if (typeof proto[methodName] !== 'function') {
            continue;
        }
        const origMethod = proto[methodName];
        proto[methodName] = function (source, sx, sy, sw, sh, dx, dy) {
            recordBlitTransfer(state, this, source, sx, sy, sw, sh, dx, dy);
            state.bitmapOpDepth += 1;
            try {
                return origMethod.apply(this, arguments);
            } finally {
                state.bitmapOpDepth -= 1;
            }
        };
    }

    const CanvasCtxProto = root.CanvasRenderingContext2D && root.CanvasRenderingContext2D.prototype;
    if (CanvasCtxProto) {
        if (typeof CanvasCtxProto.fillText === 'function') {
            const origFillText = CanvasCtxProto.fillText;
            CanvasCtxProto.fillText = function (text, x, y, maxWidth) {
                if (
                    state.bitmapOpDepth === 0 &&
                    this &&
                    this.canvas &&
                    !isGameMainCanvas(this.canvas) &&
                    text !== undefined &&
                    text !== null
                ) {
                    const str = String(text);
                    if (str.length > 0) {
                        const meta = getOrCreateCanvasMeta(state, this.canvas);
                        if (meta.texts.length < MAX_ENTRIES_PER_SURFACE) {
                            let width;
                            try {
                                width = this.measureText(str).width;
                            } catch (_err) {
                                width = undefined;
                            }
                            const fontSize = parseCanvasFontSize(this.font);
                            meta.texts.push({
                                text: str,
                                x: Number.isFinite(x) ? x : 0,
                                y: Number.isFinite(y) ? y : 0,
                                maxWidth: Number.isFinite(maxWidth) ? maxWidth : undefined,
                                lineHeight: fontSize,
                                align: this.textAlign || 'left',
                                width,
                                fontSize,
                                order: ++state.orderCounter,
                            });
                        }
                    }
                }
                return origFillText.apply(this, arguments);
            };
        }

        if (typeof CanvasCtxProto.clearRect === 'function') {
            const origCtxClearRect = CanvasCtxProto.clearRect;
            CanvasCtxProto.clearRect = function (x, y, width, height) {
                if (
                    state.bitmapOpDepth === 0 &&
                    this &&
                    this.canvas &&
                    !isGameMainCanvas(this.canvas)
                ) {
                    const meta = state.canvasMetaMap.get(this.canvas);
                    if (meta) {
                        meta.texts = pruneClearedTextEntries(meta.texts, x, y, width, height);
                        if (
                            x <= 0 &&
                            y <= 0 &&
                            width >= this.canvas.width &&
                            height >= this.canvas.height
                        ) {
                            meta.drawnImages.clear();
                        }
                    }
                }
                return origCtxClearRect.apply(this, arguments);
            };
        }

        if (typeof CanvasCtxProto.drawImage === 'function') {
            const origDrawImage = CanvasCtxProto.drawImage;
            CanvasCtxProto.drawImage = function (image) {
                if (
                    state.bitmapOpDepth === 0 &&
                    this &&
                    this.canvas &&
                    !isGameMainCanvas(this.canvas) &&
                    image &&
                    typeof image.src === 'string' &&
                    image.src
                ) {
                    const meta = getOrCreateCanvasMeta(state, this.canvas);
                    meta.drawnImages.add(image.src);
                }
                return origDrawImage.apply(this, arguments);
            };
        }
    }

    return true;
}

class ScreenDumpRuntime {
    getNodeRequire() {
        const nodeRequire = globalThis && globalThis.require;
        return typeof nodeRequire === 'function' ? nodeRequire : null;
    }

    getDumpsDirectory() {
        const nodeRequire = this.getNodeRequire();
        if (!nodeRequire) {
            return '';
        }
        const path = nodeRequire('path');
        return path.resolve(DUMPS_RELATIVE_DIR);
    }

    listDumps() {
        const nodeRequire = this.getNodeRequire();
        if (!nodeRequire) return [];
        const fs = nodeRequire('fs');
        const directory = this.getDumpsDirectory();
        if (!fs.existsSync(directory)) return [];

        const ids = fs
            .readdirSync(directory, { withFileTypes: true })
            .filter((entry) => entry.isFile() && /\.json$/.test(entry.name))
            .map((entry) => entry.name.replace(/\.json$/, ''))
            .filter((id) => DUMP_ID.test(id));
        return ids.sort().reverse();
    }

    listImageFolders() {
        const nodeRequire = this.getNodeRequire();
        if (!nodeRequire) return [];
        const fs = nodeRequire('fs');
        const directory = ensureImageExporterRuntime().getImageRootAbsolutePath();
        if (!fs.existsSync(directory)) return [];

        return fs
            .readdirSync(directory, { withFileTypes: true })
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name)
            .sort((a, b) => a.localeCompare(b));
    }

    readDump(id) {
        if (!DUMP_ID.test(id)) throw new Error('Invalid dump timestamp');
        const nodeRequire = this.getNodeRequire();
        const fs = nodeRequire('fs');
        const path = nodeRequire('path');
        const { pathToFileURL } = nodeRequire('url');
        const base = path.join(this.getDumpsDirectory(), id);
        const snapshot = JSON.parse(fs.readFileSync(base + '.json', 'utf8'));
        const hasExports = fs.existsSync(base) && fs.lstatSync(base).isDirectory();
        const exporter = ensureImageExporterRuntime();
        const images = new Map();

        for (const entry of snapshot.images) {
            const replacementUrl = [entry.rawUrl, entry.displayPath].find(
                originalImagePathFromCache
            );
            const image = replacementUrl ? normalizeImageResourceUrl(replacementUrl) : entry;
            const key = image.logicalRelativePath ?? image.displayPath;
            const existing = images.get(key);
            if (existing?.previewUrl) continue;

            const relativePath = image.displayPath.replace(/^img\//i, '');
            const exported =
                hasExports &&
                [
                    image.exportRelativePath,
                    image.logicalRelativePath && image.logicalRelativePath + '.png',
                    relativePath,
                ].find(
                    (candidate) =>
                        candidate &&
                        candidate
                            .split('/')
                            .every(
                                (part) =>
                                    part && part !== '.' && part !== '..' && !/[\\:]/.test(part)
                            ) &&
                        fs.existsSync(path.join(base, candidate))
                );
            let previewUrl = exported ? pathToFileURL(path.join(base, exported)).href : '';
            if (!previewUrl && replacementUrl) {
                try {
                    const source = exporter.resolveExistingImageSource(
                        fs,
                        path,
                        exporter.getImageRootAbsolutePath(),
                        image
                    );
                    if (source?.kind === 'plain') previewUrl = pathToFileURL(source.filePath).href;
                    if (source?.kind === 'encrypted') {
                        const { Decrypter, Utils } = getRootWindow();
                        previewUrl = decodedCacheImageUrl(fs.readFileSync(source.filePath), {
                            Decrypter,
                            Utils,
                            require: nodeRequire,
                        });
                    }
                } catch {
                    // A missing or unreadable source does not remove its entry from the dump.
                }
            }
            images.set(key, {
                displayPath: image.displayPath,
                logicalRelativePath: image.logicalRelativePath,
                folder: /^img\/([^/]+)\//i.exec(image.displayPath)?.[1] || '',
                previewUrl,
            });
        }
        return { ...snapshot, images: [...images.values()] };
    }

    async deleteDumps(ids) {
        if (!ids.every((id) => DUMP_ID.test(id))) throw new Error('Invalid dump timestamp');
        const nodeRequire = this.getNodeRequire();
        const fs = nodeRequire('fs');
        const path = nodeRequire('path');
        const directory = this.getDumpsDirectory();

        try {
            for (const id of ids) {
                const base = path.join(directory, id);
                if (fs.promises.rm) {
                    await fs.promises.rm(base, { recursive: true, force: true });
                } else if (fs.existsSync(base)) {
                    await fs.promises.rmdir(base, { recursive: true });
                }
                try {
                    await fs.promises.unlink(base + '.json');
                } catch (error) {
                    if (error.code !== 'ENOENT') throw error;
                }
            }
        } finally {
            notifyRootWindowEvent(SCREEN_DUMPS_CHANGED);
        }
    }

    captureSnapshot(timestamp = formatDumpTimestamp()) {
        const root = getRootWindow();
        const state = ensureTrackerState();
        const stage =
            (root.SceneManager && root.SceneManager._scene) ||
            (root.Graphics && root.Graphics.app && root.Graphics.app.stage) ||
            null;

        const mapId =
            root.$gameMap && typeof root.$gameMap.mapId === 'function'
                ? root.$gameMap.mapId()
                : null;
        const mapInfo =
            Number.isFinite(mapId) &&
            mapId > 0 &&
            Array.isArray(root.$dataMapInfos) &&
            root.$dataMapInfos[mapId]
                ? root.$dataMapInfos[mapId]
                : null;

        return collectCurrentScreenSnapshot({
            stage,
            bitmapMetaMap: state.bitmapMetaMap,
            canvasMetaMap: state.canvasMetaMap,
            makerName: getRpgMakerName(),
            mapId,
            mapName: mapInfo && typeof mapInfo.name === 'string' ? mapInfo.name : '',
            timestamp,
        });
    }

    async dumpCurrentScreen({ exportImages = false } = {}) {
        const nodeRequire = this.getNodeRequire();
        if (!nodeRequire) {
            Alert.error('Screen dump requires NW.js filesystem access.');
            return null;
        }

        const fs = nodeRequire('fs');
        const path = nodeRequire('path');

        try {
            const time = Math.max(Date.now(), (this.lastDumpTime || 0) + 1);
            this.lastDumpTime = time;
            const timestamp = formatDumpTimestamp(time);
            const snapshot = this.captureSnapshot(timestamp);
            const dumpsDir = this.getDumpsDirectory();
            fs.mkdirSync(dumpsDir, { recursive: true });

            let exportDir = null;
            let exportResult = null;
            if (exportImages) {
                exportDir = path.join(dumpsDir, timestamp);
                const exporter = ensureImageExporterRuntime();
                exportResult = await exporter.exportImageEntries(snapshot.images, exportDir);
            }

            const dumpPath = path.join(dumpsDir, timestamp + '.json');
            fs.writeFileSync(dumpPath + '.tmp', JSON.stringify(snapshot, null, 2), 'utf8');
            fs.renameSync(dumpPath + '.tmp', dumpPath);
            notifyRootWindowEvent(SCREEN_DUMPS_CHANGED, { id: timestamp });

            const exportSuffix = exportResult
                ? `, exported ${exportResult.exportedCount}/${exportResult.totalCount} images` +
                  (exportResult.failedCount > 0 ? ` (${exportResult.failedCount} failed)` : '')
                : '';

            Alert.success(
                `Screen dump saved: ${timestamp}.json (${snapshot.images.length} images, ${snapshot.totalTextLines} texts${exportSuffix})`,
                null,
                3000
            );

            return {
                dumpPath,
                exportDir,
                snapshot,
                exportResult,
            };
        } catch (error) {
            console.error('[ScreenDumpRuntime] Failed to dump current screen', error);
            Alert.error('Failed to dump current screen', error);
            return null;
        }
    }
}

export function ensureScreenDumpRuntime() {
    return ensureRootWindowStateValue(ROOT_RUNTIME_KEY, () => new ScreenDumpRuntime());
}
