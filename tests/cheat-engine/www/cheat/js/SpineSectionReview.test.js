import { expect, it, vi } from 'vitest';
import {
    buildSpineSectionTasks,
    cropSpineSection,
    parseSpineAtlas,
    spineSectionOverlapsDetection,
} from '../../../../../cheat-engine/www/cheat/js/SpineSectionReview.js';

const atlasText = `
page.png
size: 128,128
format: RGBA8888
label
  rotate: true
  xy: 50, 20
  size: 12, 8
label alias
  xy: 50,20
  size: 12,8
  rotate: 90
button
  bounds: 30,32,14,8

other.png
size: 128,128
note
  bounds: 10,20,40,12
`;

it('queues unique packed regions per page regardless of atlas aliases or animation count', () => {
    const pages = parseSpineAtlas(atlasText, 'spines');
    const atlas = { name: 'ui', pages, animations: Array(5000).fill('idle') };
    expect([...buildSpineSectionTasks([atlas, atlas], new Map()).values()].map(({ section }) => section.name))
        .toEqual(['label', 'button', 'note']);

    const entries = new Map([
        ['spines/page', {
            boxes: [],
            spineSections: { '50,20,12,8,90': { complete: true } },
        }],
    ]);
    expect([...buildSpineSectionTasks([atlas], entries).values()].map(({ section }) => section.name))
        .toEqual(['button', 'note']);

    entries.set('spines/other', { boxes: [], cached: false, spineDeleted: true });
    const reloaded = new Map(JSON.parse(JSON.stringify([...entries])));
    expect(buildSpineSectionTasks([atlas], reloaded).size).toBe(0);
});

it('queues a completed section again only when a region in it is marked for review', () => {
    const pages = parseSpineAtlas(atlasText, 'spines');
    const [page] = pages;
    const entries = new Map([[page.key, {
        boxes: [{ spineSection: '30,32,14,8,0', review: true }],
        spineSections: Object.fromEntries([...page.sections.keys()].map((key) => [key, { complete: true }])),
    }]]);
    const [task] = buildSpineSectionTasks([{ name: 'ui', pages: [page] }], entries).values();
    expect(task.section.name).toBe('button');
});

it('unpacks a rotated region and projects reviewed coordinates back onto the texture', () => {
    const ctx = { setTransform: vi.fn(), drawImage: vi.fn() };
    const canvas = { getContext: () => ctx };
    const image = { naturalWidth: 128, naturalHeight: 128 };
    const [page] = parseSpineAtlas(atlasText, 'spines');
    const [section] = page.sections.values();
    const crop = cropSpineSection({ createElement: () => canvas }, image, section);
    expect(canvas).toMatchObject({ width: 12, height: 8 });
    expect(ctx.setTransform).toHaveBeenCalledWith(0, 1, -1, 0, 12, 0);
    expect(ctx.drawImage).toHaveBeenCalledWith(image, 50, 20, 8, 12, 0, 0, 8, 12);
    expect(crop.toAtlas([0, 0])).toEqual([50, 32]);
    expect(crop.fromAtlas(crop.toAtlas([5, 6]))).toEqual([5, 6]);
});
it('selects rotated packed sections when a detected polygon crosses their boundary', () => {
    const [page] = parseSpineAtlas(atlasText, 'spines');
    const [section] = page.sections.values();
    expect(spineSectionOverlapsDetection(section, [])).toBe(false);
    expect(spineSectionOverlapsDetection(section, [[[57, 29], [61, 29], [61, 34], [57, 34]]])).toBe(true);
    expect(spineSectionOverlapsDetection(section, [[[58, 29], [62, 29], [62, 34], [58, 34]]])).toBe(false);
    expect(spineSectionOverlapsDetection(section, [[[59, 20], [61, 20], [61, 23], [59, 23]]])).toBe(false);
});
