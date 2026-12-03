import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalUiPlugins, collectMyDisplayParameters } from './MyGameTextCatalog.js';

/** VRH_* author suite (MZ, unversioned, RJ01646212). Event/CG galleries,
 * fast travel and utility captions are dynamic text. Scan original scripts and
 * manifest display parameters; translate drawing only, preserving gallery IDs,
 * switches, destinations, picture filenames and command payloads.
 */
export class VrhSuiteTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'VRH_EventGallery';
    }
    getPluginAliases() {
        return [
            'VRH_InitialSetup',
            'VRH_EventGallery',
            'VRH_FastTravel',
            'VRH_EventTargetBalloon',
            'VRH_EventCharacterShadow',
            'VRH_StandeeMotion',
            'VRH_OnsenAtmosphere',
            'VRH_EventAutosaveGuard',
            'VRH_TimeStop',
            'VRH_ClimaxFlash',
            'VRH_XRayOverlay',
            'VRH_CGGallery',
            'VRH_MessageUtility',
        ];
    }
    getPluginLabel() {
        return 'VRH custom UI';
    }
    getCacheType() {
        return 'plugin_vrh_suite';
    }
    shouldScanEventData() {
        return false;
    }
    collectParameterTexts() {
        /* Runtime parameters are not canonical source text. */
    }
    async collectAdditionalTexts() {
        for (const plugin of await readOriginalUiPlugins(this.getPluginAliases()))
            collectMyDisplayParameters(plugin.parameters, this.entries);
    }
}
