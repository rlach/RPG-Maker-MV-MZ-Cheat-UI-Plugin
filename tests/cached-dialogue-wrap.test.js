import { afterEach, expect, it, vi } from 'vitest';
import { translateOnTheFlyMessageMethods as methods } from '../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyMessageMethods.js';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
import { TranslationBatchManager } from '../cheat-engine/www/cheat/translate-engines/batch-manager/TranslationBatchManager.js';
import { textFitsVisibleBox } from '../cheat-engine/www/cheat/js/translation-runtime/TextWrap.js';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});
const translated = "After hearing my brother's explanation, I observe the two of them again.";

function setup(limit = 64) {
    const message = { _texts: ['Original'] };
    vi.stubGlobal('$gameMessage', message);
    vi.stubGlobal('window', { $gameMessage: message });
    const font = {
        baseFontSize: 48,
        measureGlyph: (char) => (char === '0' ? 27 : 9),
        resizeFont: (size, step) => size + step * 12,
    };
    const runtime = {
        ...methods,
        sourceLang: 'ja',
        targetLang: 'en',
        enableTextWrapping: true,
        maxLineWidth: limit,
        maxLineWidthWithPortrait: limit,
        descriptionMaxLineWidth: limit,
        currentMessageWindow: null,
        cleanTranslatedText: (value) => value,
        translationCache: new Map(),
        persistCache: vi.fn(),
        markBatchFailuresAsUntranslated: vi.fn(),
        getAutomaticTextLayout: () => ({ width: limit * 27, maxChars: limit, font }),
    };
    runtime.setCacheValue = (key, value) => runtime.translationCache.set(key, value);
    runtime.engine = new AIEngine(runtime);
    runtime.engine.selectedModel = 'test';
    runtime.engine.askAiIfTextTranslated = false;
    vi.spyOn(runtime.engine.tagManager, 'buildNameHints').mockReturnValue('');
    vi.spyOn(runtime.engine, 'requestChatCompletion').mockImplementation(async (payload) => {
        const content = payload.messages.findLast((message) => message.role === 'user').content;
        const keys = Object.keys(JSON.parse(content.slice(content.indexOf('{'))));
        return { text: JSON.stringify(Object.fromEntries(keys.map((key) => [key, translated]))) };
    });
    return { runtime, message, font };
}

it.each(['message', 'message_portrait', 'item_description'])(
    'persists the hard-wrapped %s translation before display even when glyphs are narrow',
    async (type) => {
        const { runtime, message, font } = setup();
        const result = await runtime.engine.batchTranslate([
            {
                type,
                id: 1,
                value: '兄の説明を受け、あらためてそのふたりを観察する',
                cacheKey: 'source',
            },
        ]);
        expect(result.failures).toHaveLength(0);
        new TranslationBatchManager(runtime).applyBatchTranslationResults(result.successes, []);
        const cached = runtime.translationCache.get('source');
        expect(cached).toContain('\n');
        expect(cached.split('\n').every((line) => line.length <= 64)).toBe(true);
        expect(textFitsVisibleBox(cached, 64 * 27, 3, { font })).toBe(true);
        const wrap = vi.spyOn(runtime, 'wrapText').mockImplementation(() => {
            throw Error('Display must not wrap');
        });
        runtime.replaceMessageText(cached);
        expect(message._texts.join('\n')).toBe(cached);
        expect(wrap).not.toHaveBeenCalled();
    }
);

it('uses the corrected plugin geometry as the hard limit when generating a translation', async () => {
    const { runtime } = setup(47);
    const result = await runtime.engine.batchTranslate([
        {
            type: 'message',
            id: 1,
            value: '兄の説明を受け、あらためてそのふたりを観察する',
            cacheKey: 'source',
        },
    ]);
    expect(result.failures).toHaveLength(0);
    new TranslationBatchManager(runtime).applyBatchTranslationResults(result.successes, []);
    expect(
        runtime.translationCache
            .get('source')
            .split('\n')
            .every((line) => line.length <= 47)
    ).toBe(true);
});

it('never rewraps an existing cache entry on display, including one exceeding the current limit', () => {
    const { runtime, message } = setup(47);
    const wrap = vi.spyOn(runtime, 'wrapText').mockImplementation(() => {
        throw Error('Display must not wrap');
    });
    runtime.replaceMessageText(translated);
    expect(message._texts).toEqual([translated]);
    expect(message._texts[0]).toHaveLength(72);
    expect(wrap).not.toHaveBeenCalled();
});
