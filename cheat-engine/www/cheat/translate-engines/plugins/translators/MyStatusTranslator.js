import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { withCatalogDrawing } from '../CatalogDrawingContext.js';
import { readJavaScriptLiteralData } from './JavaScriptTextCatalog.js';
import { parseJsonSafely, readOriginalPluginParameters } from './TranslatorHelpers.js';

export class MyStatusTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'My_Status';
    }

    getCacheType() {
        return 'plugin_my_status';
    }

    shouldScanEventData() {
        return false;
    }

    collectSourceCatalog(source) {
        const catalog = super.collectSourceCatalog(
            source.replace(/\bbmp\.drawText\(/g, 'this.drawText(')
        );
        catalog.entries = catalog.entries.filter(({ text }) => !/^#[\da-f]{6}$/i.test(text));
        const { bindings } = readJavaScriptLiteralData(source, [
            'STAT_LABELS',
            'STAGE_LABELS',
            'STAT_UNITS',
        ]);
        this.units = new Set(
            Object.values(bindings.STAT_UNITS ?? {}).filter((unit) => /[^ -~]/.test(unit))
        );
        for (const text of [
            ...Object.values(bindings.STAT_LABELS ?? {}),
            ...Object.values(bindings.STAGE_LABELS ?? {}).flat(),
            ...this.units,
        ]) {
            catalog.entries.push({ text });
        }
        return catalog;
    }

    collectParameterTexts() {}

    async collectAdditionalTexts() {
        const params = await readOriginalPluginParameters(this.getPluginAliases());
        const characters = parseJsonSafely(params.characters, []);
        if (!Array.isArray(characters)) return;
        for (const raw of characters) {
            const character = parseJsonSafely(raw, {});
            for (const field of [
                'name',
                'title',
                'story1',
                'story2',
                'story3',
                'story4',
                'story5',
            ]) {
                const text = character?.[field];
                if (!this.isUsableText(text)) continue;
                this.entries.set(text, {
                    text,
                    ...(field === 'name' ? { cacheType: 'actor_name' } : {}),
                });
            }
        }
    }

    resolveText(text, runtime, depth = 0, allowFragments = true) {
        if (typeof text === 'string' && this.isRuntimeTranslationActive(runtime)) {
            const numeric = /^(\d+(?:\.\d+)?)(\D+)$/.exec(text);
            if (numeric && this.units?.has(numeric[2])) {
                const unit = super.resolveText(numeric[2], runtime, depth, false);
                return unit === numeric[2] ? text : numeric[1] + ' ' + unit.trim();
            }
            if (text.startsWith('(') && text.endsWith(')') && this.entries.has(text.slice(1, -1)))
                return '(' + super.resolveText(text.slice(1, -1), runtime, depth, false) + ')';
            if (text.endsWith(':') && this.entries.has(text.slice(0, -1)))
                return super.resolveText(text.slice(0, -1), runtime, depth, false) + ':';
        }
        return super.resolveText(text, runtime, depth, allowFragments);
    }

    enablePluginTranslation() {
        if (
            !enableScopedCatalogDrawing(
                this,
                [
                    'Window_StatusCharList',
                    'Window_StatusDetail',
                    'Window_StatusStoryList',
                    'Window_StatusStoryView',
                    'Window_StillList',
                ],
                ['drawText', 'drawTextEx', 'textWidth']
            )
        )
            return false;

        const bitmap = window.Bitmap?.prototype;
        const drawText = bitmap?.drawText;
        if (typeof drawText === 'function') {
            const translator = this;
            bitmap.drawText = function (text, ...args) {
                if (window.SceneManager?._scene?.constructor?.name !== 'Scene_StillView')
                    return drawText.call(this, text, ...args);
                return withCatalogDrawing(translator, text, (value) =>
                    drawText.call(this, value, ...args)
                );
            };
        }
        return true;
    }
}
