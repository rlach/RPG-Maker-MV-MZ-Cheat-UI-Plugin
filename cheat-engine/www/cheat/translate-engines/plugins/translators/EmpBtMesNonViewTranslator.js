import { MppSmoothBattleLogTranslator } from './MppSmoothBattleLogTranslator.js';

/** EmpBtMesNonView (MV): custom event log messages remain visible when native
 * emergence messages are suppressed. Uses the shared script log catalog.
 */
export class EmpBtMesNonViewTranslator extends MppSmoothBattleLogTranslator {
    getPluginName() {
        return 'EmpBtMesNonView';
    }
    getPluginAliases() {
        return [this.getPluginName()];
    }
}
