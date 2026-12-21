import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import { ConfirmDialog } from '../../../../../cheat-engine/www/cheat/js/DialogHelper.js';
import { describe, expect, it, vi } from 'vitest';
import {
    buildImageCacheTree,
    ImageCachePanel,
    ImageTranslationPanel,
} from '../../../../../cheat-engine/www/cheat/panels/ImageTranslationPanel.js';

const cacheStore = vi.hoisted(() => ({
    settings: {},
    entries: new Map([
        ['pictures/menu', { inCache: true, width: 100, height: 100, boxes: [{ id: 1 }, { id: 2, translation: 'Selected' }] }],
    ]),
}));

vi.mock(
    '../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslationRuntime.js',
    () => ({
        ensureTranslationRuntime: () => ({ targetLang: 'en' }),
    })
);
vi.mock('../../../../../cheat-engine/www/cheat/js/ImageTranslationRuntime.js', () => ({
    IMAGE_TRANSLATION_EVENT: 'image-translation',
    DEFAULT_IMAGE_LOCKED_THRESHOLD: 0.9,
    ensureImageTranslationRuntime: () => ({
        status: { running: false },
        pendingImageCounts: () => ({
            byFolder: new Map([['pictures', 4], ['animations', 2], ['', 1]]),
            selectable: new Map([['pictures', 3], ['animations', 2], ['', 1]]),
            alwaysIncluded: 1,
        }),
        store: () => cacheStore,
        saveSettings: (store, settings) => {
            store.settings = settings;
        },
        defaultPython: () => 'python',
        isImageBusy: () => false,
        saveImageEdits: (store, key, record) => store.entries.set(key, record),
        resolveImageBoxes: (store, record) =>
            record.boxes.map((box) => ({
                ...box,
                translation: store.translation ?? box.translation,
            })),
        resolveImageTranslation: (store, box) => store.translation ?? box.translation,
        setImageAccepted: (store, key, record, accepted) =>
            store.entries.set(key, { ...record, accepted }),
        listCachedImages: () => ['pictures/menu'],
        preview: () => 'data:image/png;base64,fixture',
    }),
}));
vi.mock('../../../../../cheat-engine/www/cheat/js/RootWindowState.js', () => ({
    subscribeRootWindowEvent: () => () => {},
    getRootWindow: () => ({ Image: class {} }),
}));
vi.mock('../../../../../cheat-engine/www/cheat/js/ImageExporterRuntime.js', () => ({
    onImageExporterRuntimeUpdated: () => () => {},
}));
vi.mock('../../../../../cheat-engine/www/cheat/js/TranslateCacheRuntime.js', () => ({
    onTranslateCacheRuntimeChanged: () => () => {},
}));
vi.mock('../../../../../cheat-engine/www/cheat/js/ScreenDumpRuntime.js', () => ({
    ensureScreenDumpRuntime: () => ({
        listImageFolders: () => ['pictures', 'system', 'battlebacks1', 'animations'],
    }),
}));

describe('image cache lifecycle', () => {
    it('restores the expanded folder, image and region after reopening the panel', async () => {
        const bundle = readFileSync(
            new URL('../../../../../cheat-engine/www/cheat/libs/vue.js', import.meta.url),
            'utf8'
        );
        const context = { console };
        runInNewContext(bundle, context);
        const renderer = context.Vue.createRenderer({
            insert: () => {},
            createComment: () => ({}),
            remove: () => {},
        });
        const errors = [];
        const mount = (component = ImageCachePanel, props) => {
            const app = renderer.createApp({ ...component, render: () => null }, props);
            app.config.errorHandler = (error) => errors.push(error);
            return { app, panel: app.mount({}) };
        };
        const first = mount();
        expect(first.panel.cachedKeys).toEqual(['pictures/menu']);
        expect(first.panel.selectedBox).toBeUndefined();
        first.panel.selectRow({ folder: true, key: 'pictures' });
        first.panel.selectRow({ key: 'pictures/menu' });
        expect(first.panel.selectedId).toBe(1);
        first.panel.swipeMode = true;
        first.panel.selectRow({ key: 'pictures/menu' });
        expect(first.panel.selectedId).toBeNull();
        expect(first.panel.group).toEqual([]);
        first.panel.selectBox(2);
        expect(first.panel.selectedId).toBe(2);
        first.panel.swipeMode = false;
        first.panel.selectRow({ key: 'pictures/menu' });
        expect(first.panel.selectedId).toBe(1);
        const states = [];
        const stop = context.Vue.watchEffect(() => {
            states.push([Boolean(first.panel.sourcePreview), first.panel.drag?.polygon[1][0]]);
        });
        first.panel.sourcePreview = {};
        await context.Vue.nextTick();
        first.panel.drag = {
            draft: 'rectangle',
            polygon: [
                [0, 0],
                [10, 0],
            ],
        };
        await context.Vue.nextTick();
        first.panel.drag.polygon = [
            [0, 0],
            [60, 0],
        ];
        await context.Vue.nextTick();
        first.panel.drag = null;
        await context.Vue.nextTick();
        stop();
        expect(states).toEqual([
            [false, undefined],
            [true, undefined],
            [true, 10],
            [true, 60],
            [true, undefined],
        ]);
        first.panel.sourcePreview = null;
        first.panel.selectBox(2);
        first.panel.viewMode = 'preview';
        first.panel.warningThreshold = '0,75';
        for (let index = 0; index < 12; index++) first.panel.rememberUndo({ index });
        expect(first.panel.undoHistory.map(({ index }) => index)).toEqual([
            2, 3, 4, 5, 6, 7, 8, 9, 10, 11,
        ]);
        first.app.unmount();

        const reopened = mount(ImageCachePanel, { imageRequest: { key: 'pictures/menu' } });
        expect([...reopened.panel.expanded]).toEqual(['pictures']);
        expect(reopened.panel.selectedKey).toBe('pictures/menu');
        expect(reopened.panel.selectedId).toBe(2);
        expect(reopened.panel.translationDraft).toBe('Selected');
        cacheStore.translation = 'Shared';
        reopened.panel.sharedCacheRevision++;
        expect(reopened.panel.selectedTranslation).toBe('Shared');
        await context.Vue.nextTick();
        expect(reopened.panel.translationDraft).toBe('Shared');
        cacheStore.translation = undefined;
        reopened.panel.sharedCacheRevision++;
        await context.Vue.nextTick();
        expect(reopened.panel.viewMode).toBe('preview');
        expect(reopened.panel.warningLimit).toBe(0.75);
        expect(reopened.panel.undoHistory).toHaveLength(10);
        reopened.panel.stepConfidence('warningThreshold', 1);
        expect(reopened.panel.warningThreshold).toBe('0.76');
        reopened.panel.stepConfidence('warningThreshold', -1);
        expect(reopened.panel.warningThreshold).toBe('0.75');
        reopened.panel.undoHistory = [];
        const record = cacheStore.entries.get('pictures/menu');
        const unreadableBox = {
            id: 2,
            translation: 'Selected',
            origin: 'llm',
            isUnreadable: true,
            confidence: 0.93,
            detectedText: 'Menu',
        };
        expect(reopened.panel.boxOptions[0].title).toBe('#1 · (empty key)');
        reopened.panel.llmCreatedOnly = true;
        expect(reopened.panel.rows).toEqual([]);
        cacheStore.entries.set('pictures/menu', {
            ...record,
            boxes: [record.boxes[0], unreadableBox],
        });
        reopened.panel.revision++;
        expect(reopened.panel.rows.map(({ key }) => key)).toEqual(['pictures', 'pictures/menu']);
        expect(reopened.panel.boxOptions[1].title).toBe('#2 🤖 · 0.93 · Menu');
        reopened.panel.llmCreatedOnly = false;
        reopened.panel.saveTranslation();
        expect(reopened.panel.selectedBox.isUnreadable).toBe(true);
        reopened.panel.translationDraft = 'T';
        reopened.panel.translationDraft = 'Translated';
        reopened.panel.saveTranslation();
        expect(reopened.panel.selectedBox).toMatchObject({
            translation: 'Translated',
            isUnreadable: false,
            lock: 'geometry',
        });
        expect(reopened.panel.undoHistory).toHaveLength(1);
        await reopened.panel.undo();
        expect(reopened.panel.selectedBox).toEqual(unreadableBox);
        expect(reopened.panel.translationDraft).toBe('Selected');

        reopened.panel.acceptanceFilter = 'accepted';
        expect(reopened.panel.rows).toEqual([]);
        reopened.panel.setAccepted(true);
        expect(reopened.panel.isImageAccepted('pictures/menu')).toBe(true);
        expect(reopened.panel.rows.map(({ key }) => key)).toEqual(['pictures', 'pictures/menu']);
        reopened.panel.acceptanceFilter = 'pending';
        expect(reopened.panel.rows).toEqual([]);
        reopened.panel.setAccepted(false);
        expect(reopened.panel.isImageAccepted('pictures/menu')).toBe(false);
        expect(reopened.panel.rows.map(({ key }) => key)).toEqual(['pictures', 'pictures/menu']);

        reopened.panel.imageSearch = 'mEn';
        expect(reopened.panel.rows.map(({ key }) => key)).toEqual(['pictures', 'pictures/menu']);
        reopened.panel.toggleBulkMode();
        reopened.panel.setBulkSelection('pictures/menu', true);
        reopened.panel.imageSearch = 'missing';
        expect(reopened.panel.rows).toEqual([]);
        expect([...reopened.panel.bulkSelection]).toEqual(['pictures/menu']);
        reopened.panel.toggleBulkMode();
        expect(reopened.panel.bulkSelection.size).toBe(0);
        expect(reopened.panel.bulkMode).toBe(false);
        reopened.panel.expanded.clear();
        reopened.panel.openRequestedImage();
        expect(reopened.panel.selectedKey).toBe('pictures/menu');
        expect(reopened.panel.imageSearch).toBe('');
        expect(reopened.panel.expanded.has('pictures')).toBe(true);
        reopened.panel.openRequestedImage();
        expect(reopened.panel.selectedKey).toBe('pictures/menu');
        reopened.panel.selectRow({ key: 'pictures/another' });
        expect(reopened.panel.undoHistory).toEqual([]);
        expect(reopened.panel.viewMode).toBe('preview');
        expect(errors).toEqual([]);
        reopened.app.unmount();

        const translation = mount(ImageTranslationPanel);
        expect(translation.panel.selectedFolders).toEqual(['pictures', '']);
        await vi.waitFor(() => expect(translation.panel.pendingTotal).toBe(5));
        expect(translation.panel.countedFolders.map(({ title }) => title)).toEqual([
            'pictures (4)', 'system (0)', 'battlebacks1 (0)', 'animations (2)', 'Images directly in img (1)',
        ]);
        translation.panel.saveFolderSelection(['animations']);
        expect(translation.panel.pendingTotal).toBe(3);
        translation.app.unmount();
        const restored = mount(ImageTranslationPanel);
        expect(restored.panel.selectedFolders).toEqual(['animations']);
        restored.panel.saveFolderSelection([]);
        restored.app.unmount();
        const empty = mount(ImageTranslationPanel);
        expect(empty.panel.selectedFolders).toEqual([]);
        expect(errors).toEqual([]);
        empty.app.unmount();
    });
});

it('renders large flat folders as collapsed name ranges and expands one range at a time', () => {
    const keys = Array.from({ length: 1082 }, (_, index) => 'pictures/FLAG_' + (index + 1));
    const cacheTree = buildImageCacheTree([
        ...keys.reverse(),
        'pictures/nested/menu',
        'system/HUD',
    ]);
    const expanded = new Set(['pictures', 'pictures/nested']);
    const rows = () =>
        ImageCachePanel.computed.rows.call({
            cacheTree,
            isRowExpanded: ({ key }) => expanded.has(key),
        });
    const collapsed = rows();
    const groups = collapsed.filter(({ folder, count }) => folder && count <= 50 && count > 1);
    expect(groups).toHaveLength(22);
    expect(groups[0]).toMatchObject({ name: 'FLAG_1 – FLAG_50', count: 50 });
    expect(groups[21]).toMatchObject({ name: 'FLAG_1051 – FLAG_1082', count: 32 });
    expect(collapsed[0]).toMatchObject({ name: 'pictures', count: 1083 });
    expect(collapsed.filter(({ folder }) => !folder).map(({ key }) => key)).toEqual([
        'pictures/nested/menu',
    ]);

    expanded.add(groups[0].key);
    expect(rows().filter(({ folder }) => !folder)).toHaveLength(51);
    expect(rows().some(({ key }) => key === 'pictures/FLAG_51')).toBe(false);
});

it('handles Ctrl+Z in every editor tool and after deleting the last image', () => {
    const undo = vi.fn();
    const panel = { undo, undoHistory: [{}], imageBusy: false, tool: 'p', current: null };
    const trigger = (overrides = {}) => {
        const event = {
            key: 'z',
            ctrlKey: true,
            preventDefault: vi.fn(),
            stopPropagation: vi.fn(),
            ...overrides,
        };
        ImageCachePanel.methods.handleRegionShortcut.call(panel, event);
        return event;
    };
    const event = trigger();
    expect(undo).toHaveBeenCalledOnce();
    expect(event.preventDefault).toHaveBeenCalledOnce();
    expect(event.stopPropagation).toHaveBeenCalledOnce();

    trigger({ repeat: true });
    trigger({ ctrlKey: false });
    trigger({ shiftKey: true });
    trigger({ altKey: true });
    trigger({ target: { closest: () => ({}) } });
    trigger({ target: { isContentEditable: true } });
    panel.imageBusy = true;
    trigger();
    panel.imageBusy = false;
    panel.undoHistory = [];
    trigger();
    expect(undo).toHaveBeenCalledOnce();
});

it('copies a region and pastes its natural size onto a different image', () => {
    const methods = ImageCachePanel.methods;
    const source = {
        id: 2,
        shape: 'rectangle',
        detectedText: 'Menu',
        polygon: [
            [5, 5],
            [25, 5],
            [25, 15],
            [5, 15],
        ],
    };
    const worker = {};
    const event = (key, closest = () => null) => ({
        key,
        ctrlKey: true,
        target: { closest },
        preventDefault: vi.fn(),
        stopPropagation: vi.fn(),
    });
    const copy = event('c');
    methods.handleRegionShortcut.call(
        { worker, selectedBox: source, selectedTranslation: 'Menu text' },
        copy
    );
    expect(copy.preventDefault).toHaveBeenCalledOnce();
    expect(worker.regionClipboard.polygon).not.toBe(source.polygon);
    const editor = {
        worker,
        current: { width: 100, height: 80, boxes: [{ id: 7 }] },
        $refs: { preview: {} },
        regionPointer: { clientX: 70, clientY: 50 },
        pointer: () => [70, 50],
        previewViewport: {
            getBoundingClientRect: () => ({ left: 0, top: 0, right: 100, bottom: 80 }),
        },
        save: vi.fn(),
        selectBox: vi.fn(),
        pasteRegion: methods.pasteRegion,
    };
    const removeBox = vi.fn();
    const deletionEditor = { ...editor, selectedBox: source, removeBox };
    methods.handleRegionShortcut.call(deletionEditor, {
        ...event('Delete', () => ({})),
        ctrlKey: false,
    });
    expect(removeBox).not.toHaveBeenCalled();
    methods.handleRegionShortcut.call(deletionEditor, { ...event('Delete'), ctrlKey: false });
    expect(removeBox).toHaveBeenCalledOnce();
    methods.handleRegionShortcut.call(
        editor,
        event('v', () => ({}))
    );
    expect(editor.save).not.toHaveBeenCalled();
    methods.handleRegionShortcut.call(editor, event('v'));
    expect(editor.save).toHaveBeenCalledWith([
        { id: 7 },
        {
            id: 8,
            shape: 'rectangle',
            detectedText: 'Menu',
            translation: 'Menu text',
            polygon: [
                [60, 45],
                [80, 45],
                [80, 55],
                [60, 55],
            ],
            origin: 'human',
            lock: 'geometry',
            review: false,
            manualOcr: 'done',
        },
    ]);
    expect(editor.selectBox).toHaveBeenCalledWith(8);
    editor.pointer = () => [-1, 150];
    methods.handleRegionShortcut.call(editor, event('v'));
    expect(editor.save.mock.calls.at(-1)[0][1].polygon).toEqual([
        [40, 35],
        [60, 35],
        [60, 45],
        [40, 45],
    ]);
    worker.regionClipboard = { polygon: source.polygon, shape: 'rectangle' };
    methods.handleRegionShortcut.call(editor, event('v'));
    expect(editor.save.mock.calls.at(-1)[0][1]).toMatchObject({
        origin: 'human',
        review: false,
        manualOcr: 'paddle',
    });
});

it('confirms bulk actions with the full selection and clears it after success', () => {
    const store = { language: 'en' };
    const keys = ['pictures/menu', 'pictures/hidden'];
    const panel = {
        runtime: { targetLang: 'en' },
        worker: {
            store: () => store,
            acceptCachedImages: vi.fn(),
            deleteCachedImages: vi.fn(),
        },
        bulkSelection: new Set(keys),
        undoHistory: [{ key: 'pictures/hidden' }, { key: 'pictures/other' }],
        deleteAndSelectNeighbor: ImageCachePanel.methods.deleteAndSelectNeighbor,
        refreshCache: vi.fn(),
    };
    const show = vi.spyOn(ConfirmDialog, 'show').mockImplementation(() => {});
    const confirm = ImageCachePanel.methods.confirmBulkAction;
    try {
        confirm.call(panel, 'accept');
        const accept = show.mock.lastCall[0];
        expect(accept.message).toContain('2 images');
        accept.actions[0].action();
        expect(panel.worker.acceptCachedImages).not.toHaveBeenCalled();
        expect([...panel.bulkSelection]).toEqual(keys);
        accept.actions[1].action();
        expect(panel.worker.acceptCachedImages).toHaveBeenCalledWith(store, keys);
        expect(panel.bulkSelection.size).toBe(0);

        panel.bulkSelection = new Set(keys);
        confirm.call(panel, 'delete');
        const deletion = show.mock.lastCall[0];
        expect(deletion.message).toContain('2 images');
        deletion.actions[1].action();
        expect(panel.worker.deleteCachedImages).toHaveBeenCalledWith(store, keys);
        expect(panel.bulkSelection.size).toBe(0);
        expect(panel.undoHistory).toEqual([{ key: 'pictures/other' }]);
        panel.swipeGroups = { correct: [keys[0]], incorrect: [keys[1]] };
        confirm.call(panel, 'accept', panel.swipeGroups.correct);
        expect(panel.worker.acceptCachedImages).toHaveBeenCalledTimes(1);
        show.mock.lastCall[0].actions[1].action();
        expect(panel.worker.acceptCachedImages).toHaveBeenLastCalledWith(store, [keys[0]]);
        confirm.call(panel, 'delete', panel.swipeGroups.incorrect);
        const pending = show.mock.lastCall[0];
        panel.swipeGroups.incorrect = [];
        pending.actions[1].action();
        expect(panel.worker.deleteCachedImages).toHaveBeenCalledTimes(1);
        panel.swipeGroups.incorrect = [keys[1]];
        confirm.call(panel, 'delete', panel.swipeGroups.incorrect);
        show.mock.lastCall[0].actions[1].action();
        expect(panel.worker.deleteCachedImages).toHaveBeenLastCalledWith(store, [keys[1]]);
    } finally {
        show.mockRestore();
    }
});

it.each([false, true])(
    'deletes folder images with include accepted set to %s',
    (includeAccepted) => {
        const pending = 'pictures/nested/pending';
        const accepted = 'pictures/accepted';
        const outside = 'system/outside';
        const store = {
            language: 'en',
            entries: new Map([
                [pending, {}],
                [accepted, { accepted: true }],
                [outside, {}],
            ]),
        };
        const panel = {
            runtime: { targetLang: 'en' },
            worker: {
                store: () => store,
                listCachedImages: () => [...store.entries.keys()],
                deleteCachedImages: vi.fn(),
            },
            undoHistory: [pending, accepted, outside].map((key) => ({ key })),
            deleteAndSelectNeighbor: (_keys, remove) => remove(),
            refreshCache: vi.fn(),
        };
        const show = vi.spyOn(ConfirmDialog, 'show').mockImplementation(() => {});
        try {
            ImageCachePanel.methods.confirmDeleteFolder.call(panel, { key: 'pictures' });
            const dialog = show.mock.lastCall[0];
            expect(dialog.checkboxLabel).toBe('Also remove accepted images');
            dialog.actions[1].action(undefined, includeAccepted);
            expect(panel.worker.deleteCachedImages).toHaveBeenCalledWith(
                store,
                includeAccepted ? [pending, accepted] : [pending]
            );
            expect(panel.undoHistory.map(({ key }) => key)).toEqual(
                includeAccepted ? [outside] : [accepted, outside]
            );
        } finally {
            show.mockRestore();
        }
    }
);

it.each([
    [['current'], 'next'],
    [['current', 'next'], 'previous'],
    [['previous', 'current', 'next'], ''],
    [['next'], 'current'],
])('selects the nearest surviving image after deleting %j', (keys, expected) => {
    const panel = {
        ...ImageCachePanel.methods,
        expanded: new Set(),
        searchCollapsed: new Set(),
        get cacheTree() {
            return this.rows;
        },
        get cachedKeys() {
            return this.rows.filter(({ folder }) => !folder).map(({ key }) => key);
        },
        rows: [
            { key: 'previous' },
            { key: 'current' },
            { key: 'folder', folder: true },
            { key: 'next' },
        ],
        selectedKey: 'current',
        refreshCache() {},
        selectRow(row, view, preserveHistory) {
            expect(preserveHistory).toBe(true);
            this.selectedKey = row.key;
        },
    };
    ImageCachePanel.methods.deleteAndSelectNeighbor.call(panel, keys, () => {
        panel.rows = panel.rows.filter(({ key }) => !keys.includes(key));
        if (keys.includes(panel.selectedKey)) panel.selectedKey = '';
    });
    expect(panel.selectedKey).toBe(expected);
});

it('keeps collapsed folders in image order and reveals the selected neighbor', () => {
    const scrollIntoView = vi.fn();
    const panel = {
        ...ImageCachePanel.methods,
        cachedKeys: ['icons/TOOL_A', 'pictures/event/C13', 'pictures/event/D01'],
        expanded: new Set(),
        searchCollapsed: new Set(),
        selectedKey: 'pictures/event/C13',
        get cacheTree() {
            return buildImageCacheTree(this.cachedKeys);
        },
        get rows() {
            return ImageCachePanel.computed.rows.call(this);
        },
        refreshCache() {
            this.selectedKey = '';
        },
        selectRow({ key }) {
            this.selectedKey = key;
        },
        $nextTick: (callback) => callback(),
        $refs: { cacheTree: { querySelector: () => ({ scrollIntoView }) } },
    };

    expect(panel.rows.every(({ folder }) => folder)).toBe(true);
    panel.deleteAndSelectNeighbor([panel.selectedKey], () => {
        panel.cachedKeys.splice(1, 1);
    });
    expect(panel.selectedKey).toBe('pictures/event/D01');
    expect([...panel.expanded]).toEqual(['pictures', 'pictures/event']);

    panel.expanded.clear();
    panel.selectNeighbor(-1);
    expect(panel.selectedKey).toBe('icons/TOOL_A');
    expect(panel.expanded.has('icons')).toBe(true);
    panel.selectNeighbor(1);
    expect(panel.selectedKey).toBe('pictures/event/D01');
    expect(panel.rows.some(({ key }) => key === panel.selectedKey)).toBe(true);
    expect(scrollIntoView).toHaveBeenCalledTimes(2);
});

it('reopens the renamed range and selects its new first image after deletion', () => {
    const panel = {
        ...ImageCachePanel.methods,
        cachedKeys: [
            ...Array.from({ length: 52 }, (_, index) => 'pictures/Jinh' + (index + 2)),
            'titles/title01',
        ],
        expanded: new Set(['pictures', '\0pictures/Jinh2', 'titles']),
        searchCollapsed: new Set(),
        selectedKey: 'pictures/Jinh2',
        get cacheTree() {
            return buildImageCacheTree(this.cachedKeys);
        },
        get rows() {
            return ImageCachePanel.computed.rows.call(this);
        },
        refreshCache() {
            this.selectedKey = '';
        },
        selectRow({ key }) {
            this.selectedKey = key;
        },
    };

    panel.deleteAndSelectNeighbor([panel.selectedKey], () => {
        panel.cachedKeys.shift();
    });

    expect(panel.selectedKey).toBe('pictures/Jinh3');
    expect(panel.expanded.has('\0pictures/Jinh3')).toBe(true);
    expect(panel.rows.some(({ key }) => key === panel.selectedKey)).toBe(true);
});

it('zooms around the pointer and resets to fit instead of natural size', () => {
    const { methods, computed } = ImageCachePanel;
    const viewer = {
        imageZoom: 1,
        imagePan: [0, 0],
        current: { width: 1200 },
        previewWidth: 600,
    };
    methods.zoomPreview.call(viewer, 2, [0.25, 0.75]);
    expect(viewer.imagePan).toEqual([-0.25, -0.75]);
    expect(computed.zoomPercent.call(viewer)).toBe(100);
    methods.zoomPreview.call(viewer, 0.25);
    expect(viewer.imagePan).toEqual([0.25, 0.25]);
    methods.resetPreviewZoom.call(viewer);
    expect(viewer.imagePan).toEqual([0, 0]);
    expect(computed.zoomPercent.call(viewer)).toBe(50);
});

it('pastes, moves and deletes a whole selection with one undo per action', async () => {
    const current = { boxes: [], width: 200, height: 200 };
    const panel = {
        ...ImageCachePanel.methods,
        current,
        $refs: {},
        group: [],
        selectedId: null,
        undoHistory: [],
        revision: 0,
        selectedKey: 'menu',
        worker: {
            store: () => ({}),
            resolveImageBoxes: (_, r) => r.boxes,
            saveImageEdits: (_, key, record) => {
                panel.current = record;
            },
        },
    };
    const polygon = [
        [20, 20],
        [60, 20],
        [60, 60],
        [20, 60],
    ];
    panel.pasteRegion([{ polygon }, { polygon: polygon.map(([x, y]) => [x + 50, y]) }]);
    expect(panel.group).toEqual([1, 2]);
    const boxes = panel.current.boxes;
    expect(boxes[1].polygon[0][0] - boxes[0].polygon[0][0]).toBe(50);
    panel.selection = panel.group;
    Object.assign(panel, {
        tool: 'v',
        unit: 1,
        pointer: (e) => e.point,
        hit: () => ({ box: panel.current.boxes[1] }),
    });
    const currentTarget = { ownerDocument: {}, setPointerCapture: vi.fn() };
    panel.beginDrag({ button: 0, currentTarget, point: [125, 100] });
    panel.moveDrag({ point: [135, 115] });
    expect(panel.previewPolygon(boxes[0])[0]).toEqual([65, 95]);
    expect(panel.previewPolygon(boxes[1])[0]).toEqual([115, 95]);
    panel.endDrag({ point: [300, 100] });
    expect(panel.current.boxes.map((b) => b.polygon[1][0])).toEqual([150, 200]);
    expect(panel.group).toEqual([1, 2]);
    expect(panel.undoHistory).toHaveLength(2);
    await panel.undo();
    expect(panel.current.boxes).toEqual(boxes);
    expect(panel.group).toEqual([1, 2]);
    panel.removeBox();
    expect(panel.current.boxes).toEqual([]);
    await panel.undo();
    expect(panel.current.boxes).toEqual(boxes);
    expect(panel.group).toEqual([1, 2]);
    await panel.undo();
    expect(panel.current.boxes).toEqual([]);
});
it('keeps polygon drawing active after completion and clears unfinished points on tool change', () => {
    const panel = {
        ...ImageCachePanel.methods,
        tool: 'p',
        current: { width: 100, height: 100 },
        $refs: {},
        pointer: (e) => e.point,
        addBox: vi.fn(),
    };
    const click = (point) =>
        panel.beginDrag({ point, button: 0, currentTarget: { ownerDocument: {} } });
    for (const p of [
        [0, 0],
        [20, 0],
        [20, 20],
        [0, 20],
        [40, 40],
    ])
        click(p);
    expect(panel.addBox).toHaveBeenCalledOnce();
    expect(panel.polygonPoints).toEqual([[40, 40]]);
    panel.chooseTool('v');
    expect(panel.polygonPoints).toBeNull();
});

it('translates only one image key and respects locked text', async () => {
    const box = { id: 4, detectedText: 'Menu' };
    const batchTranslate = vi.fn().mockResolvedValue({ successes: [{ translated: 'Options' }] });
    const panel = {
        ...ImageCachePanel.methods,
        current: { boxes: [box] },
        runtime: { engine: { batchTranslate } },
        worker: { imageCacheKey: () => 'images:Menu' },
        updateText: vi.fn(),
    };
    await panel.runRegion(box, false);
    expect(batchTranslate).toHaveBeenCalledWith([
        { type: 'images', value: 'Menu', id: 'image_0', cacheKey: 'images:Menu' },
    ]);
    expect(panel.updateText).toHaveBeenCalledWith(box, 'Options');
    await panel.runRegion({ ...box, lockedText: '' }, false);
    expect(batchTranslate).toHaveBeenCalledOnce();
});

it('swipes through undecided images, skips, backtracks, and revises decisions after the last image', () => {
    const store = {
        swipes: new Map([
            ['a', 'incorrect'],
            ['c', 'correct'],
        ]),
    };
    const panel = {
        ...ImageCachePanel.methods,
        cachedKeys: ['a', 'b', 'c', 'd', 'e'],
        selectedKey: 'c',
        bulkMode: true,
        bulkSelection: new Set(['b']),
        worker: {
            store: () => store,
            swipeImage: (_, key, decision) => store.swipes.set(key, decision),
        },
        get swipeDecisions() {
            return store.swipes;
        },
        get cacheTree() {
            return buildImageCacheTree(this.cachedKeys);
        },
        navigateToImage(row) {
            if (row) this.selectedKey = row.key;
        },
        isImageAccepted: (key) => key === 'c',
    };
    const press = (key, options = {}) => {
        const event = { key, preventDefault: vi.fn(), stopPropagation: vi.fn(), ...options };
        panel.handleRegionShortcut(event);
        return event.preventDefault.mock.calls.length;
    };
    panel.toggleSwipeMode();
    expect(panel.bulkMode).toBe(false);
    expect(panel.selectedKey).toBe('b');
    expect(press('ArrowRight', { target: { isContentEditable: true } })).toBe(0);
    press('ArrowRight', { repeat: true });
    expect(store.swipes.has('b')).toBe(false);
    expect(press('ArrowRight')).toBe(1);
    expect(panel.selectedKey).toBe('d');
    press('ArrowDown');
    expect(panel.selectedKey).toBe('e');
    expect(store.swipes.has('d')).toBe(false);
    press('ArrowLeft');
    expect(panel.swipeNotice).toBe(false);
    expect(panel.selectedKey).toBe('d');
    panel.toggleSwipeMode();
    expect(press('ArrowLeft')).toBe(0);
    expect(store.swipes.has('d')).toBe(false);
    panel.toggleSwipeMode();
    expect(panel.selectedKey).toBe('d');
    press('ArrowLeft');
    expect(panel.swipeNotice).toBe(true);
    press('ArrowUp');
    expect(panel.selectedKey).toBe('c');
    press('ArrowDown');
    press('ArrowDown');
    expect(panel.selectedKey).toBe('e');
    press('ArrowRight');
    expect(ImageCachePanel.computed.swipeGroups.call(panel)).toEqual({
        correct: ['b', 'e'],
        incorrect: ['a', 'd'],
    });
    panel.toggleBulkMode();
    expect(panel.swipeMode).toBe(false);
});

it('counts all swiped cached images, including accepted ones and those hidden by filters', () => {
    const panel = {
        cachedKeys: ['a', 'b', 'c', 'd'],
        swipeDecisions: new Map([['a', 'correct'], ['b', 'incorrect'], ['removed', 'correct']]),
        rows: [{ key: 'd' }],
        isImageAccepted: (key) => key === 'a',
    };
    const progress = () => ImageCachePanel.computed.swipeProgress.call(panel);
    expect(progress()).toEqual({ swiped: 2, total: 4, value: 50, percent: 50 });
    panel.swipeDecisions.set('c', 'correct');
    expect(progress()).toEqual({ swiped: 3, total: 4, value: 75, percent: 75 });
    panel.swipeDecisions.set('a', 'incorrect');
    expect(progress().swiped).toBe(3);
    panel.cachedKeys = ['a', 'c'];
    expect(progress()).toEqual({ swiped: 2, total: 2, value: 100, percent: 100 });
    panel.cachedKeys = [];
    expect(progress()).toEqual({ swiped: 0, total: 0, value: 0, percent: 0 });
});

it('wraps from the last image to the first undecided one before announcing completion', () => {
    const panel = {
        ...ImageCachePanel.methods,
        cachedKeys: ['a', 'b', 'c'],
        selectedKey: 'c',
        swipeDecisions: new Map([['a', 'correct']]),
        bulkSelection: new Set(),
        cacheImageFiles: () => ['a', 'b', 'c'].map((key) => ({ key })),
        navigateToImage(row) {
            this.selectedKey = row.key;
        },
    };
    panel.toggleSwipeMode();
    panel.swipeDecisions.set('c', 'incorrect');
    panel.advanceSwipe(true);
    expect(panel.selectedKey).toBe('b');
    expect(panel.swipeNotice).toBe(false);
    panel.swipeDecisions.set('b', 'correct');
    panel.advanceSwipe(true);
    expect(panel.swipeNotice).toBe(true);
});
