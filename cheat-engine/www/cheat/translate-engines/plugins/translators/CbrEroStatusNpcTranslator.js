import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import {
    readOriginalPluginEventLists,
    createDisplayReferenceCatalogEntry,
} from './TranslatorHelpers.js';
import { collectCbrNpcSources } from './BoundDisplaySources.js';

/** CBR_eroStatus_NPC v1.0.1 (MV). Original addTxt/changeChara records and their
 * display-bound event variables supply labels/prose. Native scripts and images
 * stay untouched. Evaluated text is translated before canvas measurement/drawing.
 */
export class CbrEroStatusNpcTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'CBR_eroStatus_NPC';
    }
    getCacheType() {
        return 'plugin_cbr_erostatus_npc';
    }
    shouldScanEventData() {
        return false;
    }
    collectSourceCatalog() {
        return { entries: [] };
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        for (const entry of collectCbrNpcSources(await readOriginalPluginEventLists())) {
            const source = entry.parts ? entry : createDisplayReferenceCatalogEntry(entry.text);
            if (!source.parts || source.parts.join('').trim())
                this.entries.set(source.text, source);
        }
    }
    enablePluginTranslation() {
        const prototype = window.Window_EroStaNPC?.prototype;
        if (!prototype?.update) return false;
        const native = prototype.update,
            translator = this;
        prototype.update = function (...args) {
            if (!translator.isRuntimeTranslationActive()) return native.apply(this, args);
            const bitmap = this.contents,
                context = bitmap?.context;
            if (!context?.measureText || !bitmap.drawText) return native.apply(this, args);
            const measure = context.measureText,
                draw = bitmap.drawText;
            const ownsDraw = Object.prototype.hasOwnProperty.call(bitmap, 'drawText');
            const ownsMeasure = Object.prototype.hasOwnProperty.call(context, 'measureText');
            translator.hookDrawing(context, 'measureText');
            translator.hookDrawing(bitmap, 'drawText');
            try {
                return native.apply(this, args);
            } finally {
                if (ownsMeasure) context.measureText = measure;
                else delete context.measureText;
                if (ownsDraw) bitmap.drawText = draw;
                else delete bitmap.drawText;
            }
        };
        this.precomputeCounts().catch((error) =>
            console.error('[CBR_eroStatus_NPC] Source hydration failed', error)
        );
        return true;
    }
}
