import { DisplayVariableCatalogTranslator } from '../DisplayVariableCatalogTranslator.js';
import {
    collectScriptVariableAssignments,
    collectScriptDisplayVariableIds,
} from '../ScriptVariableAssignments.js';
import { extractJavaScriptTextCatalog } from './JavaScriptTextCatalog.js';
import {
    defineHookFlag,
    parseJsonSafely,
    readOriginalPluginEventLists,
    readOriginalPluginJson,
    readOriginalPluginParameters,
} from './TranslatorHelpers.js';
import { TAG_BRACKET, TAG_STYLE, TAG_TYPE } from '../../ai-engine/constants.js';

const VARIABLE_UPDATER_BODY_FIELDS = ['bust', 'hip', 'lip', 'pussy'];
const COLOR_DECORATION = String.raw`(?:\\{1,2}|${String.fromCharCode(27)})C\[\d+\]`;
const DISPLAY_DECORATION = new RegExp(
    String.raw`^(\s*(?:${COLOR_DECORATION}\s*)*)([\s\S]*?)(\s*(?:${COLOR_DECORATION}\s*)*)$`,
    'i'
);
const VARIABLE_UPDATER_RELATION_FIELDS = [
    ...VARIABLE_UPDATER_BODY_FIELDS,
    'page2Title',
    'favorite',
    'first',
    'best',
    'worst',
];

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
        return false;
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
        if (!globalThis.window || !this.findPluginEntry('VariableAutoUpdater')?.status) return;

        const data = await readOriginalPluginJson('Hstatus');
        const goals = Object.values(data.goalData ?? {}).flat();
        this._goalDisplayAliases = new Map();
        for (const value of goals) {
            if (!this.isUsableText(value)) continue;
            const source = value.replace(/\r\n?/g, '\n').trim();
            if (source.includes('\n')) {
                this._goalDisplayAliases.set(source.replace(/\n/g, '\n　　　'), source);
            }
        }
        const sources = [
            ...Object.values(data.bodyData ?? {}).flatMap((row) =>
                VARIABLE_UPDATER_BODY_FIELDS.map((field) => row[field])
            ),
            ...Object.values(data.relationData ?? {}).flatMap((row) =>
                VARIABLE_UPDATER_RELATION_FIELDS.map((field) => row[field])
            ),
            ...goals,
            ...Object.values(data.templateList ?? {}).map((row) => row.text),
        ];
        if (this.findPluginEntry('RandomNPCBehavior')?.status) {
            const random = await readOriginalPluginJson('RandomNPC_BodyTexts');
            for (const row of Object.values(random)) {
                for (const variant of [row.normal, row.pregnancy])
                    for (const field of VARIABLE_UPDATER_BODY_FIELDS)
                        sources.push(variant?.[field]);
            }
        }
        this._externalVariableSources = new Set();
        for (const value of sources.flat()) {
            if (!this.isUsableText(value)) continue;
            const text = value.replace(/\r\n?/g, '\n').trim();
            this.entries.set(text, { text });
            this._externalVariableSources.add(text);
        }
    }

    resolveText(text, runtime, depth = 0, allowFragments = true) {
        if (this.isUsableText(text) && this.isRuntimeTranslationActive(runtime)) {
            const [, prefix, source, suffix] = DISPLAY_DECORATION.exec(text);
            for (const [display, canonical] of this._goalDisplayAliases ?? []) {
                if (!source.endsWith(display)) continue;
                const heading = source.slice(0, -display.length);
                const normalized = heading + canonical;
                const translated = super.resolveText(normalized, runtime, depth, allowFragments);
                const goal = super.resolveText(canonical, runtime, depth, false);
                if (goal === canonical) break;
                const formatted = goal.replace(/\n/g, '\n　　　');
                return (
                    prefix +
                    (translated.includes(goal)
                        ? translated.replace(goal, () => formatted)
                        : translated.endsWith(canonical)
                          ? translated.slice(0, -canonical.length) + formatted
                          : translated) +
                    suffix
                );
            }
            if ((prefix || suffix) && this.entries.has(source)) {
                const translated = super.resolveText(source, runtime, depth, false);
                return prefix + translated + suffix;
            }
        }
        return super.resolveText(text, runtime, depth, allowFragments);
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
            target.convertEscapeCharacters = function (text, ...args) {
                const runtime = translator.getRuntime();
                const variables = window.$gameVariables;
                const readSource = variables?._translateOriginalValue;
                if (
                    typeof text === 'string' &&
                    typeof readSource === 'function' &&
                    translator._externalVariableSources?.size &&
                    translator.isRuntimeTranslationActive(runtime)
                ) {
                    text = text.replace(/(\\+)v\[(\d+)\]/gi, (token, escapes, id) => {
                        if (escapes.length % 2 === 0) return token;
                        const source = readSource.call(variables, Number(id));
                        const canonical =
                            typeof source === 'string' && DISPLAY_DECORATION.exec(source)[2];
                        if (!translator._externalVariableSources.has(canonical)) return token;
                        const translated = translator.resolveText(source, runtime, 0, false);
                        return translated === source ? token : escapes.slice(1) + translated;
                    });
                }
                // Other display values can still be resolved after native expansion.
                return translator.resolveText(original.call(this, text, ...args), runtime);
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

        defineHookFlag(sceneProto, '__CHEAT_SCENE_CUSTOM_MENU_SCENE_PATCHED__');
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

        defineHookFlag(sceneManager, '__CHEAT_SCENE_CUSTOM_MENU_FACTORY_PATCHED__');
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
        if (enabled && this.findPluginEntry('HstatusColor')?.status) {
            this.registerPluginCustomTags([
                {
                    tagSymbol: 'VC',
                    description: 'Colored variable value',
                    style: TAG_STYLE.ESCAPE,
                    bracket: TAG_BRACKET.SQUARE,
                    type: TAG_TYPE.WITH_CUSTOM_PARAMETER,
                    requiredConsistency: true,
                    maskValue: true,
                },
            ]);
        }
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
                if (this.displayVariables.size) {
                    for (const list of await readOriginalPluginEventLists())
                        this.collectCommandTexts(list);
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
        return this.collectUntranslatedFromPending(runtime, this.buildUniquePendingItems(runtime));
    }

    getCachedCountsSync({ runtime }) {
        if (!runtime) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        return this.countCachedFromPending(runtime, this.buildUniquePendingItems(runtime));
    }
}
