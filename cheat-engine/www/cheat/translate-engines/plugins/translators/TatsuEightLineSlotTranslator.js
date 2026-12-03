import { TatsuCasinoBase } from './TatsuCasinoBase.js';

/** Tatsu_EightLineSlot v1.2.0 (MV/MZ distribution inspected in RJ01550854).
 * Original script captions and text parameters; drawing-only translation.
 */
export class TatsuEightLineSlotTranslator extends TatsuCasinoBase {
    getPluginName() {
        return 'Tatsu_EightLineSlot';
    }
    getPluginLabel() {
        return 'Tatsu Eight Line Slot';
    }
    getCacheType() {
        return 'plugin_tatsu_eight_line_slot';
    }
}
