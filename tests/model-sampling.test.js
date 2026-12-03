import { afterEach, expect, it, vi } from 'vitest';
import AIEngine from '../cheat-engine/www/cheat/translate-engines/ai-engine/AIEngine.js';
import {
    applyModelSampling,
    getSamplingValues,
    normalizeSamplingProfiles,
    normalizeSamplingValue,
    samplingProfileKey,
} from '../cheat-engine/www/cheat/translate-engines/ai-engine/ModelSampling.js';
import { REQUEST_SETTINGS } from '../cheat-engine/www/cheat/translate-engines/ai-engine/constants.js';
import { structuredRequestParameters } from '../cheat-engine/www/cheat/translate-engines/ai-engine/StructuredOutput.js';

afterEach(() => {
    vi.restoreAllMocks();
    vi.unstubAllGlobals();
});

function engine() {
    const runtime = { bindEngineConfigTo: vi.fn(), saveSettings: vi.fn() };
    const value = new AIEngine(runtime);
    value.selectedModel = 'Model A';
    return value;
}

it('persists independent server/model profiles, including zero and explicit server defaults', async () => {
    const value = engine();
    const methods = value.getConfigMethods();
    await methods.onChangeAiSampling('temperature', 0);
    await methods.onChangeAiSampling('top_k', null);
    expect(getSamplingValues(value)).toMatchObject({ temperature: 0, top_k: null });
    value.selectedModel = 'Model B';
    expect(getSamplingValues(value).temperature).toBe(REQUEST_SETTINGS.temperature);
    await methods.onChangeAiSampling('temperature', 1.1);
    value.selectedModel = 'Model A';
    value.host = 'http://another-server';
    expect(getSamplingValues(value).temperature).toBe(REQUEST_SETTINGS.temperature);
    value.host = 'http://localhost:5001/';
    expect(getSamplingValues(value).temperature).toBe(0);
    const restored = engine();
    const saved = JSON.parse(JSON.stringify(value.getConfigData()));
    restored.aiModelSamplingSettings = saved.aiModelSamplingSettings;
    restored.host = saved.aiHost;
    restored.selectedModel = saved.aiSelectedModel;
    expect(getSamplingValues(restored)).toMatchObject({ temperature: 0, top_k: null });
    await restored.getConfigMethods().resetAiSampling();
    expect(getSamplingValues(restored).top_k).toBe(REQUEST_SETTINGS.top_k);
    restored.selectedModel = 'Model B';
    expect(getSamplingValues(restored).temperature).toBe(1.1);
    expect(value.runtime.saveSettings).toHaveBeenCalledTimes(3);
});

it.each([
    ['temperature', -1],
    ['top_p', 2],
    ['top_k', 2.5],
    ['min_p', NaN],
    ['presence_penalty', Infinity],
    ['unknown', 1],
    ['temperature', true],
])('rejects invalid sampling %s=%s', (key, value) => {
    expect(() => normalizeSamplingValue(key, value)).toThrow();
});

it('normalizes untrusted saved settings and does not send unknown fields', () => {
    const value = engine();
    value.aiModelSamplingSettings = {
        [samplingProfileKey(value)]: {
            top_k: '12',
            temperature: -5,
            min_p: 0.1,
            bogus: 5,
            frequency_penalty: null,
        },
    };
    const payload = { ...REQUEST_SETTINGS, frequency_penalty: 1 };
    applyModelSampling(payload, value);
    expect(payload).toMatchObject({ top_k: 12, temperature: 0.7, min_p: 0.1 });
    expect(payload).not.toHaveProperty('bogus');
    expect(payload).not.toHaveProperty('frequency_penalty');
    expect(normalizeSamplingProfiles(null)).toEqual({});
});

it('applies sampling to outbound repair requests and retains constrained reasoning semantics', async () => {
    vi.stubGlobal('window', globalThis);
    const value = engine();
    await value.getConfigMethods().onChangeAiSampling('temperature', 0.2);
    await value.getConfigMethods().onChangeAiSampling('top_k', null);
    value.useStrataConstrained = true;
    value.reasoningEffort = 'high';
    let sent;
    vi.stubGlobal(
        'fetch',
        vi.fn(async (_url, options) => {
            sent = JSON.parse(options.body);
            return {
                ok: true,
                headers: { get: () => 'application/json' },
                text: async () =>
                    JSON.stringify({ choices: [{ message: { content: '{"m0":"OK"}' } }] }),
            };
        })
    );
    await value.requestChatCompletion(
        {
            ...REQUEST_SETTINGS,
            max_tokens: 100,
            messages: [{ role: 'user', content: 'Repair this JSON' }],
        },
        { expectedKeys: ['m0'] }
    );
    expect(sent.temperature).toBe(0.2);
    expect(sent).not.toHaveProperty('top_k');
    expect(sent.reasoning_effort).toBe('none');
    expect(value.reasoningEffort).toBe('high');
    value.useStrataConstrained = false;
    expect(structuredRequestParameters(value, {}, {})).not.toHaveProperty('reasoning_effort');
});

it('leaves other models and the legacy request defaults unchanged', () => {
    const value = engine();
    value.aiModelSamplingSettings = { [samplingProfileKey(value)]: { top_k: 3 } };
    const payload = { ...REQUEST_SETTINGS, model: 'Other' };
    applyModelSampling(payload, value);
    expect(payload.top_k).toBe(REQUEST_SETTINGS.top_k);
    expect(REQUEST_SETTINGS.top_k).toBe(20);
});
