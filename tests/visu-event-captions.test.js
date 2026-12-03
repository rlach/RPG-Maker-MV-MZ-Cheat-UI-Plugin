import { afterEach, expect, it, vi } from 'vitest';
import { VisuProximityMessagesTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuProximityMessagesTranslator.js';
import { VisuEventLabelsTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/VisuEventLabelsTranslator.js';
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
const comments = (text) =>
    text.split('\n').map((text, i) => ({ code: i ? 408 : 108, parameters: [text] }));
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
it('scans original event notes, page comments, common/troop comments and proximity commands without wrappers or settings', async () => {
    vi.stubGlobal('window', {
        $dataCommonEvents: [{ list: comments('<Label>Already translated</Label>') }],
    });
    const sources = {
        CommonEvents: [null, { list: comments('<Prox Msg>Common</Prox Msg>') }],
        Troops: [null, { pages: [{ list: comments('<Label: Troop>') }] }],
        MapInfos: [null, { id: 5 }],
        Map005: {
            events: [
                null,
                {
                    note: '<Label: Note label>',
                    pages: [
                        {
                            list: [
                                ...comments(
                                    '<Proximity Message>\n最近は物騒だね。\n</Proximity Message>\n<Proximity Message Max Range: 5>\n<Label>\n\\{親友の家\n</Label>'
                                ),
                                {
                                    code: 357,
                                    parameters: [
                                        'VisuMZ_4_ProximityMessages',
                                        'EventSetProximityMessageText',
                                        '',
                                        {
                                            'Text:json': JSON.stringify('Command\ntext'),
                                            'EventID:eval': '3',
                                        },
                                    ],
                                },
                            ],
                        },
                    ],
                },
            ],
        },
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => ({
            ok: true,
            text: async () => JSON.stringify(sources[path.slice(5, -5)]),
        }))
    );
    const prox = new VisuProximityMessagesTranslator(),
        label = new VisuEventLabelsTranslator();
    await prox.precomputeCounts();
    await label.precomputeCounts();
    expect([...prox.entries.values()].every((entry) => entry.cacheType === 'message')).toBe(true);
    expect([...prox.entries.keys()].sort()).toEqual(
        ['Common', 'Command\ntext', '最近は物騒だね。'].sort()
    );
    expect([...label.entries.keys()].sort()).toEqual(['Note label', 'Troop', '\\{親友の家'].sort());
});
it('resolves event captions before native sizing while leaving source fields, commands and variable templates unchanged', () => {
    vi.stubGlobal('window', globalThis);
    let value = 1;
    class Event {
        getProximityMessageText() {
            return this.message;
        }
        labelWindowText() {
            return this._labelWindow.text;
        }
        updateEventLabelText() {
            this._labelWindow.text = this._labelWindow.originalText.replace(
                /\\V\[1\]/gi,
                String(value)
            );
            if (this.fail) throw Error('native expansion failed');
        }
    }
    vi.stubGlobal('Game_Event', Event);
    const prox = new VisuProximityMessagesTranslator(),
        label = new VisuEventLabelsTranslator();
    const r = runtime([
        ['message:退屈だわ…', 'Bored…'],
        ['plugin_visu_event_labels:\\{家 \\V[1]', '\\{House \\V[1]'],
    ]);
    vi.spyOn(prox, 'getRuntime').mockReturnValue(r);
    vi.spyOn(label, 'getRuntime').mockReturnValue(r);
    expect(prox.enablePluginTranslation()).toBe(true);
    expect(label.enablePluginTranslation()).toBe(true);
    const event = new Event();
    event.message = '退屈だわ…';
    event._labelWindow = { originalText: '\\{家 \\V[1]', text: '\\{家 1' };
    const record = event._labelWindow;
    for (let i = 0; i < 3; i++) {
        expect(event.getProximityMessageText()).toBe('Bored…');
        expect(event.labelWindowText()).toBe('\\{House 1');
    }
    value = 2;
    event.updateEventLabelText();
    expect(event.labelWindowText()).toBe('\\{House 2');
    expect(event._labelWindow).toBe(record);
    expect(record.text).toBe('\\{家 2');
    expect(event.message).toBe('退屈だわ…');
    expect(
        r.trackCacheKeyUsage.mock.calls.every(
            ([key]) => !key.includes('House') && !key.includes('Bored')
        )
    ).toBe(true);
    event.fail = true;
    expect(() => event.labelWindowText()).toThrow('native expansion failed');
    expect(event._labelWindow).toBe(record);
    event.fail = false;
    r.enabled = false;
    expect(event.labelWindowText()).toBe('\\{家 2');
    expect(event.getProximityMessageText()).toBe('退屈だわ…');
});
