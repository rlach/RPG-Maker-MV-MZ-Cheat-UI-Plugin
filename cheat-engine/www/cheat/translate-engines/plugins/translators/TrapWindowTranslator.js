import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

const HEADER_DEFAULTS = {
    設置タイルヘッダ: '設置タイル',
    トラップ名ヘッダ: 'トラップ名',
    所持数ヘッダ: '所持数',
};

/** TRS TrapWindow (MV, unversioned). Only the header uses plugin-owned display text. */
export class TrapWindowTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'TrapWindow';
    }

    getPluginLabel() {
        return 'TrapWindow';
    }

    getCacheType() {
        return 'plugin_trap_window';
    }

    buildScanEntries() {
        const parameters = this.resolvePluginParameters();
        return Object.entries(HEADER_DEFAULTS).map(([field, fallback]) => ({
            text: parameters?.[field] || fallback,
            source: { field },
        }));
    }

    enablePluginTranslation() {
        const base = window.Window_Base?.prototype;
        if (!base?.initialize || !window.Scene_Map?.prototype.createTrapWindow) return false;
        const initialize = base.initialize;
        const translator = this;
        base.initialize = function (...args) {
            if (this.constructor.name === 'Window_TrapWindow') {
                const drawHeader = this.setHederName;
                const drawText = this.setTextOut;
                let drawingHeader = false;
                this.setHederName = function (...values) {
                    drawingHeader = true;
                    try {
                        return drawHeader.apply(this, values);
                    } finally {
                        drawingHeader = false;
                    }
                };
                this.setTextOut = function (text, ...values) {
                    if (drawingHeader)
                        text = translator.resolveRuntimeTranslation(
                            text,
                            translator.getRuntime(),
                            translator.getCacheType(),
                            { requireRuntimeTranslationActive: true }
                        );
                    return drawText.call(this, text, ...values);
                };
            }
            return initialize.apply(this, args);
        };
        return true;
    }
}
