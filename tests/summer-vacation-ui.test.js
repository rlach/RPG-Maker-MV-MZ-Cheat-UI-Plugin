import { afterEach, expect, it, vi } from 'vitest';
import { SummerVacationUiTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/SummerVacationUiTranslator.js';
import { extractJavaScriptTextCatalog } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/JavaScriptTextCatalog.js';

afterEach(() => vi.unstubAllGlobals());

it('measures and redraws original UI strings through the same cache and restores the renderer', () => {
    vi.stubGlobal('window', globalThis);
    const translator = new SummerVacationUiTranslator();
    translator.extractCatalog = extractJavaScriptTextCatalog;
    for (const [plugin, source] of [
        ['CustomTitle', 'var button = { text: "Start game" };'],
        ['GameResources', 'var WEEKDAY_LABELS = ["月"];'],
        ['InfoPopup', 'defineText("craft.made", "{item}を作った！", "up", "");'],
    ]) {
        for (const entry of translator.collectSourceCatalog(source, plugin).entries)
            translator.entries.set(entry.text, entry);
    }
    translator.compileSourceEntries();
    translator.registerPluginCustomTags = vi.fn();
    const runtime = {
        enabled: true,
        isTranslationEnabled() {
            return this.enabled;
        },
        getCacheKey: (text) => text,
        translationCache: new Map([
            ['Start game', 'New game'],
            ['8月\\COT[0]日 \\COT[1]', 'August \\COT[0], \\COT[1]'],
            ['月曜日', 'Monday'],
            ['\\COT[0]を作った！', 'Made \\COT[0]!'],
        ]),
        hasUsableCacheValue(key) {
            return this.translationCache.has(key);
        },
        trackCacheKeyUsage: vi.fn(),
    };
    translator.getRuntime = () => runtime;
    const drawText = vi.fn();
    const measureTextWidth = vi.fn();
    const bitmap = { drawText, measureTextWidth };
    const view = {
        render() {
            for (const source of ['Start game', '8月1日 月曜日', '　Soupを作った！']) {
                bitmap.measureTextWidth(source);
                bitmap.drawText(source);
            }
        },
    };

    translator.scopeDrawing(view, 'render', bitmap);
    view.render();
    view.render();
    expect(drawText.mock.calls).toEqual(measureTextWidth.mock.calls);
    expect(drawText.mock.calls.slice(-3)).toEqual([
        ['New game'],
        ['August 1, Monday'],
        ['　Made Soup!'],
    ]);
    expect(new Set(runtime.trackCacheKeyUsage.mock.calls.map(([key]) => key))).toEqual(
        new Set(runtime.translationCache.keys())
    );
    expect(translator.collectUntranslated({ runtime }).map(({ value }) => value)).toEqual([
        '現在：8月\\COT[0]日 \\COT[1]',
        '評判\\COT[0]/100',
    ]);
    expect(bitmap.drawText).toBe(drawText);
    expect(bitmap.measureTextWidth).toBe(measureTextWidth);

    runtime.enabled = false;
    view.render();
    expect(drawText.mock.calls.slice(-3)).toEqual([
        ['Start game'],
        ['8月1日 月曜日'],
        ['　Soupを作った！'],
    ]);
});
