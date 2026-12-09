import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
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
    ensureImageTranslationRuntime: () => ({
        store: () => cacheStore,
        saveSettings: (store, settings) => {
            store.settings = settings;
        },
        defaultPython: () => 'python',
        isImageBusy: () => false,
        saveImageEdits: (store, key, record) => store.entries.set(key, record),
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
        listImageFolders: () => ['pictures', 'system', 'battlebacks1'],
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
        expect(first.panel.undoHistory.map(({ index }) => index)).toEqual([2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
        first.app.unmount();

        const reopened = mount(ImageCachePanel, { imageRequest: { key: 'pictures/menu' } });
        expect([...reopened.panel.expanded]).toEqual(['pictures']);
        expect(reopened.panel.selectedKey).toBe('pictures/menu');
        expect(reopened.panel.selectedId).toBe(2);
        expect(reopened.panel.translationDraft).toBe('Selected');
        expect(reopened.panel.viewMode).toBe('preview');
        expect(reopened.panel.warningLimit).toBe(0.75);
        expect(reopened.panel.undoHistory).toHaveLength(10);
        reopened.panel.stepConfidence('warningThreshold', 1);
        expect(reopened.panel.warningThreshold).toBe('0.76');
        reopened.panel.stepConfidence('warningThreshold', -1);
        expect(reopened.panel.warningThreshold).toBe('0.75');
        reopened.panel.undoHistory = [];
        const record = cacheStore.entries.get('pictures/menu');
        const unreadableBox = { id: 2, translation: 'Selected', isUnreadable: true };
        cacheStore.entries.set('pictures/menu', { ...record, boxes: [record.boxes[0], unreadableBox] });
        reopened.panel.revision++;
        reopened.panel.saveTranslation();
        expect(reopened.panel.selectedBox.isUnreadable).toBe(true);
        reopened.panel.translationDraft = 'T';
        reopened.panel.translationDraft = 'Translated';
        reopened.panel.saveTranslation();
        expect(reopened.panel.selectedBox).toMatchObject({ translation: 'Translated', isUnreadable: false, isLocked: true });
        expect(reopened.panel.undoHistory).toHaveLength(1);
        await reopened.panel.undo();
        expect(reopened.panel.selectedBox).toEqual(unreadableBox);
        expect(reopened.panel.translationDraft).toBe('Selected');

        reopened.panel.imageSearch = 'mEn';
        expect(reopened.panel.rows.map(({ key }) => key)).toEqual(['pictures', 'pictures/menu']);
        reopened.panel.imageSearch = 'missing';
        expect(reopened.panel.rows).toEqual([]);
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
        translation.panel.saveFolderSelection(['system']);
        translation.app.unmount();
        const restored = mount(ImageTranslationPanel);
        expect(restored.panel.selectedFolders).toEqual(['system']);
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
    const cacheTree = buildImageCacheTree([...keys.reverse(), 'pictures/nested/menu', 'system/HUD']);
    const expanded = new Set(['pictures', 'pictures/nested']);
    const rows = () => ImageCachePanel.computed.rows.call({ cacheTree, isRowExpanded: ({ key }) => expanded.has(key) });
    const collapsed = rows();
    const groups = collapsed.filter(({ folder, count }) => folder && count <= 50 && count > 1);
    expect(groups).toHaveLength(22);
    expect(groups[0]).toMatchObject({ name: 'FLAG_1 – FLAG_50', count: 50 });
    expect(groups[21]).toMatchObject({ name: 'FLAG_1051 – FLAG_1082', count: 32 });
    expect(collapsed[0]).toMatchObject({ name: 'pictures', count: 1083 });
    expect(collapsed.filter(({ folder }) => !folder).map(({ key }) => key)).toEqual(['pictures/nested/menu']);

    expanded.add(groups[0].key);
    expect(rows().filter(({ folder }) => !folder)).toHaveLength(51);
    expect(rows().some(({ key }) => key === 'pictures/FLAG_51')).toBe(false);
});
