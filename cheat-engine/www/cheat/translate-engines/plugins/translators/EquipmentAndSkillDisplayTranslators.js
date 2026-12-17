import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { enableScopedCatalogDrawing } from '../ScopedCatalogDrawing.js';
import { readJavaScriptLiteralData } from './JavaScriptTextCatalog.js';
import {
    parseJsonSafely,
    readOriginalPluginJson,
    readOriginalPluginParameters,
} from './TranslatorHelpers.js';

class DisplayCatalog extends SourceTextCatalogTranslator {
    shouldScanEventData() {
        return false;
    }

    collectParameterTexts() {}

    isDisplayFragment() {
        return false;
    }
}

const EQUIP_LABEL_TABLES = [
    'ParamLabels',
    'TraitParamLabels',
    'XParamLabels',
    'SParamLabels',
    'SpecialFlagLabels',
    'PartyAbilityLabels',
];
const TRAIT_SUFFIXES = ['弱体耐性', '弱体有効度', '耐性', '有効度', '無効化'];

/** SKM_EquipinfoWindow v1.1.1 (MZ): equipment preview labels and split trait rows. */
export class SkmEquipinfoWindowTranslator extends DisplayCatalog {
    getPluginName() {
        return 'SKM_EquipinfoWindow';
    }

    getCacheType() {
        return 'plugin_skm_equipinfo_window';
    }

    collectSourceCatalog(source) {
        const { bindings } = readJavaScriptLiteralData(source, [
            ...EQUIP_LABEL_TABLES.map((field) => 'default' + field),
            'collapseTypes',
        ]);
        const labels = [
            ...Object.values(bindings).flatMap((table) => Object.values(table ?? {})),
            ...Array.from(source.matchAll(/text\s*=\s*`([^$`\r\n]+): \$\{/g), (match) => match[1]),
            ...TRAIT_SUFFIXES,
            '二刀流',
            '通常装備',
            '回',
        ];
        return { entries: labels.map((text) => ({ text })) };
    }

    async collectAdditionalTexts() {
        const parameters = await readOriginalPluginParameters([this.getPluginName()]);
        for (const field of EQUIP_LABEL_TABLES) {
            const rows = parseJsonSafely(parameters[field], []);
            if (!Array.isArray(rows)) continue;
            for (const row of rows) {
                const text = parseJsonSafely(row)?.Label;
                if (this.isUsableText(text)) this.entries.set(text, { text });
            }
        }
        const tables = await Promise.all(
            ['Items', 'Weapons', 'Armors'].map(readOriginalPluginJson)
        );
        for (const table of tables) {
            for (const item of table) {
                for (const match of (item?.note || '').matchAll(
                    /<(?:trait|specialTrait):\s*([^>]+)>/g
                )) {
                    for (const part of match[1].trim().split(': ')) {
                        if (this.isUsableText(part)) this.entries.set(part, { text: part });
                    }
                }
            }
        }
    }

    resolveText(text, runtime) {
        if (!this.isUsableText(text) || !this.isRuntimeTranslationActive(runtime)) return text;
        const source = text.trimEnd();
        const trailing = text.slice(source.length);
        const colon = source.endsWith(':') ? ':' : '';
        const label = colon ? source.slice(0, -1) : source;
        if (this.entries.has(label))
            return this.resolveRuntimeTranslation(label, runtime) + colon + trailing;
        const suffix = TRAIT_SUFFIXES.find((part) => label.endsWith(part));
        if (suffix) {
            const translated = this.resolveRuntimeTranslation(suffix, runtime);
            if (translated === suffix) return text;
            const prefix = label.slice(0, -suffix.length);
            const separator =
                prefix && !/\s$/.test(prefix) && /^[A-Za-z]/.test(translated) ? ' ' : '';
            return prefix + separator + translated + colon + trailing;
        }
        if (/^\+?\d+回$/.test(label)) {
            const translated = this.resolveRuntimeTranslation('回', runtime);
            if (translated !== '回') return label.slice(0, -1) + ' ' + translated + trailing;
        }
        return text;
    }

    enablePluginTranslation() {
        return enableScopedCatalogDrawing(
            this,
            ['Window_ItemPreview'],
            ['drawText', 'drawTextEx', 'textWidth']
        );
    }
}

/** Scene_Skill_LearningList (MZ, 2024-11-01): learning labels and their measured width. */
export class SceneSkillLearningListTranslator extends DisplayCatalog {
    getPluginName() {
        return 'Scene_Skill_LearningList';
    }

    getCacheType() {
        return 'plugin_scene_skill_learning_list';
    }

    collectSourceCatalog() {
        const parts = ['LV ', ' で習得'];
        const text = parts.join('\\COT[0]');
        return { entries: [{ text, parts }, { text: '習得済み' }] };
    }

    enablePluginTranslation() {
        return enableScopedCatalogDrawing(this, ['Window_SkillList'], ['drawText', 'textWidth']);
    }
}

/** SealActorCommand v2.1.0 (MZ): the configured disabled-command sign with icon and color tags. */
export class SealActorCommandTranslator extends DisplayCatalog {
    getPluginName() {
        return 'SealActorCommand';
    }

    getCacheType() {
        return 'plugin_seal_actor_command';
    }

    collectSourceCatalog() {
        return { entries: [] };
    }

    async collectAdditionalTexts() {
        const { disableSign: text } = await readOriginalPluginParameters([this.getPluginName()]);
        if (this.isUsableText(text)) this.entries.set(text, { text });
    }

    enablePluginTranslation() {
        return enableScopedCatalogDrawing(this, ['Window_ActorCommand'], ['drawTextEx']);
    }
}
