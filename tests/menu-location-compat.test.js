import { afterEach, expect, it, vi } from 'vitest';
import { MogBattleCommandsTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/MogBattleCommandsTranslator.js';
import { KOriginalMenuScreenTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/KOriginalMenuScreenTranslator.js';
import { SaveFileExtrasTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SaveFileExtrasTranslator.js';
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
function runtime() {
    return {
        enabled: true,
        sourceLang: 'ja',
        targetLang: 'en',
        isTranslationEnabled() {
            return this.enabled;
        },
        translationCache: new Map(),
        getCacheKey: (text, type) => `${type}:ja-en-${text}`,
        hasUsableCacheValue(key) {
            return !!this.translationCache.get(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
}
it('does not initialize an inert MOG v1.3 renderer with BattleHud explicitly disabled', () => {
    vi.stubGlobal('window', {
        $plugins: [
            { name: 'MOG_BattleCommands', status: true },
            { name: 'MOG_BattleHud', status: false },
        ],
    });
    const translator = new MogBattleCommandsTranslator();
    expect(translator.detectPlugin()).toBe(false);
    expect(translator.enablePluginTranslation()).toBe(false);
    window.$plugins[1].status = true;
    expect(translator.detectPlugin()).toBe(true);
    window.$plugins[0].status = false;
    expect(translator.detectPlugin()).toBe(false);
});
it('preserves MOG command names after image loading, on failure, and with translation disabled', () => {
    class Commands {
        load_com_images() {
            this.loaded = this._list.map((item) => item.name);
            if (this.fail) throw Error('image failure');
        }
    }
    vi.stubGlobal('window', { Window_ActorCommand: Commands });
    const translator = new MogBattleCommandsTranslator();
    const rt = runtime();
    rt.translationCache.set('skillType:ja-en-魔法', 'Magic');
    vi.spyOn(translator, 'getRuntime').mockReturnValue(rt);
    expect(translator.enablePluginTranslation()).toBe(true);
    const win = new Commands();
    win._list = [{ name: 'Magic' }];
    win.load_com_images();
    expect(win.loaded).toEqual(['魔法']);
    expect(win._list[0].name).toBe('Magic');
    win.fail = true;
    expect(() => win.load_com_images()).toThrow('image failure');
    expect(win._list[0].name).toBe('Magic');
    win.fail = false;
    rt.enabled = false;
    win.load_com_images();
    expect(win.loaded).toEqual(['Magic']);
});
it('translates the main-menu and saved location at presentation without modifying map/save data', () => {
    const location = '城下町Ｄ：宿屋';
    const rt = runtime();
    rt.translationCache.set(`map_name:ja-en-${location}`, 'Castle Town D: Inn');
    class Menu {
        createInformationWindow() {
            this._informationWindow = {
                setText() {},
                drawText(text) {
                    return text;
                },
            };
        }
    }
    class Saves {
        drawLocation(info) {
            return info.location;
        }
    }
    vi.stubGlobal('window', {
        Scene_Menu: Menu,
        Window_SavefileList: Saves,
        $gameMap: { displayName: () => location },
    });
    for (const translator of [
        new KOriginalMenuScreenTranslator(),
        new SaveFileExtrasTranslator(),
    ]) {
        vi.spyOn(translator, 'getRuntime').mockReturnValue(rt);
        expect(translator.enablePluginTranslation()).toBe(true);
    }
    const menu = new Menu();
    menu.createInformationWindow();
    const save = Object.freeze({ location, level: 1, gold: 500 });
    expect(menu._informationWindow.drawText(location)).toBe('Castle Town D: Inn');
    expect(new Saves().drawLocation(save)).toBe('Castle Town D: Inn');
    expect(save.location).toBe(location);
    expect(window.$gameMap.displayName()).toBe(location);
    expect(
        rt.trackCacheKeyUsage.mock.calls.every(([key]) => key === `map_name:ja-en-${location}`)
    ).toBe(true);
    rt.enabled = false;
    expect(menu._informationWindow.drawText(location)).toBe(location);
    expect(new Saves().drawLocation(save)).toBe(location);
});
