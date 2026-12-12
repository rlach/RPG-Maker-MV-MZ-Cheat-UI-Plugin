import { afterEach, expect, it, vi } from 'vitest';
import { FscFarmPresentationTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FscFarmPresentationTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('collects popup commands and shares the authored DText key between missions and saves', async () => {
    const source = '\\c[1]\\ow[3]目標\\n残り（\\V[2]/3）';
    const normalized = '\\c[1]\\ow[3]目標\n残り（\\V[2]/3）';
    const popup = 'メニューが解放されました！';
    const interpreter = { code: 357, parameters: ['FSC_DiaryMonologue', 'showMonologue', '', { text: popup }] };
    const plugins = [
        { name: 'FSC_DiaryMonologue', status: true, parameters: {} },
        { name: 'FSC_SaveScreen', status: true, parameters: {} },
        { name: 'MissionSystem', status: true, parameters: { missionTable: JSON.stringify([{ text: source }]) } },
    ];
    const drawManual = vi.fn();
    const slot = { drawManual, refresh: vi.fn() };
    function Scene_Map() {}
    Scene_Map.prototype.startDiaryMonologue = vi.fn();
    const show = Scene_Map.prototype.startDiaryMonologue;
    function Scene_File() {}
    Scene_File.prototype.fscCreate = function () { this._fscSlots = [slot]; };
    vi.stubGlobal('window', {$plugins: plugins, Scene_Map, Scene_File});
    const translator = new FscFarmPresentationTranslator();
    await translator.collectAdditionalTexts();
    translator.collectCommandTexts([interpreter]);
    expect(translator.getPendingSourceEntries()).toEqual(expect.arrayContaining([
        { type: 'plugin_dtext', value: normalized },
        { type: 'plugin_fsc_farm_presentation', value: popup },
    ]));
    expect(translator.getPendingSourceEntries().some(({ value }) => value === '目標\n残り（2/3）')).toBe(false);

    const translated = new Map([
        ['plugin_dtext:' + normalized, '\\c[1]\\ow[3]Goal\nRemaining (\\V[2]/3)'],
        ['plugin_fsc_farm_presentation:' + popup, 'The menu is unlocked!'],
    ]);
    const runtime = {
        isTranslationEnabled: () => true,
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (key) => translated.has(key),
        translationCache: translated,
        trackCacheKeyUsage: vi.fn(),
    };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    vi.spyOn(translator, 'precomputeCounts').mockResolvedValue();
    expect(translator.enablePluginTranslation()).toBe(true);
    const options = { text: popup, frameImage: 'goal/goal_window2' };
    new Scene_Map().startDiaryMonologue(options);
    expect(show).toHaveBeenCalledWith({ ...options, text: 'The menu is unlocked!' });
    expect(options.text).toBe(popup);

    new Scene_File().fscCreate();
    const info = { fsc: { mission: '目標\n残り（2/3）' } };
    const bitmap = { drawText: vi.fn() };
    slot.drawManual(bitmap, 500, info);
    expect(drawManual).toHaveBeenCalledWith(bitmap, 500, { fsc: { mission: 'Goal\nRemaining (2/3)' } });
    expect(info.fsc.mission).toBe('目標\n残り（2/3）');
});
