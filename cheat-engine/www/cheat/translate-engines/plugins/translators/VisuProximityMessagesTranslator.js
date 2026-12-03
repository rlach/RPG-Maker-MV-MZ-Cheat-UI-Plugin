import { VisuEventCaptionTranslator } from '../VisuEventCaptionTranslator.js';

/** VisuStella Proximity Messages v1.00 (MZ): event notes, comments and Text:json commands.
 * Translate the source getter before native window measurement, leaving range/tail settings intact.
 */
export class VisuProximityMessagesTranslator extends VisuEventCaptionTranslator {
    getPluginName() {
        return 'VisuMZ_4_ProximityMessages';
    }
    getCacheType() {
        return 'plugin_visu_proximity_messages';
    }
    getCatalogCacheTypes() {
        return ['message'];
    }
    getCaptionGetter() {
        return 'getProximityMessageText';
    }
    getTextCommandName() {
        return 'EventSetProximityMessageText';
    }
    getCaptionPatterns() {
        return [
            /<(?:PROX|PROXIMITY)[ ]*(?:MSG|MESSAGE)>\s*([\s\S]*?)\s*<\/(?:PROX|PROXIMITY)[ ]*(?:MSG|MESSAGE)>/i,
        ];
    }
}
