/** RJ01080922: open a discovered Gacha Book card's full item picture in place.
 * Install in www/cheat-settings/translate-cache/js/RJ01080922.js.
 * This is a gameplay mod packaged as a custom game translator. It does not
 * translate text, consume items, execute common events or change save data.
 */
const BasePluginTranslator = globalThis.__CheatBasePluginTranslator;
const game =
    globalThis.__CHEAT_EXTERNAL_WINDOW__ && globalThis.opener && !globalThis.opener.closed
        ? globalThis.opener
        : globalThis;

/** Resolve the original item action's Show Picture command, never its thumbnail. */
export function getCardPicture(item, commonEvents) {
    for (const effect of item?.effects || []) {
        if (effect.code !== 44) continue;
        const command = commonEvents?.[effect.dataId]?.list?.find(
            (entry) =>
                entry.code === 231 &&
                typeof entry.parameters?.[1] === 'string' &&
                entry.parameters[1]
        );
        if (!command) continue;
        const params = command.parameters;
        return {
            name: params[1],
            scaleX: Math.max(0.01, Number(params[6]) / 100 || 1),
            scaleY: Math.max(0.01, Number(params[7]) / 100 || 1),
            opacity: Number(params[8]),
            blendMode: Number(params[9]) || 0,
        };
    }
    return null;
}

export class RJ01080922Translator extends BasePluginTranslator {
    getPluginName() {
        return 'RJ01080922';
    }
    getPluginLabel() {
        return 'RJ01080922 Gacha Book Picture Preview';
    }
    getCacheType() {
        return 'plugin_rj01080922';
    }
    detectPlugin() {
        return !!this.findPluginEntry('GachaBook')?.status;
    }

    enablePluginTranslation() {
        const prototype = game.Scene_MenuBase?.prototype;
        if (typeof prototype?.start !== 'function') return false;
        const translator = this;
        const start = prototype.start;
        prototype.start = function (...args) {
            const result = start.apply(this, args);
            translator.attachBook(this);
            return result;
        };
        this.attachBook(game.SceneManager?._scene);
        return true;
    }

    attachBook(scene) {
        if (scene?.constructor.name !== 'Scene_GachaBook' || !scene._indexWindow) return;
        const index = scene._indexWindow;
        if (index._rj01080922PreviewAttached) return;
        index._rj01080922PreviewAttached = true;
        const enabled = index.isCurrentItemEnabled;
        index.isCurrentItemEnabled = function () {
            const item = this._list?.[this.index()];
            return (
                !!item &&
                enabled.call(this) &&
                game.$gameSystem.isInGachaBook(item) &&
                !!getCardPicture(item, game.$dataCommonEvents)
            );
        };
        index.setHandler('ok', () => this.openPicture(scene));
    }

    openPicture(scene) {
        if (scene._rj01080922Preview) return;
        const index = scene._indexWindow;
        const item = index._list?.[index.index()];
        const picture = getCardPicture(item, game.$dataCommonEvents);
        if (!item || !game.$gameSystem.isInGachaBook(item) || !picture) {
            index.activate();
            return;
        }
        const selection = index.index();
        const topRow = index.topRow();
        index.deactivate();
        const overlay = new game.Sprite();
        const background = new game.Bitmap(game.Graphics.boxWidth, game.Graphics.boxHeight);
        background.fillAll('rgba(0,0,0,0.9)');
        overlay.addChild(new game.Sprite(background));
        const bitmap = game.ImageManager.loadPicture(picture.name);
        const image = new game.Sprite(bitmap);
        image.anchor.x = image.anchor.y = 0.5;
        image.x = game.Graphics.boxWidth / 2;
        image.y = game.Graphics.boxHeight / 2;
        image.opacity = Number.isFinite(picture.opacity) ? picture.opacity : 255;
        image.blendMode = picture.blendMode;
        overlay.addChild(image);
        bitmap.addLoadListener(() => {
            const fit = Math.min(
                1,
                game.Graphics.boxWidth / (bitmap.width * picture.scaleX),
                game.Graphics.boxHeight / (bitmap.height * picture.scaleY)
            );
            image.scale.x = picture.scaleX * fit;
            image.scale.y = picture.scaleY * fit;
        });
        let openingFrame = true;
        let closed = false;
        overlay.update = function () {
            game.Sprite.prototype.update.call(this);
            if (openingFrame) {
                openingFrame = false;
                return;
            }
            if (
                closed ||
                !(
                    game.Input.isTriggered('ok') ||
                    game.Input.isTriggered('cancel') ||
                    game.TouchInput.isTriggered() ||
                    game.TouchInput.isCancelled()
                )
            )
                return;
            closed = true;
            scene.removeChild(overlay);
            scene._rj01080922Preview = null;
            game.Input.clear();
            game.TouchInput.clear();
            index.select(selection);
            index.setTopRow(topRow);
            index.updateStatus();
            index.activate();
            game.SoundManager.playCancel();
        };
        scene._rj01080922Preview = overlay;
        scene.addChild(overlay);
    }
}
