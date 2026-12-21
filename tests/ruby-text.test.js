import {
    RubiRiruTranslator,
    RUBI_RIRU_TAGS,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/RubiRiruTranslator.js';
import { afterEach, expect, it, vi } from 'vitest';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
import {
    RubyTextTranslator,
    RUBY_TEXT_TAGS,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/RubyTextTranslator.js';
afterEach(() => vi.unstubAllGlobals());
function engineWithRuby(plugin = 'RubyText', tags = RUBY_TEXT_TAGS) {
    vi.stubGlobal('window', globalThis);
    const rt = {
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache: new Map(),
        maxLineWidth: 55,
        cleanTranslatedText: (value) => value,
        wrapText: (value) => value,
    };
    const engine = new AIEngine(rt);
    engine.addPluginTags(plugin, tags);
    return engine;
}
it.each(['tags', 'legacy'])(
    'sends only ruby base text and does not restore reading or RB (%s)',
    (format) => {
        const engine = engineWithRuby();
        const tags = engine.tagManager;
        tags.setTagFormat(format);
        const source = 'ルイ、\\rb[大丈夫,だいじょうぶ]？';
        const prepared = tags.preprocessTags(source);
        expect(prepared.preprocessedText).toBe('ルイ、大丈夫？');
        const result = tags.postprocessTags(
            'Louis, are you okay?',
            prepared.tagCounts,
            prepared.caseMap
        );
        expect(result.valid).toBe(true);
        expect(result.text).toBe('Louis, are you okay?');
        expect(source).toContain('\\rb[');
    }
);
it('handles nested brackets, nested ruby, ESC controls, multiple annotations and the native last-comma rule', () => {
    const tags = engineWithRuby().tagManager;
    expect(
        tags.prepareTranslationText('\\RB[\\C[2]大丈夫\\C[0],だいじょうぶ]、\x1brb[旅,たび]')
    ).toBe('\\C[2]大丈夫\\C[0]、旅');
    expect(tags.prepareTranslationText('\\rb[one,two,reading]')).toBe('one,two');
    expect(tags.prepareTranslationText('\\rb[\\rb[字,じ],outer]')).toBe('字');
    expect(tags.prepareTranslationText('\\rb[missing comma]')).toBe('\\rb[missing comma]');
    expect(tags.prepareTranslationText('\\rb[unclosed,reading')).toBe('\\rb[unclosed,reading');
    const prepared = tags.preprocessTags('\\rb[\\C[2]大丈夫\\C[0],だいじょうぶ]');
    const result = tags.postprocessTags(
        prepared.preprocessedText,
        prepared.tagCounts,
        prepared.caseMap
    );
    expect(result.valid).toBe(true);
    expect(result.text).toBe('\\C[2]大丈夫\\C[0]');
});
it('keeps behavior opt-in and strips literal ruby accidentally returned by the model', () => {
    const engine = engineWithRuby();
    const tags = engine.tagManager;
    const prepared = tags.preprocessTags('\\rb[字,じ]');
    expect(
        tags.postprocessTags('\\rb[Word,reading]', prepared.tagCounts, prepared.caseMap).text
    ).toBe('Word');
    engine.removePluginTags('RubyText');
    expect(engine.tagManager.prepareTranslationText('\\rb[字,じ]')).toBe('\\rb[字,じ]');
    vi.stubGlobal('$plugins', [{ name: 'RubyText', status: false }]);
    expect(new RubyTextTranslator().detectPlugin()).toBe(false);
    $plugins[0].status = true;
    expect(new RubyTextTranslator().detectPlugin()).toBe(true);
});
it('limits R to enabled Rubi_riru and preserves unrelated tags', () => {
    const translator = new RubiRiruTranslator();
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('$plugins', [{ name: 'Rubi_riru', status: false }]);
    expect(translator.detectPlugin()).toBe(false);
    expect(engineWithRuby().tagManager.prepareTranslationText('\\R[兵,つわもの]')).toBe(
        '\\R[兵,つわもの]'
    );
    $plugins[0].status = true;
    expect(translator.detectPlugin()).toBe(true);
    const register = vi.spyOn(translator, 'registerPluginCustomTags').mockImplementation(() => {});
    expect(translator.enablePluginTranslation()).toBe(true);
    expect(register).toHaveBeenCalledWith(RUBI_RIRU_TAGS);
    const tags = engineWithRuby('Rubi_riru', RUBI_RIRU_TAGS).tagManager;
    expect(tags.prepareTranslationText('\\C[2]\\r[兵,つわもの]\\C[0]、\x1bR[字,じ,extra]')).toBe(
        '\\C[2]兵\\C[0]、字'
    );
    expect(tags.prepareTranslationText('\\r[階/きざはし]')).toBe('階');
    expect(tags.prepareTranslationText('\\R[A/B]')).toBe('\\R[A/B]');
    expect(tags.prepareTranslationText('\\R[missing] \\RB[字,じ]')).toBe(
        '\\R[missing] \\RB[字,じ]'
    );
    for (const format of ['legacy', 'tags']) {
        tags.setTagFormat(format);
        const prepared = tags.preprocessTags('\\R[超越者の武器,オーバードウェポン]');
        expect(prepared.preprocessedText).toBe('超越者の武器');
        const result = tags.postprocessTags(
            '\\R[Weapon,reading]',
            prepared.tagCounts,
            prepared.caseMap
        );
        expect(result.valid).toBe(true);
        expect(result.text).toBe('Weapon');
    }
});
it.each([
    ['RubyText', RUBY_TEXT_TAGS, 'rb'],
    ['Rubi_riru', RUBI_RIRU_TAGS, 'R'],
])(
    'exercises the full AI request/response path while retaining the original %s cache key',
    async (plugin, tags, symbol) => {
        const engine = engineWithRuby(plugin, tags);
        engine.selectedModel = 'test';
        engine.askAiIfTextTranslated = false;
        vi.spyOn(engine.tagManager, 'buildNameHints').mockReturnValue('');
        vi.spyOn(engine, 'requestChatCompletion').mockImplementation(async (payload) => {
            const content = payload.messages.findLast((message) => message.role === 'user').content;
            const values = JSON.parse(content.slice(content.indexOf('{')));
            expect(Object.values(values)).toEqual(['ルイ、大丈夫？']);
            return { text: JSON.stringify({ [Object.keys(values)[0]]: 'Louis, are you okay?' }) };
        });
        const source = 'ルイ、\\' + symbol + '[大丈夫,だいじょうぶ]？';
        const item = { type: 'message', id: 1, value: source, cacheKey: 'message:ja-en-' + source };
        const original = JSON.stringify(item);
        const result = await engine.batchTranslate([item]);
        expect(result.failures).toHaveLength(0);
        expect(result.successes).toHaveLength(1);
        expect(result.successes[0].cacheKey).toBe(item.cacheKey);
        expect(result.successes[0].translated).toBe('Louis, are you okay?');
        expect(JSON.stringify(item)).toBe(original);
    }
);
import { isCutOffTranslation } from '../cheat-engine/www/cheat/translate-engines/ai-engine/TranslationSuspicions.js';
it('validates punctuation against visible ruby bases rather than deleting the final word', () => {
    const tags = engineWithRuby().tagManager;
    expect(
        isCutOffTranslation('\\rb[魅了,みりょう]…\\rb[完了,かんりょう]', 'Charm... complete', tags)
    ).toBe(false);
    expect(
        isCutOffTranslation('そっかぁ… \\rb[残念,ざんねん]', "I see... that's too bad", tags)
    ).toBe(false);
    expect(isCutOffTranslation('\\rb[完了,かんりょう]。', 'Complete', tags)).toBe(true);
    expect(isCutOffTranslation('\\rb[完了,かんりょう]。', 'Complete.', tags)).toBe(false);
});
