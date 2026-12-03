import { afterEach, expect, it, vi } from 'vitest';
vi.mock(
    '../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js',
    () => ({ loadMapDataById: vi.fn() })
);
vi.mock(
    '../cheat-engine/www/cheat/translate-engines/plugins/PluginMessageEntryNormalizer.js',
    () => ({
        buildPluginTraversalOptions: (runtime) => ({ traversalExtensions: runtime.extensions }),
    })
);
import { MapEvents } from '../cheat-engine/www/cheat/translate-engines/translation-phases/MapEvents.js';
import { LlActorChoicesTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/LlActorChoicesTranslator.js';

afterEach(() => vi.unstubAllGlobals());
it('counts and collects LL dialogue and native speakers through the map phase without plugin-specific duplicates', () => {
    const translator = new LlActorChoicesTranslator();
    const map = {
        events: [
            null,
            {
                pages: [
                    {
                        list: [
                            {
                                code: 357,
                                parameters: [
                                    'LL_ActorChoices',
                                    'showActorChoices',
                                    '',
                                    {
                                        messageText: 'だれと別れるの？',
                                        messageFaceName: 'リコ',
                                        messageSpeakerName: 'リコ',
                                    },
                                ],
                            },
                            {
                                code: 357,
                                parameters: [
                                    'LL_ActorChoices',
                                    'showActorChoices',
                                    '',
                                    {
                                        messageText: 'だれと別れるの？',
                                        messageFaceName: 'リコ',
                                        messageSpeakerName: 'リコ',
                                    },
                                ],
                            },
                        ],
                    },
                ],
            },
        ],
    };
    const cache = new Map();
    const runtime = {
        extensions: [translator.getEventCommandTraversalExtension()],
        getCacheKey: (text, type) => `${type === 'speaker' ? 'actor_name' : type}:ja-en-${text}`,
        hasUsableCacheValue: (key) => !!cache.get(key),
    };
    const phase = new MapEvents(map);
    const pending = phase.collectUntranslated({ runtime });
    expect(pending.map((item) => item.cacheKey)).toEqual([
        'message_portrait:ja-en-だれと別れるの？',
        'actor_name:ja-en-リコ',
    ]);
    expect(MapEvents.countMapEventStatsForData(runtime, map).leftStrings).toBe(4);
    for (const item of pending) cache.set(item.cacheKey, 'Translated');
    expect(phase.collectUntranslated({ runtime })).toEqual([]);
    expect(MapEvents.countMapEventStatsForData(runtime, map).leftStrings).toBe(0);
});
