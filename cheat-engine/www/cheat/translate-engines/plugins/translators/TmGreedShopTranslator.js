import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';

/** TMGreedShop v2.2.0 (MV): the material heading is drawn directly on the contents bitmap. */
export class TmGreedShopTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'TMGreedShop';
    }

    getCacheType() {
        return 'plugin_tm_greed_shop';
    }

    async precomputeCounts() {
        this.parameters ??= readOriginalPluginParameters([this.getPluginName()]);
        const parameters = await this.parameters;
        this.sourceHeading = parameters.needText;
    }

    buildScanEntries(runtime) {
        if (!this.isUsableText(this.sourceHeading)) return [];
        const type = this.getCacheType();
        return [
            {
                id: 'needText',
                type,
                value: this.sourceHeading,
                cacheKey: runtime.getCacheKey(this.sourceHeading, type),
            },
        ];
    }

    collectUntranslated({ runtime }) {
        return this.collectUntranslatedFromPending(runtime, this.buildScanEntries(runtime));
    }

    getCachedCountsSync({ runtime }) {
        return this.countCachedFromPending(runtime, this.buildScanEntries(runtime));
    }

    enablePluginTranslation() {
        const prototype = window.Window_Base?.prototype;
        const original = prototype?.drawGreedNeedText;
        if (!original) return false;
        const translator = this;
        prototype.drawGreedNeedText = function (...args) {
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime)) return original.apply(this, args);
            const bitmap = this.contents;
            const native = bitmap.drawText;
            const ownDraw = Object.prototype.hasOwnProperty.call(bitmap, 'drawText');
            bitmap.drawText = function (text, ...drawArgs) {
                return native.call(
                    this,
                    translator.resolveRuntimeTranslation(text, runtime),
                    ...drawArgs
                );
            };
            try {
                return original.apply(this, args);
            } finally {
                if (ownDraw) bitmap.drawText = native;
                else delete bitmap.drawText;
            }
        };
        return true;
    }
}
