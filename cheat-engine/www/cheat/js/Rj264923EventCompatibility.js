const MAP_ID = 2;
const FLEM = 6;
const TERIA = 9;
const RONE = 10;

function isOpeningScene(root, interpreter) {
    const system = root.$dataSystem;
    return (
        system?.versionId === 7675405 &&
        interpreter._mapId === MAP_ID &&
        root.$gameMap?.mapId() === MAP_ID
    );
}

function isWalking(event) {
    return event.isMoveRouteForcing() || event.isMoving();
}

export function getRj264923SkipEntrance(root = window) {
    const interpreter = root.$gameMap?._interpreter;
    if (
        !interpreter ||
        (interpreter._eventId !== FLEM && interpreter._eventId !== TERIA) ||
        !isOpeningScene(root, interpreter)
    )
        return null;
    return root.$gameMap.event(interpreter._eventId);
}

function resumeEntrance(event, page, stepsAlreadyTaken) {
    const route = event.event().pages[page].list.find(({ code }) => code === 205).parameters[1];
    let remaining = stepsAlreadyTaken;
    event.forceMoveRoute({
        ...route,
        list: route.list.filter(({ code }) => !(code === 4 && remaining-- > 0)),
    });
}

export function installRj264923EventCompatibility(root = window) {
    const prototype = root.Game_Interpreter.prototype;
    const command121 = prototype.command121;
    prototype.command121 = function (...args) {
        const switchId = this._eventId === FLEM ? 5 : this._eventId === TERIA ? 8 : null;
        if (switchId === null || !isOpeningScene(root, this)) return command121.apply(this, args);
        const [first, last, operation] = this._params;
        if (
            first === switchId &&
            last === switchId &&
            operation === 0 &&
            isWalking(root.$gameMap.event(this._eventId))
        )
            return false;
        return command121.apply(this, args);
    };

    const recoveries = new WeakMap();
    const updateWaitMode = prototype.updateWaitMode;
    prototype.updateWaitMode = function (...args) {
        if (this._waitMode === 'route' && this._eventId === RONE && isOpeningScene(root, this)) {
            const map = root.$gameMap;
            const flem = map.event(FLEM);
            const teria = map.event(TERIA);
            const rone = map.event(RONE);
            const recovery = recoveries.get(this);
            if (recovery === FLEM) {
                if (isWalking(flem)) return true;
                resumeEntrance(teria, 0, 0);
                recoveries.set(this, TERIA);
                return true;
            }
            if (recovery === TERIA) {
                if (isWalking(teria)) return true;
                recoveries.delete(this);
            } else if (
                this._character?._eventId === RONE &&
                rone._pageIndex === 0 &&
                rone._moveRouteForcing &&
                rone._moveRouteIndex === 2 &&
                !rone.isMovementSucceeded() &&
                rone.pos(7, 29) &&
                flem._pageIndex === 3 &&
                flem.pos(7, 27) &&
                !isWalking(flem) &&
                teria._pageIndex === 1 &&
                teria.pos(7, 28) &&
                !isWalking(teria)
            ) {
                this._character = rone;
                resumeEntrance(flem, 1, 1);
                recoveries.set(this, FLEM);
                return true;
            }
        }
        return updateWaitMode.apply(this, args);
    };
}
