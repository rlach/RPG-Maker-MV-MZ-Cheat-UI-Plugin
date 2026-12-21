import { describe, it, expect, vi } from 'vitest';
import {
    editorHandle,
    rectangleBetween,
    transformRegion,
    rotationStem,
} from '../cheat-engine/www/cheat/js/ImageEditorGeometry.js';
const original = rectangleBetween([60, 60], [20, 20]);

describe('image editor', () => {
    it('detects rotation, corners and edges at screen scale', () => {
        expect(rotationStem(original, 0.5)[1]).toEqual([40, 8]);
        expect(editorHandle(original, [40, 8], 0.5).rotate).toBe(true);
        expect(editorHandle(original, [60, 20], 1).vertex).toBe(1);
        expect(editorHandle(original, [40, 20], 1)).toEqual({ edge: 0, cursor: 'ns-resize' });
    });
    it('moves only edge endpoints along the normal and clips to the image', () => {
        expect(transformRegion({ original, start: [40, 20], edge: 0 }, [45, -9], 100, 100)).toEqual(
            [
                [20, 0],
                [60, 0],
                [60, 60],
                [20, 60],
            ]
        );
    });
    it('rotates about the center', () => {
        const rotated = transformRegion(
            { original, start: [40, 0], rotate: true },
            [80, 40],
            100,
            100
        );
        expect(rotated[0][0]).toBeCloseTo(60);
        expect(rotated[0][1]).toBeCloseTo(20);
    });
});
