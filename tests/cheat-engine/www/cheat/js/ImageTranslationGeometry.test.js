import { addMissingOcrRegions, applyImageOcrCorrections, applyImageOcrDecisions, buildPaddleRegions, imageCorrectionSchema, parseImageCorrection } from '../../../../../cheat-engine/www/cheat/js/ImageOcrReview.js';
import { describe, expect, it } from 'vitest';
import {
    imagePolygon,
    paintImageRegionOutlines,
    normalizeImageOutlineWidth,
    hasDistinctImageTranslation,
    pickImageRegion,
    resizeImageRectangle,
    paintTranslatedImageRegions,
    spineSectionRotation,
} from '../../../../../cheat-engine/www/cheat/js/ImageTranslationGeometry.js';

const polygon = [
    [10, 10],
    [50, 10],
    [50, 30],
    [10, 30],
];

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

describe('rectangle editing', () => {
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
        translate() {},
        rotate() {},
        fillRect() {
            calls.push('background');
        },
        clearRect() {
            calls.push('erase');
        },
        measureText(text) {
            return { width: text.length * 50 };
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
    expect(parseFloat(context.font.slice(5))).toBeCloseTo(17.6, 2);

    const lines = [];
    const angles = [];
    context.rotate = (angle) => angles.push(angle);
    context.fillText = (text, x, y) => lines.push({ text, x, y });
    paintTranslatedImageRegions(context, [
        { polygon, detectedText: 'original', translation: 'First line\r\nSecond line' },
    ]);
    expect(lines.map(({ text }) => text)).toEqual(['First line', 'Second line']);
    expect(lines[0].x).toBe(lines[1].x);
    expect(lines[0].y).toBeLessThan(lines[1].y);
    expect((lines[0].y + lines[1].y) / 2).toBe(0);

    const wide = [[0, 0], [300, 0], [300, 60], [0, 60]];
    const sentence = 'A reasonably long sentence can use the available space';
    lines.length = 0;
    paintTranslatedImageRegions(context, [{ polygon: wide, detectedText: 'original', translation: sentence }]);
    expect(lines.length).toBeGreaterThan(1);
    expect(lines.map(({ text }) => text).join(' ')).toBe(sentence);
    expect(parseFloat(context.font.slice(5))).toBeGreaterThan(16);

    const tall = [[0, 0], [30, 0], [30, 90], [0, 90]];
    lines.length = 0;
    paintTranslatedImageRegions(context, [{ polygon: tall, detectedText: 'original', translation: 'Telephone' }]);
    expect(angles.at(-1)).toBeCloseTo(Math.PI / 2);
    expect(lines.map(({ text }) => text)).toEqual(['Telephone']);

    const slope = Math.PI / 6;
    const tilted = wide.map(([x, y]) => [x * Math.cos(slope) - y * Math.sin(slope), x * Math.sin(slope) + y * Math.cos(slope)]);
    paintTranslatedImageRegions(context, [{ polygon: tilted, detectedText: 'original', translation: sentence }]);
    expect(angles.at(-1)).toBeCloseTo(slope);

    const verticalButton = [[1808, 604], [1886, 604], [1886, 852], [1808, 852]];
    paintTranslatedImageRegions(context, [
        {
            polygon: verticalButton,
            spineSection: '1798,497,467,112,90',
            detectedText: 'アイテム',
            translation: 'Item',
        },
    ]);
    expect(angles.at(-1)).toBeCloseTo(-Math.PI / 2);

    const horizontalAt180 = [[0, 0], [300, 0], [300, 60], [0, 60]];
    paintTranslatedImageRegions(context, [
        {
            polygon: horizontalAt180,
            spineSection: '0,0,300,60,180',
            detectedText: 'アイテム',
            translation: 'Item',
        },
    ]);
    expect(angles.at(-1)).toBeCloseTo(-Math.PI);

    paintTranslatedImageRegions(context, [
        {
            polygon: verticalButton,
            spineSection: '1798,497,467,112,270',
            detectedText: 'アイテム',
            translation: 'Item',
        },
    ]);
    expect(angles.at(-1)).toBeCloseTo((-3 * Math.PI) / 2);

    const cx = 100;
    const cy = 100;
    const slanted90 = wide.map(([x, y]) => {
        const dx = x - 150;
        const dy = y - 30;
        const ux = dx * Math.cos(slope) - dy * Math.sin(slope);
        const uy = dx * Math.sin(slope) + dy * Math.cos(slope);
        return [cx + uy, cy - ux];
    });
    paintTranslatedImageRegions(context, [
        {
            polygon: slanted90,
            spineRotation: 90,
            detectedText: 'アイテム',
            translation: 'Item',
        },
    ]);
    expect(angles.at(-1)).toBeCloseTo(slope - Math.PI / 2);

    const nearSquare = [[0, 0], [100, 0], [100, 100], [0, 100]];
    paintTranslatedImageRegions(context, [
        {
            polygon: nearSquare,
            spineRotation: 90,
            detectedText: '攻',
            translation: 'Attack',
        },
    ]);
    expect(angles.at(-1)).toBeCloseTo(-Math.PI / 2);

    expect(spineSectionRotation({ spineSection: '1798,497,467,112,90' })).toBe(90);
    expect(
        spineSectionRotation(
            { polygon: verticalButton },
            { '1798,497,467,112,90': { complete: true } }
        )
    ).toBe(90);
    expect(
        spineSectionRotation(
            { polygon: [[10, 10], [20, 10], [20, 20], [10, 20]] },
            { '1798,497,467,112,90': { complete: true } }
        )
    ).toBe(0);
    // Extending outside a rotated section still matches that section by overlap.
    expect(
        spineSectionRotation(
            { polygon: [[1750, 490], [1920, 490], [1920, 990], [1750, 990]] },
            { '1798,497,467,112,90': { complete: true } }
        )
    ).toBe(90);
    // Straddling two sections picks the one with the largest overlap area.
    expect(
        spineSectionRotation(
            { polygon: [[1790, 490], [1920, 490], [1920, 900], [1790, 900]] },
            {
                '1790,490,40,40,0': { complete: true },
                '1798,497,467,112,90': { complete: true },
            }
        )
    ).toBe(90);
    expect(spineSectionRotation({ polygon: nearSquare })).toBe(0);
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

    it('draws outlines without rasterizing region IDs', () => {
        let outlines = 0;
        const context = {
            beginPath() {}, moveTo() {}, lineTo() {}, closePath() {},
            stroke() { outlines++; },
        };
        paintImageRegionOutlines(context, [right, left]);
        expect(outlines).toBe(2);
    });
});

it('defaults the image outline to 12 px and honors a configured width', () => {
    expect(normalizeImageOutlineWidth(undefined)).toBe(12);
    expect(normalizeImageOutlineWidth('')).toBe(12);
    expect(normalizeImageOutlineWidth(3.5)).toBe(3.5);
    expect(normalizeImageOutlineWidth(30)).toBe(12);
});


it('applies the score threshold separately to detection and text recognition', () => {
    const boxes = buildPaddleRegions({
        polygons: [polygon, polygon, polygon],
        scores: [0.64, 0.9, 0.93],
        texts: ['removed', 'uncertain', 'readable'],
        textScores: [0.99, 0.64, 0.97],
    }, 100, 100, 0.65);
    expect(boxes).toHaveLength(2);
    expect(boxes[0]).toMatchObject({ detectedText: 'uncertain', confidence: 0.9, textConfidence: 0.64, isUnreadable: true });
    expect(boxes[1]).toMatchObject({ detectedText: 'readable', isUnreadable: false });
});

it('applies corrections by fixed ID while enforcing each lock and removing protected number-only OCR', () => {
    const box = (id, lock, detectedText, rest) => ({ id, lock, polygon, detectedText, ...rest });
    const boxes = [
        box(1, 'none', 'art'),
        box(2, 'geometry', 'typo', { isUnreadable: true }),
        box(3, 'full', 'confirmed'),
        box(4, 'none', '12', { confidence: 0.95 }),
        box(5, 'geometry', 'guess'),
        box(6, 'none', 'menu', { confidence: 0.95 }),
    ];
    const options = { lockedThreshold: 0.9, removeNumberOnly: false };
    const result = applyImageOcrCorrections(boxes, { 6: null, 5: null, 3: 'wrong', 2: 'fixed', 1: null }, options);
    expect(result.map(({ id }) => id)).toEqual([2, 3, 5, 6]);
    expect(result[0]).toMatchObject({ polygon, lock: 'geometry', detectedText: 'fixed', isUnreadable: false, origin: 'llm' });
    expect(result[1].detectedText).toBe('confirmed');
    expect(result[2].isUnreadable).toBe(true);
    expect(result[3]).toMatchObject({ lock: 'none', isUnreadable: true });
    expect(() => applyImageOcrCorrections(boxes, { 999: 'bad ID' }, options)).toThrow('Invalid OCR correction');
});

it('normalizes empty keep decisions without losing the other OCR corrections', () => {
    const boxes = [
        { id: 1, lock: 'none', detectedText: '', isUnreadable: true, translation: 'old' },
        { id: 2, lock: 'geometry', detectedText: ' ' },
        { id: 3, lock: 'none', detectedText: '', confidence: 0.95 },
        { id: 4, lock: 'none', detectedText: 'Menu', isUnreadable: true },
        { id: 5, lock: 'none', detectedText: 'typo' },
        { id: 6, lock: 'none', detectedText: 'art' },
        { id: 7, lock: 'full', detectedText: 'locked' },
        { id: 8, lock: 'none', detectedText: 'guess' },
        { id: 9, lock: 'none', detectedText: '', lockedText: 'manual' },
    ];
    const delta = parseImageCorrection(JSON.stringify({
        type: 'mixed',
        r1: { action: 'keep', text: '' },
        r2: { action: 'keep', text: '' },
        r3: { action: 'keep', text: '' },
        r4: { action: 'keep', text: '' },
        r5: { action: 'correct', text: 'fixed' },
        r6: { action: 'remove', text: '' },
        r8: { action: 'unreadable', text: '' },
        r9: { action: 'keep', text: '' },
    }), [1, 2, 3, 4, 5, 6, 8, 9], false);
    const result = applyImageOcrDecisions(boxes, delta, { lockedThreshold: 0.9, removeNumberOnly: false });
    expect(result.map(({ id }) => id)).toEqual([2, 3, 4, 5, 7, 8, 9]);
    expect(result[0]).toMatchObject({ lock: 'geometry', detectedText: '', isUnreadable: true });
    expect(result[1]).toMatchObject({ confidence: 0.95, isUnreadable: true });
    expect(result[2]).toMatchObject({ detectedText: 'Menu', isUnreadable: false });
    expect(result[3]).toMatchObject({ detectedText: 'fixed', origin: 'llm', isUnreadable: false });
    expect(result[4]).toMatchObject({ lock: 'full', detectedText: 'locked' });
    expect(result[5]).toMatchObject({ detectedText: 'guess', isUnreadable: true });
    expect(result[6]).toMatchObject({ lockedText: 'manual', isUnreadable: true });
});

it('adds missed OCR regions only in free space or where a region was removed', () => {
    const original = [
        { id: 4, polygon: [[10, 10], [50, 10], [50, 30], [10, 30]] },
        { id: 9, polygon: [[60, 10], [90, 10], [90, 30], [60, 30]] },
    ];
    const adds = [
        { text: 'overlap', bbox: [200, 150, 400, 250] },
        { text: 'replaces removed region', bbox: [600, 100, 900, 300] },
        { text: 'duplicate', bbox: [630, 110, 890, 290] },
        { text: 'touching edge', bbox: [100, 300, 500, 450] },
        { text: '123', bbox: [300, 500, 500, 600] },
        { text: '※ A!', bbox: [300, 600, 500, 700] },
        { text: 'は', bbox: [300, 700, 500, 800] },
        { text: '?!', bbox: [300, 800, 500, 900] },
        { text: '火', bbox: [300, 600, 500, 700] },
        { text: '水！', bbox: [300, 700, 500, 800] },
    ];
    expect(addMissingOcrRegions(original.slice(0, 1), adds, original, 100, 100)
        .map(({ id, detectedText }) => [id, detectedText]))
        .toEqual([[4, undefined], [10, 'replaces removed region'], [11, 'touching edge'], [12, '火'], [13, '水！']]);
    expect(() => parseImageCorrection('{"type":"mixed","kbase":[]}', [4], true)).toThrow('Unexpected OCR response keys: kbase');
});

it('requires a decision for every OCR region and drops empty unlocked results', () => {
    const empty = '{"type":"text"}';
    const [imageOnly, withText] = imageCorrectionSchema([17], false).anyOf;
    expect(Object.keys(imageOnly.properties)).toEqual(['type']);
    expect(imageOnly.properties.type.const).toBe('image-only');
    expect(Object.keys(withText.properties)).toEqual(['type', 'r17']);
    expect(imageCorrectionSchema([17], true).anyOf[1].required).toEqual(['type', 'r17', 'add']);
    expect(parseImageCorrection('{"type":"image-only","r17":{},"add":[]}', [17], true)).toEqual({ type: 'image-only' });
    expect(() => parseImageCorrection('{"type":"unknown"}', [17], false)).toThrow('Invalid OCR image type');
    expect(() => parseImageCorrection('{"type":"mixed","add":[]}', [17], false)).toThrow('Unexpected OCR response keys: add');
    expect(() => parseImageCorrection(empty, [17], false)).toThrow('omitted region 17');
    expect(parseImageCorrection('{"type":"text","r17":{"action":"remove","text":""}}', [17], false).remove).toEqual([17]);
    expect(() => parseImageCorrection('{"type":"mixed","r17":{"action":"keep","text":""},"r17":{"action":"remove","text":""}}', [17], false))
        .toThrow('duplicate_key');
    const boxes = [
        { id: 17, lock: 'none', detectedText: ' ', confidence: 0.75 },
        { id: 18, lock: 'geometry', detectedText: '' },
        { id: 19, lock: 'none', detectedText: 'guess', confidence: 0.76 },
    ];
    const result = applyImageOcrCorrections(boxes, {}, {
        lockedThreshold: 0.9, removeNumberOnly: false, unreadableIds: new Set([17, 18, 19]),
    });
    expect(result.map(({ id }) => id)).toEqual([18, 19]);
    expect(result[1]).toMatchObject({ detectedText: 'guess', isUnreadable: true });
});
