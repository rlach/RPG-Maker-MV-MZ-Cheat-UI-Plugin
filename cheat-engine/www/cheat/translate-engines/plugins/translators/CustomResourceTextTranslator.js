import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

const RESOURCES = {
    Hp: { tag: 'custom_hp_text', termIndex: 2, cacheType: 'plugin_custom_hp_text' },
    Mp: { tag: 'custom_mp_text', termIndex: 4, cacheType: 'plugin_custom_mp_text' },
};

function splitLabels(value) {
    return typeof value === 'string' ? value.trim().split(/ *, */, 2) : [];
}

/** CustomHpText and CustomMpText v1.00 (MV): battler notetags supply gauge and log labels. */
class CustomResourceTextTranslator extends BasePluginTranslator {
    entries = [];

    getPluginName() {
        return `Custom${this.resource}Text`;
    }

    getCacheType() {
        return RESOURCES[this.resource].cacheType;
    }

    precomputeCounts() {
        this.scanPromise ??= this.scanLabels();
        return this.scanPromise;
    }

    async scanLabels() {
        const { tag } = RESOURCES[this.resource];
        const pattern = new RegExp(`<${tag}:([^>]*)>`, 'g');
        const tables = await Promise.all(
            ['Actors', 'Enemies'].map(async (table) => {
                const response = await fetch(`data/${table}.json`);
                if (!response.ok) throw new Error(`Cannot read ${table}: ${response.status}`);
                return parseJsonSafely(await response.text());
            })
        );
        const labels = new Set();
        for (const table of tables) {
            for (const battler of table) {
                const tags = [...(battler?.note || '').matchAll(pattern)];
                for (const text of splitLabels(tags.pop()?.[1])) {
                    if (this.isUsableText(text)) labels.add(text);
                }
            }
        }
        this.entries = [...labels];
    }

    buildScanEntries(runtime) {
        const type = this.getCacheType();
        return this.entries.map((value, id) => ({
            id,
            type,
            value,
            cacheKey: runtime.getCacheKey(value, type),
        }));
    }

    collectUntranslated({ runtime }) {
        return this.collectUntranslatedFromPending(runtime, this.buildScanEntries(runtime));
    }

    getCachedCountsSync({ runtime }) {
        return this.countCachedFromPending(runtime, this.buildScanEntries(runtime));
    }

    enablePluginTranslation() {
        const base = globalThis.Window_Base?.prototype;
        const log = globalThis.Window_BattleLog?.prototype;
        const manager = globalThis.TextManager;
        const drawMethod = `drawActor${this.resource}`;
        const logMethod = `make${this.resource}DamageText`;
        if (!base?.[drawMethod] || !log?.[logMethod] || !manager?.basic || !globalThis.Game_Actor) {
            return false;
        }

        this.hookLabel(base, drawMethod, 1, manager);
        this.hookLabel(log, logMethod, 0, manager);
        return true;
    }

    hookLabel(prototype, method, labelIndex, manager) {
        const translator = this;
        const { tag, termIndex } = RESOURCES[this.resource];
        const index = termIndex + labelIndex;
        const original = prototype[method];
        prototype[method] = function (battler, ...args) {
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime)) {
                return original.call(this, battler, ...args);
            }
            const data = battler instanceof Game_Actor ? battler.actor() : battler.enemy();
            const source = splitLabels(data.meta[tag])[labelIndex];
            if (!translator.isUsableText(source)) return original.call(this, battler, ...args);

            const readBasic = manager.basic;
            const terms = $dataSystem.terms.basic;
            const previousTerm = terms[index];
            manager.basic = function (id) {
                const text = readBasic.call(this, id);
                if (id !== index || text !== source) return text;
                return translator.resolveRuntimeTranslation(source, runtime);
            };
            try {
                return original.call(this, battler, ...args);
            } finally {
                manager.basic = readBasic;
                if (terms[index] !== previousTerm) terms[index] = previousTerm;
            }
        };
    }
}

export class CustomHpTextTranslator extends CustomResourceTextTranslator {
    resource = 'Hp';
}

export class CustomMpTextTranslator extends CustomResourceTextTranslator {
    resource = 'Mp';
}
