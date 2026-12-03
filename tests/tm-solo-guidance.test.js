import { afterEach, expect, it, vi } from 'vitest';
import { TMSoloMenuTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TMSoloMenuTranslator.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('scans original Guidance profiles from scripts and event commands, preserving saved actor data on redraw', async () => {
    const source = '■街の手伝いを進めよう■\n調査と一緒に進めよう';
    const plugin = {
        name: 'TMSoloMenu',
        status: true,
        parameters: { freeText1: JSON.stringify({ name: '導きのしるべ' }) },
    };
    const data = {
        Actors: [null, { profile: '初期プロフィール' }],
        CommonEvents: [
            null,
            {
                list: [
                    { code: 355, parameters: ['$gameActors.actor(4).setProfile('] },
                    { code: 655, parameters: [JSON.stringify(source) + ');'] },
                    {
                        code: 355,
                        parameters: ['$gameActors.actor(4).setProfile(dangerousCall());'],
                    },
                    { code: 355, parameters: ['unrelated.setProfile("関係なし");'] },
                ],
            },
        ],
        Troops: [null, { pages: [{ list: [{ code: 325, parameters: [4, '戦闘の案内'] }] }] }],
        MapInfos: [null, { id: 1 }],
        Map001: {
            events: [null, { pages: [{ list: [{ code: 325, parameters: [4, '地図の案内'] }] }] }],
        },
    };
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('$plugins', [{ ...plugin, parameters: { freeText1: '{"name":"Guidance"}' } }]);
    vi.stubGlobal('PluginManager', {
        parameters: () => ({ freeText1: '{"name":"Translated runtime heading"}' }),
    });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({
            ok: true,
            text: async () => {
                if (url === 'js/plugins.js') return `var $plugins = ${JSON.stringify([plugin])};`;
                if (url.startsWith('js/plugins/')) return '';
                return JSON.stringify(data[url.slice(5, -5)]);
            },
        }))
    );
    const translator = new TMSoloMenuTranslator();
    await translator.precomputeCounts();
    const runtime = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        getCacheKey: (text, type) => `${type}:${text}`,
        translationCache: new Map(),
        hasUsableCacheValue(key) {
            return !!this.translationCache.get(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    const texts = translator.collectUntranslated({ runtime }).map((item) => item.value);
    expect(texts).toEqual(
        expect.arrayContaining([
            source,
            '初期プロフィール',
            '戦闘の案内',
            '地図の案内',
            '導きのしるべ',
        ])
    );
    expect(texts).not.toContain('Guidance');
    expect(texts).not.toContain('Translated runtime heading');
    expect(texts).not.toContain('関係なし');
    runtime.translationCache.set(
        `plugin_tm_solo_menu:${source}`,
        'Help the town.\nContinue investigating.'
    );
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    const actor = Object.freeze({
        _profile: source,
        profile() {
            return this._profile;
        },
    });
    const status = {
        drawSoloParameter(actor) {
            return this.drawTextEx(actor.profile());
        },
        drawBattleParameter() {},
        drawActorLevelAndExp() {},
        drawText(text) {
            return text;
        },
        drawTextEx(text) {
            if (this.fail) throw Error('render failed');
            return this.drawText(text);
        },
    };
    translator.patchSoloStatusWindowInstance(status);
    expect(status.drawSoloParameter(actor, 'PROFILE', {})).toBe(
        'Help the town.\nContinue investigating.'
    );
    expect(status.drawSoloParameter(actor, 'PROFILE', {})).toBe(
        'Help the town.\nContinue investigating.'
    );
    expect(actor._profile).toBe(source);
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        `plugin_tm_solo_menu:${source}`,
        `plugin_tm_solo_menu:${source}`,
    ]);
    expect(translator.collectUntranslated({ runtime }).some((item) => item.value === source)).toBe(
        false
    );
    status.fail = true;
    expect(() => status.drawSoloParameter(actor, 'PROFILE', {})).toThrow('render failed');
    expect(status.__tmSoloTranslatedRender).toBe(false);
    expect(actor._profile).toBe(source);
    status.fail = false;
    runtime.enabled = false;
    expect(status.drawSoloParameter(actor, 'PROFILE', {})).toBe(source);
    await translator.precomputeCounts();
    expect(translator._scanEntries.some((entry) => entry.text.startsWith('Help the town'))).toBe(
        false
    );
});
