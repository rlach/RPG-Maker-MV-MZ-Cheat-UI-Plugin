import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { createEffekseerSpeedUpdate } from '../cheat-engine/www/cheat/js/EffekseerGameSpeed.js';

vi.mock('../cheat-engine/www/cheat/js/DisplayedMessageText.js', () => ({ recordDisplayedMessage: vi.fn() }));
vi.mock('../cheat-engine/www/cheat/js/AlertHelper.js', () => ({ Alert: {} }));
vi.mock('../cheat-engine/www/cheat/js/KeyValueStorage.js', () => ({ KeyValueStorage: class {} }));
vi.mock('../cheat-engine/www/cheat/js/TranslateOnTheFlyState.js', () => ({ TranslateOnTheFlyState: {} }));
vi.mock('../cheat-engine/www/cheat/js/MessageLogStore.js', () => ({ MESSAGE_LOG: {} }));
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationService.js', () => ({ OBJECT_TRANSLATION_SERVICE: {} }));
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/TranslationRuntime.js', () => ({ ensureTranslationRuntime: () => ({ requestRealtimeAbort() {}, clearRealtimeAbortRequest() {} }) }));
vi.mock('../cheat-engine/www/cheat/js/UnifiedSettings.js', () => ({ ensureSettingsMigration() {}, getUnifiedSetting() {}, setUnifiedSetting() {} }));

let GameSpeedCheat, MessageCheat, manager, context, sceneFrames, effectFrames;
beforeEach(async () => {
    vi.stubGlobal('window', { opener: {} });
    class MapScene { update() {} }
    class BattleScene {}
    class Spriteset { update() {} }
    vi.stubGlobal('Scene_Map', MapScene); vi.stubGlobal('Scene_Battle', BattleScene);
    vi.stubGlobal('Spriteset_Base', Spriteset);
    sceneFrames = 0; effectFrames = 0;
    context = { update(deltaFrames = 1) { effectFrames += deltaFrames; } };
    vi.stubGlobal('Graphics', { effekseer: context });
    manager = { _scene: new MapScene(), updateScene() { sceneFrames++; },
        updateEffekseer() { Graphics.effekseer?.update(); }, updateInputData() {}, changeScene() {} };
    vi.stubGlobal('SceneManager', manager);
    ({ GameSpeedCheat, MessageCheat } = await import('../cheat-engine/www/cheat/js/CheatHelper.js'));
});
afterEach(() => {
    GameSpeedCheat.removeApplied();
    for (const key of ['origin_SceneManager_updateScene', 'origin_SceneManager_updateEffekseer',
        'origin_Scene_Map_update', 'origin_Spriteset_Base_update', 'rate', 'sceneOption', '_sceneOptions']) delete GameSpeedCheat[key];
    MessageCheat.gameSpeedBackup = null; MessageCheat.skip = false;
    vi.unstubAllGlobals();
});
function frame() { manager.updateEffekseer?.(); manager.updateScene(); }

it('holds the native message pause under C until the opening entrance finishes', () => {
    const terminate = vi.fn();
    class MessageWindow {
        isTriggered() { return false; }
        updateShowFast() {}
        updateInput() {
            if (this.pause && this.isTriggered()) {
                this.pause = false;
                terminate();
            }
            return this.pause;
        }
    }
    vi.stubGlobal('Window_Message', MessageWindow);
    for (const name of ['Window_ScrollText', 'Window_ChoiceList', 'Game_Message', 'Window_BattleLog'])
        vi.stubGlobal(name, class {});

    const entrance = { isMoveRouteForcing: () => false, isMoving: vi.fn(() => true) };
    window.$dataSystem = { versionId: 7675405 };
    window.$gameMap = {
        _interpreter: { _eventId: 9, _mapId: 2 },
        mapId: () => 2,
        event: () => entrance,
    };
    MessageCheat.initialize();
    MessageCheat.startSkip(1);
    const message = new MessageWindow();
    message.updateShowFast();
    expect(message._showFast).toBe(true);
    expect(message._pauseSkip).toBe(false);
    message.pause = true;
    message.updateInput();
    expect(terminate).not.toHaveBeenCalled();
    entrance.isMoving.mockReturnValue(false);
    message.updateInput();
    expect(terminate).toHaveBeenCalledOnce();

    window.$gameMap._interpreter._eventId = 12;
    message.updateShowFast();
    expect(message._pauseSkip).toBe(true);
});

it('matches fractional game speed and skip, then restores the previous multiplier and native update', () => {
    const nativeUpdate = manager.updateEffekseer;
    GameSpeedCheat.setGameSpeed(1.5);
    frame(); frame();
    expect(sceneFrames).toBe(3); expect(effectFrames).toBe(3);
    MessageCheat.startSkip(4); frame();
    expect(sceneFrames).toBe(7); expect(effectFrames).toBe(7);
    MessageCheat.stopSkip(); frame(); frame();
    expect(sceneFrames).toBe(10); expect(effectFrames).toBe(10);
    expect(GameSpeedCheat.getRate()).toBe(1.5);
    GameSpeedCheat.setGameSpeed(1); frame();
    expect(manager.updateEffekseer).toBe(nativeUpdate);
    expect(sceneFrames).toBe(11); expect(effectFrames).toBe(11);
});

it('honors battle-only scope and does not stack multipliers when speed changes', () => {
    GameSpeedCheat.setGameSpeed(4, GameSpeedCheat.sceneOptions().battle);
    frame(); expect(effectFrames).toBe(1); expect(sceneFrames).toBe(1);
    manager._scene = new Scene_Battle(); frame();
    expect(effectFrames).toBe(5); expect(sceneFrames).toBe(5);
    GameSpeedCheat.setGameSpeed(2); frame();
    expect(effectFrames).toBe(7); expect(sceneFrames).toBe(7);
});

it('slows effects at fractional rates and supports an effect context created later', () => {
    Graphics.effekseer = null;
    GameSpeedCheat.setGameSpeed(0.5); frame();
    Graphics.effekseer = context; frame(); frame();
    expect(effectFrames).toBe(1); expect(sceneFrames).toBe(1);
});

it('keeps the MV animation/update path unchanged', () => {
    delete manager.updateEffekseer;
    GameSpeedCheat.setGameSpeed(4); frame();
    expect(sceneFrames).toBe(4); expect(effectFrames).toBe(0);
    expect('updateEffekseer' in manager).toBe(false);
});

it('preserves native delta, receiver, extra arguments and author handle speed', () => {
    const calls = [];
    const handle = { speed: 0.75, frames: 0 };
    const effect = { update(delta, marker) { calls.push([this, delta, marker]); handle.frames += delta * handle.speed; } };
    const host = {};
    const update = createEffekseerSpeedUpdate(function (marker) {
        expect(this).toBe(host); effect.update(0.5, marker); return 'native result';
    }, () => effect, () => 4);
    expect(update.call(host, 'marker')).toBe('native result');
    expect(calls).toEqual([[effect, 2, 'marker']]);
    expect(handle).toEqual({ speed: 0.75, frames: 1.5 });
});

it('restores inherited context methods after errors and does not scale unrelated effect updates', () => {
    const native = vi.fn(); const prototype = { update: native }; const effect = Object.create(prototype);
    const update = createEffekseerSpeedUpdate(() => { effect.update(); throw Error('native failure'); }, () => effect, () => 4);
    expect(() => update()).toThrow('native failure');
    expect(Object.hasOwn(effect, 'update')).toBe(false);
    effect.update(1);
    expect(native.mock.calls).toEqual([[4], [1]]);
});
