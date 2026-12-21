import {
    ensureRootWindowStateValue,
    notifyRootWindowEvent,
    subscribeRootWindowEvent,
} from './RootWindowState.js';
import { isRpgMakerMv } from './RpgMakerRuntime.js';

const ROOT_RUNTIME_KEY = '__CheatImageExporterRuntime';
const ROOT_STATE_KEY = '__CheatImageExporterState';
const RUNTIME_EVENT_NAME = 'cheat:image-exporter-runtime-updated';

function toPosixPath(value) {
    return String(value || '').replace(/\\/g, '/');
}

function normalizeFolderId(value) {
    return toPosixPath(value).replace(/^\/+/, '').replace(/\/+$/, '');
}

function normalizeSelectedFolders(selectedFolders) {
    if (!Array.isArray(selectedFolders)) {
        return [];
    }

    const uniqueFolders = new Set();
    for (const value of selectedFolders) {
        const normalized = normalizeFolderId(value);
        if (normalized) {
            uniqueFolders.add(normalized);
        }
    }

    return Array.from(uniqueFolders);
}

function createDefaultState() {
    return {
        inProgress: false,
        sourceRoot: '',
        cacheRoot: '',
        targetLang: '',
        selectedFolders: [],
        totalCount: 0,
        processedCount: 0,
        failedCount: 0,
        startedAt: 0,
        finishedAt: 0,
        updatedAt: Date.now(),
        lastProgressAt: 0,
        errorMessage: '',
        version: 0,
    };
}

function ensureImageExporterState() {
    return ensureRootWindowStateValue(ROOT_STATE_KEY, () => createDefaultState());
}

function patchImageExporterState(patch, reason = 'updated') {
    const state = ensureImageExporterState();
    Object.assign(state, patch);
    state.updatedAt = Date.now();
    state.version = Number.isFinite(state.version) ? state.version + 1 : 1;

    notifyRootWindowEvent(RUNTIME_EVENT_NAME, {
        reason,
        version: state.version,
        timestamp: state.updatedAt,
    });
}

export class ImageDecodeError extends Error {}

export function isSupportedImageFileName(fileName) {
    const lowerName = String(fileName || '').toLowerCase();
    return (
        lowerName.endsWith('.webp') ||
        lowerName.endsWith('.png') ||
        lowerName.endsWith('.png_') ||
        lowerName.endsWith('.rpgmvp')
    );
}

export function toLogicalRelativePath(relativeFilePath) {
    return toPosixPath(relativeFilePath).replace(/(\.png_|\.rpgmvp|\.webp|\.png)$/i, '');
}

function toLogicalRelativeDirectory(relativeLogicalPath) {
    const nodeRequire = globalThis && globalThis.require;
    const path = typeof nodeRequire === 'function' ? nodeRequire('path') : null;
    if (!path) {
        const normalized = toPosixPath(relativeLogicalPath);
        const lastSlashIndex = normalized.lastIndexOf('/');
        return lastSlashIndex >= 0 ? normalized.slice(0, lastSlashIndex) : '';
    }

    return toPosixPath(path.dirname(relativeLogicalPath)).replace(/^\.$/, '');
}

export function buildExportPlanFromSourceFiles(sourceFiles, selectedFolders, selectedFiles = []) {
    const selectedFolderSet = new Set(normalizeSelectedFolders(selectedFolders));
    const selectedFileSet = new Set(selectedFiles);
    const plan = [];

    for (const relativeFilePath of Array.isArray(sourceFiles) ? sourceFiles : []) {
        const logicalRelativePath = toLogicalRelativePath(relativeFilePath);
        const relativeDirectoryPath = toLogicalRelativeDirectory(logicalRelativePath);

        if (
            !selectedFolderSet.has(relativeDirectoryPath) &&
            !selectedFileSet.has(relativeFilePath)
        ) {
            continue;
        }

        plan.push({
            relativeFilePath,
            logicalRelativePath,
            relativeDirectoryPath,
        });
    }

    return plan;
}

class ImageExporterRuntime {
    getNodeRequire() {
        const nodeRequire = globalThis && globalThis.require;
        return typeof nodeRequire === 'function' ? nodeRequire : null;
    }

    getImageRootAbsolutePath() {
        const nodeRequire = this.getNodeRequire();
        if (!nodeRequire) {
            return '';
        }

        const path = nodeRequire('path');
        const nodeProcess = globalThis && globalThis.process;
        const cwd = nodeProcess && typeof nodeProcess.cwd === 'function' ? nodeProcess.cwd() : '.';

        return isRpgMakerMv() ? path.join(cwd, 'www', 'img') : path.join(cwd, 'img');
    }

    getStatus() {
        const state = ensureImageExporterState();
        return {
            ...state,
            selectedFolders: Array.isArray(state.selectedFolders) ? [...state.selectedFolders] : [],
        };
    }

    isExportInProgress() {
        return !!ensureImageExporterState().inProgress;
    }

    collectSourceImageFiles(rootPath) {
        const nodeRequire = this.getNodeRequire();
        if (!nodeRequire) {
            return [];
        }

        const fs = nodeRequire('fs');
        const path = nodeRequire('path');
        if (!rootPath || !fs.existsSync(rootPath)) return [];
        const queue = [rootPath];
        const relFiles = [];

        for (let directoryIndex = 0; directoryIndex < queue.length; directoryIndex++) {
            const currentDir = queue[directoryIndex];
            const entries = fs.readdirSync(currentDir, { withFileTypes: true });

            for (const entry of entries) {
                const fullPath = path.join(currentDir, entry.name);
                if (entry.isDirectory()) {
                    queue.push(fullPath);
                    continue;
                }

                if (!isSupportedImageFileName(entry.name)) {
                    continue;
                }

                relFiles.push(toPosixPath(path.relative(rootPath, fullPath)));
            }
        }

        return relFiles;
    }

    encodeRelativeLogicalPath(relativePath) {
        const safePath = toPosixPath(relativePath || '');
        const runtimeUtils =
            typeof globalThis !== 'undefined' ? Reflect.get(globalThis, 'Utils') : null;
        const encodePart =
            runtimeUtils &&
            (typeof runtimeUtils === 'object' || typeof runtimeUtils === 'function') &&
            typeof runtimeUtils.encodeURI === 'function'
                ? (part) => runtimeUtils.encodeURI(part)
                : (part) => encodeURIComponent(part);

        return safePath
            .split('/')
            .filter((part) => part !== '')
            .map((part) => encodePart(part))
            .join('/');
    }

    sourceUrl(logicalPath, root = this.getImageRootAbsolutePath(), displayPath) {
        const nodeRequire = this.getNodeRequire();
        const source =
            root &&
            this.resolveExistingImageSource(nodeRequire('fs'), nodeRequire('path'), root, {
                logicalRelativePath: logicalPath,
                displayPath,
            });
        const ext = source && /\.webp$/i.test(source.filePath) ? '.webp' : '.png';
        return 'img/' + this.encodeRelativeLogicalPath(logicalPath) + ext;
    }

    loadBitmapByUrl(url) {
        if (/\.webp$/i.test(url) || /^data:image\/webp;/i.test(url)) {
            return new Promise((resolve, reject) => {
                const image = new Image();
                image.onload = () =>
                    resolve({
                        _image: image,
                        width: image.naturalWidth,
                        height: image.naturalHeight,
                    });
                image.onerror = () => reject(new ImageDecodeError('Cannot decode WebP: ' + url));
                image.src = url;
            });
        }
        return new Promise((resolve, reject) => {
            const BitmapApi =
                typeof globalThis !== 'undefined' ? Reflect.get(globalThis, 'Bitmap') : null;
            if (!BitmapApi || typeof BitmapApi.load !== 'function') {
                reject(new Error('Bitmap API is unavailable'));
                return;
            }

            let settled = false;
            let pollTimer;
            let timeoutTimer;
            const bitmap = (BitmapApi._translateOriginalLoad || BitmapApi.load).call(
                BitmapApi,
                url
            );
            const settle = (kind, value) => {
                if (settled) {
                    return;
                }
                settled = true;
                clearInterval(pollTimer);
                clearTimeout(timeoutTimer);
                if (kind === 'resolve') {
                    resolve(value);
                } else {
                    reject(value);
                }
            };

            const tryResolve = () => {
                if (bitmap && typeof bitmap.isReady === 'function' && bitmap.isReady()) {
                    settle('resolve', bitmap);
                    return true;
                }
                if (bitmap && typeof bitmap.isError === 'function' && bitmap.isError()) {
                    settle('reject', new ImageDecodeError(`Bitmap failed to load: ${url}`));
                    return true;
                }
                return false;
            };

            if (tryResolve()) {
                return;
            }

            pollTimer = setInterval(tryResolve, 50);
            timeoutTimer = setTimeout(() => {
                settle('reject', new Error(`Bitmap load timeout: ${url}`));
            }, 30000);

            if (bitmap && typeof bitmap.addLoadListener === 'function') {
                bitmap.addLoadListener(() => {
                    settle('resolve', bitmap);
                });
            }
        });
    }

    bitmapToPngBuffer(bitmap) {
        const width = Number(bitmap?.width) || Number(bitmap?._image?.width) || 0;
        const height = Number(bitmap?.height) || Number(bitmap?._image?.height) || 0;
        if (width <= 0 || height <= 0) {
            throw new ImageDecodeError('Bitmap has invalid dimensions');
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        if (!context) {
            throw new Error('Canvas context unavailable');
        }

        if (bitmap._canvas) {
            context.drawImage(bitmap._canvas, 0, 0);
        } else if (bitmap._image) {
            context.drawImage(bitmap._image, 0, 0);
        } else {
            throw new ImageDecodeError('Bitmap source image not available');
        }

        const dataUrl = canvas.toDataURL('image/png');
        const base64 = dataUrl.replace(/^data:image\/png;base64,/, '');
        const BufferApi =
            typeof globalThis !== 'undefined' ? Reflect.get(globalThis, 'Buffer') : null;
        if (!BufferApi || typeof BufferApi.from !== 'function') {
            throw new Error('Buffer API unavailable');
        }

        return BufferApi.from(base64, 'base64');
    }

    resolveExistingImageSource(fs, path, sourceRoot, entry) {
        if (!sourceRoot || !entry || !entry.logicalRelativePath) {
            return null;
        }

        const logicalRelativePath = String(entry.logicalRelativePath);
        if (logicalRelativePath.split('/').includes('..')) {
            return null;
        }

        const webp = logicalRelativePath + '.webp';
        const webpPath = path.join(sourceRoot, webp);
        if (
            (/\.webp$/i.test(entry.displayPath) ||
                !fs.existsSync(path.join(sourceRoot, logicalRelativePath + '.png'))) &&
            fs.existsSync(webpPath)
        )
            return { kind: 'plain', filePath: webpPath, targetRelativePath: webp };
        const plainPngPath = path.join(sourceRoot, `${logicalRelativePath}.png`);
        if (fs.existsSync(plainPngPath)) {
            return {
                kind: 'plain',
                filePath: plainPngPath,
                targetRelativePath: `${logicalRelativePath}.png`,
            };
        }

        for (const ext of ['.rpgmvp', '.png_']) {
            const encryptedPath = path.join(sourceRoot, `${logicalRelativePath}${ext}`);
            if (fs.existsSync(encryptedPath)) {
                return {
                    kind: 'encrypted',
                    filePath: encryptedPath,
                    targetRelativePath: `${logicalRelativePath}.png`,
                };
            }
        }

        const rawRelative = String(entry.displayPath || '').replace(/^img\//i, '');
        if (rawRelative && !rawRelative.split('/').includes('..')) {
            const rawFilePath = path.join(sourceRoot, rawRelative);
            if (fs.existsSync(rawFilePath)) {
                return {
                    kind: 'plain',
                    filePath: rawFilePath,
                    targetRelativePath: rawRelative,
                };
            }
        }

        return null;
    }

    async exportImageEntries(entries, targetRoot, { sourceRoot = '' } = {}) {
        const nodeRequire = this.getNodeRequire();
        if (!nodeRequire) {
            throw new Error('Filesystem API unavailable in this environment');
        }

        const fs = nodeRequire('fs');
        const path = nodeRequire('path');
        const resolvedSourceRoot = sourceRoot || this.getImageRootAbsolutePath();
        const list = Array.isArray(entries) ? entries : [];

        fs.mkdirSync(targetRoot, { recursive: true });

        let eligibleCount = 0;
        let exportedCount = 0;
        let failedCount = 0;
        let skippedCount = 0;

        for (const entry of list) {
            const resolved = this.resolveExistingImageSource(fs, path, resolvedSourceRoot, entry);
            if (!resolved) {
                skippedCount += 1;
                continue;
            }

            eligibleCount += 1;
            let loadedBitmap = null;
            try {
                let outputBuffer = null;

                if (resolved.kind === 'plain') {
                    outputBuffer = fs.readFileSync(resolved.filePath);
                } else {
                    const logicalUrl = `img/${this.encodeRelativeLogicalPath(entry.logicalRelativePath)}.png`;
                    loadedBitmap = await this.loadBitmapByUrl(logicalUrl);
                    outputBuffer = this.bitmapToPngBuffer(loadedBitmap);
                }

                const targetFilePath = path.join(targetRoot, resolved.targetRelativePath);
                fs.mkdirSync(path.dirname(targetFilePath), { recursive: true });
                fs.writeFileSync(targetFilePath, outputBuffer);
                exportedCount += 1;
            } catch (error) {
                failedCount += 1;
                console.warn('[ImageExporterRuntime] Failed to export screen dump image', {
                    displayPath: entry.displayPath,
                    targetRelativePath: resolved.targetRelativePath,
                    error,
                });
            } finally {
                if (loadedBitmap && typeof loadedBitmap.destroy === 'function') {
                    loadedBitmap.destroy();
                }
            }
        }

        return {
            exportedCount,
            failedCount,
            skippedCount,
            totalCount: eligibleCount,
        };
    }

    getCacheRoot(splitCacheDirectory, targetLang) {
        const nodeRequire = this.getNodeRequire();
        return nodeRequire && splitCacheDirectory
            ? nodeRequire('path').join(splitCacheDirectory, 'img', targetLang)
            : '';
    }

    getCacheImagePath(cacheRoot, logicalPath) {
        if (!cacheRoot || typeof logicalPath !== 'string') return '';
        const valid = logicalPath
            .split('/')
            .every(
                (segment) =>
                    segment && segment !== '.' && segment !== '..' && !/[\\:]/.test(segment)
            );
        return valid ? this.getNodeRequire()('path').join(cacheRoot, logicalPath + '.png') : '';
    }

    hasCachedImage(cacheRoot, logicalPath) {
        const file = this.getCacheImagePath(cacheRoot, logicalPath);
        if (!file) return false;
        const fs = this.getNodeRequire()('fs');
        return fs.existsSync(file) || fs.existsSync(file.slice(0, -4) + '.webp');
    }

    async sendImageToCache(cacheRoot, logicalPath, png) {
        if (this.hasCachedImage(cacheRoot, logicalPath)) return;
        try {
            if (png) this.writeCachePng(cacheRoot, logicalPath, png, true);
            else await this.writeCacheImage(cacheRoot, logicalPath, true);
        } catch (error) {
            if (error.code !== 'EEXIST') throw error;
        }
        notifyRootWindowEvent(RUNTIME_EVENT_NAME, { reason: 'image-sent' });
    }

    deleteCachedImages(cacheRoots, logicalPaths, onDeleted) {
        const fs = this.getNodeRequire()('fs');
        const roots = new Set(cacheRoots);
        const paths = logicalPaths.map((key) => {
            const copies = [...roots].map((root) => this.getCacheImagePath(root, key));
            if (copies.some((path) => !path)) throw new Error('Invalid image cache path');
            return { key, copies };
        });
        try {
            for (const { key, copies } of paths) {
                for (const path of copies) {
                    for (const extension of ['.png', '.webp', '.rpgmvp', '.png_']) {
                        try {
                            fs.unlinkSync(path.slice(0, -4) + extension);
                        } catch (error) {
                            if (error.code !== 'ENOENT') throw error;
                        }
                    }
                }
                onDeleted(key);
            }
        } finally {
            notifyRootWindowEvent(RUNTIME_EVENT_NAME, { reason: 'image-removed' });
        }
    }

    clearCachedImageFiles(cacheRoots) {
        const requireNode = this.getNodeRequire();
        const fs = requireNode('fs');
        const path = requireNode('path');
        for (const root of new Set(cacheRoots)) {
            for (const file of this.collectSourceImageFiles(root)) {
                fs.unlinkSync(path.join(root, file));
            }
        }
        notifyRootWindowEvent(RUNTIME_EVENT_NAME, { reason: 'image-removed' });
    }

    writeCachePng(cacheRoot, logicalPath, png, skipExisting) {
        let target = this.getCacheImagePath(cacheRoot, logicalPath);
        if (!target) throw new Error('Invalid image cache path');
        if (png?.length >= 12 && png.toString('ascii', 8, 12) === 'WEBP')
            target = target.slice(0, -4) + '.webp';
        const nodeRequire = this.getNodeRequire();
        const fs = nodeRequire('fs');
        fs.mkdirSync(nodeRequire('path').dirname(target), { recursive: true });
        fs.writeFileSync(target, png, skipExisting ? { flag: 'wx' } : undefined);
    }

    async writeCacheImage(cacheRoot, logicalPath, skipExisting, sourceRoot, displayPath) {
        if (!this.getCacheImagePath(cacheRoot, logicalPath))
            throw new Error('Invalid image cache path');
        const logicalUrl = this.sourceUrl(logicalPath, sourceRoot, displayPath);
        const bitmap = await this.loadBitmapByUrl(logicalUrl);
        try {
            this.writeCachePng(
                cacheRoot,
                logicalPath,
                this.bitmapToPngBuffer(bitmap),
                skipExisting
            );
        } finally {
            if (bitmap && typeof bitmap.destroy === 'function') bitmap.destroy();
        }
    }

    async startExport({
        sourceRoot,
        cacheRoot,
        selectedFolders,
        selectedFiles = [],
        skipExisting = false,
        targetLang = '',
    }) {
        const nodeRequire = this.getNodeRequire();
        if (!nodeRequire) {
            throw new Error('Filesystem API unavailable in this environment');
        }

        const fs = nodeRequire('fs');
        const normalizedSelectedFolders = normalizeSelectedFolders(selectedFolders);

        if (!sourceRoot || !fs.existsSync(sourceRoot)) {
            throw new Error('Image source directory does not exist');
        }

        if (!cacheRoot) {
            throw new Error('Image export cache directory is unavailable');
        }

        if (normalizedSelectedFolders.length <= 0 && selectedFiles.length <= 0) {
            throw new Error('Select at least one folder');
        }

        if (this.isExportInProgress()) {
            return {
                started: false,
                reason: 'already-running',
                status: this.getStatus(),
            };
        }

        const sourceFiles = this.collectSourceImageFiles(sourceRoot);
        const exportPlan = buildExportPlanFromSourceFiles(
            sourceFiles,
            normalizedSelectedFolders,
            selectedFiles
        ).filter(
            (item) => !skipExisting || !this.hasCachedImage(cacheRoot, item.logicalRelativePath)
        );

        patchImageExporterState(
            {
                inProgress: true,
                sourceRoot: toPosixPath(sourceRoot),
                cacheRoot: toPosixPath(cacheRoot),
                targetLang: String(targetLang || ''),
                selectedFolders: normalizedSelectedFolders,
                totalCount: exportPlan.length,
                processedCount: 0,
                failedCount: 0,
                startedAt: Date.now(),
                finishedAt: 0,
                lastProgressAt: Date.now(),
                errorMessage: '',
            },
            'started'
        );

        let processedCount = 0;
        let failedCount = 0;
        let lastProgressUpdateAt = Date.now();

        try {
            fs.mkdirSync(cacheRoot, { recursive: true });

            for (const item of exportPlan) {
                try {
                    await this.writeCacheImage(
                        cacheRoot,
                        item.logicalRelativePath,
                        skipExisting,
                        sourceRoot,
                        item.relativeFilePath
                    );
                    processedCount += 1;
                } catch (error) {
                    if (skipExisting && error.code === 'EEXIST') continue;
                    failedCount += 1;
                    console.warn('[ImageExporterRuntime] Failed to decode image', {
                        relativeFilePath: item.relativeFilePath,
                        error,
                    });
                }

                const now = Date.now();
                if (now - lastProgressUpdateAt >= 1000) {
                    lastProgressUpdateAt = now;
                    patchImageExporterState(
                        {
                            processedCount,
                            failedCount,
                            lastProgressAt: now,
                        },
                        'progress'
                    );
                }
            }

            patchImageExporterState(
                {
                    inProgress: false,
                    processedCount,
                    failedCount,
                    finishedAt: Date.now(),
                    lastProgressAt: Date.now(),
                },
                'completed'
            );

            return {
                started: true,
                processedCount,
                failedCount,
                totalCount: exportPlan.length,
            };
        } catch (error) {
            const errorMessage =
                error && typeof error === 'object' && 'message' in error
                    ? String(error.message)
                    : String(error);

            patchImageExporterState(
                {
                    inProgress: false,
                    processedCount,
                    failedCount,
                    finishedAt: Date.now(),
                    lastProgressAt: Date.now(),
                    errorMessage,
                },
                'failed'
            );

            throw error;
        }
    }
}

export function onImageExporterRuntimeUpdated(handler) {
    if (typeof handler !== 'function') {
        return () => {};
    }

    ensureImageExporterState();
    return subscribeRootWindowEvent(RUNTIME_EVENT_NAME, handler);
}

export function ensureImageExporterRuntime() {
    return ensureRootWindowStateValue(ROOT_RUNTIME_KEY, () => new ImageExporterRuntime());
}
