import { afterEach, expect, it, vi } from 'vitest';
import { SceneCustomMenuTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SceneCustomMenuTranslator.js';
afterEach(() => vi.unstubAllGlobals());
it('collects both toggle states from referenced display variables only', async () => {
    const translator = new SceneCustomMenuTranslator();
    translator.collectDisplayReferences('\\v[35]');
    translator.collectCommandTexts([
        { code: 122, parameters: [35, 35, 0, 4, '"汗 OFF"'] },
        { code: 122, parameters: [35, 35, 0, 4, '"汗 ON"'] },
        { code: 122, parameters: [99, 99, 0, 4, '"内部識別子"'] },
    ]);
    await translator.collectAdditionalTexts();
    expect([...translator.entries.keys()]).toEqual(['汗 OFF', '汗 ON']);
});
it('translates expanded text for drawing and measurement while keeping toggle values intact', () => {
    vi.stubGlobal('window', globalThis);
    const values = { 35: '汗 OFF' };
    const translator = new SceneCustomMenuTranslator();
    translator.getRuntime = () => ({});
    translator.resolveText = (text) => ({ '汗 OFF': 'Sweat OFF', '汗 ON': 'Sweat ON' })[text] || text;
    const target = {
        convertEscapeCharacters(text) { return text.replace(/\\v\[(\d+)\]/gi, (_, id) => values[id]); },
        drawTextEx(text) { return this.convertEscapeCharacters(text); },
        textSizeEx(text) { return { width: this.convertEscapeCharacters(text).length }; },
    };
    translator._installCommandWindowHooks(target);
    expect(target.drawTextEx('\\v[35]')).toBe('Sweat OFF');
    expect(target.textSizeEx('\\v[35]').width).toBe(9);
    expect(values[35]).toBe('汗 OFF');
    values[35] = '汗 ON';
    expect(target.drawTextEx('\\v[35]')).toBe('Sweat ON');
    expect(values[35]).toBe('汗 ON');
});


it('collects static draw payloads, half-width katakana, multiline scripts and referenced variable strings from original files', async () => {
    vi.stubGlobal('window', globalThis);
    const translator = new SceneCustomMenuTranslator();
    const win = {ItemDrawScript:JSON.stringify([
        'this.drawText("ﾋﾟｱｽ", 0, 0);',
        'this.drawText($gameVariables.value(9), 0, 0);',
        '$gameVariables.value(581);',
        'if ($gameVariables.value(99)) this.drawText(`Text ${$gameVariables.value(10)}`, 0, 0);'
    ]),ItemDrawMultiLineScript:JSON.stringify(['this.drawText("ﾃﾞｨﾙﾄﾞ", 0, 0);'])};
    const parameters = {Scene1:JSON.stringify({Id:'status',WindowList:JSON.stringify([JSON.stringify(win)])})};
    vi.stubGlobal('$plugins', [{name:'SceneCustomMenu',status:true,parameters:{}}]);
    vi.stubGlobal('fetch', async () => ({ok:true,text:async () => 'var $plugins = '+JSON.stringify([{name:'SceneCustomMenu',status:true,parameters}])+';'}));
    translator._loadActorSourceNames = async () => {};
    for (const entry of await translator.buildScanEntries()) translator.entries.set(entry.text,entry);
    expect([...translator.displayVariables]).toEqual([9,581,10]);
    translator.collectCommandTexts([
        {code:122,parameters:[9,9,0,4,'"催眠スキルツリー"']},
        {code:122,parameters:[10,10,0,4,'"パーティーの並び順を"']},
        {code:122,parameters:[10,10,1,4,'"変更してください。"']},
        {code:122,parameters:[99,99,0,4,'"Internal selector"']}
    ]);
    await translator.collectAdditionalTexts();
    expect([...translator.entries.keys()]).toEqual(expect.arrayContaining(['ﾋﾟｱｽ','ﾃﾞｨﾙﾄﾞ','催眠スキルツリー','パーティーの並び順を','変更してください。']));
    expect(translator.entries.has('Internal selector')).toBe(false);
});

it('collects external menu texts and uses original variable values before partial display translations', async () => {
    const translator = new SceneCustomMenuTranslator();
    const body = '一行目\n二行目';
    const goal = '村にいよう';
    const note = '貝殻の説明';
    const multilineGoal = 'ダリオに５００Ｇを返済しよう\nお金を用意して彼の家に行こう';
    const displayedGoal = multilineGoal.replace('\n', '\n　　　');
    const raw = String.raw`\C[27]` + body + String.raw`\C[0]`;
    const tables = {
        'data/Hstatus.json': {
            goalData: { current: goal, next: multilineGoal },
            relationData: { current: { page2Title: '思い出', countTotal: '+1' } },
        },
        'data/RandomNPC_BodyTexts.json': { '1': { normal: { lip: [body], lipIcon: 'Icon' } } },
    };
    vi.stubGlobal('window', {
        $plugins: ['VariableAutoUpdater', 'RandomNPCBehavior'].map((name) => ({ name, status: true })),
        $gameVariables: { _translateOriginalValue: () => raw },
    });
    vi.stubGlobal('fetch', async (path) => ({ ok: path in tables, text: async () => JSON.stringify(tables[path]) }));
    await translator.collectAdditionalTexts();
    translator.entries.set(note, { text: note });
    const goalTemplate = '目標：\\COT[0]';
    translator.entries.set(goalTemplate, { text: goalTemplate, parts: ['目標：', ''] });
    translator.compileSourceEntries();

    const type = translator.getCacheType();
    const cache = new Map([
        [type + ':' + body, 'First line\nSecond line'],
        [type + ':' + goal, 'Stay in the village'],
        [type + ':' + multilineGoal, 'Repay 500G to Dario \nPrepare money and go to his house'],
        [type + ':' + goalTemplate, 'Goal: \\COT[0]'],
        [type + ':' + note, 'Shell description'],
    ]);
    const runtime = {
        engine: {},
        isTranslationEnabled: () => true,
        getCacheKey: (text, kind) => kind + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    };
    translator.getRuntime = () => runtime;
    expect(translator.entries.has('+1')).toBe(false);
    expect(translator.entries.has('Icon')).toBe(false);
    const target = {
        convertEscapeCharacters(text) {
            return text.replace(/\\V\[47\]/gi, 'Partially translated').replace(/\\/g, '\x1b');
        },
        drawTextEx(text) {
            return this.convertEscapeCharacters(text);
        },
    };
    translator._installCommandWindowHooks(target);
    expect(target.drawTextEx(String.raw`\V[47]`)).toBe('\x1bC[27]First line\nSecond line\x1bC[0]');
    expect(target.drawTextEx(String.raw`\V[47]`)).toBe('\x1bC[27]First line\nSecond line\x1bC[0]');
    expect(target.drawTextEx('Goal: ' + goal)).toBe('Goal: Stay in the village');
    expect(target.drawTextEx('目標：' + displayedGoal)).toBe(
        'Goal: Repay 500G to Dario \n　　　Prepare money and go to his house'
    );
    expect(translator.entries.has(displayedGoal)).toBe(false);
    expect(target.drawTextEx('\n' + note + '\n')).toBe('\nShell description\n');
    expect(window.$gameVariables._translateOriginalValue()).toBe(raw);
    expect(runtime.trackCacheKeyUsage.mock.calls.some(([key]) => key.includes('Partially translated'))).toBe(false);
});
