# MZ animation speed (2.2.19)

## Diagnosis

Read-only inspection of `G:\!NEWORDER\GAMES\RJ01649680\召喚治癒士の異世界ダンジョン攻略` confirms the native MZ update order: SceneManager.updateMain calls updateEffekseer separately from updateScene. GameSpeedCheat previously duplicated only scene updates, so Effekseer effects advanced once per engine frame regardless of the configured scene multiplier. The bundled Effekseer context supports update(deltaFrames), defaulting to one frame. Sprite_Animation also applies the animation database's own handle speed each scene update; overwriting that speed would interfere with authored timing.

The quoted welcome text is on page 1 of Map015 event 10, alongside command 213 balloons and ordinary standing pictures. Page 2 of the same event plays command 212 with parameters `[-1,100,true]`: animation 100, effect `LightAll3`, authored speed 100%, waiting for completion. This is the separate Effekseer path corrected here. Native balloons already decrement duration through sprite/scene updates; this change deliberately does not add a second multiplier to them. The exact intro behavior remains unverified in a running game.

## Implementation

GameSpeedCheat now wraps SceneManager.updateEffekseer while a non-default scene speed is applied. EffekseerGameSpeed.js scales the context update's delta only inside that native update call. It restores the original method in finally, including inherited-method ownership. Native receiver, arguments, return values and errors are preserved. No handle speed, animation data, waits, sound pitch or rendering code is changed.

The multiplier follows the same scene predicate and effective rate as scene updates, including fractional rates and battle-only scope. A newly created Effekseer context is picked up automatically. Returning to 1x restores the native SceneManager method; changing speed does not stack wrappers. MV has no updateEffekseer entry point and retains its existing path.

Skip composition is unchanged: with a normal rate of 1.5x, starting a configured 4x skip temporarily uses 4x, then restores 1.5x. It does not multiply those existing settings into 6x. Effects follow that same established behavior.

## Verification

Tests in tests/effekseer-game-speed.test.js exercise the actual GameSpeedCheat and MessageCheat methods with isolated native update callbacks. They cover fractional rate accumulation, skip/restore, native 1x restoration, battle-only scope, speed changes, slowdown, delayed context creation, MV, authored handle speed, explicit native delta/extra arguments, and error cleanup. Source game files and saved settings were not modified; no deployment was performed. Live visual verification remains pending.
