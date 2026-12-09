import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { loadMapDataById } from '../../../js/translation-runtime/ObjectTranslationModalMethods.js';

const CHARACTER_TEXT_META_REGEX = /<\s*characterText\s*>/i;

export class DarkPlasmaCharacterTextTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'DarkPlasma_CharacterText';
    }

    getPluginLabel() {
        return 'DarkPlasma CharacterText';
    }

    getCacheType() {
        return 'plugin_dark_plasma_character_text';
    }

    enablePluginTranslation() {
        if (
            !window.Spriteset_Map ||
            !Spriteset_Map.prototype ||
            typeof Spriteset_Map.prototype.setupCharacterText !== 'function'
        ) {
            return false;
        }

        const cacheType = this.getCacheType();
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const original = Spriteset_Map.prototype.setupCharacterText;

        Spriteset_Map.prototype.setupCharacterText = function (request) {
            try {
                const runtime = getRuntime();
                if (!runtime || !isRuntimeTranslationActive(runtime)) {
                    return original.call(this, request);
                }

                const text = typeof request?.text === 'string' ? request.text : '';
                if (!text.trim()) {
                    return original.call(this, request);
                }

                const cacheKey = runtime.getCacheKey(text, cacheType);
                runtime.trackCacheKeyUsage(cacheKey);

                if (runtime.hasUsableCacheValue(cacheKey)) {
                    const cached = runtime.translationCache.get(cacheKey);
                    if (typeof cached === 'string' && cached.trim()) {
                        const translatedRequest = request
                            ? { ...request, text: cached }
                            : { text: cached };
                        return original.call(this, translatedRequest);
                    }
                }
            } catch (error) {
                console.warn(
                    '[DarkPlasmaCharacterTextTranslator] Failed to apply cached character text translation',
                    error
                );
            }

            return original.call(this, request);
        };

        return true;
    }

    async buildScanEntries() {
        const entries = [];
        const mapInfos = Array.isArray(window.$dataMapInfos) ? window.$dataMapInfos : [];

        for (const mapInfo of mapInfos) {
            const mapId = Number(mapInfo?.id);
            if (!mapId) {
                continue;
            }

            try {
                const mapData = await this.loadScannableMapData(mapId);
                if (mapData) {
                    this.collectMapEntries(mapId, mapData, entries);
                }
            } catch (error) {
                console.warn(
                    `[DarkPlasmaCharacterTextTranslator] Failed to scan map ${mapId}`,
                    error
                );
            }
        }

        return entries;
    }

    async loadScannableMapData(mapId) {
        const mapData = await loadMapDataById(mapId);
        if (!mapData || !Array.isArray(mapData.events)) {
            return null;
        }

        return mapData;
    }

    isCharacterTextEvent(event) {
        return !!(
            event &&
            Array.isArray(event.pages) &&
            CHARACTER_TEXT_META_REGEX.test(event.note || '')
        );
    }

    collectMapEntries(mapId, mapData, output) {
        for (let eventIdx = 0; eventIdx < mapData.events.length; eventIdx++) {
            const event = mapData.events[eventIdx];
            if (!this.isCharacterTextEvent(event)) {
                continue;
            }

            this.collectEventPageEntries(mapId, eventIdx, event.pages, output);
        }
    }

    collectEventPageEntries(mapId, eventIdx, pages, output) {
        for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
            const page = pages[pageIdx];
            if (!page || !Array.isArray(page.list)) {
                continue;
            }

            this.collectRegisterTextsFromList(
                page.list,
                {
                    scope: 'mapEvent',
                    mapId,
                    eventIdx,
                    pageIdx,
                },
                output
            );
        }
    }

    collectRegisterTextsFromList(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        for (let cmdIdx = 0; cmdIdx < list.length; cmdIdx++) {
            const cmd = list[cmdIdx];
            const text = this.extractRegisterText(cmd);
            if (!text) {
                continue;
            }

            output.push({
                text,
                source: {
                    ...baseMeta,
                    cmdIdx,
                },
            });
        }
    }

    extractRegisterText(cmd) {
        if (!cmd || Number(cmd.code) !== 357) {
            return '';
        }

        const parameters = Array.isArray(cmd.parameters) ? cmd.parameters : [];
        const pluginName = String(parameters[0] || '')
            .trim()
            .toLowerCase();
        const commandName = String(parameters[1] || '').trim();
        const args = parameters[3] && typeof parameters[3] === 'object' ? parameters[3] : null;
        const text = String(args?.text || '').trim();

        if (pluginName !== 'darkplasma_charactertext' || commandName !== 'register') {
            return '';
        }

        return text;
    }
}
