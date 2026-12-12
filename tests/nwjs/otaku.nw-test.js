import {
    hookOtakuPresentationWindows,
    copyOtakuPresentation,
} from '../../cheat-engine/www/cheat/translate-engines/plugins/translators/OtakuUiPresentation.js';
import { OtakuAdvTranslator } from '../../cheat-engine/www/cheat/translate-engines/plugins/translators/OtakuAdvTranslator.js';

function equal(actual, expected) {
    if (JSON.stringify(actual) !== JSON.stringify(expected))
        throw new Error(`Expected ${JSON.stringify(expected)}, received ${JSON.stringify(actual)}`);
}

export async function run(test) {
    await test('native baseline excludes Object.hasOwn and Array.at', () => {
        equal(typeof Object.hasOwn, 'undefined');
        equal(typeof Array.prototype.at, 'undefined');
    });
    await test('Otaku source scanning uses the native Chromium builtins', () => {
        const previous = window.$plugins;
        window.$plugins = [{ name: 'OtakuADV', status: true, parameters: {} }];
        try {
            const translator = new OtakuAdvTranslator();
            translator.collectUiTexts({ characterSettings: { rioName: '橘 莉央' }, text: '本文' });
            equal(translator.entries.get('橘 莉央').cacheType, 'speaker');
            equal(translator.entries.get('本文').text, '本文');
        } finally {
            window.$plugins = previous;
        }
    });
    for (const name of [
        'Window_OtakuMessageList',
        'Window_OtakuRelationDetails',
        'Window_OtakuReplayList',
        'Window_ScenePreview',
    ]) {
        await test(name + ' native layout and restoration', () => {
            class Window_Base {
                initialize() {}
            }
            const View = class extends Window_Base {
                drawItem(item) {
                    const visible = name === 'Window_ScenePreview' ? item : this._items[0];
                    this.drawn = [visible.title, this._owner.displayText()];
                }
            };
            Object.defineProperty(View, 'name', { value: name });
            const translator = {
                getRuntime: () => ({}),
                isRuntimeTranslationActive: () => true,
                resolvePresentationText: (text) => 'Translated ' + text,
            };
            hookOtakuPresentationWindows(translator, { Window_Base });
            const view = new View();
            const items = [{ title: 'Scene', id: 'keep_id' }];
            const owner = Object.create({ displayText: () => 'Heading' });
            view._items = items;
            view._owner = owner;
            view.initialize();
            view.drawItem(items[0]);
            view.drawItem(items[0]);
            equal(view.drawn, ['Translated Scene', 'Translated Heading']);
            equal(view._items, items);
            equal(items[0].title, 'Scene');
            equal(Object.prototype.hasOwnProperty.call(owner, 'displayText'), false);
        });
    }
    await test('presentation copies preserve identifiers', () => {
        const source = { id: 'native', title: 'Title' };
        equal(
            copyOtakuPresentation(source, (text) => 'Translated ' + text),
            { id: 'native', title: 'Translated Title' }
        );
        equal(source.title, 'Title');
    });
    await test('scene rendering does not traverse hidden rows, graph nodes or history', () => {
        class Window_Base {
            initialize() {}
        }
        class Window_ScenePreview extends Window_Base {
            itemLabel(item) {
                return item.scene.title;
            }
            drawItem(item) {
                this.drawn = [
                    item.scene.title,
                    item.scene.title,
                    this._owner.displayProgress().metadata.location,
                ];
            }
        }
        let calls = 0;
        const translator = {
            getRuntime: () => ({}),
            isRuntimeTranslationActive: () => true,
            resolvePresentationText: (text) => {
                calls++;
                return 'Translated ' + text;
            },
        };
        const scene = {
            title: 'Title',
            get nodes() {
                throw new Error('Hidden graph visited');
            },
        };
        const record = {
            metadata: { location: 'Location' },
            get choices() {
                throw new Error('Hidden history visited');
            },
        };
        const item = { scene, record };
        const hidden = {
            get scene() {
                throw new Error('Hidden row visited');
            },
        };
        const view = new Window_ScenePreview();
        view._items = [item, ...new Array(10000).fill(hidden)];
        view._owner = { _scene: scene, _record: record, displayProgress: () => record };
        hookOtakuPresentationWindows(translator, { Window_Base });
        view.initialize();
        view.drawItem(item);
        equal(view.drawn, ['Translated Title', 'Translated Title', 'Translated Location']);
        equal(calls, 2);
        equal(view._owner._scene === scene, true);
        equal(view._owner._record === record, true);
    });
    await test('multiline openings and date summaries use canonical cache keys', () => {
        const previous = window.$plugins;
        window.$plugins = [{ name: 'OtakuADV', status: true, parameters: {} }];
        try {
            const translator = new OtakuAdvTranslator();
            const body = 'は～、涼し～！　\nやっぱ休憩して正解だったね～。';
            translator.collectCommandTexts([
                { code: 101, parameters: ['', 0, 0, 2, ''] },
                { code: 401, parameters: ['ひなみ4＾' + body] },
            ]);
            translator.collectUiTexts({ dayFormat: '%1日目' });
            translator.compileSourceEntries();
            const cache = new Map([
                ['message:' + body, 'Phew, so cool! Taking a break was the right call.'],
                ['plugin_otaku_ui:\\COT[0]日目', 'Day \\COT[0]'],
            ]);
            const seen = [];
            const runtime = {
                engine: {},
                isTranslationEnabled: () => true,
                getCacheKey: (text, type) => type + ':' + text,
                hasUsableCacheValue: (key) => cache.has(key),
                translationCache: cache,
                trackCacheKeyUsage: (key) => seen.push(key),
            };
            equal(
                translator.resolvePresentationText(
                    'は～、涼し～！ やっぱ休憩して正解だったね～。',
                    runtime,
                    'opening'
                ),
                cache.get('message:' + body)
            );
            equal(translator.resolveText('1日目 12:30', runtime), 'Day 1 12:30');
            equal(translator.resolveText('1日目', runtime), 'Day 1');
            equal(
                seen.every((key) => cache.has(key)),
                true
            );
        } finally {
            window.$plugins = previous;
        }
    });
}
