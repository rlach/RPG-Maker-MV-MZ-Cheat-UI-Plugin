import { afterEach, expect, it, vi } from 'vitest';
import { SetMessageFontSizeTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SetMessageFontSizeTranslator.js';
import { collectEventCommandEntries } from '../cheat-engine/www/cheat/js/EventCommandTraversal.js';

afterEach(() => vi.unstubAllGlobals());

it('recognizes enabled fontsize and resolves its displayed lines to the MT source while retaining authored font tags', () => {
    vi.stubGlobal('window', { $plugins: [{ name: 'fontsize', status: true }] });
    const translator = new SetMessageFontSizeTranslator();
    expect(translator.detectPlugin()).toBe(true);
    window.$plugins[0].status = false;
    expect(translator.detectPlugin()).toBe(false);
    const lines = [
        '「カシナ氏だ\\!――ここ、というのは彼の家を含む、',
        '　つまり……この一帯を指している」',
    ];
    const list = [
        { code: 101, parameters: ['', 0, 0, 2, '\\MP[ruikou]'] },
        ...lines.map((value) => ({ code: 401, parameters: [value] })),
    ];
    const message = collectEventCommandEntries(list).find((entry) => entry.type === 'message');
    const rendered = lines.map((line) => '\\FS[48]' + line).join('\n');
    expect(translator.resolveMessageCacheSourceText({ text: rendered })).toBe(message.value);
    expect(
        translator.resolveMessageCacheSourceText({ text: '\\FS[16]Authored', mode: 'collection' })
    ).toBeNull();
    expect(translator.resolveMessageCacheSourceText({ text: '\\FS[48]\\FS[16]Authored' })).toBe(
        '\\FS[16]Authored'
    );
    expect(list[0].parameters[4]).toBe('\\MP[ruikou]');
});

it('restores presentation font commands without changing canonical cached text or double-prefixing legacy values', () => {
    vi.stubGlobal('window', { $gameMessage: { _texts: ['\\FS[48]Original'] } });
    const runtime = { replaceMessageText: vi.fn() };
    const translator = new SetMessageFontSizeTranslator();
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    const original = runtime.replaceMessageText;
    translator.enablePluginTranslation();
    const translated = 'First\n\\FS[16]Second';
    runtime.replaceMessageText(translated);
    expect(original).toHaveBeenLastCalledWith('\\FS[48]First\n\\FS[48]\\FS[16]Second');
    expect(translated).toBe('First\n\\FS[16]Second');
    runtime.replaceMessageText('\\FS[48]Legacy');
    expect(original).toHaveBeenLastCalledWith('\\FS[48]Legacy');
    window.$gameMessage._texts = ['Ordinary'];
    runtime.replaceMessageText('Ordinary translation');
    expect(original).toHaveBeenLastCalledWith('Ordinary translation');
});
