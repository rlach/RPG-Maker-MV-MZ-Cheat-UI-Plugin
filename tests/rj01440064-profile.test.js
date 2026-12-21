import { afterEach, expect, it, vi } from 'vitest';
import { installVariableDisplayContexts } from '../cheat-engine/www/cheat/js/translation-runtime/VariableDisplayContext.js';
import { Rj01440064ProfileTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/Rj01440064ProfileTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('translates adjacent profile variables as one label without changing their stored values', async () => {
    const values = { 15: '女', 16: '児', 17: 'unrelated' };
    const variables = {
        _translateOriginalValue: (id) => values[id],
        value: (id) => ({ 15: 'Female', 16: 'Child' })[id] ?? values[id],
    };
    class Window_Base {
        convertEscapeCharacters(text) {
            return text
                .replace(/\\\\/g, '\x00')
                .replace(/\\V\[(\d+)\]/gi, (_, id) => variables.value(id))
                .replace(/\x00/g, '\\');
        }
    }
    class Window_ChoiceList extends Window_Base {
        commandName() {
            return 'Attribute (Seen as) \\C[4]【\\V[15]\\V[16]】\\C[0]';
        }
    }
    const $dataSystem = { gameTitle: 'えぶりーでぱんつ!!! Ver1.00' };
    vi.stubGlobal('window', {
        $dataSystem,
        $gameVariables: variables,
        $plugins: [{ name: 'DTextPicture', status: true }],
        Window_Base,
        Window_ChoiceList,
    });
    const events = Array(151).fill(null);
    events[150] = { list: [{ code: 408, parameters: ['\\>子供/女児/女性'] }] };
    vi.stubGlobal('fetch', async () => ({ ok: true, text: async () => JSON.stringify(events) }));

    const translator = new Rj01440064ProfileTranslator();
    const type = translator.getCacheType();
    const cache = new Map([[type + ':女児', 'Schoolgirl']]);
    let enabled = true;
    const runtime = {
        engine: {},
        isTranslationEnabled: () => enabled,
        getCacheKey: (text, kind) => kind + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    translator.getRuntime = () => runtime;
    installVariableDisplayContexts(runtime);
    expect(translator.detectPlugin()).toBe(true);
    translator.enablePluginTranslation();
    await translator.precomputeCounts();
    expect([...translator.entries.keys()]).toEqual(['子供', '女児', '女性']);
    expect(new Window_ChoiceList().commandName(0)).toBe(
        'Attribute (Seen as) \\C[4]【Schoolgirl】\\C[0]'
    );

    const renderer = new Window_Base();
    expect(renderer.convertEscapeCharacters('\\C[4]\\V[15]\\v[16]\\C[0] \\V[17]')).toBe(
        '\\C[4]Schoolgirl\\C[0] unrelated'
    );
    expect(renderer.convertEscapeCharacters('\\\\V[15]\\V[16]')).toBe('\\V[15]Child');
    values[16] = '性';
    expect(renderer.convertEscapeCharacters('\\V[15]\\V[16]')).toBe('女性');
    expect(runtime.trackCacheKeyUsage).toHaveBeenCalledWith(
        type + ':女性',
        expect.objectContaining({ harvestMissing: true })
    );
    expect(values).toEqual({ 15: '女', 16: '性', 17: 'unrelated' });
    enabled = false;
    expect(translator.rewriteProfileVariables('\\V[15]\\V[16]')).toBe('\\V[15]\\V[16]');
    $dataSystem.gameTitle = 'Other game';
    expect(translator.detectPlugin()).toBe(false);
});
