import { BasePhase } from './BasePhase.js';
import {
    discoverCommandWindowClasses,
    isPluginManagedCommand,
    ORIGINAL_MAKE_COMMAND_LIST,
} from '../../js/CommandTranslationManager.js';

export class SystemCommands extends BasePhase {
    /** @type {SystemCommands | null} */
    static _instance = null;

    static getInstance() {
        if (!SystemCommands._instance) {
            SystemCommands._instance = new SystemCommands();
        }
        return SystemCommands._instance;
    }

    getTranslationPhaseLabel() {
        return 'translating system commands';
    }

    getKind() {
        return 'systemCommands';
    }

    async createEntries() {
        return [
            {
                strategy: this,
                priorityMapId: 0,
            },
        ];
    }

    normalizeCommandValue(value) {
        if (typeof value !== 'string') {
            return '';
        }

        // return value.trim();
        return value;
    }

    normalizeCommandList(values) {
        if (!Array.isArray(values)) {
            return [];
        }

        const normalized = [];
        for (const value of values) {
            const normalizedValue = this.normalizeCommandValue(value);
            if (!normalizedValue) {
                continue;
            }

            normalized.push(normalizedValue);
        }

        return normalized;
    }

    collectCommandWindowNames() {
        const classes = discoverCommandWindowClasses();
        const allNames = [];
        const seen = new Set();

        for (const cls of classes) {
            try {
                const collector = Object.create(cls.prototype);
                collector._list = [];
                collector._handlers = {};

                collector.clearCommandList();
                const originalFn = cls.prototype[ORIGINAL_MAKE_COMMAND_LIST];
                (originalFn || collector.makeCommandList).call(collector);

                const list = Array.isArray(collector._list) ? collector._list : [];
                for (const entry of list) {
                    if (isPluginManagedCommand(entry)) continue;
                    const name = entry?.name;
                    if (name && typeof name === 'string' && name && !seen.has(name)) {
                        seen.add(name);
                        allNames.push(name);
                    }
                }
            } catch (_) {
                // Some window classes require game state (battle scene, shop, etc.) — skip silently
            }
        }

        return this.normalizeCommandList(allNames);
    }

    appendMenuCommands(mergedSource, menuCommandNames, currentCommands, originalCommands) {
        if (!originalCommands) {
            const sourceSet = new Set(mergedSource);
            for (const menuName of menuCommandNames) {
                if (sourceSet.has(menuName)) {
                    continue;
                }

                mergedSource.push(menuName);
                sourceSet.add(menuName);
            }
            return;
        }

        const translatedCommands = new Set(currentCommands);
        for (const menuName of menuCommandNames) {
            if (translatedCommands.has(menuName)) {
                continue;
            }

            mergedSource.push(menuName);
        }
    }

    getSourceCommands(runtime) {
        const terms = $dataSystem.terms;
        const currentCommands = this.normalizeCommandList(terms.commands);
        const originalCommands = Array.isArray(terms.commandsOriginal)
            ? this.normalizeCommandList(terms.commandsOriginal)
            : null;
        const defaultSource = originalCommands || currentCommands;

        const menuCommandNames = this.collectCommandWindowNames().filter(
            (name) => !runtime?.getKnownCommandDisplayCacheKey?.(name)
        );
        if (!menuCommandNames.length) {
            return defaultSource;
        }

        const mergedSource = [...defaultSource];
        // Only when commandsOriginal exists, skip menu names already present in translated terms.commands.
        this.appendMenuCommands(mergedSource, menuCommandNames, currentCommands, originalCommands);
        return mergedSource;
    }

    countAmountSync({ runtime }) {
        const source = this.getSourceCommands(runtime);
        if (!source.length) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        let total = 0;
        let left = 0;
        for (const val of source) {
            total += 1;
            const cacheKey = runtime.getCacheKey(val, 'command');
            if (!runtime.hasUsableCacheValue(cacheKey)) {
                left += 1;
            }
        }

        return { total, left, totalStrings: total, leftStrings: left };
    }

    collectUntranslated({ runtime }) {
        const sourceCommands = this.getSourceCommands(runtime);
        if (!sourceCommands.length) {
            return [];
        }

        const pending = [];
        for (let i = 0; i < sourceCommands.length; i++) {
            const value = sourceCommands[i];
            const cacheKey = runtime.getCacheKey(value, 'command');
            if (!runtime.hasUsableCacheValue(cacheKey)) {
                pending.push({
                    type: 'system_command',
                    id: `cmd_${i}`,
                    value,
                    cacheKey,
                    index: i,
                });
            }
        }

        return pending;
    }

    setData({ runtime, successes, failures, pendingItems }) {
        super.setData({ runtime, successes, failures });
    }
}
