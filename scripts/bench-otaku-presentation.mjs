import { performance } from 'node:perf_hooks';
// Reproduce the old eager traversal only as a benchmark reference. The resolver
// is deliberately trivial; these results are not live-game frame timings.
import {
    hookOtakuPresentationWindows,
    OTAKU_DISPLAY_FIELD,
} from '../cheat-engine/www/cheat/translate-engines/plugins/translators/OtakuUiPresentation.js';
function oldCopy(value, resolve, field = '', copies = new WeakMap()) {
    if (typeof value === 'string')
        return OTAKU_DISPLAY_FIELD.test(field) ? resolve(value, field) : value;
    if (!value || typeof value !== 'object') return value;
    if (copies.has(value)) return copies.get(value);
    if (!Array.isArray(value) && Object.getPrototypeOf(value) !== Object.prototype) return value;
    const copy = Array.isArray(value) ? [] : {};
    copies.set(value, copy);
    for (const [key, child] of Object.entries(value))
        copy[key] = oldCopy(child, resolve, Array.isArray(value) ? field : key, copies);
    return copy;
}
const items = Array.from({ length: 100 }, (_, i) => ({
    id: 's' + i,
    scene: {
        title: 'Title ' + i,
        nodes: Array.from({ length: 30 }, (_, j) => ({
            id: 'n' + j,
            label: 'Hidden ' + j,
            opening: 'Hidden opening ' + j,
        })),
    },
    record: {
        visited: true,
        metadata: { location: 'Location ' + i },
        choices: Array.from({ length: 10 }, (_, j) => ({
            label: 'Choice ' + j,
            result: { reason: 'Hidden reason ' + j },
        })),
    },
}));
function baseline() {
    let calls = 0;
    const resolve = (t) => {
        calls++;
        return 'Translated ' + t;
    };
    const start = performance.now();
    for (let frame = 0; frame < 50; frame++) {
        oldCopy(items, resolve);
        oldCopy(items[0].scene, resolve);
        oldCopy(items[0].record, resolve);
        const item = oldCopy(items[frame % 5], resolve);
        void item.scene.title;
        void item.record.metadata.location;
    }
    return { ms: performance.now() - start, resolutions: calls };
}
function optimized() {
    let calls = 0;
    class Window_Base {
        initialize() {}
    }
    class Window_ScenePreview extends Window_Base {
        itemLabel(i) {
            return i.scene.title;
        }
        drawItem(item) {
            void item.scene.title;
            void this._owner.displayProgress().metadata.location;
        }
    }
    const t = {
        getRuntime: () => ({}),
        isRuntimeTranslationActive: () => true,
        resolvePresentationText: (text) => {
            calls++;
            return 'Translated ' + text;
        },
    };
    hookOtakuPresentationWindows(t, { Window_Base });
    const view = new Window_ScenePreview();
    view._items = items;
    view._owner = {
        _scene: items[0].scene,
        _record: items[0].record,
        displayProgress: () => items[0].record,
    };
    view.initialize();
    const start = performance.now();
    for (let frame = 0; frame < 50; frame++) view.drawItem(items[frame % 5]);
    return { ms: performance.now() - start, resolutions: calls };
}
const results = [];
for (let i = 0; i < 5; i++) results.push({ before: baseline(), after: optimized() });
console.log(
    JSON.stringify(
        { workload: { draws: 50, rows: 100, nodesPerScene: 30, choicesPerRecord: 10 }, results },
        null,
        2
    )
);
