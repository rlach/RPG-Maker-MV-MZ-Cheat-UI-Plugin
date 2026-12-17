import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readOriginalPluginParameters } from './TranslatorHelpers.js';
/** SceneFormation v1.097 (MV): party/reserve headers and formation command. */
export class SceneFormationMvTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'SceneFormation';
    }
    collectSourceCatalog() {
        return { entries: [] };
    }
    getCacheType() {
        return 'plugin_scene_formation';
    }
    shouldScanEventData() {
        return false;
    }
    isDisplayFragment() {
        return false;
    }
    collectParameterTexts() {}
    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters([this.getPluginName()]);
        for (const [field, fallback] of [
            ['Formation Scene Battle Name', '戦闘メンバー'],
            ['Formation Scene Stand Name', '待機メンバー'],
            ['Battle Command Formation', 'Formation'],
        ]) {
            const text = parameters[field] || fallback;
            this.entries.set(text, {
                text,
                ...(field === 'Battle Command Formation' ? { cacheType: 'command' } : {}),
            });
        }
    }
    enablePluginTranslation() {
        return enableScopedCatalogDrawing(this, ['Window_FormationName', 'Window_FormationStatus']);
    }
}
