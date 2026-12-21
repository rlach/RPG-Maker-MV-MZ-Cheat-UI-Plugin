import { afterEach, expect, it, vi } from 'vitest';
import { TitleSkillDictionaryTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TitleSkillDictionaryTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('scans configured hints and substitutes help for locked skills only', async () => {
    const hint = '条件を満たす\n手がかり';
    const skill = { id: 8, description: 'Existing translated description' };
    const dummy = { ...skill, description: hint };
    let learned = false;
    class Window_SkillList {
        _actor = { hasSkill: () => learned };
        item() {
            return skill;
        }
        setHelpWindowItem(item) {
            return item;
        }
    }
    const parameterList = (hintText) =>
        JSON.stringify([JSON.stringify({ skillId: '8', hintText })]);
    const plugins = [
        {
            name: 'TitleSkillDictionary',
            status: true,
            parameters: {
                'Target Skill Type ID 1': '2',
                'Skill List 1': parameterList(hint.replace('\n', '\\n')),
                'Target Skill Type ID 2': '0',
                'Skill List 2': parameterList('Unused hint'),
            },
        },
    ];
    vi.stubGlobal('window', { Window_SkillList, $plugins: plugins });
    vi.stubGlobal('fetch', async () => ({
        ok: true,
        text: async () => 'var $plugins = ' + JSON.stringify(plugins),
    }));
    const translator = new TitleSkillDictionaryTranslator();
    const cache = new Map([[hint, 'Meet the requirements\nClue']]);
    const trackCacheKeyUsage = vi.fn();
    translator.getRuntime = () => ({
        isTranslationEnabled: () => true,
        getCacheKey: (text) => text,
        translationCache: cache,
        hasUsableCacheValue: (key) => cache.has(key),
        trackCacheKeyUsage,
    });

    expect(translator.enablePluginTranslation()).toBe(true);
    await translator.precomputeCounts();
    expect([...translator.entries.keys()]).toEqual([hint]);
    const window = new Window_SkillList();
    expect(window.setHelpWindowItem(dummy).description).toBe('Meet the requirements\nClue');
    expect(trackCacheKeyUsage).toHaveBeenCalledOnce();
    expect(dummy.description).toBe(hint);
    learned = true;
    expect(window.setHelpWindowItem(skill)).toBe(skill);
});
