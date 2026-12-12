import { StreamJsonParser } from '../translate-engines/ai-engine/StreamJsonParser.js';
import { imagePolygon } from './ImageTranslationGeometry.js';

export function imageRegionLock(box) {
    return box.lock ?? (box.isLocked ? 'full' : 'none');
}

export function buildPaddleRegions(
    { polygons, scores, texts, textScores },
    width,
    height,
    minScore,
    previous = []
) {
    const locked = previous.filter((box) => imageRegionLock(box) !== 'none');
    let nextId = previous.reduce((max, box) => Math.max(max, box.id), 0) + 1;
    const detected = polygons.flatMap((points, index) => {
        if (!Number.isFinite(scores[index]) || scores[index] < minScore) return [];
        try {
            const polygon = imagePolygon(points, width, height);
            const detectedText = texts[index]?.trim() || '';
            return [
                {
                    id: nextId++,
                    polygon,
                    origin: 'paddle',
                    lock: 'none',
                    confidence: scores[index],
                    textConfidence: textScores[index],
                    detectedText,
                    isUnreadable:
                        !detectedText ||
                        !Number.isFinite(textScores[index]) ||
                        textScores[index] < minScore,
                },
            ];
        } catch {
            return [];
        }
    });
    const overlap = (left, right) =>
        [0, 1].every((axis) => {
            const a = left.polygon.map((point) => point[axis]);
            const b = right.polygon.map((point) => point[axis]);
            const span = Math.max(...a) - Math.min(...a);
            const common =
                Math.min(Math.max(...a), Math.max(...b)) - Math.max(Math.min(...a), Math.min(...b));
            return common >= span * 0.65 && common >= (Math.max(...b) - Math.min(...b)) * 0.65;
        });
    return [...locked, ...detected.filter((box) => !locked.some((other) => overlap(box, other)))];
}

export function applyImageOcrCorrections(
    boxes,
    corrections,
    { lockedThreshold, removeNumberOnly, unreadableIds = new Set() }
) {
    if (!corrections || typeof corrections !== 'object' || Array.isArray(corrections))
        throw new Error('The OCR review must return an object keyed by region ID');
    const ids = new Set(boxes.map(({ id }) => String(id)));
    for (const [id, value] of Object.entries(corrections)) {
        if (!ids.has(id) || (value !== null && typeof value !== 'string'))
            throw new Error('Invalid OCR correction for region ' + id);
    }
    return boxes.flatMap((box) => {
        const lock = imageRegionLock(box);
        const { isLocked, ...region } = box;
        if (lock === 'full') return [{ ...region, lock, review: false }];
        const confidenceLock = Number.isFinite(box.confidence) && box.confidence > lockedThreshold;
        const correction = corrections[box.id];
        const detectedText =
            typeof correction === 'string' ? correction.trim() : box.detectedText?.trim();
        if (
            detectedText &&
            /^\p{Nd}+(?:\s+\p{Nd}+)*$/u.test(detectedText) &&
            (confidenceLock || (removeNumberOnly && lock === 'none'))
        )
            return [];
        if (
            lock === 'none' &&
            !confidenceLock &&
            (correction === null || (!detectedText && !box.translation?.trim()))
        )
            return [];
        return [
            {
                ...region,
                lock,
                detectedText,
                review: false,
                isUnreadable:
                    correction === null ||
                    unreadableIds.has(box.id) ||
                    !detectedText ||
                    (correction === undefined && Boolean(box.isUnreadable)),
            },
        ];
    });
}

export function renderOcrReviewSheet(document, image, boxes) {
    const columns = Math.min(3, boxes.length);
    const cellWidth = 304;
    const cellHeight = 118;
    const canvas = document.createElement('canvas');
    canvas.width = columns * cellWidth;
    canvas.height = Math.ceil(boxes.length / columns) * cellHeight;
    const context = canvas.getContext('2d');
    context.fillStyle = '#eeeeee';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.font = 'bold 16px sans-serif';
    const width = image.naturalWidth || image.width;
    const height = image.naturalHeight || image.height;
    boxes.forEach(({ id, polygon }, index) => {
        const xs = polygon.map(([x]) => x);
        const ys = polygon.map(([, y]) => y);
        const left = Math.max(0, Math.floor(Math.min(...xs)) - 4);
        const top = Math.max(0, Math.floor(Math.min(...ys)) - 4);
        const w = Math.min(width, Math.ceil(Math.max(...xs)) + 4) - left;
        const h = Math.min(height, Math.ceil(Math.max(...ys)) + 4) - top;
        const x = (index % columns) * cellWidth + 4;
        const y = Math.floor(index / columns) * cellHeight;
        const scale = Math.min((cellWidth - 8) / w, (cellHeight - 24) / h);
        context.fillStyle = '#111111';
        context.fillText('Region ' + id, x, y + 18);
        context.fillStyle = '#ff00ff';
        context.fillRect(x, y + 23, w * scale, h * scale);
        context.drawImage(image, left, top, w, h, x, y + 23, w * scale, h * scale);
    });
    try {
        return canvas.toDataURL('image/png');
    } finally {
        canvas.width = canvas.height = 0;
    }
}
export function imageCorrectionSchema(ids, allowAdditions) {
    const decision = {
        type: 'object',
        additionalProperties: false,
        required: ['action', 'text'],
        properties: {
            action: { type: 'string', enum: ['keep', 'unreadable', 'remove', 'correct'] },
            text: { type: 'string' },
        },
    };
    return {
        type: 'object',
        properties: {
            ...Object.fromEntries(ids.map((id) => ['r' + id, decision])),
            ...(allowAdditions
                ? {
                      add: {
                          type: 'array',
                          items: {
                              type: 'object',
                              additionalProperties: false,
                              required: ['text', 'bbox'],
                              properties: {
                                  text: { type: 'string' },
                                  bbox: {
                                      type: 'array',
                                      minItems: 4,
                                      maxItems: 4,
                                      items: { type: 'number', minimum: 0, maximum: 1000 },
                                  },
                              },
                          },
                      },
                  }
                : {}),
        },
        required: [...ids.map((id) => 'r' + id), ...(allowAdditions ? ['add'] : [])],
        additionalProperties: false,
    };
}

export function parseImageCorrection(text, ids, allowAdditions) {
    const response = StreamJsonParser.parseObjectStrict(
        text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')
    );
    const expected = new Set(ids.map((id) => 'r' + id));
    const unexpected = Object.keys(response).filter(
        (key) => !(allowAdditions && key === 'add') && !expected.has(key)
    );
    if (unexpected.length)
        throw new Error('Unexpected OCR response keys: ' + unexpected.join(', '));
    if (allowAdditions && !Array.isArray(response.add)) throw new Error('Invalid OCR add array');
    const result = {
        keep: [],
        unreadable: [],
        remove: [],
        correct: [],
        add: allowAdditions ? response.add : [],
    };
    for (const id of ids) {
        const row = response['r' + id];
        if (!row) throw new Error('OCR review omitted region ' + id);
        const { action, text } = row;
        if (
            typeof text !== 'string' ||
            Object.keys(row).length !== 2 ||
            !['keep', 'unreadable', 'remove', 'correct'].includes(action) ||
            (action === 'correct' && !text.trim())
        )
            throw new Error('Invalid OCR decision for region ' + id);
        if (action === 'correct') result.correct.push({ id, text });
        else result[action].push(id);
    }
    if (
        result.add.some(
            (entry) =>
                !entry ||
                Object.keys(entry).length !== 2 ||
                typeof entry.text !== 'string' ||
                !Array.isArray(entry.bbox)
        )
    )
        throw new Error('OCR additions must contain source text and a bounding box');
    return result;
}

export function rectangleOverlaps(polygon, bounds) {
    let clipped = polygon;
    for (const [axis, edge, sign] of [
        [0, bounds[0], 1],
        [1, bounds[1], 1],
        [0, bounds[2], -1],
        [1, bounds[3], -1],
    ]) {
        clipped = clipped.flatMap((point, index, vertices) => {
            const previous = vertices[(index + vertices.length - 1) % vertices.length];
            const inside = (point[axis] - edge) * sign >= 0;
            const wasInside = (previous[axis] - edge) * sign >= 0;
            if (inside === wasInside) return inside ? [point] : [];
            const ratio = (edge - previous[axis]) / (point[axis] - previous[axis]);
            const cross = previous.map(
                (value, dimension) => value + ratio * (point[dimension] - value)
            );
            return inside ? [cross, point] : [cross];
        });
    }
    const doubleArea = clipped.reduce((sum, [x, y], i) => {
        const [u, v] = clipped[(i + 1) % clipped.length];
        return sum + x * v - y * u;
    }, 0);
    return Math.abs(doubleArea) > 1e-6;
}

export function addMissingOcrRegions(reviewed, additions, original, width, height) {
    const result = [...reviewed];
    let id = original.reduce((max, box) => Math.max(max, box.id), 0);
    for (const entry of additions) {
        const text = typeof entry?.text === 'string' ? entry.text.trim() : '';
        const characters = text.match(/[\p{L}\p{N}]/gu) ?? [];
        const singleIdeograph =
            characters.length === 1 && /^\p{Unified_Ideograph}$/u.test(characters[0]);
        const bbox = entry?.bbox;
        if (
            (characters.length < 2 && !singleIdeograph) ||
            /^\p{Nd}+(?:\s+\p{Nd}+)*$/u.test(text) ||
            !Array.isArray(bbox) ||
            bbox.length !== 4 ||
            !bbox.every((value) => Number.isFinite(value) && value >= 0 && value <= 1000)
        )
            continue;
        const [left, top, right, bottom] = bbox.map(
            (value, index) => (value * (index % 2 ? height : width)) / 1000
        );
        if (
            right <= left ||
            bottom <= top ||
            result.some((box) => rectangleOverlaps(box.polygon, [left, top, right, bottom]))
        )
            continue;
        result.push({
            id: ++id,
            origin: 'llm',
            lock: 'none',
            shape: 'rectangle',
            detectedText: text,
            polygon: [
                [left, top],
                [right, top],
                [right, bottom],
                [left, bottom],
            ],
        });
    }
    return result;
}
