import { expect, it, vi } from 'vitest';
import {
    blockTranslationForServerError,
    checkTranslationServer,
} from '../../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslationServerStatus.js';
import { translateOnTheFlyFlowMethods } from '../../../../../../cheat-engine/www/cheat/js/translation-runtime/TranslateOnTheFlyFlowMethods.js';

function setup() {
    return {
        translationEngine: 'openApi',
        engine: { host: 'http://localhost:1234', selectedModel: 'vision' },
        checkAiConnection: vi.fn(),
        notify: vi.fn(),
    };
}

it('blocks work on a recorded red status without checking the server again', async () => {
    const runtime = setup();
    runtime.checkAiConnection.mockRejectedValue(new Error('Connection refused'));
    const first = checkTranslationServer(runtime);
    expect(checkTranslationServer(runtime)).toBe(first);
    expect(await first).toMatchObject({ status: 'error' });
    expect(await translateOnTheFlyFlowMethods.runObjectTranslationJob.call(runtime, []))
        .toEqual({ started: false, reason: 'server-configuration-error' });
    expect(runtime.notify).toHaveBeenCalledWith(
        'error', 'Invalid LLM server configuration. Connection refused'
    );
    expect(runtime.checkAiConnection).toHaveBeenCalledOnce();

    runtime.objectTranslationJob = { active: true };
    expect(await translateOnTheFlyFlowMethods.runObjectTranslationJob.call(runtime, [], { dryRun: true }))
        .toEqual({ started: false, reason: 'already-running' });
    expect(runtime.checkAiConnection).toHaveBeenCalledOnce();
});

it('allows a model warning and does not apply errors to a different endpoint', async () => {
    const runtime = setup();
    runtime.checkAiConnection.mockRejectedValueOnce(new Error('Connection refused'));
    await checkTranslationServer(runtime);
    runtime.engine.host = 'http://localhost:2345';
    expect(blockTranslationForServerError(runtime)).toBe(false);

    runtime.checkAiConnection.mockRejectedValueOnce(
        Object.assign(new Error('The selected model is unavailable.'), { code: 'AI_MODEL_UNAVAILABLE' })
    );
    expect(await checkTranslationServer(runtime)).toMatchObject({ status: 'warning' });
    expect(blockTranslationForServerError(runtime)).toBe(false);
    expect(runtime.notify).not.toHaveBeenCalled();
});
