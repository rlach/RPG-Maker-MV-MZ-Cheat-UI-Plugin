import { afterEach, expect, it, vi } from 'vitest';
import { OtakuAdvTranslator, getOtakuDialoguePreview } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/OtakuAdvTranslator.js';
import { copyOtakuPresentation, hookOtakuPresentationWindows, hookOtakuTravelGuide } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/OtakuUiPresentation.js';

afterEach(() => vi.unstubAllGlobals());

it.each([
    'Window_OtakuMessageList',
    'Window_OtakuRelationDetails',
    'Window_OtakuReplayList',
    'Window_ScenePreview',
])('renders %s without Object.hasOwn and restores own and inherited owner methods', (name) => {
    class Window_Base { initialize() {} }
    const Window = class extends Window_Base {
        drawItem(item) {
            const visible = name === 'Window_ScenePreview' ? item : this._items[0];
            this.rendered = [visible.title, this._owner.displayText(), this._owner.resumeLabel()];
        }
    };
    Object.defineProperty(Window, 'name', { value: name });
    const ownerPrototype = { displayText: () => 'Heading' };
    const owner = Object.assign(Object.create(ownerPrototype), { resumeLabel: () => 'Resume' });
    const ownMethod = owner.resumeLabel;
    const root = { Window_Base };
    const translator = {
        getRuntime: () => ({}),
        isRuntimeTranslationActive: () => true,
        resolvePresentationText: text => 'Translated ' + text,
    };
    hookOtakuPresentationWindows(translator, root);
    const view = new Window();
    const items = [{ title: 'Scene', id: 'keep_id' }];
    view._items = items;
    view._owner = owner;
    const hasOwn = Object.hasOwn;
    try {
        // Older NW.js builds do not expose this API.
        Object.hasOwn = undefined;
        view.initialize();
        view.drawItem(items[0]);
        view.drawItem(items[0]);
    } finally {
        Object.hasOwn = hasOwn;
    }
    expect(view.rendered).toEqual(['Translated Scene', 'Translated Heading', 'Translated Resume']);
    expect(view._items).toBe(items);
    expect(items[0]).toEqual({ title: 'Scene', id: 'keep_id' });
    expect(Object.prototype.hasOwnProperty.call(owner, 'displayText')).toBe(false);
    expect(owner.displayText).toBe(ownerPrototype.displayText);
    expect(owner.resumeLabel).toBe(ownMethod);
    expect(translator.presentationScope).toBeUndefined();
});

function fixture() {
    const root = { $plugins: ['OtakuADV', 'OtakuUI_Menu', 'OtakuUI_Replay', 'OtakuUI_Hud'].map(name => ({ name, status: true, parameters: {} })) };
    vi.stubGlobal('window', root);
    const translator = new OtakuAdvTranslator();
    const cache = new Map();
    const runtime = {
        engine: {}, isTranslationEnabled: () => true,
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: key => cache.has(key), translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    return { root, translator, runtime, cache };
}

it('scans owned plugin commands and nested replay parameters into Plugins, without raw JSON or identifiers', () => {
    const { translator, root } = fixture();
    translator.collectUiTexts({ replayEntries: JSON.stringify([JSON.stringify({
        id: 'keep_me', title: 'ひなみ・水族館', unlockHint: '水族館の誘惑を見る', playTitle: '4日目　水族館',
        startLabel: 'native_label', thumbnailImage: 'native_picture',
    })]), texts: JSON.stringify({ dayFormat: '%1日目', explanation: '長い説明です。' }) });
    translator.collectCommandTexts([
        { code: 357, parameters: ['OtakuUI_Menu', 'AddChatMessage', '', { text: 'またやろうね。ゲーム♡', sender: 'ひなみ', threadId: 'hinami' }] },
        { code: 357, parameters: ['OtakuUI_Hud', 'SetStatus', '', { location: '首里城', time: '14:30' }] },
        { code: 357, parameters: ['Unrelated', 'AddChatMessage', '', { text: 'unowned text' }] },
    ]);
    const entries = translator.getPendingSourceEntries();
    for (const value of ['ひなみ・水族館', '水族館', '水族館の誘惑を見る', '4日目　水族館', 'またやろうね。ゲーム♡', '首里城'])
        expect(entries).toContainEqual({ type: 'plugin_otaku_ui', value });
    expect(translator.entries.get('\\COT[0]日目').parts).toEqual(['', '日目']);
    expect([...translator.entries.keys()].some(text => /^[{[]/.test(text))).toBe(false);
    for (const value of ['keep_me', 'native_label', 'native_picture', 'hinami', 'unowned text', '14:30'])
        expect(translator.entries.has(value)).toBe(false);
    root.$plugins.find(p => p.name === 'OtakuUI_Menu').status = false;
    translator.collectCommandTexts([{ code: 357, parameters: ['OtakuUI_Menu', 'AddChatMessage', '', { text: 'disabled text' }] }]);
    expect(translator.entries.has('disabled text')).toBe(false);
});

it('copies display fields without changing native speakers, branch identifiers, flags or source objects', () => {
    const original = { id: 'scene:1', title: '題名', speaker: '莉央', location: '首里城',
        choices: [{ index: 2, label: '選ぶ', condition: 's[4]' }], preview: { kind: 'picture', name: '画像' },
        visited: true, characters: ['rio'], metadata: { opening: '会話' } };
    const copied = copyOtakuPresentation(original, text => 'EN:' + text);
    expect(copied.title).toBe('EN:題名');
    expect(copied.metadata.opening).toBe('EN:会話');
    expect(copied.choices[0]).toEqual({ index: 2, label: 'EN:選ぶ', condition: 's[4]' });
    expect(copied.speaker).toBe('莉央');
    expect(copied.preview).toEqual(original.preview);
    expect(copied.characters).toEqual(['rio']);
    expect(original.title).toBe('題名');
});

it('reads only visible scene data, independently of hidden catalog/history size, and refreshes translations on redraw', () => {
    const { translator, root, cache } = fixture();
    translator.collectUiTexts({ title: 'Visible title', location: 'Visible location' });
    translator.compileSourceEntries();
    cache.set('plugin_otaku_ui:Visible title', 'Translated title');
    cache.set('plugin_otaku_ui:Visible location', 'Translated location');
    const resolve = vi.spyOn(translator, 'resolvePresentationText');
    const scene = { id: 'keep_scene', title: 'Visible title',
        get nodes() { throw new Error('Unrendered scene nodes must not be traversed'); } };
    const record = { metadata: { location: 'Visible location' }, visited: true,
        get choices() { throw new Error('Unread history must not be traversed'); } };
    const item = { id: 'visible', scene, record };
    const items = [item, ...Array.from({ length: 10000 }, () => ({
        get scene() { throw new Error('Hidden rows must not be traversed'); },
    }))];
    class Window_Base { initialize() {} }
    class Window_ScenePreview extends Window_Base {
        constructor() { super(); this._items = items; this.initialize(); }
        itemLabel(value) { return value.scene.title; }
        drawItem(value) {
            this.drawn = [value.scene.title, value.scene.title,
                this._owner.displayProgress().metadata.location];
        }
    }
    root.Window_Base = Window_Base;
    hookOtakuPresentationWindows(translator, root);
    const view = new Window_ScenePreview();
    view._owner = { _scene: scene, _record: record, displayProgress: () => record };
    view.drawItem(item);
    expect(view.drawn).toEqual(['Translated title', 'Translated title', 'Translated location']);
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(view._items).toBe(items);
    expect(view._owner._scene).toBe(scene);
    expect(view._owner._record).toBe(record);
    cache.set('plugin_otaku_ui:Visible title', 'Edited title');
    view.drawItem(item);
    expect(view.drawn[0]).toBe('Edited title');
    expect(resolve).toHaveBeenCalledTimes(4);
    record.metadata.location = 'Updated source';
    view.drawItem(item);
    expect(view.drawn[2]).toBe('Updated source');
    expect(scene.title).toBe('Visible title');
    expect(translator.presentationTransaction).toBeUndefined();
});

it('keeps canonical dialogue out of the UI fragment regex while retaining exact dialogue lookups', () => {
    const { translator, runtime, cache } = fixture();
    translator.collectUiTexts({ title: 'UI heading' });
    for (let index = 0; index < 10000; index++) {
        const text = `Dialogue ${index}`;
        translator.entries.set(text, { text, cacheType: 'message' });
    }
    translator.compileSourceEntries();
    expect(translator.fragmentPattern.source).toBe('UI heading');
    cache.set('message:Dialogue 1', 'Translated dialogue');
    expect(translator.resolveText('Dialogue 1', runtime)).toBe('Translated dialogue');
    expect(translator.resolveText('Prefix Dialogue 1 suffix', runtime)).toBe('Prefix Dialogue 1 suffix');
});

it('lazily isolates writes and preserves frozen/cyclic source objects', () => {
    const source = { title: 'Original' };
    source.self = source;
    Object.freeze(source);
    const resolve = vi.fn(text => 'Translated ' + text);
    const copy = copyOtakuPresentation(source, resolve);
    expect(resolve).not.toHaveBeenCalled();
    expect(copy.self).toBe(copy);
    expect(copy.title).toBe('Translated Original');
    expect(copy.title).toBe('Translated Original');
    expect(resolve).toHaveBeenCalledTimes(1);
    copy.title = 'Local write';
    expect(copy.title).toBe('Local write');
    expect(source.title).toBe('Original');
});

it('translates chat through its registered storage callback then before first layout, and tracks only original plugin keys', () => {
    const { translator, root, runtime, cache } = fixture();
    const text = 'またやろうね。ゲーム♡';
    translator.collectUiTexts({ text });
    translator.compileSourceEntries();
    cache.set('plugin_otaku_ui:' + text, "Let's play again. Game♡");
    // A matching dialogue must not steal ownership from the chat plugin.
    translator.previewSources.set(text, { text, type: 'message' });
    const savedMessages = [];
    const callback = args => savedMessages.push({ sender: args.sender, text: args.text, read: false });
    callback({ sender: 'ひなみ', text });
    class Window_Base { initialize() {} }
    class Window_OtakuMessageThread extends Window_Base {
        constructor() { super(); this._messages = savedMessages; this.initialize(); this.buildLayout(); }
        buildLayout() { this.lines = this._messages[0].text.match(/.{1,8}/g); }
    }
    root.Window_Base = Window_Base;
    hookOtakuPresentationWindows(translator, root);
    const chat = new Window_OtakuMessageThread();
    expect(chat.lines.join('')).toBe("Let's play again. Game♡");
    const capturedRedraw = chat.buildLayout.bind(chat);
    capturedRedraw();
    expect(chat._messages).toBe(savedMessages);
    expect(savedMessages).toEqual([{ sender: 'ひなみ', text, read: false }]);
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key]) => key === 'plugin_otaku_ui:' + text)).toBe(true);
    expect(translator.collectUntranslated({ runtime })).toEqual([]);
    runtime.isTranslationEnabled = () => false;
    capturedRedraw();
    expect(chat.lines.join('')).toBe(text);
});

it('resolves clipped scene dialogue through the original message and preserves replay prefix removal', () => {
    const { translator, root, runtime, cache } = fixture();
    const body = '長い会話の最初の行。\n次の行。';
    translator.collectCommandTexts([
        { code: 101, parameters: ['', 0, 0, 2, ''] },
        { code: 401, parameters: ['莉央3＾' + body.split('\n')[0]] },
        { code: 401, parameters: [body.split('\n')[1]] },
    ]);
    translator.collectUiTexts({ title: 'ひなみ・水族館', unlockHint: '未解放の説明' });
    translator.entries.set('ひなみ', { text: 'ひなみ', cacheType: 'speaker' });
    translator.compileSourceEntries();
    cache.set('message:' + body, 'The opening dialogue.\nThe next line.');
    cache.set('plugin_otaku_ui:水族館', 'Aquarium');
    cache.set('plugin_otaku_ui:未解放の説明', 'Unlock hint');
    expect(translator.resolvePresentationText('長い会話の最初の行。', runtime, 'opening')).toBe('The opening dialogue.\nThe next line.');
    const item = { id: 'replay_1', title: 'ひなみ・水族館', unlockHint: '未解放の説明', initialUnlocked: false };
    class Window_Base { initialize() {} }
    class Window_OtakuReplayList extends Window_Base {
        constructor() { super(); this._items = [item]; this.initialize(); }
        drawItem() {
            // Native replay strips the character before wrapping/truncating the title.
            const title = this._items[0].title.replace(/^ひなみ・/, '');
            this.drawn = [title, this._items[0].unlockHint];
        }
    }
    root.Window_Base = Window_Base;
    hookOtakuPresentationWindows(translator, root);
    const replay = new Window_OtakuReplayList();
    replay.drawItem();
    expect(replay.drawn).toEqual(['Aquarium', 'Unlock hint']);
    expect(replay._items[0]).toBe(item);
    expect(item.title).toBe('ひなみ・水族館');
});

it('resolves ScenarioIndex openings from multiline command payloads without creating flattened source keys', () => {
    const { translator, runtime, cache } = fixture();
    const body = 'は～、涼し～！　\nやっぱ休憩して正解だったね～。';
    translator.collectCommandTexts([
        { code: 101, parameters: ['', 0, 0, 2, ''] },
        { code: 401, parameters: ['ひなみ4＾' + body] },
    ]);
    const preview = 'は～、涼し～！ やっぱ休憩して正解だったね～。';
    expect(getOtakuDialoguePreview('ひなみ4＾' + body, 100)).toBe(preview);
    cache.set('message:' + body, 'Phew, so cool!\nTaking a break was the right call.');
    const before = translator.getPendingSourceEntries();
    for (let redraw = 0; redraw < 2; redraw++)
        expect(translator.resolvePresentationText(preview, runtime, 'opening')).toBe(cache.get('message:' + body));
    expect(translator.getPendingSourceEntries()).toEqual(before);
    expect(translator.entries.has(preview)).toBe(false);
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([key]) => key === 'message:' + body)).toBe(true);
    runtime.isTranslationEnabled = () => false;
    expect(translator.resolvePresentationText(preview, runtime, 'opening')).toBe(preview);
});

it('chooses a cached canonical source for repeated or scroll-text openings and retains the preview on a cache miss', () => {
    const { translator, runtime, cache } = fixture();
    for (const second of ['First continuation.', 'Second continuation.'])
        translator.collectCommandTexts([
            { code: 101, parameters: ['', 0, 0, 2, ''] },
            { code: 401, parameters: ['莉央2＾同じ始まり'] },
            { code: 401, parameters: [second] },
        ]);
    cache.set('message:同じ始まり\nSecond continuation.', 'Translated second message.');
    expect(translator.resolvePresentationText('同じ始まり', runtime, 'opening')).toBe('Translated second message.');
    translator.collectCommandTexts([
        { code: 105, parameters: [2, false] },
        { code: 405, parameters: ['\\C[1]長い\nスクロール文章\\C[0]'] },
    ]);
    const scrollKey = 'scroll_text:\\C[1]長い\nスクロール文章\\C[0]';
    expect(translator.resolvePresentationText('長い スクロール文章', runtime, 'opening')).toBe('長い スクロール文章');
    cache.set(scrollKey, 'Translated scroll text.');
    expect(translator.resolvePresentationText('長い スクロール文章', runtime, 'opening')).toBe('Translated scroll text.');
    expect(translator.entries.has('長い スクロール文章')).toBe(false);
});

it('formats standalone and embedded days through one template, including older escaped cache placeholders', () => {
    const { translator, runtime, cache } = fixture();
    translator.collectUiTexts({ dayFormat: '%1日目' });
    translator.compileSourceEntries();
    const key = 'plugin_otaku_ui:\\COT[0]日目';
    cache.set(key, 'Day \\COT[0]');
    for (const [source, expected] of [
        ['1日目', 'Day 1'], ['1日目  12:30', 'Day 1  12:30'],
        ['1日目　09:31', 'Day 1　09:31'], ['（2日目）', '（Day 2）'],
    ]) expect(translator.resolveText(source, runtime)).toBe(expected);
    cache.set(key, 'Day \\\\COT[0]');
    expect(translator.resolveText('1日目 14:00', runtime)).toBe('Day 1 14:00');
    expect(runtime.trackCacheKeyUsage.mock.calls.every(([seen]) => seen === key)).toBe(true);
    expect([...cache.keys()]).toEqual([key]);
    expect([...translator.entries.keys()]).toEqual(['\\COT[0]日目']);
    expect(translator.resolveText('1日目の説明', runtime)).toBe('1日目の説明');
    runtime.isTranslationEnabled = () => false;
    expect(translator.resolveText('1日目 14:00', runtime)).toBe('1日目 14:00');
});

it('preserves native scene geometry written during layout and restores owner display methods after exceptions', () => {
    const { translator, root, cache } = fixture();
    translator.collectUiTexts({ title: '場面の題名', explanation: '長い説明' });
    translator.compileSourceEntries();
    cache.set('plugin_otaku_ui:場面の題名', 'Scene heading');
    cache.set('plugin_otaku_ui:長い説明', 'Explanation');
    const item = { scene: { id: 'keep_scene', title: '場面の題名' } };
    class Window_Base { initialize() {} }
    class Window_ScenePreview extends Window_Base {
        constructor() { super(); this._items = [item]; this.initialize(); }
        itemLabel(value) { return value.scene.title; }
        layout() { this._items[0].height = this.itemLabel(this._items[0]).length + 20; }
        drawItem() { expect(this._owner.displayText()).toBe('Explanation'); throw new Error('paint failed'); }
    }
    root.Window_Base = Window_Base;
    hookOtakuPresentationWindows(translator, root);
    const view = new Window_ScenePreview();
    view.layout();
    expect(item.height).toBe('Scene heading'.length + 20);
    expect(item.scene.title).toBe('場面の題名');
    const owner = { displayText: () => '長い説明', _record: { metadata: { location: '首里城' } } };
    const displayText = owner.displayText, record = owner._record;
    view._owner = owner;
    expect(() => view.drawItem()).toThrow('paint failed');
    expect(owner.displayText).toBe(displayText);
    expect(owner._record).toBe(record);
    expect(translator.presentationScope).toBeUndefined();
});

it('translates delayed TravelGuide Canvas paints through the registered image listener and restores saved notes', () => {
    const { translator, cache, runtime } = fixture();
    translator.collectUiTexts({ text: '手書きの追記', title: '旅のしおり' });
    translator.compileSourceEntries();
    cache.set('plugin_otaku_ui:手書きの追記', 'Handwritten note');
    cache.set('plugin_otaku_ui:旅のしおり', 'Travel guide');
    const notes = [{ id: 'keep_note', text: '手書きの追記', day: 1 }], state = { notes };
    const listeners = [];
    const bitmap = { isReady: () => false, addLoadListener: callback => listeners.push(callback) };
    const images = { loadPicture: () => bitmap }, loadPicture = images.loadPicture, addLoadListener = bitmap.addLoadListener;
    const settings = { title: '旅のしおり', backgroundImage: 'keep_asset', printedImageMode: true };
    const drawn = [];
    class Scene {
        create() {
            images.loadPicture('keep_asset').addLoadListener(() => {
                drawn.push([state.notes[0].text, settings.title]);
            });
        }
    }
    const ui = { Scenes: { TravelGuide: Scene }, travelGuide: { state: () => state, settings } };
    hookOtakuTravelGuide(translator, ui, images);
    new Scene().create();
    expect(state.notes).toBe(notes);
    expect(images.loadPicture).toBe(loadPicture);
    expect(bitmap.addLoadListener).toBe(addLoadListener);
    listeners[0]();
    expect(drawn).toEqual([['Handwritten note', 'Travel guide']]);
    expect(state.notes).toBe(notes);
    expect(notes[0].text).toBe('手書きの追記');
    expect(settings.title).toBe('旅のしおり');
    runtime.isTranslationEnabled = () => false;
    listeners[0]();
    expect(drawn.at(-1)).toEqual(['手書きの追記', '旅のしおり']);
});

