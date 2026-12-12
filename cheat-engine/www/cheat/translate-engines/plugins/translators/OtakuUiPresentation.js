/** Display fields in OtakuUI data. Identifiers, conditions, speakers and assets stay native. */
export const OTAKU_DISPLAY_FIELD =
    /^(?!(?:startLabel|endLabel)$)(?:text|texts|message|messages|title|label|labels|description|body|detail|summary|caption|hint|unlockHint|playTitle|endingLabel|endingName|endingHint|location|comment|reason|opening|sceneTitle|displayName|lines|author|explanation|(?:\w+)(?:Labels?|Texts?|Titles?|Descriptions?|Format|Guide|Hint|Footer))$/;

/** Copy presentation data on demand. Rendering a scene title must not walk its
 * nodes, choice history or thumbnail descriptors. Lazy values are memoized only
 * for this presentation transaction, so later redraws see cache/source edits. */
export function copyOtakuPresentation(value, resolve, field = '', copies = new WeakMap()) {
    if (typeof value === 'string')
        return OTAKU_DISPLAY_FIELD.test(field) ? resolve(value, field) : value;
    if (!value || typeof value !== 'object') return value;
    if (copies.has(value)) return copies.get(value);
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return value;
    const copy = Array.isArray(value) ? new Array(value.length) : {};
    copies.set(value, copy);
    copies.set(copy, copy);
    for (const key of Object.keys(value)) {
        const descriptor = Object.getOwnPropertyDescriptor(value, key);
        const child = descriptor.value;
        const childField = Array.isArray(value) ? field : key;
        if (
            !descriptor.get &&
            (!child ||
                (typeof child !== 'object' &&
                    !(typeof child === 'string' && OTAKU_DISPLAY_FIELD.test(childField))))
        ) {
            copy[key] = child;
            continue;
        }
        const store = (translated) =>
            Object.defineProperty(copy, key, {
                value: translated,
                enumerable: true,
                configurable: true,
                writable: true,
            });
        Object.defineProperty(copy, key, {
            enumerable: true,
            configurable: true,
            get() {
                const translated = copyOtakuPresentation(
                    descriptor.get ? value[key] : child,
                    resolve,
                    childField,
                    copies
                );
                store(translated);
                return translated;
            },
            set: store,
        });
    }
    return copy;
}

const WINDOW_METHODS = {
    Window_OtakuMessageThread: ['buildLayout'],
    Window_OtakuMessageList: ['drawItem'],
    Window_OtakuReplayList: ['drawItem'],
    Window_OtakuRelationDetails: ['buildLayout', 'drawItem'],
    Window_ScenePreview: ['layout', 'drawItem'],
    Window_FlowDetail: ['renderContent'],
    Window_FlowToolbar: ['refresh'],
    Window_FlowResumeConfirm: ['refresh'],
};

/** Private window constructors are not exported. Base initialization runs before their
 * first layout, so install instance hooks there, including callbacks already bound by scenes. */
export function hookOtakuPresentationWindows(translator, root) {
    const initialize = root.Window_Base.prototype.initialize;
    root.Window_Base.prototype.initialize = function (...args) {
        const methods = WINDOW_METHODS[this.constructor.name] || [];
        for (const method of methods) {
            const original = this[method];
            if (!original) continue;
            this[method] = function (...values) {
                const runtime = translator.getRuntime();
                if (!translator.isRuntimeTranslationActive(runtime))
                    return original.apply(this, values);
                const fields =
                    this.constructor.name === 'Window_OtakuMessageThread'
                        ? ['_messages']
                        : this.constructor.name === 'Window_ScenePreview'
                          ? ['_scene', '_record']
                          : ['_items', '_scene', '_record', '_info'];
                const targets = [
                    [this, fields],
                    [this._owner, ['_scene', '_record']],
                ];
                const saved = [];
                const methods = [];
                const previousTransaction = translator.presentationTransaction;
                const transaction = previousTransaction || {
                    copies: new WeakMap(),
                    texts: new Map(),
                };
                translator.presentationTransaction = transaction;
                const resolve = (text, field) => {
                    if (!transaction.texts.has(field)) transaction.texts.set(field, new Map());
                    const texts = transaction.texts.get(field);
                    if (!texts.has(text))
                        texts.set(text, translator.resolvePresentationText(text, runtime, field));
                    return texts.get(text);
                };
                const copy = (value) =>
                    copyOtakuPresentation(value, resolve, '', transaction.copies);
                const previousScope = translator.presentationScope;
                translator.presentationScope = true;
                try {
                    for (const [target, names] of targets) {
                        if (!target) continue;
                        for (const name of names) {
                            if (!Object.prototype.hasOwnProperty.call(target, name)) continue;
                            saved.push([target, name, target[name]]);
                            target[name] = copy(target[name]);
                        }
                    }
                    // SceneSelect obtains closed configuration and progress metadata
                    // through these display methods before its private text wrapper.
                    for (const name of [
                        'displayText',
                        'resumeLabel',
                        'resumeInfo',
                        'displayProgress',
                    ]) {
                        const owner = this._owner;
                        if (!owner?.[name]) continue;
                        const originalMethod = owner[name];
                        methods.push([
                            owner,
                            name,
                            originalMethod,
                            Object.prototype.hasOwnProperty.call(owner, name),
                        ]);
                        owner[name] = function (...args) {
                            const value = originalMethod.apply(this, args);
                            return typeof value === 'string' ? resolve(value, 'text') : copy(value);
                        };
                    }
                    return original.apply(this, values.map(copy));
                } finally {
                    for (const [owner, name, originalMethod, own] of methods.reverse()) {
                        if (own) owner[name] = originalMethod;
                        else delete owner[name];
                    }
                    for (const [target, name, value] of saved.reverse()) target[name] = value;
                    translator.presentationScope = previousScope;
                    translator.presentationTransaction = previousTransaction;
                }
            };
        }
        if (this.constructor.name === 'Window_ScenePreview') {
            const itemLabel = this.itemLabel;
            this.itemLabel = function (...values) {
                return translator.resolvePresentationText(
                    itemLabel.apply(this, values),
                    translator.getRuntime(),
                    values[0]?.node?.kind === 'text' ? 'dialoguePreview' : undefined
                );
            };
        }
        return initialize.apply(this, args);
    };
}

/** TravelGuide paints handwritten notes on Canvas after its background loads. Keep
 * both the immediate and registered asynchronous paint callback inside the same
 * temporary presentation transaction, restoring notes and configuration in finally. */
export function hookOtakuTravelGuide(translator, ui, images) {
    const scene = ui.Scenes.TravelGuide.prototype;
    const create = scene.create;
    let painting = false;
    const present = (paint) => {
        const runtime = translator.getRuntime();
        if (painting || !translator.isRuntimeTranslationActive(runtime)) return paint();
        const guide = ui.travelGuide;
        const state = guide.state();
        const notes = state.notes;
        const settings = { ...guide.settings };
        const resolve = (text, field) => translator.resolvePresentationText(text, runtime, field);
        painting = true;
        try {
            state.notes = copyOtakuPresentation(notes, resolve);
            for (const [key, value] of Object.entries(settings))
                guide.settings[key] = copyOtakuPresentation(value, resolve, key);
            return paint();
        } finally {
            state.notes = notes;
            Object.assign(guide.settings, settings);
            painting = false;
        }
    };
    scene.create = function (...args) {
        const loadPicture = images.loadPicture;
        const listeners = new Map();
        images.loadPicture = function (...names) {
            const bitmap = loadPicture.apply(this, names);
            if (!listeners.has(bitmap)) {
                const add = bitmap.addLoadListener;
                listeners.set(bitmap, add);
                bitmap.addLoadListener = function (callback) {
                    return add.call(this, function (...values) {
                        return present(() => callback.apply(this, values));
                    });
                };
            }
            return bitmap;
        };
        try {
            return present(() => create.apply(this, args));
        } finally {
            images.loadPicture = loadPicture;
            for (const [bitmap, add] of listeners) bitmap.addLoadListener = add;
        }
    };
}
