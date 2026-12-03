import { afterEach, expect, it, vi } from 'vitest';
import { TMLogWindowTranslator } from '../../../../../../../cheat-engine/www/cheat/translate-engines/plugins/translators/TMLogWindowTranslator.js';

import { MNKRTMLogWindowMZTranslator } from '../../../../../../../cheat-engine/www/cheat/translate-engines/plugins/translators/MNKRTMLogWindowMZTranslator.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

it('scans MV addLog and script entries without duplicating regular messages', () => {
    const translator = new TMLogWindowTranslator();
    const output = [];
    translator.collectEntriesFromList(
        [
            { code: 101, parameters: [] },
            { code: 401, parameters: ['会話'] },
            { code: 356, parameters: ['addLog 会話'] },
            { code: 356, parameters: ['addLog 追加情報'] },
            { code: 355, parameters: ['$gameSystem.addLog("スクリプト");'] },
        ],
        {},
        output
    );
    translator._scanEntries = output;
    const runtime = { getCacheKey: (text, type) => `${type}:${text}` };
    expect(translator.buildUniquePendingItems(runtime).map((item) => item.value)).toEqual([
        '追加情報',
        'スクリプト',
    ]);
});

it.each([TMLogWindowTranslator, MNKRTMLogWindowMZTranslator])(
    'renders mirrored messages through their standard whole-message cache and keeps stored logs original (%s)',
    (Translator) => {
        vi.stubGlobal('window', globalThis);
        class System {
            constructor() {
                this._actionLog = [];
            }
            addLog(text) {
                this._actionLog.push(text);
            }
        }
        const system = new System();
        class Message {
            constructor() {
                this._texts = [];
            }
            faceName() {
                return '';
            }
            add(text) {
                this._texts.push(text);
                system.addLog(text);
            }
        }
        class Base {
            drawTextEx(text) {
                return text;
            }
        }
        class Window_MapLog extends Base {}
        vi.stubGlobal('Game_System', System);
        vi.stubGlobal('Game_Message', Message);
        vi.stubGlobal('Window_Base', Base);
        const cache = new Map([
            ['会話', 'Dialogue'],
            ['アイテム\\I[322]', 'Item\\I[322]'],
            ['一行\n二行', 'First\nSecond'],
        ]);
        const runtime = {
            enabled: true,
            isTranslationEnabled() {
                return this.enabled;
            },
            getPreferredMessageCacheEntry: (text) => ({ value: cache.get(text) }),
            translationCache: new Map([
                [`${new Translator().getCacheType()}:追加情報`, 'Extra information'],
            ]),
            getCacheKey: (text, type) => `${type}:${text}`,
            hasUsableCacheValue(key) {
                return !!this.translationCache.get(key);
            },
            trackCacheKeyUsage: vi.fn(),
        };
        const translator = new Translator();
        vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
        expect(translator.enablePluginTranslation()).toBe(true);
        const log = new Window_MapLog();
        new Message().add('会話');
        expect(log.drawTextEx('会話')).toBe('Dialogue');
        expect(log.drawTextEx('\\FS[24]会話')).toBe('\\FS[24]Dialogue');
        expect(runtime.trackCacheKeyUsage).not.toHaveBeenCalled();
        new Message().add('アイテム\\I[322]');
        expect(log.drawTextEx('アイテム\\I[322]')).toBe('Item\\I[322]');
        const message = new Message();
        message.add('一行');
        message.add('二行');
        expect(log.drawTextEx('一行')).toBe('First');
        expect(log.drawTextEx('二行')).toBe('Second');
        expect(log.drawTextEx('\\FS[24]一行')).toBe('\\FS[24]First');
        expect(log.drawTextEx('\x1bFS[24]二行')).toBe('\x1bFS[24]Second');
        system.addLog('追加情報');
        expect(log.drawTextEx('追加情報')).toBe('Extra information');
        expect(system._actionLog).toEqual(['会話', 'アイテム\\I[322]', '一行', '二行', '追加情報']);
        expect(new Base().drawTextEx('追加情報')).toBe('追加情報');
        if (Translator === MNKRTMLogWindowMZTranslator) {
            const notice = String.raw`\C[1]メインクエスト\C[0]が更新されました`;
            translator._scanEntries = [{ text: notice }];
            runtime.translationCache.set(
                `${translator.getCacheType()}:${notice}`,
                'Main quest updated'
            );
            expect(log.drawTextEx('\\FS[24]' + notice.replaceAll('\\', '\x1b'))).toBe(
                '\\FS[24]Main quest updated'
            );
            expect(log.drawTextEx('unknown saved output')).toBe('unknown saved output');
        }
        runtime.enabled = false;
        expect(log.drawTextEx('会話')).toBe('会話');
    }
);

it('restores original log provenance after serialization and a fresh translator session', () => {
    vi.stubGlobal('window', globalThis);
    const source = String.raw`スライムを倒した　\V[12]Kane手に入れた`;
    const translated = String.raw`Defeated Slime; obtained \V[12] Kane`;
    const convert = text => text.replace(/\\V\[12\]/g, '5');
    const runtime = {
        isTranslationEnabled: () => true,
        getPreferredMessageCacheEntry: () => null,
        translationCache: new Map([[`plugin_tm_log_window:${source}`,translated]]),
        getCacheKey: (text,type) => `${type}:${text}`,
        hasUsableCacheValue(key) {return this.translationCache.has(key);},
        trackCacheKeyUsage: vi.fn(),
    };
    const install = () => {
        class System {constructor() {this._actionLog=[];} addLog(text) {this._actionLog.push(convert(text));}}
        class Message {add() {}}
        class Base {drawTextEx(text) {return convert(text);}}
        class Window_MapLog extends Base {}
        vi.stubGlobal('Game_System',System);vi.stubGlobal('Game_Message',Message);vi.stubGlobal('Window_Base',Base);
        vi.stubGlobal('$gameTemp',{dummyWindow:()=>({convertEscapeCharacters:convert})});
        const translator=new TMLogWindowTranslator();vi.spyOn(translator,'getRuntime').mockReturnValue(runtime);
        expect(translator.enablePluginTranslation()).toBe(true);
        return {System,Window_MapLog};
    };
    let session=install();
    const system=new session.System();vi.stubGlobal('$gameSystem',system);
    system.addLog(source);
    const saved=JSON.stringify(system);
    expect(saved).not.toContain('Defeated');
    session=install();
    vi.stubGlobal('$gameSystem',Object.assign(new session.System(),JSON.parse(saved)));
    const log=new session.Window_MapLog();
    for(let i=0;i<2;i++)expect(log.drawTextEx($gameSystem._actionLog[0])).toBe('Defeated Slime; obtained 5 Kane');
    expect($gameSystem._actionLog[0]).toBe('スライムを倒した　5Kane手に入れた');
    expect(JSON.stringify($gameSystem)).toBe(saved);
});
