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
    const locked = previous.filter(
        (box) => imageRegionLock(box) !== 'none' || box.lockedText !== undefined
    );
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
    const protectedBoxes = locked.map((box) => {
        if (
            box.geometryLocked !== false &&
            !(box.lockedText !== undefined && imageRegionLock(box) === 'none')
        )
            return box;
        const match = detected.find((candidate) => overlap(box, candidate));
        return match ? { ...box, polygon: match.polygon } : box;
    });
    return [
        ...protectedBoxes,
        ...detected.filter((box) => !protectedBoxes.some((other) => overlap(box, other))),
    ];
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
            !box.geometryLocked &&
            box.lockedText === undefined &&
            detectedText &&
            /^\p{Nd}+(?:\s+\p{Nd}+)*$/u.test(detectedText) &&
            (confidenceLock || (removeNumberOnly && lock === 'none'))
        )
            return [];
        if (
            lock === 'none' &&
            box.lockedText === undefined &&
            !confidenceLock &&
            (correction === null || (!detectedText && !box.translation?.trim()))
        )
            return [];
        return [
            {
                ...region,
                lock,
                detectedText,
                ...(typeof correction === 'string' && detectedText !== box.detectedText?.trim()
                    ? { origin: 'llm' }
                    : {}),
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

export function applyImageOcrDecisions(boxes, delta, options) {
    const keep = new Set(delta.keep);
    const corrections = {
        ...Object.fromEntries(delta.remove.map((id) => [id, null])),
        ...Object.fromEntries(delta.correct.map(({ id, text }) => [id, text])),
    };
    for (const box of boxes) {
        if (!keep.has(box.id)) continue;
        if (!box.detectedText?.trim()) corrections[box.id] = null;
        else if (box.isUnreadable) corrections[box.id] = box.detectedText;
    }
    return applyImageOcrCorrections(boxes, corrections, {
        ...options,
        unreadableIds: new Set(delta.unreadable),
    });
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
    const withText = {
        type: 'object',
        properties: {
            type: { type: 'string', enum: ['text', 'mixed'] },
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
        required: ['type', ...ids.map((id) => 'r' + id), ...(allowAdditions ? ['add'] : [])],
        additionalProperties: false,
    };
    return {
        anyOf: [
            {
                type: 'object',
                properties: { type: { type: 'string', const: 'image-only' } },
                required: ['type'],
                additionalProperties: false,
            },
            withText,
        ],
    };
}

export function parseImageCorrection(text, ids, allowAdditions) {
    const response = StreamJsonParser.parseObjectStrict(
        text.trim().replace(/^```(?:json)?\s*|\s*```$/gi, '')
    );
    if (response.type === 'image-only') return { type: 'image-only' };
    if (response.type !== 'text' && response.type !== 'mixed')
        throw new Error('Invalid OCR image type');
    const expected = new Set(ids.map((id) => 'r' + id));
    const unexpected = Object.keys(response).filter(
        (key) => key !== 'type' && !(allowAdditions && key === 'add') && !expected.has(key)
    );
    if (unexpected.length)
        throw new Error('Unexpected OCR response keys: ' + unexpected.join(', '));
    if (allowAdditions && !Array.isArray(response.add)) throw new Error('Invalid OCR add array');
    const result = {
        type: response.type,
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
