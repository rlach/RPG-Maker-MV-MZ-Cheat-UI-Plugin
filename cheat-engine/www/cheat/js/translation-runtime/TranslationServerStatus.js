const serverState = Symbol.for('cheat.translationServerStatus');

function currentServerState(runtime) {
    const { engine, translationEngine } = runtime;
    const { host, provider, apiKey } = engine || {};
    const previous = runtime[serverState];
    if (
        previous &&
        previous.engine === engine &&
        previous.translationEngine === translationEngine &&
        previous.host === host &&
        previous.provider === provider &&
        previous.apiKey === apiKey
    )
        return previous;
    return (runtime[serverState] = { engine, translationEngine, host, provider, apiKey });
}

export function checkTranslationServer(runtime) {
    const state = currentServerState(runtime);
    const model = state.engine?.selectedModel;
    if (state.pending && state.model === model) return state.pending;
    state.model = model;
    const check = async () => {
        let result;
        try {
            if (runtime.translationEngine !== 'openApi' || !runtime.checkAiConnection)
                throw new Error('Configure an AI translation server.');
            await runtime.checkAiConnection();
            result = { status: 'connected', error: '' };
        } catch (error) {
            result = {
                status: error.code === 'AI_MODEL_UNAVAILABLE' ? 'warning' : 'error',
                error: String(error.message || error),
            };
        }
        if (state.pending === pending) {
            state.result = result;
            state.pending = null;
        }
        return result;
    };
    const pending = Promise.resolve().then(check);
    state.pending = pending;
    return pending;
}

export function blockTranslationForServerError(runtime) {
    if (runtime.translationEngine !== 'openApi') return false;
    const { result } = currentServerState(runtime);
    if (result?.status !== 'error') return false;
    runtime.notify('error', 'Invalid LLM server configuration. ' + result.error);
    return true;
}
