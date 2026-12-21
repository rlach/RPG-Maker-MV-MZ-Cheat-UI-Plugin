import { isTranslationActive } from '../CommandTranslationManager.js';
import { resolveReferenceName, resolveInsertedReferences } from './VariableEscapeText.js';
let depth = 0;
const wrapped = new WeakSet();
const displayRewriters = new Set();

export function registerVariableDisplayRewriter(rewrite) {
    displayRewriters.add(rewrite);
}

export function isVariableDisplayContext() {
    return depth > 0;
}

export function withVariableDisplayContext(callback) {
    depth++;
    try {
        return callback();
    } finally {
        depth--;
    }
}

function wrapDisplayContextMethod(prototype, method, runtime) {
    const original = prototype?.[method];
    if (typeof original !== 'function' || wrapped.has(original)) return;
    const replacement = function (...args) {
        return withVariableDisplayContext(() => {
            if (method === 'convertEscapeCharacters' && typeof args[0] === 'string') {
                for (const rewrite of displayRewriters) args[0] = rewrite(args[0]);
            }
            const result = original.apply(this, args);
            if (method !== 'convertEscapeCharacters' || !runtime || !isTranslationActive(runtime))
                return result;
            return resolveInsertedReferences(
                result,
                this,
                (id) => window.$gameVariables.value(id),
                window.TextManager?.currencyUnit
            );
        });
    };
    wrapped.add(replacement);
    prototype[method] = replacement;
}

/** Localize safe string variables only while a text renderer expands escapes. */
export function installVariableDisplayContexts(runtime) {
    for (const [prototype, method] of [
        [window.Window_Base?.prototype, 'convertEscapeCharacters'],
        [window.Game_Picture?.prototype, 'updateDText'],
        [window.Window_SceneExtra?.prototype, 'drawAllText'],
    ]) {
        wrapDisplayContextMethod(prototype, method, runtime);
    }

    if (runtime) {
        const prototype = window.Window_Base?.prototype;
        for (const method of ['actorName', 'partyMemberName']) {
            const original = prototype?.[method];
            if (typeof original !== 'function' || wrapped.has(original)) continue;
            const replacement = function (...args) {
                return resolveReferenceName(original.apply(this, args), runtime);
            };
            wrapped.add(replacement);
            prototype[method] = replacement;
        }
    }

    // Plugins such as GALV_VisualNovelChoices and YEP_MessageCore override
    // convertEscapeCharacters on Window_* subclasses while capturing the
    // unwrapped base method at plugin load time. Wrap those own overrides too.
    for (const key of Object.keys(window)) {
        if (!key.startsWith('Window_') || key === 'Window_Base') continue;
        const ctor = window[key];
        const proto = typeof ctor === 'function' ? ctor.prototype : null;
        if (proto && Object.prototype.hasOwnProperty.call(proto, 'convertEscapeCharacters')) {
            wrapDisplayContextMethod(proto, 'convertEscapeCharacters', runtime);
        }
    }
}
