import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { withCatalogDrawing } from '../CatalogDrawingContext.js';
import { readOriginalPluginJson } from './TranslatorHelpers.js';

const TAR_FRAME = /[\\/]js[\\/]plugins[\\/]TAR_PK\.js:\d+:\d+/;
const WINDOWS = new Set([
    'Window_MainMenu',
    'Window_CgCommand',
    'Window_StageCommand',
    'Window_CostumeCommand',
    'Window_ConfirmCommand',
    'Window_Stage',
    'Window_Costume',
    'Window_Options',
    'Window_GameEnd',
    'Window_BossStatus',
    'Window_Score',
    'Window_Summary',
    'Window_PressEnter',
]);

/** TAR PROKILLERTO System (MV, unversioned). Menu help is assembled from authored lines. */
export class TarPkTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'TAR_PK';
    }

    getPluginLabel() {
        return 'TAR PROKILLERTO UI';
    }

    getCacheType() {
        return 'plugin_tar_pk';
    }

    shouldScanEventData() {
        return false;
    }

    isDisplayFragment() {
        return false;
    }

    async collectAdditionalTexts() {
        const { gameTitle } = await readOriginalPluginJson('System');
        if (this.isUsableText(gameTitle)) this.entries.set(gameTitle, { text: gameTitle });
    }

    resolveText(text, runtime, depth = 0) {
        const translated = super.resolveText(text, runtime, depth, false);
        if (translated !== text || typeof text !== 'string' || !text.includes('\n'))
            return translated;
        return text
            .split('\n')
            .map((line) => super.resolveText(line, runtime, depth, false))
            .join('\n');
    }

    enablePluginTranslation() {
        const base = window.Window_Base?.prototype;
        const bitmap = window.Bitmap?.prototype;
        const title = window.Scene_Title?.prototype;
        if (!base?.drawText || !base.drawTextEx || !bitmap?.drawText || !title?.drawGameTitle)
            return false;

        const translator = this;
        for (const method of ['drawText', 'drawTextEx']) {
            const original = base[method];
            base[method] = function (text, ...args) {
                const name = this.constructor.name;
                if (
                    !WINDOWS.has(name) &&
                    !(name === 'Window_Help' && TAR_FRAME.test(new Error().stack || ''))
                )
                    return original.call(this, text, ...args);
                return withCatalogDrawing(translator, text, (display) =>
                    original.call(this, display, ...args)
                );
            };
        }

        const drawTitle = title.drawGameTitle;
        title.drawGameTitle = function (...args) {
            const surface = this._gameTitleSprite.bitmap;
            const ownDraw = Object.getOwnPropertyDescriptor(surface, 'drawText');
            const draw = surface.drawText;
            surface.drawText = function (text, ...values) {
                return withCatalogDrawing(translator, text, (display) =>
                    draw.call(this, display, ...values)
                );
            };
            try {
                return drawTitle.apply(this, args);
            } finally {
                if (ownDraw) Object.defineProperty(surface, 'drawText', ownDraw);
                else delete surface.drawText;
            }
        };
        this.precomputeCounts().catch((error) =>
            console.error('[TAR_PK] Catalog scan failed', error)
        );
        return true;
    }
}
