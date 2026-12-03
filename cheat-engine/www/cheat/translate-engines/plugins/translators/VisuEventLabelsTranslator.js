import { VisuEventCaptionTranslator } from '../VisuEventCaptionTranslator.js';

/** VisuStella Events & Movement Core v1.60 (MZ): <Label> comments and event notes.
 * The original label template supplies cache keys even after native variable expansion.
 */
export class VisuEventLabelsTranslator extends VisuEventCaptionTranslator {
    getPluginName() {
        return 'VisuMZ_1_EventsMoveCore';
    }
    getCacheType() {
        return 'plugin_visu_event_labels';
    }
    getCaptionGetter() {
        return 'labelWindowText';
    }
    getTextCommandName() {
        return null;
    }
    getCaptionPatterns() {
        return [/<LABEL:[ ](.*?)>/i, /<LABEL>\s*([\s\S]*)\s*<\/LABEL>/i];
    }
    getCaptionSource(event, text) {
        return event._labelWindow?.originalText ?? text;
    }
    renderCaption(event, text, original, args) {
        if (typeof event.updateEventLabelText !== 'function' || !event._labelWindow) return text;
        const source = event._labelWindow;
        event._labelWindow = { ...source, originalText: text };
        try {
            // Let the plugin expand its own variables/self-target context into a
            // temporary display record, then restore all saved event fields.
            event.updateEventLabelText();
            return original.apply(event, args);
        } finally {
            event._labelWindow = source;
        }
    }
}
