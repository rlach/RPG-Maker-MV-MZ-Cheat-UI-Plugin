import { BasePluginTranslator } from '../BasePluginTranslator.js';

/** FramelessChoiceList v1.1.1 (MZ): fit translated choices after custom placement. */
export class FramelessChoiceListTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'FramelessChoiceList';
    }

    enablePluginTranslation() {
        const prototype = window.Window_ChoiceList?.prototype;
        if (!prototype?.updatePlacement || !prototype?.maxChoiceWidth || !prototype?.drawItem)
            return false;

        const translator = this;
        const updatePlacement = prototype.updatePlacement;
        const maxChoiceWidth = prototype.maxChoiceWidth;
        const drawItem = prototype.drawItem;
        const rowWidths = new WeakMap();
        const hasTranslatedChoices = () => {
            if (!translator.isRuntimeTranslationActive()) return false;
            const message = window.$gameMessage;
            const source = message?._translateOriginalChoices;
            return (
                !!source?.length && message.choices().some((text, index) => text !== source[index])
            );
        };

        prototype.updatePlacement = function (...args) {
            const result = updatePlacement.apply(this, args);
            if (!hasTranslatedChoices()) return result;
            const required = this.maxChoiceWidth() + this.colSpacing() + this.padding * 2;
            const width = Math.min(window.Graphics.boxWidth, required);
            if (width > this.width) {
                this.width = width;
                this.x = Math.min(this.x, window.Graphics.boxWidth - width);
            }
            return result;
        };

        prototype.maxChoiceWidth = function (...args) {
            return Math.min(maxChoiceWidth.apply(this, args), rowWidths.get(this) ?? Infinity);
        };

        prototype.drawItem = function (index, ...args) {
            if (!hasTranslatedChoices()) return drawItem.call(this, index, ...args);
            rowWidths.set(this, this.itemLineRect(index).width);
            try {
                return drawItem.call(this, index, ...args);
            } finally {
                rowWidths.delete(this);
            }
        };
        return true;
    }
}
