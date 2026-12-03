import { TatsuCasinoBase } from './TatsuCasinoBase.js';

/** Tatsu_PokerGames v1.2.0 (MV/MZ distribution inspected in RJ01550854).
 * Original script captions and text parameters; drawing-only translation.
 */
export class TatsuPokerGamesTranslator extends TatsuCasinoBase {
    getPluginName() {
        return 'Tatsu_PokerGames';
    }
    getPluginLabel() {
        return 'Tatsu Poker';
    }
    getCacheType() {
        return 'plugin_tatsu_poker';
    }
}
