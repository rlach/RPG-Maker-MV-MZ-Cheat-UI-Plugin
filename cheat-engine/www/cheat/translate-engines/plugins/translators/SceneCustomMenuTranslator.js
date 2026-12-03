import { DisplayVariableCatalogTranslator } from '../DisplayVariableCatalogTranslator.js';
import {
    collectScriptVariableAssignments,
    collectScriptDisplayVariableIds,
} from '../ScriptVariableAssignments.js';
import { extractJavaScriptTextCatalog } from './JavaScriptTextCatalog.js';
import { parseJsonSafely, readOriginalPluginParameters } from './TranslatorHelpers.js';

function normalizeCacheSourceText(value) {
    return typeof value === 'string' ? value : '';
}

/**
 * Extract translatable entries from a single command object.
 * @param {object} cmd
 * @param {object} source
 * @param {number} cmdIdx
 * @returns {Array}
 */
function extractCommandEntries(cmd, source, cmdIdx) {
    const entries = [];
    const cmdText = normalizeCacheSourceText(cmd.Text);
    if (cmdText) {
        entries.push({ text: cmdText, kind: 'commandText', source: { ...source, cmdIdx } });
    }
    const helpText = normalizeCacheSourceText(cmd.HelpText);
    if (helpText) {
        entries.push({ text: helpText, kind: 'helpText', source: { ...source, cmdIdx } });
    }
    return entries;
}

/**
 * Extract translatable entries from a single window object.
 * @param {object} win
 * @param {string} sceneId
 * @param {number} winIdx
 * @returns {Array}
 */
function extractWindowEntries(win, sceneId, winIdx) {
    const entries = [];
    const source = { sceneId, winIdx };

    const commonHelpText = normalizeCacheSourceText(win.CommonHelpText);
    if (commonHelpText) {
        entries.push({ text: commonHelpText, kind: 'commonHelpText', source });
    }

    const commandList = parseJsonSafely(win.CommandList, null);
    if (Array.isArray(commandList)) {
        for (let cmdIdx = 0; cmdIdx < commandList.length; cmdIdx++) {
            const cmd = parseJsonSafely(commandList[cmdIdx], null);
            if (cmd) {
                entries.push(...extractCommandEntries(cmd, source, cmdIdx));
            }
        }
    }

    for (const field of ['ItemDrawScript', 'ItemDrawMultiLineScript']) {
        const script = parseJsonSafely(win[field], win[field]);
        if (!script) continue;
        const sourceText = Array.isArray(script) ? script.join('\n') : script;
        const catalog = extractJavaScriptTextCatalog(sourceText);
        for (const entry of catalog.entries) {
            entries.push({ ...entry, kind: 'itemDrawScriptText', source });
        }
    }

    return entries;
}

/**
 * Extract translatable entries from a single scene object.
 * @param {object} scene
 * @returns {Array}
 */
function extractSceneEntries(scene) {
    const entries = [];
    const sceneId = scene.Id.trim();
    const windowList = parseJsonSafely(scene.WindowList, null);
    if (!Array.isArray(windowList)) {
        return entries;
    }
    for (let winIdx = 0; winIdx < windowList.length; winIdx++) {
        const win = parseJsonSafely(windowList[winIdx]);
        if (win) {
            entries.push(...extractWindowEntries(win, sceneId, winIdx));
        }
    }
    return entries;
}

/**
 * Triacontane SceneCustomMenu MV/MZ, including 1.26.4 (RJ01260762) and 1.27.0 (RJ01547841).
 * Display scripts are parsed as syntax and translated after evaluation; executable
 * ItemDrawScript data and interpolation expressions are never rewritten.
 * Preserve original actor-name metadata keys in data-list filters, while keeping
 * localized display names and authored gallery unlock conditions unchanged.
 */
export class SceneCustomMenuTranslator extends DisplayVariableCatalogTranslator {
    constructor() {
        super();
        this._scanPrepared = false;
        this._scanEntries = [];
        this._scanPromise = null;
        this._actorSourceNames = new Map();
    }

    getSourcePluginNames() {
        return [];
    }
    shouldScanEventData() {
        return this.displayVariables.size > 0;
    }

    collectMapTexts() {}

    collectCommandTexts(list = []) {
        this.assignments.push(...collectScriptVariableAssignments(list));
        for (const command of list || []) {
            if (command.code === 122) this.assignments.push(command.parameters);
        }
    }

    async collectAdditionalTexts() {
        await this.collectVariableTexts();
    }

    getPluginName() {
        return 'SceneCustomMenu';
    }

    getPluginLabel() {
        return 'SceneCustomMenu';
    }

    getCacheType() {
        return 'plugin_scene_custom_menu';
    }

    _loadActorSourceNames() {
        this._actorNamesPromise ??= (async () => {
            const response = await fetch('data/Actors.json');
            if (!response.ok) throw new Error('Cannot read original actor identities');
            for (const actor of await response.json()) {
                if (actor) this._actorSourceNames.set(actor.id, actor.name);
            }
        })();
        return this._actorNamesPromise;
    }

    _installDataListIdentityHooks(proto) {
        if (!proto || proto.__CHEAT_SCENE_CUSTOM_MENU_IDENTITY_PATCHED__) return;
        if (typeof proto.isVisible !== 'function' || typeof proto.isEnabledSub !== 'function')
            return;
        const visible = proto.isVisible;
        const translator = this;
        proto.isVisible = function (item, ...args) {
            // Some galleries index note metadata by the selected database actor's
            // name. A display translation must never change that lookup identity.
            const match =
                /item\.meta\[\s*(?:\$gameVariables\.value|v)\(\s*(\d+)\s*\)\.name\s*\]/.exec(
                    this._data?.FilterScript || ''
                );
            const variableId = match ? Number(match[1]) : 0;
            const stored = match ? window.$gameVariables?.value(variableId) : null;
            // Selection refreshes dependent windows before updateIndexVariable.
            // On returning from a scene the saved variable can still reference
            // the previously selected actor. Resolve the live list selection.
            let selected = stored;
            this._windowMap?.forEach((win) => {
                if (Number(win._data?.ItemVariableId) === variableId && variableId) {
                    selected = win.getItem(win.index()) || selected;
                }
            });
            const sourceName =
                translator._actorSourceNames.get(selected?.id) ||
                selected?._translateOriginal?.name ||
                window.$dataActors?.[selected?.id]?._translateOriginal?.name;
            if (!item?.meta || typeof sourceName !== 'string')
                return visible.call(this, item, ...args);
            const view = new Proxy(selected, {
                get(target, key, receiver) {
                    return key === 'name' ? sourceName : Reflect.get(target, key, receiver);
                },
            });
            const variables = window.$gameVariables;
            const value = variables.value;
            variables.value = function (id) {
                return Number(id) === variableId ? view : value.apply(this, arguments);
            };
            try {
                // MV passes a pre-bound v helper as well as permitting direct
                // $gameVariables access in authored expressions.
                return visible.call(this, item, variables.value.bind(variables), ...args.slice(1));
            } finally {
                variables.value = value;
            }
        };
        const enabled = proto.isEnabledSub;
        proto.isEnabledSub = function (item, ...args) {
            // Empty galleries have no current record. Do not execute item.meta
            // conditions for them, and never manufacture an unlocked entry.
            return item == null ? false : enabled.call(this, item, ...args);
        };
        Object.defineProperty(proto, '__CHEAT_SCENE_CUSTOM_MENU_IDENTITY_PATCHED__', {
            value: true,
        });
    }

    _resolveWindowCustomMenuCommand() {
        const windowClass = window.Window_CustomMenuCommand;
        if (windowClass?.prototype) {
            return windowClass;
        }

        // Some plugin builds keep classes as global const bindings rather than
        // attaching them to window.
        try {
            const globalClass = window.eval(
                'typeof Window_CustomMenuCommand !== "undefined" ? Window_CustomMenuCommand : null'
            );
            if (globalClass?.prototype) {
                return globalClass;
            }
        } catch (error) {
            console.warn(
                '[SceneCustomMenuTranslator] Failed to resolve Window_CustomMenuCommand',
                error
            );
        }

        return null;
    }

    _installCommandWindowHooks(target) {
        if (!target) return false;
        this._drawTargets ??= new WeakSet();
        if (this._drawTargets.has(target)) return true;
        this._drawTargets.add(target);
        if (typeof target.convertEscapeCharacters === 'function') {
            const original = target.convertEscapeCharacters;
            const translator = this;
            target.convertEscapeCharacters = function (...args) {
                // Resolve display variables only after the engine expands them.
                // Stored values remain available to event conditions unchanged.
                return translator.resolveText(original.apply(this, args), translator.getRuntime());
            };
        }
        for (const method of ['drawText', 'drawTextEx', 'textWidth', 'textSizeEx']) {
            if (typeof target[method] === 'function') this.hookDrawing(target, method);
        }
        if (typeof target.findHelpText === 'function') {
            const original = target.findHelpText;
            const translator = this;
            target.findHelpText = function (...args) {
                return translator.resolveText(original.apply(this, args), translator.getRuntime());
            };
        }
        return true;
    }

    _installCommandWindowInstanceHooks(windowInstance) {
        return this._installCommandWindowHooks(windowInstance);
    }

    _patchSceneInstanceCommandWindows(scene) {
        if (!scene || typeof scene !== 'object') {
            return;
        }

        const maybePatchWindow = (value) => {
            if (!value || typeof value !== 'object') {
                return;
            }

            if (
                typeof value.drawItemSub === 'function' ||
                typeof value.findHelpText === 'function'
            ) {
                this._installCommandWindowInstanceHooks(value);
                this._installCommandWindowHooks(Object.getPrototypeOf(value));
            }
        };

        for (const value of Object.values(scene)) {
            maybePatchWindow(value);
        }

        if (scene._customWindowMap && typeof scene._customWindowMap.forEach === 'function') {
            scene._customWindowMap.forEach((windowInstance) => {
                maybePatchWindow(windowInstance);
            });
        }
    }

    _patchCustomMenuSceneClass(sceneClass) {
        if (!sceneClass?.prototype) {
            return;
        }

        const sceneProto = sceneClass.prototype;
        if (sceneProto.__CHEAT_SCENE_CUSTOM_MENU_SCENE_PATCHED__) {
            return;
        }

        const patchSceneInstance = (scene) => this._patchSceneInstanceCommandWindows(scene);
        if (typeof sceneProto.createCustomWindowInstance === 'function') {
            const originalCreateCustomWindowInstance = sceneProto.createCustomWindowInstance;
            sceneProto.createCustomWindowInstance = function (...args) {
                const windowInstance = originalCreateCustomWindowInstance.apply(this, args);
                try {
                    patchSceneInstance(this);
                } catch (error) {
                    console.warn(
                        '[SceneCustomMenuTranslator] Failed to patch window instance after creation',
                        error
                    );
                }
                return windowInstance;
            };
        }

        for (const methodName of ['create', 'start']) {
            if (typeof sceneProto[methodName] !== 'function') {
                continue;
            }

            const originalMethod = sceneProto[methodName];
            sceneProto[methodName] = function (...args) {
                const result = originalMethod.apply(this, args);
                try {
                    patchSceneInstance(this);
                } catch (error) {
                    console.warn(
                        '[SceneCustomMenuTranslator] Failed to patch scene command windows',
                        error
                    );
                }
                return result;
            };
        }

        Object.defineProperty(sceneProto, '__CHEAT_SCENE_CUSTOM_MENU_SCENE_PATCHED__', {
            value: true,
            configurable: true,
            enumerable: false,
            writable: false,
        });
    }

    _hookSceneManagerFactory() {
        const sceneManager = window.SceneManager;
        if (typeof sceneManager?.createCustomMenuClass !== 'function') {
            return false;
        }

        if (sceneManager.__CHEAT_SCENE_CUSTOM_MENU_FACTORY_PATCHED__) {
            return true;
        }

        const patchSceneClass = (sceneClass) => this._patchCustomMenuSceneClass(sceneClass);
        const originalCreateCustomMenuClass = sceneManager.createCustomMenuClass;
        sceneManager.createCustomMenuClass = function (...args) {
            const sceneClass = originalCreateCustomMenuClass.apply(this, args);
            try {
                patchSceneClass(sceneClass);
            } catch (error) {
                console.warn(
                    '[SceneCustomMenuTranslator] Failed to patch custom menu scene class',
                    error
                );
            }
            return sceneClass;
        };

        Object.defineProperty(sceneManager, '__CHEAT_SCENE_CUSTOM_MENU_FACTORY_PATCHED__', {
            value: true,
            configurable: true,
            enumerable: false,
            writable: false,
        });
        return true;
    }

    enablePluginTranslation() {
        let enabled = false;
        this._installDataListIdentityHooks(window.Window_CustomMenuDataList?.prototype);
        // Identity repair must work before the first mass-translation scan.
        this._loadActorSourceNames().catch((error) =>
            console.warn('[SceneCustomMenuTranslator] Cannot load actor identities', error)
        );

        const WindowCustomMenuCommand = this._resolveWindowCustomMenuCommand();
        if (WindowCustomMenuCommand?.prototype) {
            enabled = this._installCommandWindowHooks(WindowCustomMenuCommand.prototype) || enabled;
        }

        enabled = this._hookSceneManagerFactory() || enabled;

        if (!enabled) {
            console.log(
                '[SceneCustomMenuTranslator] Failed to hook SceneCustomMenu runtime; translation cannot be enabled'
            );
        }

        if (this._pluginDetected)
            this.precomputeCounts().catch((error) =>
                console.error('[SceneCustomMenuTranslator] Catalog scan failed', error)
            );
        return enabled;
    }

    async precomputeCounts() {
        if (this._scanPrepared) {
            return;
        }

        if (this._scanPromise) {
            return this._scanPromise;
        }

        this._scanPromise = this.buildScanEntries()
            .then(async (entries) => {
                this._scanEntries = Array.isArray(entries) ? entries : [];
                for (const entry of this._scanEntries) {
                    this.entries.set(entry.text, entry);
                    this.collectDisplayReferences(entry.text);
                }
                await super.buildCatalog();
                this._scanPrepared = true;
            })
            .catch((error) => {
                console.warn('[SceneCustomMenuTranslator] Scan failed', error);
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    async buildScanEntries() {
        const params = await readOriginalPluginParameters([this.getPluginName()]);
        await this._loadActorSourceNames();
        const entries = [];
        const fields = new Set();

        for (let sceneIdx = 1; sceneIdx <= 20; sceneIdx++) {
            const scene = /** @type {any} */ (parseJsonSafely(params[`Scene${sceneIdx}`], null));
            if (scene && typeof scene.Id === 'string' && scene.Id.trim()) {
                entries.push(...extractSceneEntries(scene));
                for (const rawWindow of parseJsonSafely(scene.WindowList, [])) {
                    const win = parseJsonSafely(rawWindow, {});
                    const scriptFields = ['ItemDrawScript', 'ItemDrawMultiLineScript'];
                    for (const field of scriptFields) {
                        const payload = parseJsonSafely(win[field], win[field]);
                        if (!payload) continue;
                        const script = Array.isArray(payload) ? payload.join('\n') : payload;
                        for (const id of collectScriptDisplayVariableIds(script))
                            this.displayVariables.add(id);
                        for (const match of script.matchAll(/item\.meta\[['"]([^'"]+)['"]\]/g)) {
                            fields.add(match[1]);
                        }
                        for (const match of script.matchAll(/\bdrawNoteText\(['"]([^'"]+)['"]/g)) {
                            fields.add(match[1]);
                        }
                    }
                }
            }
        }

        // Metadata used by presentation scripts is display text, while other
        // note fields can be identifiers or executable conditions.
        if (fields.size) {
            for (const database of ['Actors', 'Items', 'Weapons', 'Armors']) {
                const response = await fetch(`data/${database}.json`);
                if (!response.ok) throw new Error(`Cannot read ${database}: ${response.status}`);
                for (const item of await response.json()) {
                    for (const match of (item?.note || '').matchAll(/<([^:<>]+):([^<>]*)>/g)) {
                        if (fields.has(match[1]) && match[2].trim()) {
                            entries.push({
                                text: match[2].trim(),
                                kind: 'metadataText',
                                source: { database, id: item.id },
                            });
                        }
                    }
                }
            }
        }

        return entries;
    }

    buildUniquePendingItems(runtime) {
        const byCacheKey = new Map();

        for (const entry of this.entries.values()) {
            const text = typeof entry.text === 'string' ? entry.text : '';
            if (!text) {
                continue;
            }

            const cacheKey = runtime.getCacheKey(text, this.getCacheType());
            if (!byCacheKey.has(cacheKey)) {
                byCacheKey.set(cacheKey, {
                    type: this.getCacheType(),
                    id: `plugin_scene_custom_menu_${byCacheKey.size}`,
                    value: text,
                    cacheKey,
                });
            }
        }

        return Array.from(byCacheKey.values());
    }

    collectUntranslated({ runtime }) {
        if (!runtime) {
            return [];
        }

        this.prepareDynamicValueTag(runtime);
        const items = this.buildUniquePendingItems(runtime);
        return items.filter((item) => !runtime.hasUsableCacheValue(item.cacheKey));
    }

    getCachedCountsSync({ runtime }) {
        if (!runtime) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        const items = this.buildUniquePendingItems(runtime);
        const totalStrings = items.length;
        const leftStrings = items.filter(
            (item) => !runtime.hasUsableCacheValue(item.cacheKey)
        ).length;

        return {
            total: totalStrings,
            left: leftStrings,
            totalStrings,
            leftStrings,
        };
    }
}
