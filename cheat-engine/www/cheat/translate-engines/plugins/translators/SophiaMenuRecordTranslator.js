import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { withCatalogDrawing } from '../CatalogDrawingContext.js';

/** SophiaMenuRecord 1.0 (MZ). The menu renders authored labels and numeric counters. */
export class SophiaMenuRecordTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'SophiaMenuRecord';
    }

    getPluginLabel() {
        return 'Sophia Menu Record';
    }

    getCacheType() {
        return 'plugin_sophia_menu_record';
    }

    shouldScanEventData() {
        return false;
    }

    isDisplayFragment() {
        return false;
    }

    collectParameterTexts(parameters) {
        for (const text of [parameters?.ObjectiveTitle, parameters?.RecordTitle])
            if (this.isUsableText(text)) this.entries.set(text, { text });
    }

    resolveText(text, runtime, depth = 0) {
        if (depth && this.isRuntimeTranslationActive(runtime)) {
            const name = this.resolveRuntimeTranslation(text, runtime, 'actor_name', {
                trackUsage: false,
            });
            if (name !== text) return name;
        }
        return super.resolveText(text, runtime, depth, false);
    }

    enablePluginTranslation() {
        const scene = window.Scene_Menu?.prototype;
        const base = window.Window_Base?.prototype;
        if (!scene?.createSophiaRecordWindow || !base?.drawText) return false;
        const create = scene.createSophiaRecordWindow;
        const translator = this;
        scene.createSophiaRecordWindow = function (...args) {
            const draw = base.drawText;
            base.drawText = function (text, ...values) {
                return withCatalogDrawing(translator, text, (display) =>
                    draw.call(this, display, ...values)
                );
            };
            try {
                return create.apply(this, args);
            } finally {
                base.drawText = draw;
            }
        };
        this.precomputeCounts().catch((error) =>
            console.error('[SophiaMenuRecord] Catalog scan failed', error)
        );
        return true;
    }
}
