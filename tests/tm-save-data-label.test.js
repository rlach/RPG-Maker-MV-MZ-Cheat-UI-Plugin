import { afterEach, expect, it, vi } from 'vitest';
import { TMSaveDataLabelTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TMSaveDataLabelTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('supports the auto-spacing save labels and preserves saved metadata', () => {
    class Window_SavefileList {
        drawAutoLabel(x, y, config, labelData) {
            return { x, y, config, labelData };
        }
    }
    vi.stubGlobal('window', {
        Window_SavefileList,
        $plugins: [{ name: 'TMSaveDataLabel', status: true, parameters: { labelGName: '日数' } }],
    });
    const translator = new TMSaveDataLabelTranslator();
    const cache = new Map([
        [translator.getCacheType() + ':日数', 'Days'],
        [translator.getCacheType() + ':日', ' days'],
        ['variable_value:初日', 'First day'],
    ]);
    translator.getRuntime = () => ({
        isTranslationEnabled: () => true,
        getCacheKey: (text, type) => type + ':' + text,
        hasUsableCacheValue: (key) => cache.has(key),
        translationCache: cache,
        trackCacheKeyUsage: vi.fn(),
    });
    expect(translator.enablePluginTranslation()).toBe(true);
    expect(translator.buildScanEntries().map(({ text }) => text)).toContain('日数');
    const config = { footer: '日', valueW: 96 };
    const labelData = { convertedName: '日数', value: '初日' };
    expect(new Window_SavefileList().drawAutoLabel(1, 2, config, labelData)).toEqual({
        x: 1,
        y: 2,
        config: { footer: ' days', valueW: 96 },
        labelData: { convertedName: 'Days', value: 'First day' },
    });
    expect(config.footer).toBe('日');
    expect(labelData.convertedName).toBe('日数');
});
