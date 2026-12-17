import { afterEach, expect, it, vi } from 'vitest';
import { FramelessChoiceListTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/FramelessChoiceListTranslator.js';

afterEach(() => vi.unstubAllGlobals());

it.each([
    [550, 574, 306, 12],
    [1000, 880, 0, 12],
])('fits a translated choice of width %i after explicit placement', (measured, width, x, textX) => {
    class ChoiceWindow {
        padding = 12;
        colSpacing() {
            return 0;
        }
        updatePlacement() {
            this.width = 350;
            this.x = 530;
        }
        maxChoiceWidth() {
            return measured;
        }
        itemLineRect() {
            return { x: 12, width: this.width - 24 };
        }
        drawItem() {
            const rect = this.itemLineRect();
            return rect.x + (rect.width - this.maxChoiceWidth()) / 2;
        }
    }

    const choices = ['Return from Memory Room'];
    const source = ['回想部屋から戻る'];
    vi.stubGlobal('window', {
        Window_ChoiceList: ChoiceWindow,
        Graphics: { boxWidth: 880 },
        $gameMessage: { choices: () => choices, _translateOriginalChoices: source },
    });

    const translator = new FramelessChoiceListTranslator();
    const runtime = { isTranslationEnabled: vi.fn(() => true) };
    vi.spyOn(translator, 'getRuntime').mockReturnValue(runtime);
    expect(translator.enablePluginTranslation()).toBe(true);
    const menu = new ChoiceWindow();
    menu.updatePlacement();
    expect([menu.width, menu.x]).toEqual([width, x]);
    expect(menu.drawItem(0)).toBe(textX);
    expect(menu.maxChoiceWidth()).toBe(measured);
    expect(choices).toEqual(['Return from Memory Room']);
    expect(source).toEqual(['回想部屋から戻る']);
    runtime.isTranslationEnabled.mockReturnValue(false);
    menu.updatePlacement();
    expect([menu.width, menu.x]).toEqual([350, 530]);
});
