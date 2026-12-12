import { afterEach, expect, it, vi } from 'vitest';
import { FscFarmGuideTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FscFarmGuideTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('collects tutorial and guide text without targeting keys or picture names', async () => {
    const translator = new FscFarmGuideTranslator();
    vi.stubGlobal('window', {
        $plugins: [{
            name: 'FSC_FarmGuide', status: true,
            parameters: {
                categories: JSON.stringify([JSON.stringify({
                    key: 'intro', title: 'Guide heading', overview: 'Guide summary',
                    entries: JSON.stringify([{ description: 'Guide description' }]),
                })]),
                tips: JSON.stringify([{ key: 'tip', pages: JSON.stringify([
                    { title: 'Tip title', body: 'Tip body', image: 'TIPSwindow' },
                ]) }]),
            },
        }],
    });
    await translator.precomputeCounts();
    expect([...translator.entries.keys()]).toEqual(expect.arrayContaining([
        'Guide heading', 'Guide summary', 'Guide description', 'Tip title', 'Tip body',
        '決定／クリックで次へ', '決定／クリックで閉じる',
    ]));
    expect(translator.entries.has('intro')).toBe(false);
    expect(translator.entries.has('TIPSwindow')).toBe(false);
});

it('translates the rendered tip while preserving page data and pagination', () => {
    const translator = new FscFarmGuideTranslator();
    const cache = new Map([
        ['採取と素材', 'Gathering and materials'],
        ['本文', 'Body text'],
        ['決定／クリックで次へ', 'Confirm / click for next page'],
    ]);
    const runtime = {
        isTranslationEnabled: () => true,
        getCacheKey: (key) => key,
        hasUsableCacheValue: (key) => cache.has(key),
        trackCacheKeyUsage: vi.fn(),
        translationCache: cache,
    };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    const page = { title: '採取と素材', body: '本文', image: 'guide/01' };
    const window = {
        _page: page,
        drawText: vi.fn(),
        refresh() {
            expect(this._page).toEqual({ title: 'Gathering and materials', body: 'Body text', image: 'guide/01' });
            this.drawText('決定／クリックで次へ　2 / 3');
        },
    };
    const draw = window.drawText;
    translator.hookTipWindow(window);
    window.refresh();
    expect(window._page).toBe(page);
    expect(draw).toHaveBeenCalledWith('Confirm / click for next page　2 / 3');
});
