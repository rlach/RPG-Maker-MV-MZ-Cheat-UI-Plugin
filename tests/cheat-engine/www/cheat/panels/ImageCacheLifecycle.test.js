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
        ['pictures/menu', { cached: true, boxes: [{ id: 1 }, { id: 2, translation: 'Selected' }] }],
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
        translation.panel.saveFolderSelection(['animations']);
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
])('selects the nearest surviving visible image after deleting %j', (keys, expected) => {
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
