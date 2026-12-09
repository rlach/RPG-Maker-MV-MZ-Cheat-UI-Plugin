import { EventUiTextTranslator } from './EventUiTextTranslator.js';

/** YEP Core does not own every runtime string variable. Scan authored display
 * expressions and translate only at rendering, never in scripts or save data.
 * Dedicated display-plugin translators own these sources when available. */
export class YEPCoreEngineScriptTranslator extends EventUiTextTranslator {
    getPluginName() {
        return 'YEP_CoreEngine';
    }
    getPluginAliases() {
        return ['YEP_CoreEngine'];
    }
    getPluginLabel() {
        return 'YEP CoreEngine (Script Text)';
    }
    getCacheType() {
        return 'plugin_yep_core_script';
    }
    detectPlugin() {
        return (
            super.detectPlugin() &&
            ![
                'DTextPicture',
                'TMSimpleWindow',
                'ResidentWindow',
                'SceneCustomMenu',
                'EnemyAnalysisSkill',
            ].some((name) => this.findPluginEntry(name)?.status)
        );
    }
}
