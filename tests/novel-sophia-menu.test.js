import { afterEach, expect, it, vi } from 'vitest';
import {
    collectNovelEngineScenarioEntries,
    NovelEngineSpeakerTranslator,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/NovelEngineSpeakerTranslator.js';
import { SophiaMenuRecordTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SophiaMenuRecordTranslator.js';
import { AltMenuScreen2MzTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AltMenuScreen2MzTranslator.js';
import { extractJavaScriptTextCatalog } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';

afterEach(() => vi.unstubAllGlobals());

function runtime(translator, translations) {
    const enabled = vi.fn(() => true);
    const cache = new Map(Object.entries(translations));
    const trackCacheKeyUsage = vi.fn();
    vi.spyOn(translator, 'getRuntime').mockReturnValue({
        isTranslationEnabled: enabled,
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage,
    });
    if (translator.prepareDynamicValueTag)
        vi.spyOn(translator, 'prepareDynamicValueTag').mockImplementation(() => {});
    return { enabled, trackCacheKeyUsage };
}

it('opens the novel from the canonical map name and only translates the drawn speaker', async () => {
    const draw = vi.fn();
    const novel = { _speaker: '恵', DEFAULT_CHARA_COLORS: { 恵: '#000000' } };
    const map = { name: 'Opening', _translateOriginal: { name: 'オープニング' } };
    class Message {
        contents = { drawText: draw };
        drawNovelSpeakerName() {
            this.contents.drawText(novel._speaker);
        }
    }
    const opening = { isOpeningMap: () => false };
    vi.stubGlobal('window', {
        NovelEngine: novel,
        Opening: opening,
        Window_Message: Message,
        $gameMap: { mapId: () => 1 },
        $dataMapInfos: [null, map],
    });
    const translator = new NovelEngineSpeakerTranslator();
    const { enabled, trackCacheKeyUsage } = runtime(translator, { 'actor_name:恵': 'Megumi' });
    expect(translator.enablePluginTranslation()).toBe(true);
    expect(opening.isOpeningMap()).toBe(true);
    expect(map.name).toBe('Opening');
    expect(await translator.buildScanEntries()).toEqual([{ text: '恵' }]);
    const message = new Message();
    message.drawNovelSpeakerName();
    message.drawNovelSpeakerName();
    enabled.mockReturnValue(false);
    message.drawNovelSpeakerName();
    expect(draw.mock.calls).toEqual([['Megumi'], ['Megumi'], ['恵']]);
    expect(novel._speaker).toBe('恵');
    expect(trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        'actor_name:恵',
        'actor_name:恵',
    ]);
});

it('collects each branch on native page boundaries and scans mob names as actor names', () => {
    const novel = {
        normalizeDailyTalkSections: (raw) => raw,
        extractChapterFromDoc: (raw) => raw.slice(raw.indexOf('\n') + 1),
        parseScenario: (raw) => {
            expect(raw).not.toContain('進行度');
            expect(raw).not.toContain('掛け合い');
            return raw
                .trim()
                .split(/\n\s*\n/)
                .map((text) => ({ type: 'mob', name: '村人', text }));
        },
        wrapText: (text, width) => {
            expect(width).toBe(5);
            return text.split('\n');
        },
        paginate: (lines, perPage) => {
            expect(perPage).toBe(2);
            return [lines.slice(0, 2), lines.slice(2)].filter((page) => page.length);
        },
    };
    const raw =
        '#### opening\n<掛け合い恵>\n\n<進行度1>\n\n一行目\n二行目\n三行目\n\n<進行度2>\n\n別の台詞\n\n</掛け合い>';
    expect(collectNovelEngineScenarioEntries(novel, [raw], { maxChars: 5, perPage: 2 })).toEqual([
        { text: '村人', cacheType: 'actor_name' },
        { text: '一行目\n二行目', cacheType: 'message' },
        { text: '三行目', cacheType: 'message' },
        { text: '村人', cacheType: 'actor_name' },
        { text: '別の台詞', cacheType: 'message' },
    ]);
});

it('translates the record once per draw and measures the translated location prefix', () => {
    const draw = vi.fn();
    class Base {
        initialize() {}
        drawText(...args) {
            draw(...args);
        }
        textWidth(text) {
            return text.length;
        }
    }
    class Menu {
        createSophiaRecordWindow() {
            new Base().drawText('経験人数　1人');
        }
    }
    class Window_MapNameAlt3 extends Base {}
    vi.stubGlobal('window', {
        Window_Base: Base,
        Scene_Menu: Menu,
        $plugins: [
            {
                name: 'AltMenuScreen2MZ',
                status: true,
                parameters: { 'location string': '現在地:' },
            },
        ],
    });
    const record = new SophiaMenuRecordTranslator();
    for (const entry of extractJavaScriptTextCatalog('win.drawText("経験人数　" + count + "人");')
        .entries)
        record.entries.set(entry.text, entry);
    record.compileSourceEntries();
    vi.spyOn(record, 'precomputeCounts').mockResolvedValue();
    runtime(record, { 'plugin_sophia_menu_record:経験人数　\\COT[0]人': 'Partners: \\COT[0]' });
    expect(record.enablePluginTranslation()).toBe(true);
    new Menu().createSophiaRecordWindow();
    new Base().drawText('経験人数　1人');
    expect(draw.mock.calls).toEqual([['Partners: 1'], ['経験人数　1人']]);

    const alt = new AltMenuScreen2MzTranslator();
    runtime(alt, { 'plugin_alt_menu_screen_2_mz:現在地:': 'Location:' });
    expect(alt.enablePluginTranslation()).toBe(true);
    const location = new Window_MapNameAlt3();
    location.initialize();
    expect(location.textWidth('現在地:')).toBe('Location:'.length);
    location.drawText('現在地:');
    location.drawText("Ars's House");
    expect(draw.mock.calls.slice(-2)).toEqual([['Location:'], ["Ars's House"]]);
});
