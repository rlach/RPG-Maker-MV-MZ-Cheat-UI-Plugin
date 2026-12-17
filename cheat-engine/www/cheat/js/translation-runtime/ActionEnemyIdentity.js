import { getRootWindow } from '../RootWindowState.js';
import { shouldApplyHook } from '../HookGuardHelper.js';

export function installActionEnemyIdentity() {
    const root = getRootWindow();
    const interpreter = root.Game_Interpreter?.prototype;
    if (
        !interpreter?.pluginCommand ||
        !root.$plugins?.some(({ name, status }) => status && name === 'ActionScriptEnemyInit') ||
        !shouldApplyHook('CHEAT_ACTION_ENEMY_IDENTITY')
    )
        return;

    const native = interpreter.pluginCommand;
    interpreter.pluginCommand = function (command, ...args) {
        if (command !== 'ActionScriptEnemyInit') return native.call(this, command, ...args);
        const changed = [];
        try {
            for (const enemy of root.$dataEnemies || []) {
                const original = enemy?._translateOriginal?.name;
                if (typeof original !== 'string' || original === enemy.name) continue;
                changed.push([enemy, enemy.name]);
                enemy.name = original;
            }
            return native.call(this, command, ...args);
        } finally {
            for (const [enemy, name] of changed) enemy.name = name;
        }
    };
}
