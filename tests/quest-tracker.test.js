import { afterEach, expect, it, vi } from 'vitest';
import { QuestTrackerTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/QuestTrackerTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('scans quest blocks and uses translated copies for drawing and measuring an existing list', async () => {
    const source = '\\C[4]目標\\C[0]\n説明';
    const translated = '\\C[4]Objective\\C[0]\nDescription';
    const saved = [source];
    class Game_System {
        getQuestTrackerList() {
            return saved;
        }
        isQuestTrackerHidden() {
            return false;
        }
        getQuestTrackerMode() {
            return 'B';
        }
    }
    const system = new Game_System();
    class Scene_Map {
        refreshQuestTrackerComponents() {
            const list = system.getQuestTrackerList('B');
            return { measured: list, drawn: list };
        }
    }
    vi.stubGlobal('window', { Game_System, Scene_Map });
    const events = [
        null,
        {
            list: [
                { code: 356, parameters: ['QuestTracker ADD_B ' + source.replace('\n', '<br>')] },
                { code: 356, parameters: ['QuestTracker CLEAR_B'] },
            ],
        },
    ];
    vi.stubGlobal('fetch', async (path) => ({
        ok: true,
        text: async () => JSON.stringify(path === 'data/CommonEvents.json' ? events : []),
    }));
    const translator = new QuestTrackerTranslator();
    const cache = new Map([[source, translated]]);
    let enabled = true;
    translator.getRuntime = () => ({
        isTranslationEnabled: () => enabled,
        getCacheKey: (text) => text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    });
    await translator.precomputeCounts();
    expect([...translator.entries.keys()]).toEqual([source]);
    expect(translator.enablePluginTranslation()).toBe(true);
    const scene = new Scene_Map();
    expect(scene.refreshQuestTrackerComponents()).toEqual({
        measured: [translated],
        drawn: [translated],
    });
    expect(system.getQuestTrackerList('B')).toBe(saved);
    expect(saved).toEqual([source]);
    enabled = false;
    expect(scene.refreshQuestTrackerComponents().drawn).toBe(saved);
});
