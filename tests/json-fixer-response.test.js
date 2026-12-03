import { afterEach, expect, it, vi } from 'vitest';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';

afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
});

function setup(mode, invalid, repaired = (key) => ({ [key]: 'Translated' })) {
    vi.stubGlobal('window', globalThis);
    const engine = new AIEngine({
        sourceLang: 'ja',
        targetLang: 'en',
        translationCache: new Map(),
    });
    engine.selectedModel = 'test';
    engine.askAiIfTextTranslated = false;
    engine.invalidJsonHandlingStrategy = 'useJsonFixer';
    engine.useJsonFixer = true;
    vi.spyOn(engine.tagManager, 'buildNameHints').mockReturnValue('');
    let key;
    const fetch = vi.fn(async (url, options) => {
        if (String(url).includes('/json-fixer/')) {
            return new Response(JSON.stringify({ fixed_json: JSON.stringify(repaired(key)) }), {
                headers: { 'content-type': 'application/json' },
            });
        }
        const payload = JSON.parse(options.body);
        const content = payload.messages.at(-1).content;
        key = Object.keys(JSON.parse(content.slice(content.indexOf('{'))))[0];
        const output = invalid === 'syntax' ? `{"${key}": nope}` : JSON.stringify({ [key]: 123 });
        if (mode === 'non-streaming')
            return new Response(JSON.stringify({ choices: [{ message: { content: output } }] }), {
                headers: { 'content-type': 'application/json' },
            });
        const event =
            'data: ' +
            JSON.stringify({ choices: [{ delta: { content: output } }] }) +
            '\n\ndata: [DONE]\n\n';
        return new Response(
            new ReadableStream({
                start(controller) {
                    controller.enqueue(new TextEncoder().encode(event));
                    controller.close();
                },
            }),
            { headers: { 'content-type': 'text/event-stream' } }
        );
    });
    vi.stubGlobal('fetch', fetch);
    return { engine, fetch };
}

const item = { type: 'item_name', id: 1, value: '原文', cacheKey: 'source' };

it.each([
    ['streaming', 'syntax'],
    ['non-streaming', 'syntax'],
    ['streaming', 'shape'],
    ['non-streaming', 'shape'],
])(
    'accepts a repaired object after a %s %s failure without another repair request',
    async (mode, invalid) => {
        const { engine, fetch } = setup(mode, invalid);
        const result = await engine.batchTranslate([item]);
        expect(result.failures).toEqual([]);
        expect(result.successes).toEqual([
            expect.objectContaining({ cacheKey: 'source', translated: 'Translated' }),
        ]);
        expect(
            fetch.mock.calls.filter(([url]) => String(url).includes('/json-fixer/'))
        ).toHaveLength(1);
        expect(fetch).toHaveBeenCalledTimes(2);
    }
);

it('still rejects a repaired object with the wrong keys', async () => {
    const { engine } = setup('non-streaming', 'syntax', () => ({ unknown: 'Wrong item' }));
    const result = await engine.batchTranslate([item]);
    expect(result.successes).toEqual([]);
    expect(result.failures).toHaveLength(1);
});

it('does not send data to the fixer when external repair is disabled', async () => {
    const { engine, fetch } = setup('streaming', 'syntax');
    engine.useJsonFixer = false;
    const result = await engine.batchTranslate([item]);
    expect(result.successes).toEqual([]);
    expect(result.failures).toHaveLength(1);
    expect(fetch).toHaveBeenCalledTimes(1);
});
