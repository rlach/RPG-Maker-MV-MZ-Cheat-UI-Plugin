import { afterEach, expect, it, vi } from 'vitest';
import { OtakuAdvTranslator, parseOtakuDialogue } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/OtakuAdvTranslator.js';
import { collectEventCommandEntries } from '../cheat-engine/www/cheat/js/EventCommandTraversal.js';
import { extractJavaScriptTextCatalog } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';

afterEach(() => vi.unstubAllGlobals());

function fixture() {
    const root = { $plugins: ['OtakuADV', 'OtakuUI_Message'].map(name => ({ name, status: true, parameters: {} })) };
    vi.stubGlobal('window', root);
    const translator = new OtakuAdvTranslator();
    translator.extractCatalog = extractJavaScriptTextCatalog;
    return { root, translator };
}
const block = (first, ...rest) => [
    { code: 101, parameters: ['', 0, 0, 2, ''] },
    ...[first, ...rest].map(text => ({ code: 401, parameters: [text] })),
];

it('matches native inline speaker/expression parsing without changing body whitespace or continuation lines', () => {
    expect(parseOtakuDialogue('莉央12＾ 見てなーい。\n次＾続く')).toEqual({ speaker: '莉央', text: ' 見てなーい。\n次＾続く' });
    expect(parseOtakuDialogue('普通の文章')).toBeNull();
    expect(parseOtakuDialogue(' ＾本文')).toBeNull();
    expect(parseOtakuDialogue('本文\n莉央＾続き')).toBeNull();
});

it('harvests speaker and body using the same standard keys as native Game_Message.add', () => {
    const { translator, root } = fixture();
    const list = [...block('莉央3＾見てなーい。', '続き'), ...block('地の文')];
    const entries = collectEventCommandEntries(list, { traversalExtensions: [translator.getEventCommandTraversalExtension()] });
    expect(entries.map(({type, value}) => ({type, value}))).toEqual([
        { type: 'speaker', value: '莉央' },
        { type: 'message', value: '見てなーい。\n続き' },
        { type: 'message', value: '地の文' },
    ]);
    translator.collectCommandTexts(list);
    expect(translator.getPendingSourceEntries()).toEqual(expect.arrayContaining([
        { type: 'speaker', value: '莉央' },
        { type: 'message', value: '見てなーい。\n続き' },
    ]));
    expect(translator.entries.has('莉央3＾見てなーい。')).toBe(false);
    root.$plugins[0].status = false;
    expect(translator.getEventCommandTraversalExtension()).toBeNull();
});

it('collects canonical character names and UI labels from original author tables, excluding portrait assets', () => {
    const { translator } = fixture();
    const catalog = translator.collectSourceCatalog('const defaults = { characterSettings: { rioName: "橘 莉央", rioShort: "莉央" }, bodyImage: "rio_body", title: "記録" };');
    for (const entry of catalog.entries) if (!translator.entries.has(entry.text)) translator.entries.set(entry.text, entry);
    expect(translator.entries.get('橘 莉央').cacheType).toBe('speaker');
    expect(translator.entries.get('莉央').cacheType).toBe('speaker');
    expect(translator.entries.has('記録')).toBe(true);
    expect(translator.entries.has('rio_body')).toBe(false);
});

it('translates names after native character/color lookup and backlog before layout without modifying saved sources', () => {
    const { translator, root } = fixture();
    const drawn = [];
    class Bitmap { drawText(text) { drawn.push(text); } }
    class Window_Base { initialize() {}
        drawText() {}
        drawTextEx() {}
        convertEscapeCharacters(text) { return text; }
    }
    class Game_Message {
        constructor() { this._texts = []; }
        faceName() { return ''; }
        add(text) {
            if (!this._texts.length) {
                const dialogue = parseOtakuDialogue(text);
                if (dialogue) {
                    this._speakerName = dialogue.speaker;
                    this.portraitIdentity = dialogue.speaker;
                    text = dialogue.text;
                }
            }
            this._texts.push(text);
        }
    }
    class Window_Message {
        startMessage() { this.renderedBody = root.$gameMessage._texts.join('\n'); }
    }
    class Window_NameBox extends Window_Base {
        refresh() {
            expect(this._name).toBe('莉央');
            this.color = 'rio';
            new Bitmap().drawText('橘 莉央');
        }
    }
    class Window_OtakuLogList extends Window_Base {}
    Object.assign(root, { Bitmap, Window_Base, Game_Message, Window_Message, Window_NameBox,
        $gameMessage: { _speakerName: 'Rio', _translateOriginalSpeaker: '莉央' } });
    const cache = new Map([['speaker:橘 莉央', 'Rio Tachibana'], ['message:見てなーい。', "I'm not looking."]]);
    let enabled = true;
    const runtime = {
        engine: {}, isTranslationEnabled: () => enabled,
        getCacheKey: (text, type) => type + ':' + text,
        getMessageCacheKey: text => 'message:' + text,
        hasUsableCacheValue: key => cache.has(key), translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    vi.spyOn(translator, 'precomputeCounts').mockResolvedValue();
    translator.entries.set('橘 莉央', { text: '橘 莉央', cacheType: 'speaker' });
    translator.entries.set('見てなーい。', { text: '見てなーい。', cacheType: 'message' });
    translator.compileSourceEntries();
    expect(translator.enablePluginTranslation()).toBe(true);
    const message = new Game_Message();
    root.$gameMessage = message;
    message.add('莉央3＾見てなーい。');
    expect(message.portraitIdentity).toBe('莉央');
    expect(message._texts).toEqual(['見てなーい。']);
    const messageWindow = new Window_Message();
    messageWindow.startMessage();
    expect(messageWindow.renderedBody).toBe("I'm not looking.");
    expect(message._texts).toEqual(['見てなーい。']);
    message._speakerName = 'Rio';
    message._translateOriginalSpeaker = '莉央';
    const nameBox = new Window_NameBox();
    nameBox._name = 'Rio';
    nameBox.refresh();
    expect(nameBox._name).toBe('Rio');
    expect(nameBox.color).toBe('rio');
    expect(drawn).toEqual(['Rio Tachibana']);
    const saved = { text: '莉央3＾見てなーい。' };
    expect(new Window_OtakuLogList().convertEscapeCharacters(saved.text)).toBe("I'm not looking.");
    expect(saved.text).toBe('莉央3＾見てなーい。');
    expect(new Window_Base().convertEscapeCharacters(saved.text)).toBe(saved.text);
    enabled = false;
    expect(new Window_OtakuLogList().convertEscapeCharacters(saved.text)).toBe(saved.text);
});


