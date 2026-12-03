import { afterEach, expect, it, vi } from 'vitest';
import { EventInformationTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/EventInformationTranslator.js';
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
function runtime(entries) {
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
it('initializes v1.0 and translates after comment token parsing but before native sizing, without changing event comments or offsets', () => {
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('_PD_EventInfomation', undefined);
    class Event {
        pd_EI_setInformation(text, size) {
            this.drawn = { text, size, width: text.length * size };
            if (this.fail) throw Error('draw failed');
        }
        setupPageSettings() {
            const parts = this.comment.toLowerCase().split(' ');
            for (const part of parts) {
                const args = part.replace(/:/g, ',').split(',');
                if (args[0] === 'info') this.pd_EI_setInformation(args[1], Number(args[2]));
                if (args[0] === 'infomove') this.offset = [Number(args[1]), Number(args[2])];
            }
        }
    }
    vi.stubGlobal('Game_Event', Event);
    const t = new EventInformationTranslator(),
        r = runtime([['plugin_event_information:入口', 'Travelers Guild, entrance']]);
    vi.spyOn(t, 'getRuntime').mockReturnValue(r);
    expect(t.enablePluginTranslation()).toBe(true);
    const e = new Event();
    e.comment = 'info:入口,40 infoMove:50,-20';
    for (let i = 0; i < 3; i++) {
        e.setupPageSettings();
        expect(e.drawn).toEqual({ text: 'Travelers Guild, entrance', size: 40, width: 1000 });
    }
    expect(e.offset).toEqual([50, -20]);
    expect(e.comment).toBe('info:入口,40 infoMove:50,-20');
    expect(
        r.trackCacheKeyUsage.mock.calls.every(([k]) => k === 'plugin_event_information:入口')
    ).toBe(true);
    r.enabled = false;
    e.setupPageSettings();
    expect(e.drawn.text).toBe('入口');
});
it('retains modern escape conversion and disabled behavior', () => {
    vi.stubGlobal('window', globalThis);
    function Modern() {}
    Modern.convertEscapeCharacters = (text) => text.replace('\\V[1]', '7');
    vi.stubGlobal('_PD_EventInfomation', Modern);
    const t = new EventInformationTranslator(),
        r = runtime([['plugin_event_information:残り\\V[1]', 'Remaining \\V[1]']]);
    vi.spyOn(t, 'getRuntime').mockReturnValue(r);
    expect(t.enablePluginTranslation()).toBe(true);
    expect(Modern.convertEscapeCharacters('残り\\V[1]')).toBe('Remaining 7');
    r.enabled = false;
    expect(Modern.convertEscapeCharacters('残り\\V[1]')).toBe('残り7');
});
it('reads immutable leading comments for MT and preserves native directive parsing', async () => {
    vi.stubGlobal('window', {
        $dataCommonEvents: [{ list: [{ code: 108, parameters: ['info:Translated'] }] }],
    });
    const list = [
        { code: 108, parameters: ['info:入口,40 infoMove:50,-20'] },
        { code: 408, parameters: ['info：Shop,21'] },
        { code: 101, parameters: [] },
        { code: 108, parameters: ['info:NotLeading'] },
    ];
    const files = {
        CommonEvents: [null, { list }],
        Troops: [],
        MapInfos: [null, { id: 1 }],
        Map001: { events: [null, { pages: [{ list }] }] },
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => ({
            ok: true,
            text: async () => JSON.stringify(files[path.slice(5, -5)]),
        }))
    );
    const t = new EventInformationTranslator();
    await t.precomputeCounts();
    expect(t._scanEntries.map((e) => e.text)).toEqual(['入口', 'shop', '入口', 'shop']);
    expect(t.collectUntranslated({ runtime: runtime([]) }).map((e) => e.value)).toEqual([
        '入口',
        'shop',
    ]);
});
