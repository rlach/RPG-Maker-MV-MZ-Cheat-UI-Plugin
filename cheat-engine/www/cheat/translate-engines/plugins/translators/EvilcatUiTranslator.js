import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { registerTextLayoutProvider } from '../../../js/translation-runtime/TextLayoutProviders.js';

// Native textballoon2 atlas: usable text width, row count, and left inset.
const BALLOONS = new Map([
    [0, [266, 2, 430]],
    [4, [456, 2, 240]],
    [8, [686, 3, 10]],
    [12, [266, 2, 10]],
    [16, [456, 2, 10]],
    [20, [686, 3, 10]],
    [24, [374, 2, 10]],
]);

/** Evilcat's authored Custom* suite (MZ), The Fallen Angel JP V3.0.
 * Bubble art is fixed; source event metadata supplies cache-time text geometry.
 */
export class EvilcatUiTranslator extends SourceTextCatalogTranslator {
    constructor() {
        super();
        this.messageLayouts = new Map();
    }
    getPluginName() {
        return 'CustomConversation';
    }
    getPluginLabel() {
        return 'Evilcat Custom UI';
    }
    getCacheType() {
        return 'plugin_evilcat_ui';
    }
    getPluginAliases() {
        return [
            'CustomConversation',
            'CustomTitleScreen',
            'CustomSaveSetttings',
            'CustomMenu',
            'CustomChoice',
            'CustomCore',
            'CustomDayStatus',
            'CustomWalking',
            'CustomBattleSystem',
            'CustomAudio',
            'CookingSystem',
            'FishingMiniGame',
            'CleaningMiniGame',
        ];
    }
    detectPlugin() {
        // Generic CustomMenu names occur in unrelated games. Require this suite.
        return ['CustomConversation', 'CustomSaveSetttings', 'CustomTitleScreen'].every(
            (name) => this.findPluginEntry(name)?.status === true
        );
    }
    collectMapTexts() {}
    collectCommandTexts(list = []) {
        for (let i = 0; i < list.length; i++) {
            if (list[i].code !== 101) continue;
            const [face, index, , position] = list[i].parameters;
            const lines = [];
            while (list[i + 1]?.code === 401) lines.push(list[++i].parameters[0]);
            const source = lines.join('\n');
            const shape = position === 2 && face === 'textballoon2' ? BALLOONS.get(index) : null;
            if (!source || !shape) continue;
            const [width, maxRows, inset] = shape;
            const prior = this.messageLayouts.get(source);
            this.messageLayouts.set(source, {
                width: Math.min(width, prior?.width ?? width),
                maxRows: Math.min(maxRows, prior?.maxRows ?? maxRows),
                inset,
            });
        }
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        registerTextLayoutProvider(this.getPluginName(), ({ type, sourceText }) => {
            if (type === 'description') return null;
            const layout = this.messageLayouts.get(sourceText);
            // No fake portrait gutter: face images are the entire speech balloon.
            return layout ? { ...layout, inset: 0 } : { width: 686, inset: 0 };
        });
        return true;
    }
}
