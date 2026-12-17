import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { withCatalogDrawing } from '../CatalogDrawingContext.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readJavaScriptLiteralData } from './JavaScriptTextCatalog.js';
import { parseJsonSafely, readOriginalPluginParameters } from './TranslatorHelpers.js';

export class FastTravelSystemTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'FastTravelSystem';
    }

    shouldScanEventData() {
        return false;
    }

    getCatalogCacheTypes() {
        return [this.getCacheType(), 'map_name'];
    }

    collectSourceCatalog(source) {
        const { bindings } = readJavaScriptLiteralData(source, ['DEFAULT_NODES']);
        this.defaultNodes = Object.values(bindings.DEFAULT_NODES ?? {});
        return super.collectSourceCatalog(source);
    }

    collectParameterTexts() {}

    async collectAdditionalTexts() {
        const params = await readOriginalPluginParameters(this.getSourcePluginNames());
        const blockSwitches = parseJsonSafely(params.BlockSwitches, []);
        for (const raw of Array.isArray(blockSwitches) ? blockSwitches : []) {
            const text = parseJsonSafely(raw, null)?.message;
            if (this.isUsableText(text)) {
                this.entries.set(text, { text, cacheType: 'plugin_torigoya_notify_message' });
            }
        }
        const nodes = parseJsonSafely(params.NodeList, []);
        const configured = Array.isArray(nodes)
            ? nodes.map((node) => parseJsonSafely(node, null)).filter((node) => node?.key)
            : [];
        for (const node of configured.length ? configured : (this.defaultNodes ?? [])) {
            const text = node.name || node.key;
            if (this.isUsableText(text)) this.entries.set(text, { text });
        }
    }

    enablePluginTranslation() {
        const scene = window.Scene_FastTravel?.prototype;
        const bitmap = window.Bitmap?.prototype;
        if (!scene?.createNodeLabels || !bitmap?.measureTextWidth || !bitmap.drawText) return false;
        if (!enableScopedCatalogDrawing(this, ['Window_FastTravelConfirm'])) return false;

        const translator = this;
        const create = scene.createNodeLabels;
        scene.createNodeLabels = function (...args) {
            const draw = bitmap.drawText;
            const measure = bitmap.measureTextWidth;
            bitmap.drawText = function (text, ...params) {
                return withCatalogDrawing(translator, text, (value) =>
                    draw.call(this, value, ...params)
                );
            };
            bitmap.measureTextWidth = function (text, ...params) {
                return withCatalogDrawing(translator, text, (value) =>
                    measure.call(this, value, ...params)
                );
            };
            try {
                return create.apply(this, args);
            } finally {
                bitmap.drawText = draw;
                bitmap.measureTextWidth = measure;
            }
        };
        return true;
    }
}
