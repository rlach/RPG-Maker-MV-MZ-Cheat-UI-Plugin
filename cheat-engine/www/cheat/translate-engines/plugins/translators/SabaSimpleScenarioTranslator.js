import {
    collectEventCommandEntries,
    extractMessageEntryAt,
} from '../../../js/EventCommandTraversal.js';
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

const SCENARIO_FILE_NAME = 'Scenario.json';

/**
 * Saba SimpleScenario (MV) and its Nore_Tes MZ port (RJ01036605, March 2023).
 * Both execute named event-command lists from $dataScenario. Nore loads the
 * compiled scenario/Scenario.json rather than data/Scenario.json; scenarioFolder
 * configures authoring sources, not the compiled runtime database location.
 * Use standard message/choice/speaker cache types so existing translations work.
 */
export class SabaSimpleScenarioTranslator extends ExternBaseTranslator {
    constructor() {
        super();
        this._scenarioDataPromise = null;
        this._scenarioCommandLists = new WeakSet();
    }

    getPluginName() {
        return 'Saba_SimpleScenario';
    }

    getPluginLabel() {
        return 'Saba SimpleScenario / Nore TES';
    }

    getPluginAliases() {
        return [this.getPluginName(), 'Nore_Tes'];
    }

    getCacheType() {
        return 'plugin_saba_simple_scenario';
    }

    enablePluginTranslation() {
        if (
            !window.Game_Interpreter ||
            !Game_Interpreter.prototype ||
            typeof Game_Interpreter.prototype.command101 !== 'function'
        ) {
            return false;
        }

        const original = Game_Interpreter.prototype.command101;
        const observeScenarioMessage = this.observeScenarioMessage.bind(this);

        Game_Interpreter.prototype.command101 = function () {
            try {
                observeScenarioMessage(this);
            } catch (error) {
                console.warn(
                    '[SabaSimpleScenarioTranslator] Failed to observe runtime scenario message',
                    error
                );
            }

            return original.apply(this, arguments);
        };

        return true;
    }

    observeScenarioMessage(interpreter) {
        const runtime = this.getRuntime();
        if (!runtime || !this.isRuntimeTranslationActive(runtime)) {
            return;
        }

        const commandList = Array.isArray(interpreter?._list) ? interpreter._list : null;
        if (!this.isScenarioCommandList(commandList)) {
            return;
        }

        const commandIndex = Number(interpreter?._index) || 0;
        const messageEntry = extractMessageEntryAt(commandList, commandIndex);
        if (!messageEntry || typeof messageEntry.text !== 'string' || !messageEntry.text.trim()) {
            return;
        }

        const normalizedSourceText = this.resolveMessageCacheSourceText({
            runtime,
            text: messageEntry.text,
            hasPortrait: !!messageEntry.hasPortrait,
            mode: 'runtime',
            command: messageEntry.command || null,
            cmdIndex: messageEntry.cmdIndex,
        });

        const sourceText =
            typeof normalizedSourceText === 'string' && normalizedSourceText.trim()
                ? normalizedSourceText
                : messageEntry.text;
        const messageType = messageEntry.hasPortrait ? 'message_portrait' : 'message';
        const cacheKey = runtime.getCacheKey(sourceText, messageType);
        runtime.trackCacheKeyUsage(cacheKey);
    }

    isScenarioCommandList(commandList) {
        if (!Array.isArray(commandList)) {
            return false;
        }

        if (this._scenarioCommandLists.has(commandList)) {
            return true;
        }

        this.registerScenarioCommandLists(window.$dataScenario);
        return this._scenarioCommandLists.has(commandList);
    }

    async buildScanEntries() {
        const scenarioData = await this.loadScenarioData();
        if (!scenarioData || typeof scenarioData !== 'object') {
            return [];
        }

        this.registerScenarioCommandLists(scenarioData);

        const entries = [];
        const scenarioIds = Object.keys(scenarioData);
        for (const scenarioId of scenarioIds) {
            const commandList = scenarioData[scenarioId];
            if (!Array.isArray(commandList)) {
                continue;
            }

            const scanned = collectEventCommandEntries(commandList);
            for (const item of scanned) {
                const text = typeof item?.value === 'string' ? item.value : '';
                if (!text.trim()) {
                    continue;
                }

                entries.push({
                    text,
                    cacheType: this.resolveEntryCacheType(item.type),
                    source: {
                        scope: 'scenario',
                        scenarioId,
                        cmdIndex: Number(item.cmdIndex) || 0,
                        type: String(item.type || ''),
                    },
                });
            }
        }

        return entries;
    }

    resolveEntryCacheType(entryType) {
        const type = String(entryType || '');

        if (
            type === 'message' ||
            type === 'message_portrait' ||
            type === 'choice' ||
            type === 'speaker' ||
            type === 'scroll_text' ||
            type === 'variable_value'
        ) {
            return type;
        }

        return this.getCacheType();
    }

    registerScenarioCommandLists(scenarioData) {
        if (!scenarioData || typeof scenarioData !== 'object') {
            return;
        }

        const scenarioIds = Object.keys(scenarioData);
        for (const scenarioId of scenarioIds) {
            const commandList = scenarioData[scenarioId];
            if (Array.isArray(commandList)) {
                this._scenarioCommandLists.add(commandList);
            }
        }
    }

    async loadScenarioData() {
        if (window.$dataScenario && typeof window.$dataScenario === 'object') {
            return window.$dataScenario;
        }

        if (this._scenarioDataPromise) {
            return this._scenarioDataPromise;
        }

        this._scenarioDataPromise = this.loadScenarioDataFromDataFile()
            .catch((error) => {
                console.warn(
                    '[SabaSimpleScenarioTranslator] Failed to load Scenario.json for scanning',
                    error
                );
                return null;
            })
            .finally(() => {
                this._scenarioDataPromise = null;
            });

        return this._scenarioDataPromise;
    }

    loadScenarioDataFromDataFile() {
        const dataManager = globalThis.DataManager;
        if (
            this.findPluginEntry('Nore_Tes')?.status &&
            typeof dataManager?.loadScenarioFile === 'function'
        ) {
            return this.loadScenarioDataViaDataManager(dataManager, 'loadScenarioFile');
        }
        if (this.findPluginEntry('Nore_Tes')?.status) return this.loadScenarioDataViaXhr();
        if (dataManager && typeof dataManager.loadDataFile === 'function') {
            return this.loadScenarioDataViaDataManager(dataManager);
        }

        return this.loadScenarioDataViaXhr();
    }

    loadScenarioDataViaDataManager(dataManager, method = 'loadDataFile') {
        return new Promise((resolve, reject) => {
            const tempName = `__cheatScenarioLoad_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
            const startedAt = Date.now();
            const timeoutMs = 15000;

            const cleanup = () => {
                try {
                    delete window[tempName];
                } catch {
                    window[tempName] = null;
                }
            };

            const checkLoaded = () => {
                const scenarioData = window[tempName];
                if (scenarioData && typeof scenarioData === 'object') {
                    cleanup();
                    resolve(scenarioData);
                    return;
                }

                const errors = Array.isArray(dataManager._errors) ? dataManager._errors : [];
                const errorIndex = errors.findIndex(
                    (error) => error?.name === tempName && error?.src === SCENARIO_FILE_NAME
                );

                if (errorIndex >= 0) {
                    errors.splice(errorIndex, 1);
                    cleanup();
                    reject(new Error(`Failed to load ${SCENARIO_FILE_NAME}`));
                    return;
                }

                if (Date.now() - startedAt >= timeoutMs) {
                    cleanup();
                    reject(new Error(`Timed out while loading ${SCENARIO_FILE_NAME}`));
                    return;
                }

                setTimeout(checkLoaded, 16);
            };

            try {
                dataManager[method](tempName, SCENARIO_FILE_NAME);
                checkLoaded();
            } catch (error) {
                cleanup();
                reject(error);
            }
        });
    }

    loadScenarioDataViaXhr() {
        return new Promise((resolve, reject) => {
            const xhr = new XMLHttpRequest();
            const folder = this.findPluginEntry('Nore_Tes')?.status ? 'scenario' : 'data';
            xhr.open('GET', `${folder}/${SCENARIO_FILE_NAME}`, true);
            xhr.onload = () => {
                if (xhr.status >= 200 && xhr.status < 300) {
                    try {
                        const parsed = parseJsonSafely(xhr.responseText);
                        if (!parsed || typeof parsed !== 'object')
                            throw new Error('Invalid scenario database');
                        resolve(parsed && typeof parsed === 'object' ? parsed : null);
                    } catch (error) {
                        reject(error);
                    }
                    return;
                }

                reject(new Error(`HTTP ${xhr.status}`));
            };
            xhr.onerror = () => reject(new Error('Network error'));
            xhr.send();
        });
    }
}
