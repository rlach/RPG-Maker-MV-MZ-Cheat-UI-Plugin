import { afterEach, expect, it, vi } from 'vitest';
import { NuunMenuScreenExTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/NuunMenuScreenExTranslator.js';
import { NuunOptionExTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/NuunOptionExTranslator.js';
import { isVariableDisplayContext } from '../cheat-engine/www/cheat/js/translation-runtime/VariableDisplayContext.js';
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
const array = (rows) => JSON.stringify(rows.map((row) => JSON.stringify(row)));
function runtime(entries = []) {
    const r = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        getCacheKey: (s, t) => t + ':' + s,
        translationCache: new Map(entries),
        hasUsableCacheValue: (k) => r.translationCache.has(k),
        trackCacheKeyUsage: vi.fn(),
    };
    return r;
}
it('translates units and approved evaluated variables only in menu display, leaving conditions and records raw', async () => {
    vi.stubGlobal('window', globalThis);
    const row = { ParamName: '捕縛回数', paramUnit: '　回', DetaEval: '$gameVariables.value(412)' };
    const plugin = {
        name: 'NUUN_MenuScreenEX',
        status: true,
        parameters: { MenuLayout: array([{ StatusList: array([row]) }]) },
    };
    vi.stubGlobal('$plugins', [plugin]);
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
            ok: true,
            text: async () => `var $plugins = ${JSON.stringify([plugin])};`,
        }))
    );
    const r = runtime([
        ['plugin_nuun_menu_screen_ex:捕縛回数', 'Captures'],
        ['plugin_nuun_menu_screen_ex:　回', ' times'],
    ]);
    const raw = '看守1 看守2';
    vi.stubGlobal('$gameVariables', {
        value: (id) =>
            id === 412 && r.enabled && isVariableDisplayContext() ? 'Guard 1 Guard 2' : raw,
    });
    class Base {
        drawText(text) {
            return text;
        }
    }
    class Status extends Base {
        nuunMenu_drawContentsBase(data) {
            this.condition = $gameVariables.value(412) === raw;
            return this.nuun_DrawMenuStatusContentsOrgParam(data);
        }
        nuun_DrawMenuStatusContentsOrgParam(data) {
            if (data.fail) throw Error('draw failed');
            return [
                this.drawText(data.ParamName),
                this.drawText(data.paramUnit),
                $gameVariables.value(412),
            ];
        }
    }
    vi.stubGlobal('Window_Base', Base);
    vi.stubGlobal('Window_StatusBase', Status);
    const t = new NuunMenuScreenExTranslator();
    vi.spyOn(t, 'getRuntime').mockReturnValue(r);
    await t.precomputeCounts();
    expect(t._knownRuntimeSourceTexts.has('　回')).toBe(true);
    expect(t.enablePluginTranslation()).toBe(true);
    const w = new Status();
    for (let i = 0; i < 3; i++)
        expect(w.nuunMenu_drawContentsBase(row)).toEqual(['Captures', ' times', 'Guard 1 Guard 2']);
    expect(w.condition).toBe(true);
    expect($gameVariables.value(412)).toBe(raw);
    expect(row.paramUnit).toBe('　回');
    expect(
        r.trackCacheKeyUsage.mock.calls.every(
            ([k]) => !k.includes('Captures') && !k.includes(' times')
        )
    ).toBe(true);
    expect(() => w.nuunMenu_drawContentsBase({ ...row, fail: true })).toThrow('draw failed');
    expect(isVariableDisplayContext()).toBe(false);
    r.enabled = false;
    expect(w.nuunMenu_drawContentsBase(row)).toEqual(['捕縛回数', '　回', raw]);
});
it('catalogs all option label/value sections from original parameters without collecting configuration symbols', async () => {
    vi.stubGlobal('window', globalThis);
    const p = {
        name: 'NUUN_OptionEx',
        status: true,
        parameters: {
            CommandOptions: array([
                {
                    OptionName: 'ゲームプレイ',
                    OptionCommandSymbol: 'gamesetting',
                    OptionsData: array([
                        {
                            OptionName: '音量',
                            OptionSymbol: 'volume',
                            OptionsStringList: JSON.stringify(['なし', 'あり']),
                        },
                    ]),
                },
            ]),
            KeyConfigData: array([{ OptionName: '決定', OptionSymbol: 'ok' }]),
        },
    };
    vi.stubGlobal('$plugins', [
        { ...p, parameters: { CommandOptions: array([{ OptionName: 'Already translated' }]) } },
    ]);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({
            ok: true,
            text: async () =>
                url === 'js/plugins.js' ? `var $plugins = ${JSON.stringify([p])};` : '',
        }))
    );
    const t = new NuunOptionExTranslator();
    expect(t.detectPlugin()).toBe(true);
    await t.precomputeCounts();
    expect([...t.entries.keys()]).toEqual(
        expect.arrayContaining(['ゲームプレイ', '音量', 'なし', 'あり', '決定'])
    );
    for (const bad of ['gamesetting', 'volume', 'ok', 'Already translated'])
        expect(t.entries.has(bad)).toBe(false);
    const r = runtime([['plugin_nuun_option_ex:ゲームプレイ', 'Gameplay']]);
    for (let i = 0; i < 3; i++) expect(t.resolveText('ゲームプレイ', r)).toBe('Gameplay');
    expect(t.resolveText('Gameplay', r)).toBe('Gameplay');
    expect(
        r.trackCacheKeyUsage.mock.calls.every(([k]) => k === 'plugin_nuun_option_ex:ゲームプレイ')
    ).toBe(true);
    r.enabled = false;
    expect(t.resolveText('ゲームプレイ', r)).toBe('ゲームプレイ');
});

it('limits option captions to option windows and never replaces fragments in unrelated text', async () => {
    vi.stubGlobal('window', globalThis);
    class Base {
        drawText(text) {
            return text;
        }
        drawTextEx(text) {
            return this.drawText(text);
        }
    }
    class Window_Options extends Base {}
    class Window_CategoryOptions extends Base {}
    class Dialogue extends Base {}
    vi.stubGlobal('Window_Base', Base);
    const t = new NuunOptionExTranslator();
    vi.spyOn(t, 'precomputeCounts').mockResolvedValue();
    const r = runtime([
        ['plugin_nuun_option_ex:あり', 'On'],
        ['plugin_nuun_option_ex:ゲームプレイ', 'Gameplay'],
    ]);
    vi.spyOn(t, 'getRuntime').mockReturnValue(r);
    t.entries.set('あり', { text: 'あり' });
    t.entries.set('ゲームプレイ', { text: 'ゲームプレイ' });
    t.fragmentPattern = /あり/g;
    expect(t.enablePluginTranslation()).toBe(true);
    expect(new Window_Options().drawText('あり')).toBe('On');
    expect(new Window_CategoryOptions().drawTextEx('ゲームプレイ')).toBe('Gameplay');
    expect(new Dialogue().drawTextEx('ありがとう')).toBe('ありがとう');
    expect(new Dialogue().drawText('あり')).toBe('あり');
    expect(
        r.trackCacheKeyUsage.mock.calls.every(
            ([key]) => !key.includes('On') && !key.includes('Gameplay')
        )
    ).toBe(true);
});
