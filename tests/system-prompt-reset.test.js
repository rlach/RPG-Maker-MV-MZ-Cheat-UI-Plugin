import { expect, it, vi } from 'vitest';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
import { DEFAULT_SYSTEM_PROMPT } from '../cheat-engine/www/cheat/translate-engines/ai-engine/constants.js';
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/TranslationRuntime.js', () => ({
    ensureTranslationRuntime: vi.fn(),
}));
vi.mock('../cheat-engine/www/cheat/js/TranslateOnTheFlyState.js', () => ({
    TranslateOnTheFlyState: {},
}));
import Panel from '../cheat-engine/www/cheat/panels/TranslateOnTheFlyPanel.js';

it('restores the current default through the persisted shared-runtime handler', async () => {
    const runtime = { bindEngineConfigTo: vi.fn(), saveSettings: vi.fn() };
    const engine = new AIEngine(runtime);
    engine.systemPrompt = 'Previously saved custom prompt';
    const callRuntime = vi.fn((method, value) => engine.getConfigMethods()[method](value));
    await Panel.methods.resetAiSystemPrompt.call({ callRuntime });
    expect(callRuntime).toHaveBeenCalledWith('onChangeAiSystemPrompt', DEFAULT_SYSTEM_PROMPT);
    expect(engine.getConfigData().aiSystemPrompt).toBe(DEFAULT_SYSTEM_PROMPT);
    expect(runtime.bindEngineConfigTo).toHaveBeenCalledWith(runtime);
    expect(runtime.saveSettings).toHaveBeenCalledOnce();
    expect(DEFAULT_SYSTEM_PROMPT).toContain('use single quotes for quoted speech instead');
});

it.each([
    [DEFAULT_SYSTEM_PROMPT, false],
    [DEFAULT_SYSTEM_PROMPT + ' ', true],
    ['', true],
    ['Old default or custom prompt', true],
])('shows Reset only for text different from the current default', (aiSystemPrompt, expected) => {
    expect(Panel.computed.aiSystemPromptIsModified.call({ aiSystemPrompt })).toBe(expected);
});
