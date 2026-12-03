import { afterEach, expect, it, vi } from 'vitest';
import { TinyGetInfoTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AdditionalDisplayUiTranslators.js';
import { DTextPictureTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DTextPictureTranslator.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
it('scans formatted gain/loss headings and resolves displayed categories without harvesting outputs', async () => {
    const parameters = {
        textGainItem: '%1を手に入れた！',
        textLoseItem: '%1を失った…',
        wordMoney: '金貨',
    };
    vi.stubGlobal('window', { $plugins: [{ name: 'TinyGetInfoWnd', status: true, parameters }] });
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue({ ok: true, text: async () => '' }));
    const t = new TinyGetInfoTranslator();
    await t.precomputeCounts();
    const cache = new Map([
        ['plugin_tiny_get_info:\\COT[0]を手に入れた！', 'You got \\COT[0]!'],
        ['plugin_tiny_get_info:\\COT[0]を失った…', 'You lost \\COT[0]…'],
        ['plugin_tiny_get_info:金貨', 'Coins'],
    ]);
    const runtime = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        getCacheKey: (s, type) => `${type}:${s}`,
        translationCache: cache,
        hasUsableCacheValue: (key) => cache.has(key),
        trackCacheKeyUsage: vi.fn(),
    };
    expect(t.collectUntranslated({ runtime })).toEqual([]);
    expect(t.resolveText('Itemを手に入れた！', runtime)).toBe('You got Item!');
    expect(t.resolveText('Weaponを失った…', runtime)).toBe('You lost Weapon…');
    expect(t.resolveText('金貨を手に入れた！', runtime)).toBe('You got Coins!');
    for (let i = 0; i < 3; i++)
        expect(t.resolveText('You got Item!', runtime)).toBe('You got Item!');
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key]) => cache.has(key))).toBe(true);
    runtime.enabled = false;
    expect(t.resolveText('Itemを手に入れた！', runtime)).toBe('Itemを手に入れた！');
    expect(parameters.textGainItem).toBe('%1を手に入れた！');
});
it('keeps the authored HUD spacing and variable tokens identical between MV scan and command dispatch', () => {
    const t = new DTextPictureTranslator();
    const command = 'D_TEXT \\I[312]握飯…\\V[118]  14';
    const source = t.parseMVDTextCommandLine(command).text;
    const cache = new Map([[source, '\\I[312]Rice balls…\\V[118] ']]);
    const runtime = {
        isTranslationEnabled: () => true,
        getCacheKey: (s) => s,
        translationCache: cache,
        hasUsableCacheValue: (key) => cache.has(key),
        trackCacheKeyUsage: vi.fn(),
    };
    const args = command.split(' ').slice(1);
    expect(t.buildTranslatedModifiedDTextArgs(args, runtime)).toEqual([
        '\\I[312]Rice balls…\\V[118] ',
        '14',
    ]);
    expect(source).toBe('\\I[312]握飯…\\V[118] ');
});
