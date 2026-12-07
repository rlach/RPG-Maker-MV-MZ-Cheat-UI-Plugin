import { BasePluginTranslator } from '../BasePluginTranslator.js';

/** RubyText v1.0.0 (MZ): native \rb[base,reading] uses the final comma.
 * Send base text only, before ordinary tag masking. Never rewrite source
 * messages, cache keys, plugin rendering, or Japanese readings in game data. */
export const RUBY_TEXT_TAGS = [
    {
        description: 'RubyText base text without phonetic reading',
        type: 'withCustomParameter',
        tagSymbol: 'RB',
        bracket: '[',
        style: 'escape',
        maskValue: false,
        requiredConsistency: false,
        consistencyMode: 'none',
        translationMode: 'rubyBase',
    },
];
export class RubyTextTranslator extends BasePluginTranslator {
    getPluginName() {
        return 'RubyText';
    }
    getCacheType() {
        return 'plugin_ruby_text';
    }
    enablePluginTranslation() {
        this.registerPluginCustomTags(RUBY_TEXT_TAGS);
        return true;
    }
}
