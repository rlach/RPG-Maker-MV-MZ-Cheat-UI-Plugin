import { afterEach, expect, it, vi } from 'vitest';
import {
    SceneSkillLearningListTranslator,
    SealActorCommandTranslator,
    SkmEquipinfoWindowTranslator,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/EquipmentAndSkillDisplayTranslators.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

async function setup(Translator, parameters = {}, source = '') {
    class Base {
        drawText(text) {
            return text;
        }
        drawTextEx(text) {
            return text;
        }
        textWidth(text) {
            return text.length;
        }
    }

    const translator = new Translator();
    const plugin = { name: translator.getPluginName(), status: true, parameters };
    vi.stubGlobal('window', { Window_Base: Base, $plugins: [plugin] });
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => ({
            ok: true,
            text: async () =>
                path === 'js/plugins.js'
                    ? 'var $plugins=' + JSON.stringify([plugin]) + ';'
                    : path.startsWith('data/')
                      ? '[]'
                      : source,
        }))
    );

    const cache = new Map();
    const runtime = {
        engine: {},
        isTranslationEnabled: vi.fn(() => true),
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    await translator.precomputeCounts();
    expect(translator.enablePluginTranslation()).toBe(true);
    function save(source, target) {
        const key = runtime.getCacheKey(source, translator.getCacheType());
        cache.set(key, target);
        return key;
    }
    return { Base, translator, runtime, save };
}

it('uses original preview labels for drawing and measuring split trait rows', async () => {
    const { Base, runtime, translator, save } = await setup(
        SkmEquipinfoWindowTranslator,
        {
            ParamLabels: JSON.stringify([JSON.stringify({ ParamId: '2', Label: '攻：' })]),
        },
        'const defaultXParamLabels = { 7: "HP再生率" };'
    );
    class Window_ItemPreview extends Base {}
    const preview = new Window_ItemPreview();
    expect(translator.getPendingSourceEntries().map(({ value }) => value)).toContain('攻：');
    const key = save('攻：', 'ATK:');
    save('HP再生率', 'HP Regen');
    expect(preview.drawText('攻：')).toBe('ATK:');
    expect(preview.textWidth('攻： ')).toBe('ATK: '.length);
    expect(preview.drawText('HP再生率: ')).toBe('HP Regen: ');
    expect(preview.drawText('+10%')).toBe('+10%');
    expect(preview.drawText('+2回')).toBe('+2回');
    expect(new Base().drawText('攻：')).toBe('攻：');
    expect(runtime.trackCacheKeyUsage.mock.calls.filter(([seen]) => seen === key)).toHaveLength(2);
    expect(runtime.trackCacheKeyUsage.mock.calls.some(([seen]) => seen.includes('ATK'))).toBe(
        false
    );
    runtime.isTranslationEnabled.mockReturnValue(false);
    expect(preview.drawText('攻：')).toBe('攻：');
});

it('preserves the level placeholder and measures the translated learning label', async () => {
    const { Base, save } = await setup(SceneSkillLearningListTranslator);
    class Window_SkillList extends Base {}
    save(String.raw`LV \COT[0] で習得`, String.raw`Learned at Lv \COT[0]`);
    save('習得済み', 'Learned');
    const skillList = new Window_SkillList();
    expect(skillList.drawText('LV 05 で習得')).toBe('Learned at Lv 05');
    expect(skillList.textWidth('LV 00 で習得')).toBe('Learned at Lv 00'.length);
    expect(skillList.drawText('習得済み')).toBe('Learned');
});

it('passes the translated seal sign and its original escape tags to the renderer', async () => {
    const source = String.raw`\c[2]\i[1]禁止\i[1]`;
    const target = String.raw`\c[2]\i[1]Blocked\i[1]`;
    const { Base, save } = await setup(SealActorCommandTranslator, { disableSign: source });
    class Window_ActorCommand extends Base {}
    save(source, target);
    expect(new Window_ActorCommand().drawTextEx(source)).toBe(target);
});
