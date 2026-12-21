import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { parseJsonSafely, readOriginalPluginParameters } from './TranslatorHelpers.js';

export class TitleSkillDictionaryTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'TitleSkillDictionary';
    }

    getPluginLabel() {
        return 'Title Skill Dictionary';
    }

    getCacheType() {
        return 'plugin_title_skill_dictionary';
    }

    getSourcePluginNames() {
        return [];
    }

    shouldScanEventData() {
        return false;
    }

    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters(this.getPluginAliases());
        for (let index = 1; index <= 5; index++) {
            if (!(Number(parameters[`Target Skill Type ID ${index}`]) > 0)) continue;
            const list = parseJsonSafely(parameters[`Skill List ${index}`], []);
            if (!Array.isArray(list)) continue;
            for (const raw of list) {
                const entry = parseJsonSafely(raw, null);
                if (!(Number(entry?.skillId) > 0) || !this.isUsableText(entry.hintText)) continue;
                const text = entry.hintText.replace(/\\n/g, '\n');
                this.entries.set(text, { text });
            }
        }
    }

    enablePluginTranslation() {
        const prototype = window.Window_SkillList?.prototype;
        const setHelpWindowItem = prototype?.setHelpWindowItem;
        if (typeof setHelpWindowItem !== 'function') return false;

        const translator = this;
        prototype.setHelpWindowItem = function (item) {
            const skill = this.item();
            if (
                item &&
                skill &&
                item !== skill &&
                item.id === skill.id &&
                this._actor &&
                !this._actor.hasSkill(skill.id) &&
                translator.entries.has(item.description)
            ) {
                const runtime = translator.getRuntime();
                if (translator.isRuntimeTranslationActive(runtime)) {
                    const description = translator.resolveRuntimeTranslation(
                        item.description,
                        runtime
                    );
                    return setHelpWindowItem.call(this, { ...item, description });
                }
            }
            return setHelpWindowItem.call(this, item);
        };
        this.precomputeCounts().catch((error) =>
            console.error('[TitleSkillDictionary] Source scan failed', error)
        );
        return true;
    }
}
