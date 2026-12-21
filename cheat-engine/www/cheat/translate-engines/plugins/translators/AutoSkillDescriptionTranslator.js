import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';

/** RYBA AutoSkillDescription (MZ), including Studio VR's extended 25.02.07 build.
 * Compile original skills synchronously with original vocabulary, then translate
 * complete generated descriptions in skill_description before native help layout.
 */
export class AutoSkillDescriptionTranslator extends SourceTextCatalogTranslator {
    constructor() {
        super();
        this.descriptions = new Map();
    }
    getPluginName() {
        return 'AutoSkillDescription';
    }
    getCacheType() {
        return 'skill_description';
    }
    getSourcePluginNames() {
        return [];
    }
    shouldScanEventData() {
        return false;
    }
    metadataReady() {
        const manager = window.DataManager;
        if (
            typeof manager?.extractMetadata !== 'function' ||
            typeof window.RYBA_CreateSkillDescriptionForCommand !== 'function'
        )
            return false;
        if (
            !manager.loadExtendedNotesRawData &&
            !this.findPluginEntry('SoR_DataNoteExtension_MZ')?.status
        )
            return true;
        const notes = manager._tmpEXNote;
        if (typeof notes?.get !== 'function') return false;
        return !manager.ExtendedNoteFiles?.some((file) => {
            const domain = /^(Skills|States|Items)\d+/.exec(file)?.[1];
            return domain && !notes.get(domain);
        });
    }

    async collectAdditionalTexts() {
        for (let attempt = 0; !this.metadataReady(); attempt++) {
            if (attempt >= 300)
                throw new Error('Timed out waiting for skill metadata initialization');
            await new Promise((resolve) => setTimeout(resolve, 100));
        }
        const names = ['Skills', 'States', 'System', 'Items'];
        const data = await Promise.all(
            names.map(async (name) => {
                const response = await fetch(`data/${name}.json`);
                if (!response.ok) throw new Error(`Cannot read ${name}: ${response.status}`);
                return response.json();
            })
        );
        const globals = names.map((name) => '$data' + name);
        const saved = globals.map((name) => window[name]);
        const originalParam = window.TextManager?.param;
        try {
            globals.forEach((name, index) => {
                window[name] = data[index];
            });
            for (const list of [data[0], data[1], data[3]])
                for (const item of list) if (item) window.DataManager.extractMetadata(item);
            if (window.TextManager)
                window.TextManager.param = (index) => data[2].terms.params[index];
            for (const skill of data[0]) {
                if (!skill) continue;
                const text = window.RYBA_CreateSkillDescriptionForCommand(skill);
                if (this.isUsableText(text)) {
                    this.descriptions.set(skill.id, text);
                    this.entries.set(text, { text });
                }
            }
        } finally {
            if (window.TextManager) window.TextManager.param = originalParam;
            globals.forEach((name, index) => {
                window[name] = saved[index];
            });
        }
    }
    enablePluginTranslation() {
        const prototype = window.Window_Help?.prototype;
        if (
            typeof prototype?.setItem !== 'function' ||
            typeof window.RYBA_CreateSkillDescriptionForCommand !== 'function' ||
            typeof window.DataManager?.extractMetadata !== 'function'
        )
            return false;
        if (typeof window.RYBA_GetItemDescription === 'function') {
            const originalDescription = window.RYBA_GetItemDescription;
            const owner = this;
            window.RYBA_GetItemDescription = function (item) {
                const source = item && 'stypeId' in item && owner.descriptions.get(item.id);
                return source && owner.isRuntimeTranslationActive()
                    ? owner.resolveRuntimeTranslation(source)
                    : originalDescription(item);
            };
        }
        const original = prototype.setItem;
        const translator = this;
        prototype.setItem = function (item, ...args) {
            if (item && 'stypeId' in item && translator.isRuntimeTranslationActive()) {
                const source = translator.descriptions.get(item.id);
                if (source) {
                    const text = translator.resolveRuntimeTranslation(source);
                    item = { ...item, autoItemDescriptionText: text };
                }
            }
            return original.call(this, item, ...args);
        };
        this.precomputeCounts().catch((error) =>
            console.error('[AutoSkillDescriptionTranslator] Scan failed', error)
        );
        return true;
    }
}
