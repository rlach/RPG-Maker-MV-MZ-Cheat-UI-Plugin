import { TatsuCasinoBase } from './TatsuCasinoBase.js';

/** Tatsu_BlackJack v1.0.2 (MV/MZ distribution inspected in RJ01550854).
 * Original script captions and text parameters; drawing-only translation.
 */
export class TatsuBlackJackTranslator extends TatsuCasinoBase {
    getPluginName() {
        return 'Tatsu_BlackJack';
    }
    getPluginLabel() {
        return 'Tatsu Blackjack';
    }
    getCacheType() {
        return 'plugin_tatsu_blackjack';
    }
}
