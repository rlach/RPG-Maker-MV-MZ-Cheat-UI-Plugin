/** MZ advances Effekseer outside SceneManager.updateScene. Scale its frame
 * delta for that update only; per-animation handle speeds remain game-owned.
 */
export function createEffekseerSpeedUpdate(original, getContext, getRate) {
    return function (...args) {
        const context = getContext();
        const rate = getRate();
        if (!context || typeof context.update !== 'function' || rate === 1)
            return original.apply(this, args);

        const update = context.update;
        const ownUpdate = Object.prototype.hasOwnProperty.call(context, 'update');
        context.update = function (deltaFrames = 1, ...updateArgs) {
            return update.call(this, deltaFrames * rate, ...updateArgs);
        };
        try {
            return original.apply(this, args);
        } finally {
            if (ownUpdate) context.update = update;
            else delete context.update;
        }
    };
}
