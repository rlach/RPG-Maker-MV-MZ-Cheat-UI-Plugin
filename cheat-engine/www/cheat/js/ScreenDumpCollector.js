const IMAGE_EXTENSION_PATTERN = /(\.png_|\.rpgmvp|\.png|\.jpe?g|\.webp|\.gif|\.bmp)$/i;
const PIXI_INTERNAL_CACHE_ID_PATTERN = /^pixiId_/i;
const IGNORED_URL_SCHEME_PATTERN = /^(?:data:|blob:|about:|javascript:)/i;

function toPosixPath(value) {
    return String(value || '').replace(/\\/g, '/');
}

function safeDecodePathSegment(segment) {
    try {
        return decodeURIComponent(segment);
    } catch (_err) {
        return segment;
    }
}

function decodeRelativePath(pathText) {
    return pathText
        .split('/')
        .map((segment) => safeDecodePathSegment(segment))
        .join('/');
}

function padNumber(value, width = 2) {
    return String(value).padStart(width, '0');
}

export function formatDumpTimestamp(date = new Date()) {
    const d = date instanceof Date ? date : new Date(date);
    const year = d.getFullYear();
    const month = padNumber(d.getMonth() + 1, 2);
    const day = padNumber(d.getDate(), 2);
    const hours = padNumber(d.getHours(), 2);
    const minutes = padNumber(d.getMinutes(), 2);
    const seconds = padNumber(d.getSeconds(), 2);
    const ms = padNumber(d.getMilliseconds(), 3);
    return `${year}-${month}-${day}_${hours}-${minutes}-${seconds}-${ms}`;
}

function sanitizeExportSegment(segment) {
    const cleaned = String(segment || '')
        .replace(/[<>:"|?*]/g, '_')
        .trim();
    if (!cleaned || cleaned === '.' || cleaned === '..') {
        return '_';
    }
    return cleaned;
}

function buildExternalExportRelativePath(displayPath) {
    const withoutExt = displayPath.replace(IMAGE_EXTENSION_PATTERN, '');
    const safeSegments = withoutExt
        .split('/')
        .filter((segment) => segment !== '' && segment !== '.' && segment !== '..')
        .map(sanitizeExportSegment);

    if (safeSegments.length === 0) {
        return '_external/image.png';
    }
    return `_external/${safeSegments.join('/')}.png`;
}

export function normalizeImageResourceUrl(rawUrl) {
    if (typeof rawUrl !== 'string') {
        return null;
    }

    const trimmed = rawUrl.trim();
    if (!trimmed || IGNORED_URL_SCHEME_PATTERN.test(trimmed)) {
        return null;
    }

    const withoutQuery = trimmed.split(/[?#]/)[0];
    if (!withoutQuery) {
        return null;
    }

    let normalized = toPosixPath(withoutQuery);

    if (/^[a-z][a-z0-9+.-]*:\/\//i.test(normalized)) {
        const wwwImgMatch = normalized.match(/\/www\/(img\/.+)$/i);
        const imgMatch = normalized.match(/\/(img\/.+)$/i);
        const wwwMatch = normalized.match(/\/www\/(.+)$/i);

        if (wwwImgMatch) {
            normalized = wwwImgMatch[1];
        } else if (imgMatch) {
            normalized = imgMatch[1];
        } else if (wwwMatch) {
            normalized = wwwMatch[1];
        } else {
            normalized = normalized
                .replace(/^[a-z][a-z0-9+.-]*:\/\/[^/]*/i, '')
                .replace(/^\/+/, '');
        }
    }

    normalized = normalized.replace(/^(?:\.\/)+/, '').replace(/^\/+/, '');
    normalized = decodeRelativePath(normalized);
    if (!normalized) {
        return null;
    }

    const imgPrefixMatch = normalized.match(/^img\/(.+)$/i);
    if (imgPrefixMatch) {
        const relativeUnderImg = imgPrefixMatch[1];
        const logicalRelativePath = relativeUnderImg.replace(IMAGE_EXTENSION_PATTERN, '');
        const displayPath = `img/${relativeUnderImg}`;
        return {
            key: `img/${logicalRelativePath}`,
            displayPath,
            logicalRelativePath,
            exportRelativePath: `${logicalRelativePath}.png`,
            rawUrl: trimmed,
        };
    }

    return {
        key: normalized,
        displayPath: normalized,
        logicalRelativePath: null,
        exportRelativePath: buildExternalExportRelativePath(normalized),
        rawUrl: trimmed,
    };
}

export function getNodeDisplayName(node) {
    if (!node || typeof node !== 'object') {
        return 'Unknown';
    }

    const ctorName =
        node.constructor && typeof node.constructor.name === 'string' && node.constructor.name
            ? node.constructor.name
            : 'Object';

    if (ctorName === 'Sprite_Picture' && Number.isFinite(node._pictureId)) {
        return `Sprite_Picture#${node._pictureId}`;
    }

    if (
        ctorName === 'Sprite_Character' &&
        node._character &&
        node._character.constructor &&
        node._character.constructor.name
    ) {
        return `Sprite_Character(${node._character.constructor.name})`;
    }

    if (typeof node.name === 'string' && node.name.trim()) {
        return `${ctorName}(${node.name.trim()})`;
    }

    return ctorName;
}

export function isNodeRendered(node) {
    if (!node || typeof node !== 'object') {
        return false;
    }

    // Note: Do NOT reject on node.renderable === false here.
    // In PIXI v2 (RPG Maker MV 1.0-1.2), PIXI.DisplayObject / Container / Stage / Window / Tilemap
    // all have renderable = false by default while their children are still rendered.
    if (node.visible === false) {
        return false;
    }

    if (typeof node.alpha === 'number' && node.alpha <= 0) {
        return false;
    }

    if (node.scale && (node.scale.x === 0 || node.scale.y === 0)) {
        return false;
    }

    if (node._isWindow && typeof node.openness === 'number' && node.openness <= 0) {
        return false;
    }

    return true;
}

function getVisualLeftX(entry) {
    const x = Number.isFinite(entry.x) ? entry.x : 0;
    const width = Number.isFinite(entry.width) && entry.width > 0 ? entry.width : 0;
    const maxWidth =
        Number.isFinite(entry.maxWidth) && entry.maxWidth > 0 && entry.maxWidth < 100000
            ? entry.maxWidth
            : 0;

    if (entry.align === 'right' && maxWidth > 0) {
        return x + maxWidth - width;
    }

    if (entry.align === 'center' && maxWidth > 0) {
        return x + (maxWidth - width) / 2;
    }

    return x;
}

export function pruneClearedTextEntries(entries, rx, ry, rw, rh) {
    if (!Array.isArray(entries) || entries.length === 0) {
        return [];
    }

    const clearRight = rx + rw;
    const clearBottom = ry + rh;

    return entries.filter((entry) => {
        const ex = getVisualLeftX(entry);
        const ey = Number.isFinite(entry.y) ? entry.y : 0;
        const ew = Math.max(Number.isFinite(entry.width) ? entry.width : 0, 1);
        const eh = Math.max(Number.isFinite(entry.lineHeight) ? entry.lineHeight : 16, 1);

        const intersects = ex < clearRight && ex + ew > rx && ey < clearBottom && ey + eh > ry;
        return !intersects;
    });
}

export function coalesceDrawnTextEntries(entries) {
    if (!Array.isArray(entries) || entries.length === 0) {
        return [];
    }

    const prepared = [];
    for (let i = 0; i < entries.length; i++) {
        const entry = entries[i];
        if (!entry || entry.text === undefined || entry.text === null) {
            continue;
        }
        const text = String(entry.text);
        if (text.length === 0) {
            continue;
        }

        const fontSize =
            Number.isFinite(entry.fontSize) && entry.fontSize > 0 ? entry.fontSize : 24;
        const width =
            Number.isFinite(entry.width) && entry.width >= 0
                ? entry.width
                : text.length * fontSize * 0.6;
        const leftX = getVisualLeftX({ ...entry, width });
        const y = Number.isFinite(entry.y) ? entry.y : 0;

        prepared.push({
            text,
            leftX,
            rightX: leftX + width,
            y,
            fontSize,
            order: Number.isFinite(entry.order) ? entry.order : i,
        });
    }

    if (prepared.length === 0) {
        return [];
    }

    prepared.sort((a, b) => {
        if (Math.abs(a.y - b.y) > 4) {
            return a.y - b.y;
        }
        if (Math.abs(a.leftX - b.leftX) > 1) {
            return a.leftX - b.leftX;
        }
        return a.order - b.order;
    });

    const groups = [];
    for (const item of prepared) {
        const prev = groups[groups.length - 1];
        if (!prev) {
            groups.push({
                text: item.text,
                leftX: item.leftX,
                rightX: item.rightX,
                y: item.y,
                fontSize: item.fontSize,
            });
            continue;
        }

        const sameRow = Math.abs(item.y - prev.y) <= 4;
        const gap = item.leftX - prev.rightX;
        const spaceThreshold = Math.max(16, Math.max(prev.fontSize, item.fontSize) * 0.75);

        if (sameRow && gap >= -6 && gap <= 4) {
            prev.text += item.text;
            prev.rightX = Math.max(prev.rightX, item.rightX);
        } else if (sameRow && gap > 4 && gap <= spaceThreshold) {
            const needsSpace = !/\s$/.test(prev.text) && !/^\s/.test(item.text);
            prev.text += (needsSpace ? ' ' : '') + item.text;
            prev.rightX = Math.max(prev.rightX, item.rightX);
        } else {
            groups.push({
                text: item.text,
                leftX: item.leftX,
                rightX: item.rightX,
                y: item.y,
                fontSize: item.fontSize,
            });
        }
    }

    return groups.map((group) => group.text.trim()).filter((text) => text.length > 0);
}

function getBaseTextureSource(baseTexture) {
    if (!baseTexture || typeof baseTexture !== 'object') {
        return null;
    }

    // In PIXI v5+ (RPG Maker MZ), BaseTexture.prototype.source is a getter reading
    // this.resource.source, which throws when this.resource is null (e.g. Sprite._emptyBaseTexture).
    if ('resource' in baseTexture) {
        return baseTexture.resource && typeof baseTexture.resource === 'object'
            ? baseTexture.resource.source || null
            : null;
    }

    try {
        return baseTexture.source || null;
    } catch (_err) {
        return null;
    }
}

function collectRawUrlsFromBaseTexture(baseTexture) {
    const urls = [];
    if (!baseTexture || typeof baseTexture !== 'object') {
        return urls;
    }

    if (typeof baseTexture.imageUrl === 'string') {
        urls.push(baseTexture.imageUrl);
    }

    if (baseTexture.resource && typeof baseTexture.resource === 'object') {
        if (typeof baseTexture.resource.url === 'string') {
            urls.push(baseTexture.resource.url);
        }
    }

    const source = getBaseTextureSource(baseTexture);
    if (source && typeof source === 'object') {
        if (typeof source.currentSrc === 'string') {
            urls.push(source.currentSrc);
        }
        if (typeof source.src === 'string') {
            urls.push(source.src);
        }
    }

    if (urls.length === 0 && Array.isArray(baseTexture.textureCacheIds)) {
        for (const id of baseTexture.textureCacheIds) {
            if (typeof id === 'string' && !PIXI_INTERNAL_CACHE_ID_PATTERN.test(id)) {
                urls.push(id);
            }
        }
    }

    return urls;
}

function getBaseTextureCanvas(texture) {
    const candidate = getBaseTextureSource(texture && texture.baseTexture);
    if (candidate && typeof candidate.getContext === 'function') {
        return candidate;
    }
    return null;
}

function getBaseTextureDrawableSource(texture) {
    return getBaseTextureSource(texture && texture.baseTexture);
}

function safeReadNumericDimensions(node) {
    if (!node || typeof node !== 'object') {
        return null;
    }

    if (typeof node._width === 'number' && typeof node._height === 'number') {
        return { width: node._width, height: node._height };
    }

    try {
        const width = node.width;
        const height = node.height;
        if (typeof width === 'number' && typeof height === 'number') {
            return { width, height };
        }
    } catch (_err) {
        return null;
    }

    return null;
}

function isNonEmptySpriteTexture(node) {
    if (!node || typeof node !== 'object') {
        return false;
    }

    if (!node.bitmap && !node.texture) {
        return false;
    }

    // TilingSprite uses its own width/height rather than texture.frame for display bounds.
    if (node.tilePosition) {
        const dims = safeReadNumericDimensions(node);
        return dims ? dims.width > 0 && dims.height > 0 : true;
    }

    if (
        node._frame &&
        typeof node._frame.width === 'number' &&
        typeof node._frame.height === 'number'
    ) {
        return node._frame.width > 0 && node._frame.height > 0;
    }

    const frame = node.texture && node.texture.frame;
    if (frame && typeof frame.width === 'number' && typeof frame.height === 'number') {
        return frame.width > 0 && frame.height > 0;
    }

    if (
        node.bitmap &&
        typeof node.bitmap.width === 'number' &&
        typeof node.bitmap.height === 'number'
    ) {
        return node.bitmap.width > 0 && node.bitmap.height > 0;
    }

    return true;
}

export function collectCurrentScreenSnapshot({
    stage,
    bitmapMetaMap = null,
    canvasMetaMap = null,
    sceneName = '',
    makerName = '',
    mapId = null,
    mapName = '',
    timestamp = null,
} = {}) {
    const visitedNodes = new Set();
    const visitedTextBitmaps = new Set();
    const visitedTextCanvases = new Set();
    const imageMap = new Map();
    const textSections = [];

    const recordImage = (rawUrl, sourceName, liveRef = null) => {
        const normalized = normalizeImageResourceUrl(rawUrl);
        if (!normalized) {
            return;
        }

        const existing = imageMap.get(normalized.key);
        if (existing) {
            if (sourceName && !existing.sources.includes(sourceName)) {
                existing.sources.push(sourceName);
            }
            if (!existing.liveBitmap && liveRef && liveRef.bitmap) {
                existing.liveBitmap = liveRef.bitmap;
            }
            if (!existing.liveSource && liveRef && liveRef.source) {
                existing.liveSource = liveRef.source;
            }
            return;
        }

        imageMap.set(normalized.key, {
            key: normalized.key,
            displayPath: normalized.displayPath,
            logicalRelativePath: normalized.logicalRelativePath,
            exportRelativePath: normalized.exportRelativePath,
            rawUrl: normalized.rawUrl,
            sources: sourceName ? [sourceName] : [],
            liveBitmap: liveRef && liveRef.bitmap ? liveRef.bitmap : null,
            liveSource: liveRef && liveRef.source ? liveRef.source : null,
        });
    };

    const recordTexts = (containerName, lines) => {
        if (!Array.isArray(lines) || lines.length === 0) {
            return;
        }
        textSections.push({
            container: containerName,
            lines,
        });
    };

    const inspectBitmapImages = (bitmap, sourceName) => {
        if (!bitmap || typeof bitmap !== 'object') {
            return;
        }

        const directUrl =
            (typeof bitmap._url === 'string' && bitmap._url) ||
            (typeof bitmap.url === 'string' && bitmap.url) ||
            '';
        if (directUrl) {
            recordImage(directUrl, sourceName, { bitmap });
        } else if (bitmap._image && typeof bitmap._image.src === 'string') {
            recordImage(bitmap._image.src, sourceName, { bitmap, source: bitmap._image });
        }

        const bitmapMeta = bitmapMetaMap && bitmapMetaMap.get(bitmap);
        if (bitmapMeta && bitmapMeta.blittedImages) {
            for (const blittedUrl of bitmapMeta.blittedImages) {
                recordImage(blittedUrl, `${sourceName} (blt)`);
            }
        }

        const canvas = bitmap._canvas || null;
        const canvasMeta = canvas && canvasMetaMap && canvasMetaMap.get(canvas);
        if (canvasMeta && canvasMeta.drawnImages) {
            for (const drawnUrl of canvasMeta.drawnImages) {
                recordImage(drawnUrl, `${sourceName} (canvas)`);
            }
        }
    };

    const inspectBitmapTexts = (bitmap, containerName) => {
        if (!bitmap || typeof bitmap !== 'object' || visitedTextBitmaps.has(bitmap)) {
            return;
        }
        visitedTextBitmaps.add(bitmap);

        const combinedEntries = [];
        const bitmapMeta = bitmapMetaMap && bitmapMetaMap.get(bitmap);
        if (bitmapMeta && Array.isArray(bitmapMeta.texts)) {
            combinedEntries.push(...bitmapMeta.texts);
        }

        const canvas = bitmap._canvas || null;
        if (canvas && !visitedTextCanvases.has(canvas)) {
            visitedTextCanvases.add(canvas);
            const canvasMeta = canvasMetaMap && canvasMetaMap.get(canvas);
            if (canvasMeta && Array.isArray(canvasMeta.texts)) {
                combinedEntries.push(...canvasMeta.texts);
            }
        }

        const lines = coalesceDrawnTextEntries(combinedEntries);
        recordTexts(containerName, lines);
    };

    const inspectTexture = (texture, sourceName, containerName) => {
        if (!texture || typeof texture !== 'object') {
            return;
        }

        const drawableSource = getBaseTextureDrawableSource(texture);
        const rawUrls = collectRawUrlsFromBaseTexture(texture.baseTexture);
        if (rawUrls.length === 0 && Array.isArray(texture.textureCacheIds)) {
            for (const id of texture.textureCacheIds) {
                if (typeof id === 'string' && !PIXI_INTERNAL_CACHE_ID_PATTERN.test(id)) {
                    rawUrls.push(id);
                }
            }
        }

        for (const rawUrl of rawUrls) {
            recordImage(rawUrl, sourceName, { source: drawableSource });
        }

        const canvas = getBaseTextureCanvas(texture);
        if (canvas) {
            const canvasMeta = canvasMetaMap && canvasMetaMap.get(canvas);
            if (canvasMeta && canvasMeta.drawnImages) {
                for (const drawnUrl of canvasMeta.drawnImages) {
                    recordImage(drawnUrl, `${sourceName} (canvas)`);
                }
            }
            if (!visitedTextCanvases.has(canvas)) {
                visitedTextCanvases.add(canvas);
                if (canvasMeta && Array.isArray(canvasMeta.texts)) {
                    recordTexts(containerName, coalesceDrawnTextEntries(canvasMeta.texts));
                }
            }
        }
    };

    const walk = (node, nearestContainerName) => {
        if (!isNodeRendered(node) || visitedNodes.has(node)) {
            return;
        }
        visitedNodes.add(node);

        const nodeName = getNodeDisplayName(node);
        const effectiveContainer =
            node._isWindow ||
            nodeName.startsWith('Window_') ||
            nodeName.startsWith('Sprite_') ||
            nodeName === 'Text' ||
            nodeName === 'BitmapText'
                ? nodeName
                : nearestContainerName || nodeName;

        // 1. PIXI.Text / PIXI.BitmapText direct text property
        if (node.renderable !== false && typeof node.text === 'string' && node.text.trim()) {
            const lines = node.text
                .split(/\r?\n/)
                .map((line) => line.trim())
                .filter((line) => line.length > 0);
            recordTexts(effectiveContainer, lines);
        }

        // 2. RPG Maker Window properties
        if (node._isWindow) {
            const hasVisibleFrameOrBack = typeof node.opacity !== 'number' || node.opacity > 0;
            if (hasVisibleFrameOrBack && node.windowskin) {
                inspectBitmapImages(node.windowskin, `${nodeName}.windowskin`);
            }

            const hasVisibleContents =
                typeof node.contentsOpacity !== 'number' || node.contentsOpacity > 0;
            if (hasVisibleContents) {
                if (node.contents) {
                    inspectBitmapImages(node.contents, `${nodeName}.contents`);
                    inspectBitmapTexts(node.contents, nodeName);
                }
                if (node.contentsBack) {
                    inspectBitmapImages(node.contentsBack, `${nodeName}.contentsBack`);
                    inspectBitmapTexts(node.contentsBack, nodeName);
                }
            }
        }

        // 3. Tilemap / ShaderTilemap bitmaps array (MV: bitmaps, MZ: _bitmaps)
        const tilemapBitmaps = Array.isArray(node.bitmaps)
            ? node.bitmaps
            : Array.isArray(node._bitmaps)
              ? node._bitmaps
              : null;
        if (tilemapBitmaps) {
            for (const tileBitmap of tilemapBitmaps) {
                inspectBitmapImages(tileBitmap, nodeName);
            }
        }

        // 4. Sprite / TilingSprite bitmap & raw PIXI.Sprite / Mesh texture
        if (
            node.renderable !== false &&
            (node.bitmap || node.texture) &&
            isNonEmptySpriteTexture(node)
        ) {
            if (node.bitmap) {
                inspectBitmapImages(node.bitmap, effectiveContainer);
                inspectBitmapTexts(node.bitmap, effectiveContainer);
            }
            if (node.texture) {
                inspectTexture(node.texture, effectiveContainer, effectiveContainer);
            }
        }

        // 5. Traverse children
        if (Array.isArray(node.children)) {
            for (const child of node.children) {
                walk(child, effectiveContainer);
            }
        }
    };

    if (stage) {
        walk(stage, getNodeDisplayName(stage));
    }

    const totalTextLines = textSections.reduce((sum, section) => sum + section.lines.length, 0);

    return {
        timestamp: timestamp || formatDumpTimestamp(),
        makerName: String(makerName || ''),
        sceneName: String(sceneName || (stage ? getNodeDisplayName(stage) : '')),
        mapId: Number.isFinite(mapId) && mapId > 0 ? mapId : null,
        mapName: String(mapName || ''),
        images: Array.from(imageMap.values()),
        textSections,
        totalTextLines,
    };
}

export function formatScreenDumpText(snapshot) {
    const lines = [];
    lines.push('=== SCREEN DUMP ===');
    lines.push(`Timestamp: ${snapshot.timestamp || ''}`);
    if (snapshot.makerName) {
        lines.push(`Engine: RPG Maker ${snapshot.makerName}`);
    }
    if (snapshot.sceneName) {
        lines.push(`Scene: ${snapshot.sceneName}`);
    }
    if (snapshot.mapId) {
        const mapSuffix = snapshot.mapName ? ` (${snapshot.mapName})` : '';
        lines.push(`Map: #${snapshot.mapId}${mapSuffix}`);
    }

    const images = Array.isArray(snapshot.images) ? snapshot.images : [];
    lines.push('');
    lines.push(`=== RENDERED IMAGES (${images.length}) ===`);
    if (images.length === 0) {
        lines.push('(none)');
    } else {
        for (const image of images) {
            const sourceTag =
                Array.isArray(image.sources) && image.sources.length > 0
                    ? `  [${image.sources.join(', ')}]`
                    : '';
            lines.push(`${image.displayPath}${sourceTag}`);
        }
    }

    const textSections = Array.isArray(snapshot.textSections) ? snapshot.textSections : [];
    const totalTextLines = Number.isFinite(snapshot.totalTextLines)
        ? snapshot.totalTextLines
        : textSections.reduce((sum, section) => sum + section.lines.length, 0);
    lines.push('');
    lines.push(`=== RENDERED TEXTS (${totalTextLines}) ===`);
    if (textSections.length === 0) {
        lines.push('(none)');
    } else {
        for (const section of textSections) {
            lines.push(`[${section.container}]`);
            for (const textLine of section.lines) {
                lines.push(`  ${textLine}`);
            }
        }
    }

    return `${lines.join('\n')}\n`;
}
