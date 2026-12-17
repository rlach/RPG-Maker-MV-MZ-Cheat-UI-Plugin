import { afterEach, expect, it, vi } from 'vitest';
import { FtkrCustomSimpleActorStatusTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FtkrCustomSimpleActorStatusTranslator.js';
import { YepSaveCoreTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/YepSaveCoreTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('collects FTKR layout text and translates it before escape expansion on each redraw', () => {
    const source = String.raw`\c[31]回数   \c[0]\v[41] 回`;
    const translated = String.raw`\c[31]Count   \c[0]\v[41] times`;
    class WindowBase {
        drawCssActorCustom() {}
        drawCssActorGauge() {}
        drawCssActorMessage() {}
        drawCssActorStatusBase(status) {
            return this.drawTextEx(status.match(/^text\((.+)\)$/i)[1]);
        }
        drawTextEx(text) {
            return this.drawText(text.replace('\\v[41]', '5'));
        }
        drawText(text) {
            return text;
        }
    }

    const names = new FtkrCustomSimpleActorStatusTranslator();
    names.collectLayoutEntries(
        JSON.stringify([
            JSON.stringify({ text: 'text(%1)', value: source }),
            JSON.stringify({ text: 'gauge(%1)', value: '1' }),
        ]),
        'FTKR_CSS_MenuStatus',
        names._scanEntries
    );
    expect(names._scanEntries.map(({ text }) => text)).toEqual([source]);
    const key = names.getCacheType() + ':' + source;
    const runtime = {
        isTranslationEnabled: vi.fn(() => true),
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (candidate) => candidate === key,
        translationCache: new Map([[key, translated]]),
        trackCacheKeyUsage: vi.fn(),
    };
    vi.spyOn(names, 'getRuntime').mockReturnValue(runtime);
    vi.stubGlobal('window', { Window_Base: WindowBase });
    expect(names.enablePluginTranslation()).toBe(true);
    const menu = new WindowBase();
    const status = 'text(' + source + ')';
    expect(menu.drawCssActorStatusBase(status)).toBe(translated.replace('\\v[41]', '5'));
    expect(menu.drawCssActorStatusBase(status)).toBe(translated.replace('\\v[41]', '5'));
    class Window_BattleResultTitle extends WindowBase {}
    class Window_BattleResultCommand extends WindowBase {}
    expect(new Window_BattleResultTitle().drawTextEx(source)).toBe(
        translated.replace('\\v[41]', '5')
    );
    expect(new Window_BattleResultCommand().drawText(source)).toBe(translated);
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([candidate]) => candidate)).toEqual([
        key,
        key,
        key,
        key,
    ]);
    expect(names.collectUntranslated({ runtime })).toEqual([]);
    runtime.isTranslationEnabled.mockReturnValue(false);
    expect(menu.drawCssActorStatusBase(status)).toBe(source.replace('\\v[41]', '5'));
});

it('draws the historical YEP save location from map cache without modifying save data', () => {
    class Base {
        drawText(text) {
            return text;
        }
    }
    class Window_SaveInfo extends Base {
        _saveContents = { map: { _mapId: 7, locationDisplayName: '洞窟 1F' } };
        drawLocation() {
            return this.drawText(this._saveContents.map.locationDisplayName, 0, 0, 100, 'right');
        }
    }
    const key = 'map_name:洞窟 1F';
    const runtime = {
        isTranslationEnabled: vi.fn(() => true),
        getCacheKey: (source, type) => type + ':' + source,
        translationCache: new Map([[key, 'Cave 1F']]),
        hasUsableCacheValue: (candidate) => candidate === key,
        trackCacheKeyUsage: vi.fn(),
    };
    const translator = new YepSaveCoreTranslator();
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    translator._hookSaveInfoDrawText(Base.prototype, []);
    const save = new Window_SaveInfo();
    expect(save.drawLocation()).toBe('Cave 1F');
    expect(save.drawLocation()).toBe('Cave 1F');
    expect(save._saveContents.map.locationDisplayName).toBe('洞窟 1F');
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([seen]) => seen)).toEqual([key, key]);
    runtime.isTranslationEnabled.mockReturnValue(false);
    expect(save.drawLocation()).toBe('洞窟 1F');
});
