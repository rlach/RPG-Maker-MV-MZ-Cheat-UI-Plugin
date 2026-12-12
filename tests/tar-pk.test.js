import { afterEach, expect, it, vi } from 'vitest';
import { TarPkTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/TarPkTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it('uses authored menu lines for scoped rendering and keeps command names canonical', async () => {
    const heading = 'ステージ選択';
    const description = '挑戦するステージを選択します。';
    const original = heading + '\n' + description;
    const draw = vi.fn();
    class Bitmap {
        drawText(text) {
            draw(text);
        }
    }
    class WindowBase {
        drawText(text) {
            draw(text);
        }
        drawTextEx(text) {
            this.drawText(text);
        }
    }
    class Window_Help extends WindowBase {}
    class Window_StageCommand extends WindowBase {
        entry = { name: heading, symbol: 'stageSelect' };
        drawItem() {
            this.drawText(this.entry.name);
        }
    }
    class SceneTitle {
        drawGameTitle() {}
    }
    vi.stubGlobal('window', {
        Bitmap,
        Window_Base: WindowBase,
        Scene_Title: SceneTitle,
        $plugins: [{ name: 'TAR_PK', status: true }],
    });
    vi.stubGlobal('fetch', async (path) => ({
        ok: true,
        text: async () =>
            path === 'data/System.json'
                ? '{"gameTitle":"プロキラアト"}'
                : 'this.description[0] = ' +
                  JSON.stringify(heading + '\n') +
                  '; this.description[0] += ' +
                  JSON.stringify(description) +
                  ';',
    }));
    const translator = new TarPkTranslator();
    await translator.precomputeCounts();
    const key = (text) => 'plugin_tar_pk:' + text;
    const cache = new Map([
        [key(heading), 'Stage Select'],
        [key(description), 'Choose a stage.'],
    ]);
    const trackCacheKeyUsage = vi.fn();
    const enabled = vi.fn(() => true);
    vi.spyOn(translator, 'prepareDynamicValueTag').mockImplementation(() => {});
    vi.spyOn(translator, 'getRuntime').mockReturnValue({
        isTranslationEnabled: enabled,
        getCacheKey: key,
        hasUsableCacheValue: (text) => cache.has(text),
        translationCache: cache,
        trackCacheKeyUsage,
    });
    expect(translator.enablePluginTranslation()).toBe(true);

    const drawHelp = new Function(
        'window',
        'text',
        'window.drawTextEx(text);\n//# sourceURL=file:///game/js/plugins/TAR_PK.js'
    );
    drawHelp(new Window_Help(), original);
    drawHelp(new Window_Help(), original);
    const command = new Window_StageCommand();
    command.drawItem();
    new Window_Help().drawTextEx(original);
    enabled.mockReturnValue(false);
    command.drawItem();
    expect(draw.mock.calls.map(([text]) => text)).toEqual([
        'Stage Select\nChoose a stage.',
        'Stage Select\nChoose a stage.',
        'Stage Select',
        original,
        heading,
    ]);
    expect(command.entry).toEqual({ name: heading, symbol: 'stageSelect' });
    expect(trackCacheKeyUsage.mock.calls.map(([text]) => text)).toEqual([
        key(heading),
        key(description),
        key(heading),
        key(description),
        key(heading),
    ]);
});
