import { afterEach, expect, it, vi } from 'vitest';
import { TentaMessageTablesTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TentaMessageTablesTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('collects original table rows and renders them inside variable-only dialogue', async () => {
    const first = '最初の台詞';
    const second = '次の台詞';
    const variables = new Map([
        [90, first],
        [131, second],
        [132, 'Unrelated variable'],
    ]);
    class MessageWindow {
        convertEscapeCharacters(text) {
            return text
                .replace(/\\/g, '\x1b')
                .replace(/\x1b\x1b/g, '\\')
                .replace(/\x1bv\[(\d+)\]/gi, (_, id) => variables.get(Number(id)));
        }
    }
    vi.stubGlobal('window', {
        $plugins: [{ name: 'T_E_mes', status: true }],
        $gameVariables: { value: (id) => variables.get(id) },
        Window_Message: MessageWindow,
    });
    const files = {
        'js/plugins/T_E_mes.js':
            "DataManager._databaseFiles.push({src:'../mes/Act1_1.json'}, {src:'../mes/Yom1.json'});",
        'mes/Act1_1.json': JSON.stringify([{ me: first }, { me: second }, { me: '  ' }]),
        'mes/Yom1.json': JSON.stringify([{ me: first }, { me: '42' }, { No: 'Ignore metadata' }]),
    };
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => ({
            ok: path in files,
            text: async () => files[path],
        }))
    );

    const translator = new TentaMessageTablesTranslator();
    const cache = new Map();
    const runtime = {
        isTranslationEnabled: vi.fn(() => true),
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    expect(translator.detectPlugin()).toBe(true);
    expect(translator.enablePluginTranslation()).toBe(true);
    await translator.precomputeCounts();

    expect(
        translator.collectUntranslated({ runtime }).map(({ type, value }) => [type, value])
    ).toEqual([
        ['message_portrait', first],
        ['message_portrait', second],
    ]);
    const message = new MessageWindow();
    const template = String.raw`\^\v[90]\w[20]\v[131]\w[30]\v[132]\\v[90]`;
    const original = '\x1b^' + first + '\x1bw[20]' + second + '\x1bw[30]Unrelated variable\\v[90]';
    expect(message.convertEscapeCharacters(template)).toBe(original);
    const firstKey = 'message_portrait:' + first;
    const secondKey = 'message_portrait:' + second;
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        firstKey,
        secondKey,
    ]);

    cache.set(firstKey, 'First line');
    cache.set('message:' + second, 'Next line');
    const rendered = original.replace(first, 'First line').replace(second, 'Next line');
    expect(message.convertEscapeCharacters(template)).toBe(rendered);
    expect(message.convertEscapeCharacters(template)).toBe(rendered);
    expect(variables.get(90)).toBe(first);
    expect(variables.get(131)).toBe(second);
    expect(translator.collectUntranslated({ runtime })).toEqual([]);
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        firstKey,
        secondKey,
        firstKey,
        'message:' + second,
        firstKey,
        'message:' + second,
    ]);
    runtime.isTranslationEnabled.mockReturnValue(false);
    expect(message.convertEscapeCharacters(template)).toBe(original);
    expect(runtime.trackCacheKeyUsage).toHaveBeenCalledTimes(6);
    window.$plugins[0].status = false;
    expect(new TentaMessageTablesTranslator().detectPlugin()).toBe(false);
});
