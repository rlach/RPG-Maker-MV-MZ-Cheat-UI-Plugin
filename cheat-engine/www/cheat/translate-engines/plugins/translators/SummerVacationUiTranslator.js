import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { withCatalogDrawing } from '../CatalogDrawingContext.js';
import { readJavaScriptLiteralData } from './JavaScriptTextCatalog.js';

const UI_PLUGINS = ['CustomTitle', 'ConfigScene', 'OverviewUI', 'InfoPopup', 'ConfirmDialog'];

/** d_788967 custom MV UI suite (unversioned). Date and popup values are display templates. */
export class SummerVacationUiTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'SummerVacationUI';
    }

    getPluginAliases() {
        return UI_PLUGINS;
    }

    getPluginLabel() {
        return 'Summer Vacation menus, calendar and notifications';
    }

    getCacheType() {
        return 'plugin_summer_vacation_ui';
    }

    detectPlugin() {
        return [...UI_PLUGINS, 'GameResources', 'RoomUI', 'NovelEngine'].every(
            (name) => this.findPluginEntry(name)?.status === true
        );
    }

    getSourcePluginNames() {
        return [...UI_PLUGINS, 'GameResources', 'RoomUI'];
    }

    shouldScanEventData() {
        return false;
    }

    collectSourceCatalog(source, plugin) {
        if (plugin === 'GameResources') {
            const { bindings } = readJavaScriptLiteralData(source, [
                'WEEKDAY_LABELS',
                'TIME_SLOT_LABELS',
            ]);
            const entries = [
                ...(bindings.WEEKDAY_LABELS || []).map((day) => day + '\u66dc\u65e5'),
                ...(bindings.TIME_SLOT_LABELS || []),
            ].map((text) => ({ text }));
            for (const parts of [
                ['8\u6708', '\u65e5 ', ''],
                ['\u73fe\u5728\uff1a8\u6708', '\u65e5 ', ''],
                ['\u8a55\u5224', '/100'],
            ]) {
                entries.push({
                    text: parts.map((part, i) => (i ? `\\COT[${i - 1}]` : '') + part).join(''),
                    parts,
                });
            }
            return { entries };
        }

        const catalog = super.collectSourceCatalog(source);
        if (plugin === 'InfoPopup') {
            for (const entry of catalog.entries) {
                if (entry.parts || !/\{\w+\}/.test(entry.text)) continue;
                let index = 0;
                entry.parts = entry.text.split(/\{\w+\}/);
                entry.text = entry.text.replace(/\{\w+\}/g, () => `\\COT[${index++}]`);
            }
        }
        return catalog;
    }

    collectParameterTexts(parameters) {
        super.collectParameterTexts(parameters);
        for (const field of ['HeaderText', 'HintText']) {
            const text = parameters?.[field];
            if (this.isUsableText(text)) this.entries.set(text, { text });
        }
    }

    resolveText(text, runtime, depth = 0) {
        if (depth === 0 && typeof text === 'string') {
            const decorated = /^(\u3000?)(.*?)( {2}\d+ \/ \d+)?$/u.exec(text);
            if (decorated && (decorated[1] || decorated[3])) {
                const [, prefix, source, suffix = ''] = decorated;
                if (
                    this.entries.has(source) ||
                    this.templates.some(({ pattern }) => pattern.test(source))
                )
                    return prefix + super.resolveText(source, runtime, depth, false) + suffix;
            }
        }
        const translated = super.resolveText(text, runtime, depth, false);
        if (
            translated !== text ||
            depth ||
            !this.isRuntimeTranslationActive(runtime) ||
            typeof text !== 'string' ||
            !/\p{L}/u.test(text) ||
            this.entries.has(text) ||
            this.templates.some(({ pattern }) => pattern.test(text))
        )
            return translated;
        return this.resolveRuntimeTranslation(text, runtime, this.getCacheType(), {
            harvestMissing: this.catalogReady === true,
        });
    }

    scopeDrawing(target, name, bitmap) {
        const original = target[name];
        const translator = this;
        target[name] = function (...args) {
            if (!translator.isRuntimeTranslationActive(translator.getRuntime()))
                return original.apply(this, args);
            const draw = bitmap.drawText;
            const measure = bitmap.measureTextWidth;
            bitmap.drawText = function (text, ...values) {
                return withCatalogDrawing(translator, text, (display) =>
                    draw.call(this, display, ...values)
                );
            };
            bitmap.measureTextWidth = function (text, ...values) {
                return withCatalogDrawing(translator, text, (display) =>
                    measure.call(this, display, ...values)
                );
            };
            try {
                return original.apply(this, args);
            } finally {
                bitmap.drawText = draw;
                bitmap.measureTextWidth = measure;
            }
        };
    }

    enablePluginTranslation() {
        const bitmap = window.Bitmap?.prototype;
        const hooks = [
            [window.Scene_Title?.prototype, ['createCommands', 'update']],
            [window.Scene_Config?.prototype, ['create', 'update']],
            [
                window.Scene_Map?.prototype,
                [
                    'createOverviewDateUI',
                    'refreshOverviewDateUI',
                    'refreshOverviewStatusUI',
                    'refreshOverviewMemoUI',
                ],
            ],
            [window.TimeMachinePicker, ['show']],
            [window.ClosedRoomNotice, ['show']],
            [window.InfoPopup, ['_renderPage']],
            [window.ConfirmDialog, ['show']],
        ];
        if (
            !bitmap?.drawText ||
            !bitmap.measureTextWidth ||
            hooks.some(([target, names]) =>
                names.some((name) => typeof target?.[name] !== 'function')
            )
        )
            return false;
        for (const [target, names] of hooks)
            for (const name of names) this.scopeDrawing(target, name, bitmap);
        this.precomputeCounts().then(
            () => {
                this.catalogReady = true;
            },
            (error) => {
                console.warn('[SummerVacationUI] Cannot read UI sources', error);
            }
        );
        return true;
    }
}
