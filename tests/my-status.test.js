import { afterEach, expect, it, vi } from 'vitest';
import { MyStatusTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/MyStatusTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('scans profile tables and renders stat values without harvesting each number', async () => {
    class Window_Base {
        drawText(text) {
            return text;
        }
    }
    class Window_StatusDetail extends Window_Base {}
    const plugin = {
        name: 'My_Status',
        status: true,
        parameters: {
            characters: JSON.stringify([JSON.stringify({ name: '結奈', title: '友人' })]),
        },
    };
    vi.stubGlobal('window', { Window_Base, $plugins: [plugin] });
    const files = {
        'js/plugins.js': 'var $plugins = ' + JSON.stringify([plugin]),
        'js/plugins/My_Status.js': `
            const STAT_LABELS = { mood: '機嫌' };
            const STAGE_LABELS = { mood: ['良い'] };
            const STAT_UNITS = { kissTime: '分', expansion: 'cm' };
            window.draw = function () { this.drawText('■ ステータス'); };
        `,
    };
    vi.stubGlobal('fetch', async (path) => ({ ok: path in files, text: async () => files[path] }));
    const translator = new MyStatusTranslator();
    const type = translator.getCacheType();
    const cache = new Map([
        [type + ':機嫌', 'Mood'],
        [type + ':良い', 'Good'],
        [type + ':分', 'min'],
        ['actor_name:結奈', 'Yuina'],
        [type + ':友人', 'Friend'],
    ]);
    const trackCacheKeyUsage = vi.fn();
    translator.getRuntime = () => ({
        isTranslationEnabled: () => true,
        getCacheKey: (text, kind) => kind + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage,
    });
    expect(translator.enablePluginTranslation()).toBe(true);
    await translator.precomputeCounts();
    expect([...translator.entries.keys()]).toEqual(
        expect.arrayContaining(['機嫌', '良い', '分', '結奈', '友人', '■ ステータス'])
    );
    const detail = new Window_StatusDetail();
    expect(detail.drawText('機嫌:')).toBe('Mood:');
    expect(detail.drawText('良い')).toBe('Good');
    expect(detail.drawText('55分')).toBe('55 min');
    expect(detail.drawText('22分')).toBe('22 min');
    expect(detail.drawText('結奈')).toBe('Yuina');
    expect(detail.drawText('(友人)')).toBe('(Friend)');
    expect(new Window_Base().drawText('機嫌:')).toBe('機嫌:');
    expect(trackCacheKeyUsage.mock.calls.filter(([key]) => key === type + ':分')).toHaveLength(2);
    expect(trackCacheKeyUsage.mock.calls.some(([key]) => /\d+分/.test(key))).toBe(false);
});
