import { TAG_TYPE } from '../../ai-engine/constants.js';
import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { walkNestedJsonLike } from './TranslatorHelpers.js';

const NEXT = '決定／クリックで次へ';
const CLOSE = '決定／クリックで閉じる';

function wrapMethod(target, name, wrap) {
    const original = target?.[name];
    if (typeof original !== 'function') return;
    target[name] = function (...args) {
        return wrap(this, original, args);
    };
}

export class FscFarmGuideTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'FSC_FarmGuide';
    }

    getCacheType() {
        return 'plugin_fsc_farm_guide';
    }

    shouldScanEventData() {
        return false;
    }

    getSourcePluginNames() {
        // This plugin keeps its authored text in parameters. The footer is generated at draw time.
        return [];
    }

    async collectAdditionalTexts() {
        const parameters = this.findPluginEntry(this.getPluginName())?.parameters || {};
        for (const text of [NEXT, CLOSE, parameters.lockedLabel || '？？？'])
            this.entries.set(text, { text });
        for (const field of ['categories', 'tips']) {
            walkNestedJsonLike(parameters[field], (value, { path }) => {
                if (
                    ['title', 'body', 'overview', 'description'].includes(path[path.length - 1]) &&
                    this.isUsableText(value)
                )
                    this.entries.set(value, { text: value });
            });
        }
    }

    translate(text) {
        return this.resolveRuntimeTranslation(text, this.getRuntime(), this.getCacheType(), {
            requireRuntimeTranslationActive: true,
        });
    }

    hookTipWindow(window) {
        wrapMethod(window, 'refresh', (target, original, args) => {
            const page = target._page;
            if (!page) return original.apply(target, args);
            target._page = {
                ...page,
                title: this.translate(page.title),
                body: this.translate(page.body),
            };
            try {
                return original.apply(target, args);
            } finally {
                target._page = page;
            }
        });
        wrapMethod(window, 'drawText', (target, original, [text, ...args]) => {
            const prefix =
                typeof text === 'string' && text.startsWith(NEXT)
                    ? NEXT
                    : text === CLOSE
                      ? CLOSE
                      : '';
            return original.call(
                target,
                prefix ? this.translate(prefix) + text.slice(prefix.length) : text,
                ...args
            );
        });
    }

    hookGuideWindow(window, method) {
        const fields = method === 'createDetailWindow' ? ['_title', '_body'] : ['_text'];
        if (method === 'createDetailWindow' || method === 'createTopicHeaderWindow') {
            wrapMethod(window, 'refresh', (target, original, args) => {
                const previous = fields.map((field) => target[field]);
                fields.forEach((field, index) => {
                    target[field] = this.translate(previous[index]);
                });
                try {
                    return original.apply(target, args);
                } finally {
                    fields.forEach((field, index) => {
                        target[field] = previous[index];
                    });
                }
            });
            return;
        }

        // Guide lists draw labels directly on Canvas, including the private locked label.
        wrapMethod(window, 'drawItem', (target, original, args) => {
            const context = target.contents?.context;
            const fill = context?.fillText;
            if (!fill) return original.apply(target, args);
            context.fillText = (text, ...position) =>
                fill.call(context, this.translate(text), ...position);
            try {
                return original.apply(target, args);
            } finally {
                context.fillText = fill;
            }
        });
    }

    enablePluginTranslation() {
        const manager = window.SceneManager;
        if (typeof manager?.push !== 'function') return false;
        this.registerPluginCustomTags([
            {
                tagSymbol: 'FB',
                description: 'Enable bold tutorial text',
                type: TAG_TYPE.WITHOUT_PARAMETER,
                requiredConsistency: true,
            },
            {
                tagSymbol: 'FN',
                description: 'Reset tutorial text font weight',
                type: TAG_TYPE.WITHOUT_PARAMETER,
                requiredConsistency: true,
            },
        ]);
        this.precomputeCounts().catch((error) =>
            console.warn('[FSC_FarmGuide] Cannot scan display text:', error)
        );
        const installed = new WeakSet();
        const guideWindows = {
            createCategoryWindow: '_categoryWindow',
            createTopicWindow: '_topicWindow',
            createTopicHeaderWindow: '_topicHeaderWindow',
            createDetailWindow: '_detailWindow',
        };
        wrapMethod(manager, 'push', (target, original, args) => {
            const [scene] = args;
            const prototype = scene?.prototype;
            if (prototype && !installed.has(prototype)) {
                if (scene.name === 'Scene_FscTutorialTip') {
                    wrapMethod(prototype, 'createTipWindow', (instance, create, values) => {
                        const result = create.apply(instance, values);
                        this.hookTipWindow(instance._tipWindow);
                        return result;
                    });
                    installed.add(prototype);
                } else if (scene.name === 'Scene_FscFarmGuide') {
                    for (const [method, field] of Object.entries(guideWindows)) {
                        wrapMethod(prototype, method, (instance, create, values) => {
                            const result = create.apply(instance, values);
                            this.hookGuideWindow(instance[field], method);
                            return result;
                        });
                    }
                    installed.add(prototype);
                }
            }
            return original.apply(target, args);
        });
        return true;
    }
}
