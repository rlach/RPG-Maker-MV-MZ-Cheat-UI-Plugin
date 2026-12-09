import { afterEach, expect, it, vi } from 'vitest';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
import {
    MppChoiceExTranslator,
    MPP_CHOICE_CONDITION_TAGS,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/MppChoiceExTranslator.js';
afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});
function engine() {
    vi.stubGlobal('window', globalThis);
    const runtime = {
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache: new Map(),
        maxLineWidth: 55,
        cleanTranslatedText: (s) => s,
        wrapText: (s) => s,
    };
    const e = new AIEngine(runtime);
    e.addPluginTags('MPP_ChoiceEX', MPP_CHOICE_CONDITION_TAGS);
    return e;
}
it.each(['tags', 'legacy'])(
    'masks plain conditions and rejects missing or altered tokens (%s)',
    (format) => {
        const e = engine();
        e.tagManager.setTagFormat(format);
        const source = '行く if(s[1]) en(s[744] || s[442])';
        const p = e.tagManager.preprocessTags(source);
        expect(p.preprocessedText).not.toContain('s[744]');
        expect(p.preprocessedText).not.toContain('s[1]');
        const good = e.tagManager.postprocessTags(
            p.preprocessedText.replace('行く', 'Go'),
            p.tagCounts,
            p.caseMap
        );
        expect(good.valid).toBe(true);
        expect(good.text).toBe('Go if(s[1]) en(s[744] || s[442])');
        expect(e.tagManager.postprocessTags('Go', p.tagCounts, p.caseMap).valid).toBe(false);
        expect(
            e.tagManager.postprocessTags(
                p.preprocessedText.replace(/\(0\)/g, '(99)'),
                p.tagCounts,
                p.caseMap
            ).valid
        ).toBe(false);
    }
);
it('keeps script payloads byte-for-byte, including nested brackets, parentheses and operators', () => {
    const e = engine();
    const source = '行く en((s[744] || s[442]) && v[5] > 0) if(!s[2])';
    const p = e.tagManager.preprocessTags(source),
        r = e.tagManager.postprocessTags(
            p.preprocessedText.replace('行く', 'Go'),
            p.tagCounts,
            p.caseMap
        );
    expect(r.valid).toBe(true);
    expect(r.text).toBe(source.replace('行く', 'Go'));
    e.removePluginTags('MPP_ChoiceEX');
    expect(e.tagManager.preprocessTags('行く en(s[744])').preprocessedText).toContain('en(s[744])');
    vi.stubGlobal('$plugins', [{ name: 'MPP_ChoiceEX', status: false }]);
    expect(new MppChoiceExTranslator().detectPlugin()).toBe(false);
});
it('sends only masked conditions through the full choice request and retains the original cache identity', async () => {
    const e = engine();
    e.selectedModel = 'test';
    e.askAiIfTextTranslated = false;
    vi.spyOn(e.tagManager, 'buildNameHints').mockReturnValue('');
    vi.spyOn(e, 'requestChatCompletion').mockImplementation(async (payload) => {
        const content = payload.messages.findLast((m) => m.role === 'user').content;
        const values = JSON.parse(content.slice(content.indexOf('{')));
        expect(JSON.stringify(values)).not.toContain('s[744]');
        expect(JSON.stringify(values)).not.toContain('s[442]');
        return {
            text: JSON.stringify(
                Object.fromEntries(
                    Object.entries(values).map(([k, v]) => [k, v.replace('行く', 'Go')])
                )
            ),
        };
    });
    const source = '行く en(s[744] || s[442])',
        item = { type: 'choice', id: 1, value: source, cacheKey: 'choice:ja-en-' + source };
    const result = await e.batchTranslate([item]);
    expect(result.failures).toHaveLength(0);
    expect(result.successes[0].translated).toBe('Go en(s[744] || s[442])');
    expect(result.successes[0].cacheKey).toBe(item.cacheKey);
    expect(item.value).toBe(source);
});
it('rejects invented plain conditions even alongside the correct protected placeholder', () => {
    const e = engine(),
        p = e.tagManager.preprocessTags('行く en(s[744])');
    const result = e.tagManager.postprocessTags(
        'en(s[999]) ' + p.preprocessedText,
        p.tagCounts,
        p.caseMap
    );
    expect(result.valid).toBe(false);
    expect(result.errorReason).toBe('Unmasked plugin control code in output');
});
it('rejects reordering multiple conditions because the native plugin evaluates the first occurrence', () => {
    const e = engine(),
        p = e.tagManager.preprocessTags('行く en(s[1]) en(s[2])');
    const swapped = p.preprocessedText
        .replace('(0)', '(temp)')
        .replace('(1)', '(0)')
        .replace('(temp)', '(1)');
    expect(e.tagManager.postprocessTags(swapped, p.tagCounts, p.caseMap).valid).toBe(false);
});
it('keeps restored condition code outside the final typography cleaner', () => {
    const e = engine();
    e.runtime.cleanTranslatedText = (s) => s.replace(/>\s+"/g, '">"');
    const source = 'Go en(v[5] > "A")';
    expect(e.cleanTranslatedText(source)).toBe(source);
    expect(e.cleanTranslatedText('Prose > "quoted"')).not.toBe('Prose > "quoted"');
});
