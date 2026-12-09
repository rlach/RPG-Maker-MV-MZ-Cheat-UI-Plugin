export function imagePolygon(value, width, height, normalized = false) {
    if (!Array.isArray(value) || value.length !== 4)
        throw new Error('Expected four polygon vertices');
    const points = value.map((point) => {
        if (
            !Array.isArray(point) ||
            point.length !== 2 ||
            !point.every(Number.isFinite) ||
            point[0] < 0 ||
            point[1] < 0 ||
            point[0] > (normalized ? 1000 : width) ||
            point[1] > (normalized ? 1000 : height)
        ) {
            throw new Error('Polygon vertex is outside the image');
        }
        return normalized ? [(point[0] * width) / 1000, (point[1] * height) / 1000] : point;
    });
    const area = points.reduce((sum, [x, y], i) => {
        const [nextX, nextY] = points[(i + 1) % points.length];
        return sum + x * nextY - y * nextX;
    }, 0);
    if (!area) throw new Error('Polygon must enclose an area');
    return points;
}

function reviewGeometry(bbox, width, height) {
    if (!Array.isArray(bbox) || bbox.length !== 4) {
        throw new Error('Expected four polygon vertices or [xMin, yMin, xMax, yMax]');
    }
    if (!bbox.every(Number.isFinite)) {
        return { polygon: imagePolygon(bbox, width, height, true) };
    }
    const [left, top, right, bottom] = bbox;
    if (left >= right || top >= bottom)
        throw new Error('Rectangle bounds must increase on both axes');
    return {
        shape: 'rectangle',
        polygon: imagePolygon(
            [
                [left, top],
                [right, top],
                [right, bottom],
                [left, bottom],
            ],
            width,
            height,
            true
        ),
    };
}

export function mergeImageReview(text, boxes, width, height) {
    const response = JSON.parse(text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, ''));
    const rows = Array.isArray(response) ? response : response?.regions;
    if (!Array.isArray(rows)) throw new Error('The vision response must be a JSON array');
    const existing = new Map(boxes.map((box) => [box.id, box]));
    const seen = new Set();
    const reviewed = rows.flatMap((row) => {
        if (!Number.isSafeInteger(row?.id) || row.id < 1 || seen.has(row.id)) {
            throw new Error('The vision response contains an invalid or repeated ID');
        }
        seen.add(row.id);
        const box = existing.get(row.id);
        const source = typeof row.detectedText === 'string' ? row.detectedText.trim() : null;
        const translation = typeof row.translation === 'string' ? row.translation.trim() : null;
        const unreadable =
            row.isUnreadable === true ||
            ((translation === '' || row.translation == null) &&
                source !== null &&
                [...source].length < 3);
        if (row.isError === true && box && !box.isLocked) return [];
        if (unreadable || (box?.isLocked && row.isError === true)) {
            if (!box)
                return [
                    {
                        id: row.id,
                        ...reviewGeometry(row.bbox, width, height),
                        origin: 'llm',
                        isUnreadable: true,
                    },
                ];
            return [
                {
                    ...box,
                    ...(source && !box.detectedText ? { detectedText: row.detectedText } : {}),
                    review: false,
                    isUnreadable: true,
                },
            ];
        }
        if (
            typeof row.detectedText !== 'string' ||
            !row.detectedText.trim() ||
            typeof row.translation !== 'string' ||
            !row.translation.trim()
        ) {
            throw new Error('The vision response is missing source text or translation');
        }
        return [
            {
                id: row.id,
                ...(box ? { polygon: box.polygon } : reviewGeometry(row.bbox, width, height)),
                ...(box?.shape ? { shape: box.shape } : {}),
                ...(box?.isLocked ? { isLocked: true } : {}),
                ...(box?.origin ? { origin: box.origin } : !box ? { origin: 'llm' } : {}),
                ...(Number.isFinite(box?.confidence) ? { confidence: box.confidence } : {}),
                ...(Number.isInteger(box?.confidenceSample)
                    ? { confidenceSample: box.confidenceSample }
                    : {}),
                detectedText: row.detectedText,
                translation: row.translation,
            },
        ];
    });
    if (boxes.some(({ id }) => !seen.has(id)))
        throw new Error('The vision response omitted existing IDs');
    return reviewed;
}

export function resizeImageRectangle(rectangle, vertex, [x, y], width, height) {
    const opposite = (vertex + 2) % 4;
    const [ox, oy] = rectangle[opposite];
    const neighbors = [(opposite + 1) % 4, (opposite + 3) % 4];
    const axes = neighbors.map((index) => {
        const [nx, ny] = rectangle[index];
        const length = Math.hypot(nx - ox, ny - oy);
        const ux = (nx - ox) / length;
        const uy = (ny - oy) / length;
        const resizedLength = Math.max(Math.min(length, 1), (x - ox) * ux + (y - oy) * uy);
        return [ux * resizedLength, uy * resizedLength];
    });
    const resized = rectangle.map((_, index) => {
        if (index === opposite) return [ox, oy];
        if (index === vertex) return [ox + axes[0][0] + axes[1][0], oy + axes[0][1] + axes[1][1]];
        const [dx, dy] = axes[neighbors.indexOf(index)];
        return [ox + dx, oy + dy];
    });
    let factor = 1;
    resized.forEach(([px, py], index) => {
        const [startX, startY] = rectangle[index];
        if (px < 0 || px > width)
            factor = Math.min(factor, ((px < 0 ? 0 : width) - startX) / (px - startX));
        if (py < 0 || py > height)
            factor = Math.min(factor, ((py < 0 ? 0 : height) - startY) / (py - startY));
    });
    return rectangle.map(([px, py], index) => [
        Math.min(width, Math.max(0, px + (resized[index][0] - px) * factor)),
        Math.min(height, Math.max(0, py + (resized[index][1] - py) * factor)),
    ]);
}

function tracePolygon(context, polygon) {
    context.beginPath();
    polygon.forEach(([x, y], i) => (i ? context.lineTo(x, y) : context.moveTo(x, y)));
    context.closePath();
}

export function pickImageRegion(context, boxes, selected, x, y) {
    const containsPoint = ({ polygon }) => {
        tracePolygon(context, polygon);
        return context.isPointInPath(x, y);
    };
    if (selected && containsPoint(selected)) return selected;
    return [...boxes].reverse().find(containsPoint);
}

export function paintNumberedImageRegions(
    context,
    boxes,
    { selectedId, translucent = false, warningThreshold = null } = {}
) {
    for (const { id, polygon } of boxes) {
        tracePolygon(context, polygon);
        const hue = (155 + id * 137.508) % 360;
        context.fillStyle = translucent
            ? 'hsla(' + hue + ', 70%, 48%, 0.18)'
            : 'hsl(' + hue + ', 38%, 18%)';
        context.fill();
    }
    for (const { id, polygon } of boxes) {
        tracePolygon(context, polygon);
        context.strokeStyle = 'hsl(' + ((155 + id * 137.508) % 360) + ', 88%, 74%)';
        context.lineWidth = id === selectedId ? 5 : 2;
        context.stroke();
    }
    for (const { id, polygon, isLocked, confidence, origin } of boxes) {
        const x = polygon.reduce((sum, point) => sum + point[0], 0) / polygon.length;
        const y = polygon.reduce((sum, point) => sum + point[1], 0) / polygon.length;
        context.font = 'bold 16px sans-serif';
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillStyle = '#101419';
        const warning =
            Number.isFinite(confidence) &&
            warningThreshold !== null &&
            confidence < warningThreshold;
        const badges = translucent
            ? (isLocked ? ' 🔒' : '') + (origin === 'llm' ? ' 🤖' : '') + (warning ? ' ⚠️' : '')
            : '';
        const label = String(id) + badges;
        const width = context.measureText(label).width + 6;
        context.fillRect(x - width / 2, y - 10, width, 20);
        context.fillStyle = 'hsl(' + ((155 + id * 137.508) % 360) + ', 88%, 74%)';
        context.fillText(label, x, y);
    }
}

export function hasDistinctImageTranslation({ detectedText, translation, isUnreadable }) {
    return Boolean(
        !isUnreadable &&
        translation?.trim() &&
        translation.trim().toLowerCase() !== detectedText?.trim().toLowerCase()
    );
}

export const DEFAULT_IMAGE_REPLACEMENT_STYLE = 'outline';
export const DEFAULT_IMAGE_OUTLINE_WIDTH = 12;

export function normalizeImageOutlineWidth(value) {
    const width = Number(value);
    return value == null || value === '' || !Number.isFinite(width)
        ? DEFAULT_IMAGE_OUTLINE_WIDTH
        : Math.min(12, Math.max(0.5, width));
}

export function paintTranslatedImageRegions(
    context,
    boxes,
    mode = DEFAULT_IMAGE_REPLACEMENT_STYLE,
    outlineWidth
) {
    for (const box of boxes) {
        if (!hasDistinctImageTranslation(box)) continue;
        const { polygon, translation } = box;
        const xs = polygon.map(([x]) => x);
        const ys = polygon.map(([, y]) => y);
        const left = Math.min(...xs);
        const top = Math.min(...ys);
        const width = Math.max(...xs) - left;
        const height = Math.max(...ys) - top;
        context.save();
        tracePolygon(context, polygon);
        context.clip();
        if (mode === 'erase') context.clearRect(left, top, width, height);
        else if (mode !== 'outline') {
            context.fillStyle = 'rgba(0, 0, 0, 0.72)';
            context.fillRect(left, top, width, height);
        }
        const initialSize = Math.max(1, Math.min(42, height * 0.72));
        context.font = 'bold ' + initialSize + 'px sans-serif';
        const textWidth = context.measureText(translation).width;
        if (textWidth > width * 0.94) {
            context.font = 'bold ' + (initialSize * width * 0.94) / textWidth + 'px sans-serif';
        }
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.lineWidth = mode === 'outline' ? normalizeImageOutlineWidth(outlineWidth) : 2;
        context.strokeStyle = mode === 'outline' ? 'rgba(0, 0, 0, 0.55)' : '#111';
        context.lineJoin = 'round';
        context.fillStyle = '#fff';
        context.strokeText(translation, left + width / 2, top + height / 2);
        context.fillText(translation, left + width / 2, top + height / 2);
        context.restore();
    }
}

export function describeImageReviewRegions(boxes, width, height) {
    return boxes.map(({ id, isLocked, polygon }) => {
        const [x, y] = polygon.reduce(([sumX, sumY], [px, py]) => [sumX + px, sumY + py], [0, 0]);
        return {
            id,
            isLocked: isLocked === true,
            center: [
                Math.round((x * 1000) / (width * polygon.length)),
                Math.round((y * 1000) / (height * polygon.length)),
            ],
        };
    });
}

export function createImageReviewContactSheet(source, boxes) {
    const maxRegions = 24;
    if (!boxes.length || boxes.length > maxRegions) return null;
    const columns = Math.min(3, boxes.length);
    const cellWidth = 256;
    const cellHeight = 88;
    const margin = 8;
    const titleHeight = 22;
    const sheet = source.ownerDocument.createElement('canvas');
    sheet.width = columns * cellWidth;
    sheet.height = Math.ceil(boxes.length / columns) * cellHeight;
    const context = sheet.getContext('2d');
    context.fillStyle = '#fff';
    context.fillRect(0, 0, sheet.width, sheet.height);
    context.font = 'bold 16px sans-serif';
    context.textBaseline = 'top';
    boxes.forEach(({ id, polygon }, index) => {
        const xs = polygon.map(([x]) => x);
        const ys = polygon.map(([, y]) => y);
        const left = Math.floor(Math.min(...xs));
        const top = Math.floor(Math.min(...ys));
        const width = Math.ceil(Math.max(...xs)) - left;
        const height = Math.ceil(Math.max(...ys)) - top;
        const tileX = (index % columns) * cellWidth + margin;
        const tileY = Math.floor(index / columns) * cellHeight + margin;
        const scale = Math.min(
            (cellWidth - 2 * margin) / width,
            (cellHeight - titleHeight - margin) / height
        );
        context.fillStyle = '#111';
        context.fillText('ID ' + id, tileX, tileY);
        context.drawImage(
            source,
            left,
            top,
            width,
            height,
            tileX,
            tileY + titleHeight,
            width * scale,
            height * scale
        );
    });
    return sheet.toDataURL('image/png');
}
