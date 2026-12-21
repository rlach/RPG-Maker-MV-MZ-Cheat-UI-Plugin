import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalPluginEventLists } from './TranslatorHelpers.js';

export class QuestTrackerTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'QuestTracker';
    }

    getPluginLabel() {
        return 'Quest Tracker';
    }

    getCacheType() {
        return 'plugin_quest_tracker';
    }

    getSourcePluginNames() {
        return [];
    }

    shouldScanEventData() {
        return false;
    }

    async collectAdditionalTexts() {
        for (const list of await readOriginalPluginEventLists()) {
            for (const command of list) {
                if (command.code !== 356) continue;
                const [plugin, action, ...args] = command.parameters[0].split(' ');
                if (plugin !== 'QuestTracker' || action !== 'ADD_B') continue;
                const text = args.join(' ').replace(/<br>/gi, '\n');
                if (this.isUsableText(text)) this.entries.set(text, { text });
            }
        }
    }

    enablePluginTranslation() {
        const scene = window.Scene_Map?.prototype;
        const system = window.Game_System?.prototype;
        const refresh = scene?.refreshQuestTrackerComponents;
        const getList = system?.getQuestTrackerList;
        if (typeof refresh !== 'function' || typeof getList !== 'function') return false;

        const translator = this;
        let rendering = false;
        scene.refreshQuestTrackerComponents = function (...args) {
            const previous = rendering;
            rendering = true;
            try {
                return refresh.apply(this, args);
            } finally {
                rendering = previous;
            }
        };
        system.getQuestTrackerList = function (type) {
            const list = getList.call(this, type);
            if (
                !rendering ||
                type !== 'B' ||
                this.isQuestTrackerHidden() ||
                this.getQuestTrackerMode() !== 'B'
            )
                return list;
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime)) return list;
            return list.map((text) => translator.resolveRuntimeTranslation(text, runtime));
        };
        return true;
    }
}
