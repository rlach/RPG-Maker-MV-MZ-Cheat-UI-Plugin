import { afterEach, expect, it, vi } from 'vitest';
import {
    CustomHpTextTranslator,
    CustomMpTextTranslator,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/CustomResourceTextTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it.each([
    [CustomHpTextTranslator, 'Hp', 'custom_hp_text', 2],
    [CustomMpTextTranslator, 'Mp', 'custom_mp_text', 4],
])(
    'translates %s gauge and log labels from original battler notes',
    async (Translator, resource, tag, index) => {
        const translator = new Translator();
        const names = { [tag]: 'Spirit, Sp' };
        const enemyNames = { [tag]: 'Energy, En' };
        const terms = [];
        terms[index] = resource.toUpperCase();
        terms[index + 1] = resource.toUpperCase();
        const manager = { basic: (id) => terms[id] };
        const Actor = class {
            actor() {
                return { meta: names };
            }
        };
        const actor = new Actor();
        const enemy = { enemy: () => ({ meta: enemyNames }) };
        const gaugeMethod = `drawActor${resource}`;
        const logMethod = `make${resource}DamageText`;
        const pluginRead = (source, id) => {
            const previous = terms[id];
            terms[id] = source;
            const output = manager.basic(id);
            terms[id] = previous;
            return output;
        };
        const gauge = { [gaugeMethod]: () => pluginRead('Sp', index + 1) };
        const log = { [logMethod]: () => pluginRead('Energy', index) };
        vi.stubGlobal('Window_Base', { prototype: gauge });
        vi.stubGlobal('Window_BattleLog', { prototype: log });
        vi.stubGlobal('Game_Actor', Actor);
        vi.stubGlobal('TextManager', manager);
        vi.stubGlobal('$dataSystem', { terms: { basic: terms } });
        vi.stubGlobal(
            'fetch',
            vi.fn(async (path) => ({
                ok: true,
                text: async () =>
                    JSON.stringify([
                        null,
                        {
                            note: `<${tag}:${path.includes('Actors') ? names[tag] : enemyNames[tag]}>`,
                        },
                    ]),
            }))
        );

        const key = (text) => `${translator.getCacheType()}:${text}`;
        const translationCache = new Map([
            [key('Sp'), 'SP'],
            [key('Energy'), 'Power'],
        ]);
        const runtime = {
            translationCache,
            getCacheKey: key,
            hasUsableCacheValue: (value) => translationCache.has(value),
            trackCacheKeyUsage: vi.fn(),
            isTranslationEnabled: vi.fn(() => true),
        };
        translator.getRuntime = () => runtime;

        await translator.precomputeCounts();
        expect(translator.enablePluginTranslation()).toBe(true);
        expect(gauge[gaugeMethod](actor)).toBe('SP');
        expect(gauge[gaugeMethod](actor)).toBe('SP');
        expect(log[logMethod](enemy)).toBe('Power');
        expect(runtime.trackCacheKeyUsage.mock.calls.map(([value]) => value)).toEqual([
            key('Sp'),
            key('Sp'),
            key('Energy'),
        ]);
        expect(translator.collectUntranslated({ runtime }).map(({ value }) => value)).toEqual([
            'Spirit',
            'En',
        ]);
        expect(names[tag]).toBe('Spirit, Sp');
        expect(manager.basic(index + 1)).toBe(resource.toUpperCase());

        runtime.isTranslationEnabled.mockReturnValue(false);
        expect(gauge[gaugeMethod](actor)).toBe('Sp');
        expect(log[logMethod](enemy)).toBe('Energy');
        expect(runtime.trackCacheKeyUsage).toHaveBeenCalledTimes(3);
    }
);
