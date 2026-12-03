import { expect, it, vi } from 'vitest';
import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
vi.hoisted(() => {
    vi.stubGlobal('window', {
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        dispatchEvent: vi.fn(),
    });
});
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/TranslationRuntime.js', () => ({
    ensureTranslationRuntime: vi.fn(),
}));
vi.mock('../cheat-engine/www/cheat/js/TranslateOnTheFlyState.js', () => ({
    TranslateOnTheFlyState: {},
}));
import Picker from '../cheat-engine/www/cheat/components/NamePatternPicker.js';
import QuickPanel from '../cheat-engine/www/cheat/panels/QuickTranslationPanel.js';
import NamesPanel from '../cheat-engine/www/cheat/panels/TranslateNamesPanel.js';

const vueContext = {};
runInNewContext(readFileSync('cheat-engine/www/cheat/libs/vue.js', 'utf8'), vueContext);

it.each([Picker, QuickPanel, NamesPanel])('compiles the $name template', (component) => {
    expect(() =>
        vueContext.Vue.compile(component.template, { decodeEntities: (text) => text })
    ).not.toThrow();
});
it('uses the same pattern-picker component in both panels and emits selection before closing', () => {
    expect(QuickPanel.components.NamePatternPicker).toBe(Picker);
    expect(NamesPanel.components.NamePatternPicker).toBe(Picker);
    const emit = vi.fn();
    Picker.methods.selectNamePattern.call({ $emit: emit }, '(Speaker)');
    expect(emit.mock.calls).toEqual([
        ['select', '(Speaker)'],
        ['update:modelValue', false],
    ]);
});


it('copies exactly the displayed whole examples as a keyed JSON object', async () => {
    const writeText = vi.fn(async () => {});
    vi.stubGlobal('navigator', {clipboard:{writeText}});
    window.navigator = navigator;
    const examples = ['Alice\nHello\n2: still Alice', 'Bob: "Hello"'];
    await QuickPanel.methods.copyExamples.call({status:{patternSelection:{examples}}});
    expect(JSON.parse(writeText.mock.calls[0][0])).toEqual({m0:examples[0],m1:examples[1]});
    delete window.navigator;
    vi.unstubAllGlobals();
});
