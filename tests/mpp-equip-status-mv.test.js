import { afterEach, expect, it, vi } from 'vitest';
import { MppEquipStatusExTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/MppEquipStatusExTranslator.js';
afterEach(() => vi.unstubAllGlobals());
it('collects legacy MV structs and MZ terms from original parameters, excluding numeric settings', async () => {
    const p = {
        name: 'MPP_EquipStatusEX',
        status: true,
        parameters: {
            xparams: JSON.stringify({ hit: '命中率', eva: '回避率' }),
            sparams: JSON.stringify({ tgr: '狙われ率' }),
            'Element Rate': '%1耐性',
            'State Rate': '%1有効度',
            'Terms Xparams': JSON.stringify({ cri: '会心率' }),
            'Default Status': '8,9',
            'Element Rate Type': '3',
        },
    };
    vi.stubGlobal('window', {
        $plugins: [{ ...p, parameters: { xparams: '{"hit":"Already translated"}' } }],
    });
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
            ok: true,
            text: async () => 'var $plugins=' + JSON.stringify([p]) + ';',
        }))
    );
    const t = new MppEquipStatusExTranslator();
    await t.collectAdditionalTexts();
    expect([...t.entries.keys()]).toEqual(
        expect.arrayContaining([
            '命中率',
            '回避率',
            '狙われ率',
            '会心率',
            '\\COT[0]耐性',
            '\\COT[0]有効度',
        ])
    );
    expect(t.entries.has('3')).toBe(false);
    expect(t.entries.has('Already translated')).toBe(false);
});
it('draws native equipment parameter labels through existing FTKR cache, preserving terms and source identity', async () => {
    class Base {
        drawText(s) {
            return s;
        }
        drawTextEx(s) {
            return this.drawText(s);
        }
        textWidth(s) {
            return s.length;
        }
    }
    const terms = { 8: '命中率', 9: '回避率' };
    class Window_EquipStatus extends Base {
        drawParamName(id) {
            return this.drawText(terms[id]);
        }
    }
    vi.stubGlobal('window', { Window_Base: Base });
    const t = new MppEquipStatusExTranslator();
    t.precomputeCounts = () => Promise.resolve();
    for (const text of Object.values(terms)) t.entries.set(text, { text });
    const r = {
        engine: { addPluginTags: vi.fn() },
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        translationCache: new Map([
            ['plugin_ftkr_custom_simple_actor_status:命中率', 'Accuracy'],
            ['plugin_ftkr_custom_simple_actor_status:回避率', 'Evasion'],
        ]),
        getCacheKey: (s, type) => type + ':' + s,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    window.__TranslationRuntime = r;
    t.getRuntime = () => r;
    t.enablePluginTranslation();
    const panel = new Window_EquipStatus();
    const draw = panel.drawParamName.bind(panel);
    for (let n = 0; n < 3; n++) {
        expect(draw(8)).toBe('Accuracy');
        expect(draw(9)).toBe('Evasion');
    }
    expect(terms).toEqual({ 8: '命中率', 9: '回避率' });
    expect(
        r.trackCacheKeyUsage.mock.calls.every(
            ([key]) => !key.includes('Accuracy') && !key.includes('Evasion')
        )
    ).toBe(true);
    r.enabled = false;
    expect(draw(8)).toBe('命中率');
    expect(new Base().drawText('命中率')).toBe('命中率');
});
