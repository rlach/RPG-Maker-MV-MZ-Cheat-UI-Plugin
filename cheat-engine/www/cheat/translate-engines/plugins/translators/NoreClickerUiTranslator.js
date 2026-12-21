import { withCatalogDrawing } from '../CatalogDrawingContext.js';
import { NoreRogueUiTranslator } from './NoreRogueUiTranslator.js';

/**
 * Nore_Clicker family, unversioned TypeScript-compiled MZ builds (RJ01564172,
 * RJ01771481 v1.1.0). Uses the shared Nore source/vocabulary and metadata
 * catalog. Translate bubble text before line splitting when ClickerDialogue is
 * available; builds such as RJ01771481 v1.1.0 disable Nore_ClickerDialogue*
 * and render shouts as baked images (`img/pictures/013_02_iku_*` via
 * Sprite_ClickerShout → Image Translation), so the dialogue hook is optional.
 * Never change dialogue selection, upgrade costs, item identities or image assets.
 */
export class NoreClickerUiTranslator extends NoreRogueUiTranslator {
    getPluginName() {
        return 'Nore_ClickerMain';
    }

    getPluginAliases() {
        return [this.getPluginName()];
    }

    getPluginLabel() {
        return 'Nore Clicker UI';
    }

    getCacheType() {
        return 'plugin_nore_clicker_ui';
    }

    getSourcePluginNames() {
        return [...new Set([...super.getSourcePluginNames(), 'Vocab'])];
    }

    hookVerticalLabels() {
        const prototype = window.Sprite_VerticalText?.prototype;
        const draw = prototype?.drawVerticalText;
        if (typeof draw !== 'function') return;
        const translator = this;
        prototype.drawVerticalText = function (text, ...args) {
            return withCatalogDrawing(translator, text, (display) => {
                if (display === text) return draw.call(this, text, ...args);
                const { context, width, height } = this.bitmap;
                context.save();
                try {
                    context.translate(width, 0);
                    context.rotate(Math.PI / 2);
                    this.bitmap.drawText(display, 2, 0, height - 4, width, 'center');
                } finally {
                    context.restore();
                }
            });
        };
    }

    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        this.hookVerticalLabels();
        const prototype = window.ClickerDialogue?.prototype;
        if (typeof prototype?.texts !== 'function') return true;
        const texts = prototype.texts;
        const translator = this;
        prototype.texts = function (...args) {
            const lines = texts.apply(this, args);
            const source = lines.join('\n');
            return translator.resolveText(source, translator.getRuntime(), 0, false).split('\n');
        };
        return true;
    }
}
