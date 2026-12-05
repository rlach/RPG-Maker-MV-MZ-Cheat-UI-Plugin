import { afterEach, beforeAll, expect, it, vi } from 'vitest';
import { BasePluginTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/BasePluginTranslator.js';
let Mod, getCardPicture;
beforeAll(async () => {
    globalThis.__CheatBasePluginTranslator = BasePluginTranslator;
    const module = await import('../example/RJ01080922.js');
    Mod = module.RJ01080922Translator;
    getCardPicture = module.getCardPicture;
});
afterEach(() => vi.unstubAllGlobals());
const item = {
    id: 48,
    name: 'SRリリー1',
    meta: { gachaImage: 'thumbnail' },
    effects: [{ code: 44, dataId: 67 }],
};
const events = [];
events[67] = {
    list: [
        { code: 117, parameters: [12] },
        { code: 231, parameters: [1, 'lilySR1', 1, 0, 480, 320, 80, 80, 255, 0] },
        { code: 355, parameters: ['mustNotExecute()'] },
    ],
};
it('resolves the full item picture, never the thumbnail or unrelated common-event scripts', () => {
    expect(getCardPicture(item, events)).toEqual({
        name: 'lilySR1',
        scaleX: 0.8,
        scaleY: 0.8,
        opacity: 255,
        blendMode: 0,
    });
    expect(getCardPicture({ ...item, name: 'Translated card name' }, events).name).toBe('lilySR1');
    expect(getCardPicture({ effects: [] }, events)).toBeNull();
    expect(getCardPicture(item, [])).toBeNull();
});
it('uses the native selected-card callback and restores index/top row without leaving the book', () => {
    let ok = true;
    let touch = false;
    class Sprite {
        constructor(bitmap) {
            this.bitmap = bitmap;
            this.children = [];
            this.anchor = {};
            this.scale = {};
        }
        addChild(child) {
            this.children.push(child);
            return child;
        }
        update() {}
    }
    class Bitmap {
        fillAll() {}
    }
    class Menu {
        start() {}
    }
    class Scene_GachaBook extends Menu {
        constructor() {
            super();
            this.children = [];
            this._indexWindow = {
                _list: Array(40).fill(item),
                active: true,
                _index: 17,
                _top: 4,
                index() {
                    return this._index;
                },
                topRow() {
                    return this._top;
                },
                select(i) {
                    this._index = i;
                },
                setTopRow(i) {
                    this._top = i;
                },
                activate() {
                    this.active = true;
                },
                deactivate() {
                    this.active = false;
                },
                updateStatus: vi.fn(),
                isCurrentItemEnabled: () => true,
                setHandler(name, fn) {
                    this[name] = fn;
                },
            };
        }
        addChild(s) {
            this.children.push(s);
        }
        removeChild(s) {
            this.children = this.children.filter((child) => child !== s);
        }
    }
    vi.stubGlobal('Sprite', Sprite);
    vi.stubGlobal('Bitmap', Bitmap);
    vi.stubGlobal('Graphics', { boxWidth: 960, boxHeight: 640 });
    vi.stubGlobal('Scene_MenuBase', Menu);
    vi.stubGlobal('SceneManager', { _scene: null, push: vi.fn(), pop: vi.fn() });
    vi.stubGlobal('$dataCommonEvents', events);
    vi.stubGlobal('$gameSystem', { isInGachaBook: (entry) => entry === item });
    vi.stubGlobal('ImageManager', {
        loadPicture: vi.fn(() => ({
            width: 1200,
            height: 800,
            addLoadListener(fn) {
                fn();
            },
        })),
    });
    vi.stubGlobal('Input', {
        isTriggered: (button) => button === 'ok' && ok,
        clear: vi.fn(() => {
            ok = false;
        }),
    });
    vi.stubGlobal('TouchInput', {
        isTriggered: () => touch,
        isCancelled: () => false,
        clear: vi.fn(() => {
            touch = false;
        }),
    });
    vi.stubGlobal('SoundManager', { playCancel: vi.fn() });
    const mod = new Mod();
    expect(mod.enablePluginTranslation()).toBe(true);
    const scene = new Scene_GachaBook();
    scene.start();
    const index = scene._indexWindow;
    expect(index.isCurrentItemEnabled()).toBe(true);
    index.ok();
    expect(ImageManager.loadPicture).toHaveBeenCalledWith('lilySR1');
    expect(index.active).toBe(false);
    expect(scene._rj01080922Preview).toBeTruthy();
    scene._rj01080922Preview.update();
    expect(index.active).toBe(false);
    scene._rj01080922Preview.update();
    expect(index.active).toBe(true);
    expect(index.index()).toBe(17);
    expect(index.topRow()).toBe(4);
    expect(scene.children).toHaveLength(0);
    expect(SceneManager.push).not.toHaveBeenCalled();
    expect(SceneManager.pop).not.toHaveBeenCalled();
    index.ok();
    ok = false;
    scene._rj01080922Preview.update();
    touch = true;
    scene._rj01080922Preview.update();
    expect(index.index()).toBe(17);
    expect(index.active).toBe(true);
    index._list = [];
    expect(index.isCurrentItemEnabled()).toBe(false);
    index._list = [{ ...item, id: 49 }];
    index._index = 0;
    expect(index.isCurrentItemEnabled()).toBe(false);
    expect(item.effects).toEqual([{ code: 44, dataId: 67 }]);
});
