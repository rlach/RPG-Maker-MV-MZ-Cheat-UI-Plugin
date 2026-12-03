import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { withVariableDisplayContext } from '../../../js/translation-runtime/VariableDisplayContext.js';

/** Cherry author menu/status suite (MZ, RJ01187218 build). Labels are authored
 * JavaScript text; safe display variables are read only inside render methods. */
export class CherryMenuStatusTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'Cherry_MenuScreenCustomAdd';
    }
    getPluginAliases() {
        return ['Cherry_MenuScreenCustomAdd', 'Cherry_simstatus'];
    }
    getCacheType() {
        return 'plugin_cherry_menu_status';
    }
    shouldScanEventData() {
        return false;
    }
    enablePluginTranslation() {
        let installed = false;
        const translator = this;
        for (const [name, methods] of [
            ['Window_StatusBase', ['exDrawActorSimpleStatus', 'drawActorSimpleStatus']],
            ['Window_SkillStatus', ['drawActorSimpleStatus']],
            ['Window_BattleStatus', ['drawItemStatus', 'drawItemImage']],
        ]) {
            const proto = window[name]?.prototype;
            for (const method of methods) {
                const original = proto?.[method];
                if (typeof original !== 'function') continue;
                installed = true;
                proto[method] = function (...args) {
                    const draw = this.drawText;
                    const bitmapDraw = this.contents?.drawText;
                    translator.hookDrawing(this, 'drawText');
                    if (bitmapDraw) translator.hookDrawing(this.contents, 'drawText');
                    try {
                        return withVariableDisplayContext(() => original.apply(this, args));
                    } finally {
                        this.drawText = draw;
                        if (bitmapDraw) this.contents.drawText = bitmapDraw;
                    }
                };
            }
        }
        if (!installed) return false;
        this.precomputeCounts().catch((error) =>
            console.error('[CherryMenuStatus] Source scan failed', error)
        );
        return true;
    }
}
