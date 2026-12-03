import { TatsuCasinoBase } from './TatsuCasinoBase.js';

/** Tatsu_HighAndLowVerMZ v1.0.4 (MV/MZ distribution inspected in RJ01550854).
 * Original script captions and text parameters; drawing-only translation.
 */
export class TatsuHighAndLowTranslator extends TatsuCasinoBase {
    getPluginName() {
        return 'Tatsu_HighAndLowVerMZ';
    }
    getPluginLabel() {
        return 'Tatsu High and Low';
    }
    getCacheType() {
        return 'plugin_tatsu_high_and_low';
    }
}
