import { afterEach, expect, it, vi } from 'vitest';
import { ManoEnemyHelpWindowTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/ManoEnemyHelpWindowTranslator.js';
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});
it('collects original labels and elements and scopes repeated drawing/measurement to the private help window', async () => {
    const parameters = {
        WeakName: '良いな',
        ResistanceName: 'ダメだ',
        WeakLine: '101',
        ResistanceLine: '99',
        displayMode: 'icon',
        iconList: '[77,64]',
    };
    const plugin = { name: 'Mano_EnemyHelpWindow', status: true, parameters };
    const original = JSON.stringify(plugin);
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('$plugins', [plugin]);
    vi.stubGlobal('fetch', async (url) => ({
        ok: true,
        text: async () =>
            url === 'js/plugins.js'
                ? `var $plugins=${JSON.stringify([plugin])};`
                : JSON.stringify({ elements: ['', '火', '氷'] }),
    }));
    class Base {
        drawText(text) {
            return text;
        }
        textWidth(text) {
            return text.length;
        }
    }
    class Window_EenmyHelp extends Base {}
    vi.stubGlobal('Window_Base', Base);
    const cache = new Map([
        ['plugin_mano_enemy_help_window:良いな', 'Weakness'],
        ['plugin_mano_enemy_help_window:ダメだ', 'Resistance'],
        ['element:火', 'Fire'],
        ['element:氷', 'Ice'],
    ]);
    const rt = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        engine: { addPluginTags: vi.fn() },
        translationCache: cache,
        getCacheKey: (text, type) => `${type}:${text}`,
        hasUsableCacheValue: (key) => cache.has(key),
        trackCacheKeyUsage: vi.fn(),
    };
    const t = new ManoEnemyHelpWindowTranslator();
    t.getRuntime = () => rt;
    expect(t.detectPlugin()).toBe(true);
    await t.precomputeCounts();
    expect([...t.entries.keys()]).toEqual(['良いな', 'ダメだ', '火', '氷']);
    expect(
        t
            .getPendingSourceEntries()
            .filter((entry) => entry.type === 'element')
            .map((entry) => entry.value)
    ).toEqual(['火', '氷']);
    expect(t.enablePluginTranslation()).toBe(true);
    const view = new Window_EenmyHelp();
    for (let i = 0; i < 2; i++) {
        expect(view.drawText('良いな')).toBe('Weakness');
        expect(view.drawText('ダメだ')).toBe('Resistance');
        expect(view.drawText('火氷')).toBe('FireIce');
        expect(view.textWidth('良いな')).toBe(8);
    }
    expect(new Base().drawText('良いな')).toBe('良いな');
    expect(view.drawText('????')).toBe('????');
    expect(t.collectUntranslated({ runtime: rt })).toEqual([]);
    expect(
        rt.trackCacheKeyUsage.mock.calls.every(
            ([key]) =>
                !key.includes('Weakness') && !key.includes('Resistance') && !key.includes('FireIce')
        )
    ).toBe(true);
    expect(JSON.stringify(plugin)).toBe(original);
    rt.enabled = false;
    expect(view.drawText('良いな')).toBe('良いな');
    expect(view.drawText('火氷')).toBe('火氷');
    plugin.status = false;
    expect(new ManoEnemyHelpWindowTranslator().detectPlugin()).toBe(false);
});
