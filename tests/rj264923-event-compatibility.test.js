import { expect, it, vi } from 'vitest';
import {
    getRj264923SkipEntrance,
    installRj264923EventCompatibility,
} from '../cheat-engine/www/cheat/js/Rj264923EventCompatibility.js';

function fixture() {
    class Interpreter {
        command121() {
            return true;
        }
        updateWaitMode() {
            return this._character?.isMoveRouteForcing() ?? false;
        }
    }
    const character = (y, page, sourcePage, steps) => {
        const route = {
            list: [29, 31, ...Array(steps).fill(4), 0].map((code) => ({ code })),
        };
        return {
            _pageIndex: page,
            _moveRouteForcing: false,
            pos: (x, row) => x === 7 && row === y,
            isMoving: vi.fn(() => false),
            isMovementSucceeded: () => false,
            isMoveRouteForcing() {
                return this._moveRouteForcing;
            },
            event: () => ({
                pages: { [sourcePage]: { list: [{ code: 205, parameters: [0, route] }] } },
            }),
            forceMoveRoute: vi.fn(),
        };
    };
    const flem = character(27, 3, 1, 8);
    const teria = character(28, 1, 0, 5);
    const rone = { ...character(29, 0), _eventId: 10 };
    const root = {
        Game_Interpreter: Interpreter,
        $dataSystem: { gameTitle: '魔王ジル', versionId: 7675405 },
        $gameMap: {
            mapId: () => 2,
            event: (id) => ({ 6: flem, 9: teria, 10: rone })[id],
        },
    };
    installRj264923EventCompatibility(root);
    const interpreter = new Interpreter();
    root.$gameMap._interpreter = interpreter;
    return { root, flem, teria, rone, interpreter };
}

it('waits for the entrance before switching event pages in the affected build', () => {
    const { root, flem, teria, interpreter } = fixture();
    for (const [event, eventId, switchId] of [
        [flem, 6, 5],
        [teria, 9, 8],
    ]) {
        Object.assign(interpreter, {
            _eventId: eventId,
            _mapId: 2,
            _params: [switchId, switchId, 0],
        });
        event._moveRouteForcing = true;
        expect(getRj264923SkipEntrance(root)).toBe(event);
        expect(interpreter.command121()).toBe(false);
        event._moveRouteForcing = false;
        event.isMoving.mockReturnValue(true);
        expect(interpreter.command121()).toBe(false);
        event.isMoving.mockReturnValue(false);
        expect(interpreter.command121()).toBe(true);
    }
    root.$dataSystem.versionId++;
    teria._moveRouteForcing = true;
    expect(interpreter.command121()).toBe(true);
});

it('resumes Save 1 entrances in order without replacing the waiting route', () => {
    const { flem, teria, rone, interpreter } = fixture();
    Object.assign(rone, { _moveRouteForcing: true, _moveRouteIndex: 2 });
    Object.assign(interpreter, {
        _eventId: 10,
        _mapId: 2,
        _waitMode: 'route',
        _character: { _eventId: 10 },
    });
    expect(interpreter.updateWaitMode()).toBe(true);
    expect(interpreter._character).toBe(rone);
    expect(flem.forceMoveRoute.mock.calls[0][0].list.filter(({ code }) => code === 4)).toHaveLength(
        7
    );
    expect(teria.forceMoveRoute).not.toHaveBeenCalled();
    flem._moveRouteForcing = true;
    expect(interpreter.updateWaitMode()).toBe(true);
    expect(teria.forceMoveRoute).not.toHaveBeenCalled();
    flem._moveRouteForcing = false;
    expect(interpreter.updateWaitMode()).toBe(true);
    expect(
        teria.forceMoveRoute.mock.calls[0][0].list.filter(({ code }) => code === 4)
    ).toHaveLength(5);
    rone._moveRouteForcing = false;
    expect(interpreter.updateWaitMode()).toBe(false);
    expect(rone.forceMoveRoute).not.toHaveBeenCalled();
});
