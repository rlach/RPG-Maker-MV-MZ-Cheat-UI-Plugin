/** Release battle input before victory plugins start asynchronous end events.
 * MV Scene_Battle does not update BattleManager while any input window is active.
 */
export function prepareForcedBattleVictory(scene, manager) {
    for (const field of [
        '_partyCommandWindow',
        '_actorCommandWindow',
        '_skillWindow',
        '_itemWindow',
        '_actorWindow',
        '_enemyWindow',
    ]) {
        const panel = scene[field];
        if (!panel) continue;
        panel.deactivate();
        if (['_skillWindow', '_itemWindow', '_actorWindow', '_enemyWindow'].includes(field))
            panel.hide();
        else panel.close();
    }
    if (manager.isInputting()) {
        manager._phase = 'turn';
        if ('_inputting' in manager) manager._inputting = false;
        if (typeof manager.clearActor === 'function') {
            manager.clearActor();
        } else if ('_currentActor' in manager) {
            manager.cancelActorInput?.();
            manager._currentActor = null;
        }
    }
}
