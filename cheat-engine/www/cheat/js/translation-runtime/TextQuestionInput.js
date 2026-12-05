import { isTranslationActive } from '../CommandTranslationManager.js';
import { shouldApplyHook } from '../HookGuardHelper.js';
import { getRootWindow, subscribeRootWindowEvent } from '../RootWindowState.js';
import {
    buildTextQuestionOptions,
    collectTextQuestionAnswers,
    resolveTextQuestionAnswer,
} from '../TextQuestionAnswers.js';
import {
    getShowTextQuestionAnswers,
    TEXT_QUESTION_SETTINGS_EVENT,
} from '../TextQuestionSettings.js';

function fillAnswer(edit, text) {
    edit._name = text;
    edit._index = text.length;
    edit.refresh();
}

function mountAnswerOverlay(document, scene, getOptions) {
    const overlay = document.createElement('div');
    overlay.style.cssText =
        'position:fixed;bottom:8px;left:8px;z-index:1001;display:flex;flex-wrap:wrap;gap:6px;max-width:90vw';
    const button = (label, action) => {
        const element = document.createElement('button');
        element.type = 'button';
        element.textContent = label;
        element.style.cssText =
            'background:#242424;color:white;border:1px solid #888;border-radius:4px;padding:6px 10px;overflow-wrap:anywhere;max-width:100%';
        element.addEventListener('pointerdown', (event) => {
            event.preventDefault();
            event.stopPropagation();
        });
        for (const type of ['mousedown', 'touchstart']) {
            element.addEventListener(type, (event) => event.stopPropagation());
        }
        element.addEventListener('click', action);
        overlay.appendChild(element);
    };

    let expanded = false;
    const render = () => {
        overlay.textContent = '';
        if (!getShowTextQuestionAnswers()) {
            expanded = false;
            return;
        }
        button(expanded ? 'Hide answers' : 'Show answers', () => {
            expanded = !expanded;
            render();
        });
        if (expanded) {
            for (const { label } of getOptions()) {
                button(label, () => fillAnswer(scene._editWindow, label));
            }
        }
    };
    const unsubscribe = subscribeRootWindowEvent(TEXT_QUESTION_SETTINGS_EVENT, render);
    document.body.appendChild(overlay);
    render();
    return {
        render,
        remove() {
            unsubscribe();
            overlay.remove();
        },
    };
}

export function installTextQuestionInput(runtime) {
    const root = getRootWindow();
    const interpreter = root.Game_Interpreter?.prototype;
    const scene = root.Scene_Name?.prototype;
    if (!interpreter || !scene || !shouldApplyHook('CHEAT_TEXT_QUESTION_INPUT')) return;

    const questions = new WeakMap();
    const translationActive = () => isTranslationActive(runtime, { includeBackground: false });
    let openingQuestion;

    const command303 = interpreter.command303;
    interpreter.command303 = function (...args) {
        const previous = openingQuestion;
        openingQuestion = collectTextQuestionAnswers(this._list, this._index);
        try {
            return command303.apply(this, args);
        } finally {
            openingQuestion = previous;
        }
    };

    const prepare = scene.prepare;
    scene.prepare = function (actorId, maxLength, ...args) {
        if (openingQuestion?.length) {
            const source = buildTextQuestionOptions(openingQuestion, () => null);
            const translated = buildTextQuestionOptions(openingQuestion, (answer) => {
                const key = runtime.getCacheKey(answer, 'choice');
                if (translationActive()) runtime.trackCacheKeyUsage(key);
                return runtime.hasUsableCacheValue(key) ? runtime.translationCache.get(key) : null;
            });
            questions.set(this, { source, translated, maxLength });
            if (translationActive()) {
                maxLength = Math.max(maxLength, ...translated.map(({ label }) => label.length));
            }
        }
        return prepare.call(this, actorId, maxLength, ...args);
    };

    const createEditWindow = scene.createEditWindow;
    scene.createEditWindow = function (...args) {
        const result = createEditWindow.apply(this, args);
        const question = questions.get(this);
        if (question) {
            const edit = this._editWindow;
            const charWidth = edit.charWidth;
            edit.charWidth = function () {
                const width = charWidth.call(this);
                if (this._maxLength <= question.maxLength) return width;
                const available = this.contentsWidth() - this.faceWidth();
                return Math.min(width, Math.max(4, Math.floor(available / (this._maxLength + 1))));
            };
        }
        return result;
    };

    const start = scene.start;
    scene.start = function (...args) {
        const result = start.apply(this, args);
        const question = questions.get(this);
        if (!question) return result;

        question.active = translationActive();
        question.overlay = mountAnswerOverlay(root.document, this, () =>
            question.active ? question.translated : question.source
        );
        return result;
    };

    const update = scene.update;
    scene.update = function (...args) {
        const question = questions.get(this);
        const active = question && translationActive();
        if (question?.overlay && active !== question.active) {
            question.active = active;
            this._editWindow._maxLength = active
                ? Math.max(
                      question.maxLength,
                      ...question.translated.map(({ label }) => label.length)
                  )
                : question.maxLength;
            this._editWindow.refresh();
            question.overlay.render();
        }
        return update.apply(this, args);
    };

    const onInputOk = scene.onInputOk;
    scene.onInputOk = function (...args) {
        const question = questions.get(this);
        if (!question || !translationActive()) return onInputOk.apply(this, args);
        const edit = this._editWindow;
        const input = edit._name;
        edit._name = resolveTextQuestionAnswer(input, question.translated);
        try {
            return onInputOk.apply(this, args);
        } finally {
            edit._name = input;
        }
    };

    const terminate = scene.terminate;
    scene.terminate = function (...args) {
        const question = questions.get(this);
        question?.overlay?.remove();
        questions.delete(this);
        return terminate.apply(this, args);
    };
}
