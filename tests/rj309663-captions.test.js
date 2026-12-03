import { afterEach, expect, it, vi } from 'vitest';
import { FtkrSkillTreeSystemTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FtkrSkillTreeSystemTranslator.js';
import { installEquipmentCaptionDrawing } from '../cheat-engine/www/cheat/translate-engines/translation-phases/EquipmentCaptionDrawing.js';
afterEach(() => vi.unstubAllGlobals());
it('collects hardcoded FTKR drawing captions from enabled original source', async () => {
    vi.stubGlobal('window', {
        $plugins: [{ name: 'FTKR_SkillTreeSystem', status: true, parameters: {} }],
    });
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
            ok: true,
            text: async () =>
                'Window_StsCost.prototype.drawAllCost=function(){this.drawText("所持SP",0,70,200);};',
        }))
    );
    const t = new FtkrSkillTreeSystemTranslator();
    await t.precomputeCounts();
    expect(t._scanEntries.some((e) => e.text === '所持SP')).toBe(true);
    expect(fetch).toHaveBeenCalledOnce();
    await t.precomputeCounts();
    expect(fetch).toHaveBeenCalledOnce();
});
it('draws hardcoded system equipment labels without changing originals or harvesting English', () => {
    class Status {
        drawText(text) {
            return text;
        }
    }
    vi.stubGlobal('window', { Window_Status: Status });
    const system = {
        equipTypesOriginal: ['', '武器', '防具'],
        equipTypes: ['', 'Weapon', 'Armor'],
    };
    const t = installEquipmentCaptionDrawing(system);
    const r = {
        engine: { addPluginTags: vi.fn() },
        isTranslationEnabled: () => true,
        translationCache: new Map([['equipType:武器', 'Weapon']]),
        getCacheKey: (s, type) => type + ':' + s,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    t.getRuntime = () => r;
    window.__TranslationRuntime = r;
    const panel = new Status();
    expect(panel.drawText('Mage')).toBe('Mage');
    expect(panel.drawText('武器')).toBe('Weapon');
    expect(panel.drawText('Mage')).toBe('Mage');
    expect(panel.drawText('武器')).toBe('Weapon');
    expect(panel.drawText('Weapon')).toBe('Weapon');
    expect(r.engine.addPluginTags).toHaveBeenCalledOnce();
    expect(r.engine.addPluginTags.mock.calls[0][0]).toBe('CoreEquipmentCaptions');
    expect(r.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        'equipType:武器',
        'equipType:武器',
    ]);
    const patched = Status.prototype.drawText;
    installEquipmentCaptionDrawing(system);
    expect(Status.prototype.drawText).toBe(patched);
    r.isTranslationEnabled = () => false;
    expect(panel.drawText('武器')).toBe('武器');
    expect(system.equipTypesOriginal).toEqual(['', '武器', '防具']);
});
