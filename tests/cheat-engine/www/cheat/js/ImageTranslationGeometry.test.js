import { describe, expect, it } from 'vitest';
import {
    imagePolygon,
    createImageReviewContactSheet,
    describeImageReviewRegions,
    normalizeImageOutlineWidth,
    hasDistinctImageTranslation,
    pickImageRegion,
    resizeImageRectangle,
    mergeImageReview,
    paintTranslatedImageRegions,
} from '../../../../../cheat-engine/www/cheat/js/ImageTranslationGeometry.js';

const polygon = [
    [10, 10],
    [50, 10],
    [50, 30],
    [10, 30],
];

describe('image translation review', () => {
    it('converts polygon axes independently and retains existing geometry', () => {
        const response = JSON.stringify([
            { id: 1, detectedText: 'new source', translation: 'new translation' },
            {
                id: 3,
                detectedText: 'missing text',
                translation: 'found',
                bbox: [
                    [100, 200],
                    [200, 200],
                    [200, 300],
                    [100, 300],
                ],
            },
        ]);
        expect(
            mergeImageReview(response, [{ id: 1, polygon, detectedText: 'old source' }], 1280, 720)
        ).toEqual([
            { id: 1, polygon, detectedText: 'new source', translation: 'new translation' },
            {
                id: 3,
                origin: 'llm',
                polygon: [
                    [128, 144],
                    [256, 144],
                    [256, 216],
                    [128, 216],
                ],
                detectedText: 'missing text',
                translation: 'found',
            },
        ]);
    });

    it('drops rejected regions and keeps an incomplete response retryable', () => {
        const boxes = [{ id: 1, polygon }];
        expect(mergeImageReview('[{"id":1,"isError":true}]', boxes, 100, 100)).toEqual([]);
        expect(() => mergeImageReview('[]', boxes, 100, 100)).toThrow('omitted');
    });

    it('rejects duplicate IDs and invalid polygon coordinates', () => {
        const rejected = { id: 1, isError: true };
        expect(() =>
            mergeImageReview(JSON.stringify([rejected, rejected]), [{ id: 1, polygon }], 100, 100)
        ).toThrow('repeated');
        expect(() => imagePolygon(polygon, 40, 100)).toThrow('outside');
    });
});

describe('image editor and rendering', () => {
    it('skips case-only translations while retaining genuine changes', () => {
        expect(
            hasDistinctImageTranslation({ detectedText: 'LOAD GAME', translation: 'Load Game' })
        ).toBe(false);
        expect(
            hasDistinctImageTranslation({ detectedText: 'ロード', translation: 'Load Game' })
        ).toBe(true);
        expect(hasDistinctImageTranslation({ detectedText: 'LOAD GAME', translation: '' })).toBe(
            false
        );
    });

    it('picks the selected region when both polygons cover the pointer', () => {
        const selected = { id: 1, polygon };
        const topmost = { id: 2, polygon };
        const context = {
            beginPath() {},
            moveTo() {},
            lineTo() {},
            closePath() {},
            isPointInPath() {
                return true;
            },
        };
        expect(pickImageRegion(context, [selected, topmost], selected, 20, 20)).toBe(selected);
        expect(pickImageRegion(context, [selected, topmost], null, 20, 20)).toBe(topmost);
    });
});

describe('confirmed image regions', () => {
    const confirmed = { id: 1, polygon, shape: 'rectangle', isLocked: true, review: true };

    it.each(['isUnreadable', 'isError'])(
        'preserves a confirmed region when the model returns %s',
        (flag) => {
            const box = { ...confirmed, detectedText: 'original', translation: 'saved' };
            const response = JSON.stringify([{ id: 1, [flag]: true }]);
            expect(mergeImageReview(response, [box], 100, 100)).toEqual([
                { ...box, review: false, isUnreadable: true },
            ]);
        }
    );

    it('keeps the lock and shape after successful review', () => {
        const reply = '[{"id":1,"detectedText":"source","translation":"target"}]';
        expect(mergeImageReview(reply, [confirmed], 100, 100)[0]).toMatchObject({
            polygon,
            shape: 'rectangle',
            isLocked: true,
            translation: 'target',
        });
    });

    it('resizes a rectangle from a fixed opposite corner', () => {
        expect(resizeImageRectangle(polygon, 2, [80, 60], 100, 100)).toEqual([
            [10, 10],
            [80, 10],
            [80, 60],
            [10, 60],
        ]);
    });

    it('keeps rotated adjacent sides perpendicular', () => {
        const rotated = [
            [30, 20],
            [50, 40],
            [40, 50],
            [20, 30],
        ];
        const [anchor, right, , left] = resizeImageRectangle(rotated, 2, [55, 74], 100, 100);
        const dot =
            (right[0] - anchor[0]) * (left[0] - anchor[0]) +
            (right[1] - anchor[1]) * (left[1] - anchor[1]);
        expect(anchor).toEqual(rotated[0]);
        expect(dot).toBeCloseTo(0);
    });
});

it('outlines translated glyphs without painting or clearing the region background', () => {
    const calls = [];
    const context = {
        beginPath() {},
        moveTo() {},
        lineTo() {},
        closePath() {},
        clip() {},
        save() {},
        restore() {},
        fillRect() {
            calls.push('background');
        },
        clearRect() {
            calls.push('erase');
        },
        measureText() {
            return { width: 100 };
        },
        strokeText() {
            calls.push(this.strokeStyle);
        },
        fillText(text) {
            calls.push(text);
        },
    };
    paintTranslatedImageRegions(context, [
        { polygon, detectedText: 'original', translation: 'new' },
    ]);
    expect(calls).toEqual(['rgba(0, 0, 0, 0.55)', 'new']);
    expect(context.lineWidth).toBe(12);
    expect(context.font).toBe('bold ' + (14.399999999999999 * 40 * 0.94) / 100 + 'px sans-serif');
});

describe('matching image text to region IDs', () => {
    const right = {
        id: 1,
        polygon: [
            [582, 650],
            [688, 650],
            [688, 673],
            [582, 673],
        ],
    };
    const left = {
        id: 2,
        polygon: [
            [421, 636],
            [554, 636],
            [554, 678],
            [421, 678],
        ],
    };

    it('labels each crop with its actual ID even when ID order differs from reading order', () => {
        const labels = [];
        const crops = [];
        const sheet = {
            getContext: () => ({
                fillRect() {},
                fillText(label) {
                    labels.push(label);
                },
                drawImage(_source, x, y, w, h) {
                    crops.push([x, y, w, h]);
                },
            }),
            toDataURL: () => 'data:image/png;base64,fixture',
        };
        const source = { ownerDocument: { createElement: () => sheet } };
        expect(createImageReviewContactSheet(source, [right, left])).toBe(
            'data:image/png;base64,fixture'
        );
        expect(labels).toEqual(['ID 1', 'ID 2']);
        expect(crops).toEqual([
            [582, 650, 106, 23],
            [421, 636, 133, 42],
        ]);
        expect(describeImageReviewRegions([right, left], 1280, 720)).toEqual([
            { id: 1, isLocked: false, center: [496, 919] },
            { id: 2, isLocked: false, center: [381, 913] },
        ]);
    });

    it('stores the returned text by ID even when response rows come in reverse order', () => {
        const response = JSON.stringify([
            { id: 2, detectedText: 'マシロ', translation: 'Mashiro' },
            { id: 1, detectedText: 'MASHIRO', translation: 'Mashiro' },
        ]);
        expect(mergeImageReview(response, [right, left], 1280, 720)).toEqual([
            { ...left, detectedText: 'マシロ', translation: 'Mashiro' },
            { ...right, detectedText: 'MASHIRO', translation: 'Mashiro' },
        ]);
    });
});

it('defaults the image outline to 12 px and honors a configured width', () => {
    expect(normalizeImageOutlineWidth(undefined)).toBe(12);
    expect(normalizeImageOutlineWidth('')).toBe(12);
    expect(normalizeImageOutlineWidth(3.5)).toBe(3.5);
    expect(normalizeImageOutlineWidth(30)).toBe(12);
});

describe('rectangular bounding boxes from vision', () => {
    const reply = (bbox) =>
        JSON.stringify([{ id: 2, bbox, detectedText: 'text', translation: 'translated' }]);

    it('converts an axis-aligned rectangle to an editable four-point shape', () => {
        expect(mergeImageReview(reply([100, 200, 300, 400]), [], 1280, 720)).toEqual([
            {
                id: 2,
                shape: 'rectangle',
                origin: 'llm',
                polygon: [
                    [128, 144],
                    [384, 144],
                    [384, 288],
                    [128, 288],
                ],
                detectedText: 'text',
                translation: 'translated',
            },
        ]);
    });

    it.each([
        [100, 200, 100, 400],
        [300, 200, 100, 400],
        [100, 400, 300, 200],
    ])('rejects inverted and empty rectangles', (...bbox) =>
        expect(() => mergeImageReview(reply(bbox), [], 1280, 720)).toThrow('increase')
    );

    it('rejects out-of-range rectangle coordinates', () => {
        expect(() => mergeImageReview(reply([100, 200, 1050, 400]), [], 1280, 720)).toThrow(
            'outside'
        );
    });
});

it.each([
    [{ detectedText: '', translation: '' }, true],
    [{ detectedText: 'った', translation: '' }, true],
    [{ detectedText: '𠮷', translation: undefined }, true],
    [{ detectedText: 'った', translation: 'Done' }, false],
])('recognizes unreadable vision responses with empty translations', (fields, unreadable) => {
    const box = {
        id: 1, polygon: [[0, 0], [10, 0], [10, 10], [0, 10]],
        origin: 'paddle', confidence: 0.72,
    };
    const [region] = mergeImageReview(JSON.stringify([{ id: 1, ...fields }]), [box], 20, 20);
    expect(Boolean(region.isUnreadable)).toBe(unreadable);
    expect(region).toMatchObject(box);
});
