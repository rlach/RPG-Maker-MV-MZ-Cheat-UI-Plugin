import { afterEach, expect, it, vi } from 'vitest';
import {
    collectBoundDisplaySources,
    collectCbrNpcSources,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/BoundDisplaySources.js';
import { CbrEroStatusNpcTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/CbrEroStatusNpcTranslator.js';
import { FtkrCustomSimpleActorStatusTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FtkrCustomSimpleActorStatusTranslator.js';
const script = (s) => ({ code: 355, parameters: [s] });
afterEach(() => vi.unstubAllGlobals());
const lists = [
    [
        script(
            'CBR_eroStaNPC.addTxt(["テキスト = <説明>","x = 26"]);CBR_eroStaNPC.addTxt(["テキスト = 前穴"]);CBR_eroStaNPC.addPic(["名前 = <画像>"]);'
        ),
        script('CBR_eroStaNPC.changeChara(["説明 = \\\\V[906]","画像 = 背景_日本"]);'),
        { code: 122, parameters: [906, 906, 0, 4, '`${$gameActors.actor(21)._name}の幼馴染`'] },
        script('$gameVariables._data[1][114]="詰所２Ｆ";$gameVariables._data[1][4]="logic-id";'),
    ],
];
function runtime(t) {
    const r = {
        engine: { addPluginTags: vi.fn() },
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        translationCache: new Map(),
        getCacheKey: (s, type) => type + ':' + s,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    window.__TranslationRuntime = r;
    t.getRuntime = () => r;
    return r;
}
it('follows only display-bound variables and array slots without evaluating formulas or collecting picture IDs', () => {
    const entries = collectCbrNpcSources(lists);
    expect(entries.some((e) => e.text === '前穴')).toBe(true);
    expect(entries.some((e) => e.text === '\\COT[0]の幼馴染')).toBe(true);
    expect(entries.some((e) => e.text === '背景_日本')).toBe(false);
    const pure = collectBoundDisplaySources(
        [[{ code: 122, parameters: [906, 906, 0, 4, '`${name}`'] }]],
        [],
        new Set([906])
    );
    expect(pure).toEqual([]);
    const locations = collectBoundDisplaySources(lists, [
        "if($gameSwitches.value(900)){'現在地：'}",
        '$gameVariables.value(1)[114]',
    ]);
    expect(locations.map((e) => e.text)).toContain('詰所２Ｆ');
    expect(locations.map((e) => e.text)).toContain('現在地：');
    expect(locations.map((e) => e.text)).not.toContain('logic-id');
});
it('translates NPC evaluated prose before canvas measurement/drawing, restores hooks on errors and keeps source data', () => {
    const measured = [],
        drawn = [];
    class Panel {
        constructor() {
            this.contents = {
                context: {
                    measureText(text) {
                        measured.push(text);
                        return { width: text.length };
                    },
                },
                drawText(text) {
                    drawn.push(text);
                },
            };
        }
        update() {
            const text = 'Landの幼馴染';
            this.width = this.contents.context.measureText(text).width;
            this.contents.drawText(text);
            if (this.fail) throw Error('native');
        }
    }
    vi.stubGlobal('window', { Window_EroStaNPC: Panel });
    const t = new CbrEroStatusNpcTranslator(),
        r = runtime(t);
    t.entries.set('\\COT[0]の幼馴染', { text: '\\COT[0]の幼馴染', parts: ['', 'の幼馴染'] });
    t.compileSourceEntries();
    t.precomputeCounts = () => Promise.resolve();
    t.enablePluginTranslation();
    r.translationCache.set(
        'plugin_cbr_erostatus_npc:\\COT[0]の幼馴染',
        'Childhood friend of \\COT[0]'
    );
    const p = new Panel(),
        measure = p.contents.context.measureText,
        draw = p.contents.drawText;
    for (let i = 0; i < 2; i++) p.update();
    expect(measured).toEqual(['Childhood friend of Land', 'Childhood friend of Land']);
    expect(drawn).toEqual(measured);
    expect(p.width).toBe('Childhood friend of Land'.length);
    expect(
        r.trackCacheKeyUsage.mock.calls.every(
            ([key]) => key === 'plugin_cbr_erostatus_npc:\\COT[0]の幼馴染'
        )
    ).toBe(true);
    expect(p.contents.drawText).toBe(draw);
    expect(p.contents.context.measureText).toBe(measure);
    p.fail = true;
    expect(() => p.update()).toThrow('native');
    expect(p.contents.drawText).toBe(draw);
    p.fail = false;
    r.enabled = false;
    p.update();
    expect(drawn.at(-1)).toBe('Landの幼馴染');
});
it('resolves full profiles using the original template even when DynamicDatabase expands actor names', () => {
    class Base {
        drawCssActorCustom() {}
        drawCssActorGauge() {}
        drawCssActorMessage() {}
        drawCssActorStatusBase() {
            return this.drawText('命中率');
        }
        drawText(s) {
            return s;
        }
        drawTextEx(s) {
            return this.drawText(s);
        }
        drawCssProfile(a) {
            return a
                .profile()
                .split('\n')
                .map((s) => this.drawTextEx(s));
        }
    }
    vi.stubGlobal('window', { Window_Base: Base });
    const t = new FtkrCustomSimpleActorStatusTranslator(),
        r = runtime(t);
    const original = '傭兵。\\N[21]の幼馴染\n装備武器：剣';
    t._scanEntries = [{ text: original, cacheType: 'actor_profile' }, { text: '命中率' }];
    t._profileSources = [{ text: original, pattern: /^傭兵。[\s\S]*?の幼馴染\n装備武器：剣$/ }];
    t.enablePluginTranslation();
    r.translationCache.set(
        'actor_profile:' + original,
        'A mercenary and childhood friend of \\N[21]\nWeapon: Sword'
    );
    r.translationCache.set('plugin_ftkr_custom_simple_actor_status:命中率', 'Accuracy');
    const actor = { profile: () => '傭兵。Landの幼馴染\n装備武器：剣' };
    expect(new Base().drawCssProfile(actor)).toEqual([
        'A mercenary and childhood friend of \\N[21]',
        'Weapon: Sword',
    ]);
    expect(new Base().drawCssActorStatusBase()).toBe('Accuracy');
    expect(actor.profile()).toBe('傭兵。Landの幼馴染\n装備武器：剣');
    expect(r.trackCacheKeyUsage.mock.calls.some(([key]) => key.includes('Land'))).toBe(false);
    r.enabled = false;
    expect(new Base().drawCssProfile(actor)[0]).toBe('傭兵。Landの幼馴染');
});
it('only activates for the enabled NPC plugin', () => {
    vi.stubGlobal('window', { $plugins: [{ name: 'CBR_eroStatus_NPC', status: false }] });
    expect(new CbrEroStatusNpcTranslator().detectPlugin()).toBe(false);
    window.$plugins[0].status = true;
    expect(new CbrEroStatusNpcTranslator().detectPlugin()).toBe(true);
});
