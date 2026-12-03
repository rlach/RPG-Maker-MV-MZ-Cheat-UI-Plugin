import { afterEach, expect, it, vi } from 'vitest';
import {
    ChronusTranslator,
    protectChronusFormat,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/ChronusTranslator.js';
import { NuunMenuScreenExTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/NuunMenuScreenExTranslator.js';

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
        getCacheKey: (s, t) => `${t}:${s}`,
        translationCache: new Map(entries),
        trackCacheKeyUsage: vi.fn(),
        hasUsableCacheValue: (key) => r.translationCache.has(key),
    };
    return r;
}
it('protects every Chronus token and renders translated formats without interpreting English literals', async () => {
    vi.stubGlobal('window', globalThis);
    const parameters = {
        日時フォーマット1: 'MM月 DD日 DY',
        日時フォーマット2: 'AMHH時 MI分',
        曜日配列: '(月)',
        月名配列: 'Jan.',
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
            ok: true,
            text: async () =>
                `var $plugins = ${JSON.stringify([{ name: 'Chronus', status: true, parameters }])};`,
        }))
    );
    class Clock {
        convertDateFormatText(text) {
            return text
                .replace(/MM/g, '08')
                .replace(/DD/g, '15')
                .replace(/DY/g, '(月)')
                .replace(/AM/g, '午前')
                .replace(/HH/g, '09')
                .replace(/MI/g, '07');
        }
        getDateFormat(index) {
            return this.convertDateFormatText(parameters['日時フォーマット' + index]);
        }
        getWeekName() {
            return '(月)';
        }
        getTimeZoneName() {
            return '朝';
        }
    }
    vi.stubGlobal('Game_Chronus', Clock);
    const t = new ChronusTranslator();
    const r = runtime([['plugin_chronus:MM月 DD日 DY', '%M月 %D日 %Y']]);
    vi.spyOn(t, 'getRuntime').mockReturnValue(r);
    const tags = vi.spyOn(t, 'registerPluginCustomTags').mockImplementation(() => {});
    await t.precomputeCounts();
    expect(t.enablePluginTranslation()).toBe(true);
    const clock = new Clock();
    expect(clock.getDateFormat(1)).toBe('08月 15日 (月)');
    const source = protectChronusFormat(parameters['日時フォーマット1']);
    r.translationCache.set(
        'plugin_chronus:' + source,
        'Month: \\CHR[MM], day: \\CHR[DD] (\\CHR[DY])'
    );
    for (let i = 0; i < 3; i++) expect(clock.getDateFormat(1)).toBe('Month: 08, day: 15 ((月))');
    expect(r.trackCacheKeyUsage.mock.calls.every(([key]) => !key.includes('Month:'))).toBe(true);
    expect(parameters['日時フォーマット1']).toBe('MM月 DD日 DY');
    r.enabled = false;
    expect(clock.getDateFormat(1)).toBe('08月 15日 (月)');
    expect(tags.mock.calls[0][0][0]).toMatchObject({
        tagSymbol: 'CHR',
        maskValue: true,
        requiredConsistency: true,
    });
    expect(protectChronusFormat('YYYY MON MM DDALL DD HH24 HH AM MI DY TZ')).toBe(
        '\\CHR[YYYY] \\CHR[MON] \\CHR[MM] \\CHR[DDALL] \\CHR[DD] \\CHR[HH24] \\CHR[HH] \\CHR[AM] \\CHR[MI] \\CHR[DY] \\CHR[TZ]'
    );
});
it('scans NUUN v1.8 original header, footer, side and status labels and translates at dateDisplay', async () => {
    vi.stubGlobal('window', globalThis);
    const struct = (label) => JSON.stringify([JSON.stringify({ ParamName: label, DateSelect: 2 })]);
    const sourceParameters = {
        StatusList: struct('露出レベル'),
        InfoHeaderList: struct('所持金'),
        InfoList: struct('プレイ時間'),
        InfoSideList: struct('場所'),
    };
    vi.stubGlobal('$plugins', [
        {
            name: 'NUUN_MenuScreen',
            status: true,
            parameters: { InfoList: struct('Already translated') },
        },
    ]);
    vi.stubGlobal(
        'fetch',
        vi.fn(async () => ({
            ok: true,
            text: async () =>
                `var $plugins = ${JSON.stringify([{ name: 'NUUN_MenuScreen', status: true, parameters: sourceParameters }])};`,
        }))
    );
    class Base {
        drawText(text) {
            return text;
        }
    }
    class Info extends Base {
        dateDisplay(data) {
            return { label: this.drawText(data.ParamName), value: 125 };
        }
    }
    vi.stubGlobal('Window_Base', Base);
    vi.stubGlobal('Window_InfoMenu', Info);
    const t = new NuunMenuScreenExTranslator();
    const r = runtime([['plugin_nuun_menu_screen_ex:所持金', 'Money']]);
    vi.spyOn(t, 'getRuntime').mockReturnValue(r);
    await t.precomputeCounts();
    expect(t._knownRuntimeSourceTexts.has('Already translated')).toBe(false);
    for (const label of ['露出レベル', '所持金', 'プレイ時間', '場所'])
        expect(t._knownRuntimeSourceTexts.has(label)).toBe(true);
    expect(t.enablePluginTranslation()).toBe(true);
    const data = { ParamName: '所持金', DateSelect: 2 };
    for (let i = 0; i < 3; i++)
        expect(new Info().dateDisplay(data)).toEqual({ label: 'Money', value: 125 });
    expect(data.ParamName).toBe('所持金');
    expect(
        r.trackCacheKeyUsage.mock.calls.every(
            ([key]) => key === 'plugin_nuun_menu_screen_ex:所持金'
        )
    ).toBe(true);
    r.enabled = false;
    expect(new Info().dateDisplay(data)).toEqual({ label: '所持金', value: 125 });
});
