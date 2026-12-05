import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

/** iii/KANI author suite (MZ, RJ01187104). Original UI scripts, Purpose and
 * SystemTexts catalogs cover HUD, menu, upgrades, adult status and save details.
 * Only display-owned ADT note values are collected; item metadata stays original. */
export class KaniUiTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'AltMenuScreenKANI';
    }
    getPluginAliases() {
        return [
            'AltMenuScreenKANI',
            'TMMapHpGauge_Custom',
            'iiiOriginalDatabases',
            'IIISaveInfoEx',
            'iiiAltSaveScreen_k',
            'iiiKANIUpgrade',
            'iiiKANIscriptCommand',
            'iiiFormulaWeapon',
            'IIISceneItem',
        ];
    }
    getCacheType() {
        return 'plugin_kani_ui';
    }
    shouldScanEventData() {
        return false;
    }
    async collectAdditionalTexts() {
        if (this.findPluginEntry('iiiOriginalDatabases')?.status) {
            for (const filename of ['Purpose', 'SystemTexts']) {
                const response = await fetch(`data/${filename}.json`);
                if (!response.ok) throw new Error(`Cannot read KANI source: ${filename}`);
                const data = parseJsonSafely(await response.text());
                if (!data || typeof data !== 'object')
                    throw new Error(`Invalid KANI source: ${filename}`);
                if (filename === 'Purpose') {
                    for (const row of data)
                        if (row?.purposeText)
                            this.entries.set(row.purposeText, { text: row.purposeText });
                } else {
                    for (const [key, text] of Object.entries(data))
                        if (!key.startsWith('_') && typeof text === 'string' && text.trim())
                            this.entries.set(text, { text });
                }
            }
        }
        const mapInfosResponse = await fetch('data/MapInfos.json');
        if (!mapInfosResponse.ok) throw new Error('Cannot read KANI map captions');
        const mapInfos = parseJsonSafely(await mapInfosResponse.text());
        if (!Array.isArray(mapInfos)) throw new Error('Invalid KANI map captions');
        const { loadMapDataById } =
            await import('../../../js/translation-runtime/ObjectTranslationModalMethods.js');
        for (const info of mapInfos) {
            if (!info?.id) continue;
            const map = await loadMapDataById(info.id);
            if (map?.displayName)
                this.entries.set(map.displayName, { text: map.displayName, cacheType: 'map_name' });
        }
        for (const filename of ['Items', 'Weapons', 'Armors']) {
            const response = await fetch(`data/${filename}.json`);
            if (!response.ok) throw new Error(`Cannot read KANI notes: ${filename}`);
            const rows = parseJsonSafely(await response.text());
            if (!Array.isArray(rows)) throw new Error(`Invalid KANI notes: ${filename}`);
            for (const row of rows)
                for (const match of (row?.note || '').matchAll(/<ADTs?:([^>]+)>/gi)) {
                    const text = match[1].trim();
                    if (text) this.entries.set(text, { text });
                }
        }
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        this.hookDrawing(window.Window_Base.prototype, 'createTextState');
        this.hookDrawing(window.Window_Base.prototype, 'textWidth');
        this.precomputeCounts().catch((error) =>
            console.error('[KaniUi] Source hydration failed', error)
        );
        return true;
    }
}
