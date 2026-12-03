import { afterEach, expect, it, vi } from 'vitest';
import { FtkrSkillExpansionTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FTKRSkillExpansionTranslator.js';
import { TMSaveDataLabelTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TMSaveDataLabelTranslator.js';
import { RtkCompositeTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/RtkCompositeTranslator.js';
import { AnTaresTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AnTaresTranslator.js';
afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});
function runtimeFor(translator) {
    const runtime = {
        enabled: true,
        engine: {},
        isTranslationEnabled() {
            return this.enabled;
        },
        translationCache: new Map(),
        getCacheKey: (text, type) => `${type}:${text}`,
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    translator.getRuntime = () => runtime;
    translator.tagEngine = runtime.engine;
    return runtime;
}
it('does not classify item help as a same-ID skill or mark hydrated skills as seen', () => {
    const translator = new FtkrSkillExpansionTranslator();
    const runtime = runtimeFor(translator);
    const skill = {
        id: 1,
        stypeId: 1,
        name: '通常攻撃',
        description: '通常の攻撃でダメージを与える',
        message1: 'の攻撃！',
        message2: '',
    };
    vi.stubGlobal('$dataSkills', [null, skill]);
    runtime.translationCache.set('skill_name:通常攻撃', 'Normal Attack');
    runtime.translationCache.set(
        'skill_description:通常の攻撃でダメージを与える',
        'Deals damage with a normal attack'
    );
    const item = {
        id: 1,
        itypeId: 1,
        name: '水上歩行の証',
        description: '水上歩行Aを覚えるにはこれが必要',
    };
    expect(translator.applyRuntimeTranslationsToSkill(item)).toBe(item);
    expect(item.name).toBe('水上歩行の証');
    for (let frame = 0; frame < 3; frame++) translator.applyRuntimeTranslationsToSkill(skill);
    expect(skill.name).toBe('Normal Attack');
    expect(skill._translateOriginal.name).toBe('通常攻撃');
    expect(runtime.trackCacheKeyUsage).not.toHaveBeenCalled();
    skill.descs = [{ description: skill.description }];
    translator.applyRuntimeTranslationsToSkill(skill);
    expect(skill.descs[0]._translateOriginalDescription).toBe('通常の攻撃でダメージを与える');
    const clone = { ...skill, _translateOriginal: undefined };
    translator.applyRuntimeTranslationsToSkill(clone);
    expect(runtime.trackCacheKeyUsage).not.toHaveBeenCalled();
    const blank = {
        id: 1,
        _translateOriginal: { description: '' },
        description: 'Translated unrelated data',
    };
    expect(translator.readSkillSourceText(blank, 'description')).toBe('');
    runtime.enabled = false;
    translator.applyRuntimeTranslationsToSkill(skill);
    expect(skill.name).toBe('通常攻撃');
    expect(skill.descs[0].description).toBe('通常の攻撃でダメージを与える');
});
it('resolves save-label string values from variable/menu caches without mutating save metadata', () => {
    vi.stubGlobal('window', globalThis);
    class SaveList {
        drawSaveDataLabel(_x, _y, label) {
            return { ...label };
        }
    }
    vi.stubGlobal('Window_SavefileList', SaveList);
    const translator = new TMSaveDataLabelTranslator();
    const runtime = runtimeFor(translator);
    runtime.translationCache.set(
        'plugin_tm_solo_menu:エレメンタルドラゴンを倒す',
        'Defeat the Elemental Dragon'
    );
    runtime.translationCache.set('variable_value:第1章 幼竜の脅威', 'Chapter 1');
    expect(translator.enablePluginTranslation()).toBe(true);
    const view = new SaveList();
    const label = { name: '次の目的', value: 'エレメンタルドラゴンを倒す', footer: '' };
    expect(view.drawSaveDataLabel(0, 0, label).value).toBe('Defeat the Elemental Dragon');
    expect(label.value).toBe('エレメンタルドラゴンを倒す');
    expect(view.drawSaveDataLabel(0, 0, { name: '進行度', value: '第1章 幼竜の脅威' }).value).toBe(
        'Chapter 1'
    );
    expect(view.drawSaveDataLabel(0, 0, { value: 15 }).value).toBe(15);
    runtime.enabled = false;
    expect(view.drawSaveDataLabel(0, 0, label).value).toBe(label.value);
});
async function catalog(Translator, name, parameters, source) {
    const plugin = { name, status: true, parameters };
    vi.stubGlobal('window', globalThis);
    vi.stubGlobal('$plugins', [
        { ...plugin, parameters: { resettext: 'Translated runtime label' } },
    ]);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (url) => ({
            ok: true,
            text: async () => {
                if (String(url).startsWith('data/')) return '[]';
                if (url === 'js/plugins.js')
                    return 'var $plugins=' + JSON.stringify([plugin]) + ';';
                if (url === `js/plugins/${name}.js`) return source;
                throw Error('Unexpected source: ' + url);
            },
        }))
    );
    const translator = new Translator();
    await translator.precomputeCounts();
    const runtime = runtimeFor(translator);
    return { translator, runtime };
}
it('collects RTK synthesis text and translates scoped drawing without changing RTK identifiers or recipe data', async () => {
    const { translator, runtime } = await catalog(
        RtkCompositeTranslator,
        'RTK1_Composite',
        {},
        'RTK.text("Composite","合成");RTK.text("Material","材料");RTK.text("Charge","費用");RTK.text("Success","成功率");RTK.text("Quantity","所持数");RTK.text("Execute","実行");'
    );
    class Draw {
        drawText(text) {
            return text;
        }
        drawTextEx(text) {
            return this.drawText(text);
        }
        refresh() {
            this.last = this.drawTextEx(this._text);
        }
    }
    class Index extends Draw {}
    class Status extends Draw {}
    class Single extends Draw {}
    class Scene {
        create() {
            this._helpWindow = new Draw();
            this._helpWindow._text = '合成';
        }
    }
    for (const [key, value] of Object.entries({
        Scene_CompositeMenu: Scene,
        Window_CompositeIndex: Index,
        Window_CompositeStatus: Status,
        Window_RTK_SingleCommand: Single,
    }))
        vi.stubGlobal(key, value);
    for (const [source, translated] of [
        ['合成', 'Synthesis'],
        ['材料', 'Materials'],
        ['費用', 'Cost'],
        ['成功率', 'Success rate'],
        ['所持数', 'Owned'],
        ['実行', 'Execute'],
    ])
        runtime.translationCache.set('plugin_rtk_composite:' + source, translated);
    expect(translator.enablePluginTranslation()).toBe(true);
    const scene = new Scene();
    scene.create();
    expect(scene._helpWindow.last).toBe('Synthesis');
    expect(scene._helpWindow._text).toBe('合成');
    const status = new Status();
    expect(status.drawText('材料:')).toBe('Materials:');
    expect(status.drawText('費用:')).toBe('Cost:');
    expect(new Single().drawTextEx('実行')).toBe('Execute');
    expect(translator.entries.has('Composite')).toBe(false);
    runtime.enabled = false;
    expect(status.drawText('材料:')).toBe('材料:');
});
it('collects the full AnTares reset caption and preserves it over repeated redraws', async () => {
    const source = 'ポイントリセット（物語の進行でPの上限が変動します）';
    const { translator, runtime } = await catalog(
        AnTaresTranslator,
        'AnTares',
        { resettext: source, comtext: '能力値振り分け', maxtext: '上限です' },
        ''
    );
    class Draw {
        drawText(text) {
            return text;
        }
        drawTextEx(text) {
            return this.drawText(text);
        }
    }
    // Match the real plugin: these classes are private to its closure.
    class Window_ATSelAct extends Draw {}
    class Window_ViewAct extends Draw {}
    class Window_Wake extends Draw {}
    vi.stubGlobal('Window_Base', Draw);
    expect(window.Window_Wake).toBeUndefined();
    runtime.translationCache.set(
        'plugin_antares:' + source,
        'Reset points (the limit changes as the story progresses)'
    );
    expect(translator.enablePluginTranslation()).toBe(true);
    const view = new Window_Wake();
    expect(new Window_ATSelAct().drawText(source)).toBe(
        'Reset points (the limit changes as the story progresses)'
    );
    expect(new Window_ViewAct().drawText(source)).toBe(
        'Reset points (the limit changes as the story progresses)'
    );
    expect(new Draw().drawText(source)).toBe(source);
    for (let i = 0; i < 2; i++)
        expect(view.drawText(source)).toBe(
            'Reset points (the limit changes as the story progresses)'
        );
    expect(translator.entries.has('Translated runtime label')).toBe(false);
    expect(
        runtime.trackCacheKeyUsage.mock.calls.some(([key]) => key.includes('Reset points'))
    ).toBe(false);
    runtime.enabled = false;
    expect(view.drawText(source)).toBe(source);
});
it('keeps installed FTKR background hooks silent and uses item_description for foreground item help', () => {
    vi.stubGlobal('window', globalThis);
    const skill = { id: 1, stypeId: 1, name: '通常攻撃', description: '攻撃説明' };
    class Actor {
        setSepSkill() {
            return skill;
        }
        sepSkill() {
            return skill;
        }
        getSkill() {
            return skill;
        }
        skills() {
            return [skill];
        }
    }
    class Help {
        setItem(item) {
            return this.setText(item.description);
        }
        setText(text) {
            return text;
        }
    }
    vi.stubGlobal('$dataSkills', [null, skill]);
    vi.stubGlobal('Game_Actor', Actor);
    vi.stubGlobal('Window_Help', Help);
    vi.stubGlobal('DataManager', { makeSepData() {} });
    const translator = new FtkrSkillExpansionTranslator();
    const runtime = runtimeFor(translator);
    runtime.translationCache.set('skill_name:通常攻撃', 'Normal Attack');
    runtime.translationCache.set(
        'item_description:水上歩行Aを覚えるにはこれが必要',
        'Required to learn Water Walking A'
    );
    expect(translator.enablePluginTranslation()).toBe(true);
    const actor = new Actor();
    for (let frame = 0; frame < 3; frame++) actor.skills();
    expect(runtime.trackCacheKeyUsage).not.toHaveBeenCalled();
    const item = {
        id: 1,
        itypeId: 1,
        name: '水上歩行の証',
        description: '水上歩行Aを覚えるにはこれが必要',
    };
    expect(new Help().setItem(item)).toBe('Required to learn Water Walking A');
    expect(item.description).toBe('水上歩行Aを覚えるにはこれが必要');
    expect(runtime.trackCacheKeyUsage.mock.calls.map(([key]) => key)).toEqual([
        'item_description:水上歩行Aを覚えるにはこれが必要',
    ]);
    runtime.enabled = false;
    expect(new Help().setItem(item)).toBe(item.description);
});
