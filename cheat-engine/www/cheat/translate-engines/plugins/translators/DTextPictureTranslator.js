import { PluginDisplayVariables } from '../PluginDisplayVariables.js';
import { readOriginalPluginEventLists } from './TranslatorHelpers.js';
import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { loadMapDataById } from '../../../js/translation-runtime/ObjectTranslationModalMethods.js';
import { TAG_BRACKET, TAG_STYLE, TAG_TYPE } from '../../ai-engine/constants.js';
import { withVariableDisplayContext } from '../../../js/translation-runtime/VariableDisplayContext.js';

/**
 * DTextPicture translator.
 *
 * Supported plugin versions:
 * - DTextPicture.js v1.6.1 (MV): runtime hook on Game_Screen#setDTextPicture,
 *   plus Game_Picture#updateDTextVariable for REAL_TIME refresh parity.
 * - v1.10.1 (MV), renamed 動的文字列ピクチャ生成プラグイン.js:
 *   same Game_Screen#setDTextPicture pipeline (Fallen Noble Ver1.07).
 * - DTextPicture.js v1.20.3 (MV): runtime hook on Game_Screen#setDTextPicture,
 *   plus Game_Picture#updateDTextVariable for REAL_TIME refresh parity.
 * - DTextPicture.js v1.20.5 (MV/MZ): runtime hook on Game_Screen#setDTextPicture,
 *   plus Game_Picture#updateDTextVariable for REAL_TIME refresh parity.
 * - DTextPicture.js v1.20.2 modified fork (MV): runtime hook on
 *   Game_Interpreter#pluginCommandDTextPicture (interpreter-local D_TEXT pipeline,
 *   no Game_Screen#setDTextPicture available).
 *
 * Notes:
 * - Mass-translation scanning reads D_TEXT command payloads from MV (356) and MZ (357)
 *   event commands in maps/common events.
 * - Runtime translation preserves originalValue for MV real-time refreshes;
 *   variable-derived captions are scanned from original event expressions.
 * - Runtime translation only mutates text payloads, never command tokens.
 */

function normalizeCommandName(value) {
    return String(value || '')
        .trim()
        .toUpperCase();
}

function addTagWithNumericParameter(tagSymbol, description) {
    return {
        description,
        type: TAG_TYPE.WITH_NUMERIC_PARAMETER,
        style: TAG_STYLE.ESCAPE,
        tagSymbol,
        bracket: TAG_BRACKET.SQUARE,
        requiredConsistency: true,
    };
}

function addTagWithCustomParameter(tagSymbol, description) {
    return {
        description,
        type: TAG_TYPE.WITH_CUSTOM_PARAMETER,
        style: TAG_STYLE.ESCAPE,
        tagSymbol,
        bracket: TAG_BRACKET.SQUARE,
        maskValue: true,
        requiredConsistency: true,
    };
}

const PLUGIN_TAGS = [
    ...['I', 'ITEM', 'WEAPON', 'ARMOR', 'SKILL', 'STATE'].map((symbol) =>
        addTagWithCustomParameter(
            symbol,
            'DTextPicture icon/database reference; supports nested variable escape arguments'
        )
    ),
    addTagWithNumericParameter('ITEM', 'Item information for item number (icon + name)'),
    addTagWithNumericParameter('WEAPON', 'Weapon information for weapon number (icon + name)'),
    addTagWithNumericParameter('ARMOR', 'Armor information for armor number (icon + name)'),
    addTagWithNumericParameter('SKILL', 'Skill information for skill number (icon + name)'),
    addTagWithNumericParameter('STATE', 'State information for state number (icon + name)'),
    addTagWithNumericParameter(
        'OC',
        'Outline color information for outline color number (icon + name)'
    ),
    addTagWithNumericParameter(
        'OW',
        'Outline width information for outline width number (icon + name)'
    ),
    addTagWithCustomParameter(
        'F',
        'Change font to specified style (b: bold, i: italic, n: normal)'
    ),
    addTagWithCustomParameter(
        'OC',
        'Change outline color to specified color (color name, rgb(), or color number)'
    ),
    addTagWithCustomParameter(
        'V',
        'Parameters [n,m] - The value of a variable padded with characters specified by m-digit parameters'
    ),
];

export class DTextPictureTranslator extends BasePluginTranslator {
    initialDelayBeforeEnablePluginTranslationMs = 1000;

    constructor() {
        super();
        this._scanPrepared = false;
        this.displayTexts = new PluginDisplayVariables(this);
        this._scanEntries = [];
        this._scanPromise = null;
    }

    getPluginName() {
        return 'DTextPicture';
    }

    getPluginAliases() {
        return ['DTextPicture', '動的文字列ピクチャ生成プラグイン'];
    }

    getPluginLabel() {
        return 'DTextPicture';
    }

    getCacheType() {
        return 'plugin_dtext';
    }

    enablePluginTranslation() {
        this.registerPluginCustomTags(PLUGIN_TAGS);

        const hasLegacyHookPoint =
            !!window.Game_Screen?.prototype &&
            typeof Game_Screen.prototype.setDTextPicture === 'function';
        const hasModifiedHookPoint =
            !!window.Game_Interpreter?.prototype &&
            typeof Game_Interpreter.prototype.pluginCommandDTextPicture === 'function';

        if (hasLegacyHookPoint) {
            this.installLegacySetDTextPictureHook();
            this.installMVPictureReuseHook();
            this.installMZCommandHook();
            // Legacy screen translation already receives the original command payload.
            this.installDTextRealTimeRefreshHook();
            this.installMZRefreshHook();
            this.installMZPictureReuseHook();
            return true;
        }

        if (hasModifiedHookPoint) {
            this.installModifiedInterpreterHook();
            return true;
        }

        return false;
    }

    installMVPictureReuseHook() {
        // MV creates a new Game_Picture on each showPicture call. Comparing inside
        // Game_Picture.show therefore cannot see the previous text picture.
        const prototype = window.Game_Screen?.prototype;
        if (
            window.Utils?.RPGMAKER_NAME !== 'MV' ||
            typeof prototype?.showPicture !== 'function' ||
            typeof prototype.picture !== 'function'
        )
            return;
        const original = prototype.showPicture;
        prototype.showPicture = function (pictureId, ...args) {
            const previous = this.picture(pictureId);
            const result = original.call(this, pictureId, ...args);
            const next = this.picture(pictureId);
            if (
                previous?._name &&
                previous.dTextInfo &&
                next?.dTextInfo &&
                equalDTextInfo(previous.dTextInfo, next.dTextInfo)
            )
                next._name = previous._name;
            return result;
        };
    }

    installMZPictureReuseHook() {
        const prototype = window.Game_Picture?.prototype;
        if (typeof prototype?.updateDText !== 'function' || typeof prototype?.show !== 'function')
            return;
        const parameters = this.findPluginEntry(this.getPluginName())?.parameters || {};
        if (Number(parameters.widthVariable) || Number(parameters.heightVariable)) return;
        const original = prototype.show;
        prototype.show = function (...args) {
            const previousInfo = this.dTextInfo;
            const previousText = this._dTextValue;
            const previousName = this._name;
            const previousScaleX = this._scaleX;
            const previousScaleY = this._scaleY;
            const result = original.apply(this, args);
            const info = this.dTextInfo;
            if (
                previousName &&
                previousInfo &&
                info &&
                previousText === this._dTextValue &&
                this._scaleX === previousScaleX &&
                this._scaleY === previousScaleY
            ) {
                const keys = Object.keys(info);
                if (
                    keys.length === Object.keys(previousInfo).length &&
                    keys.every((key) => info[key] === previousInfo[key])
                )
                    this._name = previousName;
            }
            return result;
        };
    }

    installMZRefreshHook() {
        const prototype = window.Game_Picture?.prototype;
        if (typeof prototype?.updateDText !== 'function' || prototype.__cheatDTextMZRefreshHook)
            return;
        const original = prototype.updateDText;
        const translator = this;
        prototype.updateDText = function (...args) {
            const info = this.dTextInfo;
            if (!info || typeof info.value !== 'string') return original.apply(this, args);
            const storedValue = info.value;
            const source = info.__cheatDTextSource ?? storedValue;
            info.value =
                (info.__cheatDTextPrefix || '') +
                translator.resolveRuntimeTranslation(
                    source,
                    translator.getRuntime(),
                    translator.getCacheType(),
                    {
                        requireRuntimeTranslationActive: true,
                        missValue: source,
                    }
                );
            try {
                return withVariableDisplayContext(() => original.apply(this, args));
            } finally {
                info.value = storedValue;
            }
        };
        Object.defineProperty(prototype, '__cheatDTextMZRefreshHook', { value: true });
    }

    installDTextRealTimeRefreshHook() {
        if (Game_Picture.prototype.__CHEAT_DTEXT_REAL_TIME_TRANSLATOR_HOOKED__) {
            return;
        }

        if (typeof Game_Picture.prototype.updateDTextVariable !== 'function') {
            return;
        }

        const original = Game_Picture.prototype.updateDTextVariable;
        const translator = this;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const getCacheType = this.getCacheType.bind(this);

        Game_Picture.prototype.updateDTextVariable = function () {
            const info = this.dTextInfo;
            const sourceValue = info?.originalValue;

            if (info && typeof info.originalValue === 'string' && info.originalValue) {
                const runtime = getRuntime();
                if (runtime && isRuntimeTranslationActive(runtime)) {
                    const lines = info.originalValue.split('\n');
                    let changed = false;
                    const translatedLines = lines.map((line) => {
                        if (!isUsableText(line)) return line;
                        const translated = resolveRuntimeTranslation(
                            line,
                            runtime,
                            getCacheType(),
                            { requireRuntimeTranslationActive: true, missValue: line }
                        );
                        if (translated !== line) changed = true;
                        return translated;
                    });
                    if (changed) {
                        info.originalValue = translatedLines.join('\n');
                    }
                }
            }

            try {
                return translator.displayTexts.withDisplay(() => original.apply(this, arguments));
            } finally {
                if (info && typeof sourceValue === 'string') info.originalValue = sourceValue;
            }
        };

        Object.defineProperty(
            Game_Picture.prototype,
            '__CHEAT_DTEXT_REAL_TIME_TRANSLATOR_HOOKED__',
            {
                value: true,
                configurable: true,
                enumerable: false,
                writable: false,
            }
        );
    }

    installMZCommandHook() {
        const manager = window.PluginManager;
        if (
            !manager ||
            typeof manager.callCommand !== 'function' ||
            manager.__cheatDTextRawCommandHook
        )
            return;
        const original = manager.callCommand;
        manager.callCommand = function (self, pluginName, commandName, args) {
            if (
                String(pluginName).split('/').pop().toLowerCase() !== 'dtextpicture' ||
                commandName !== 'dText' ||
                typeof args?.text !== 'string'
            ) {
                return original.apply(this, arguments);
            }
            const screen = window.$gameScreen;
            const previous = screen?.__cheatDTextRawSource;
            if (screen) screen.__cheatDTextRawSource = args.text;
            try {
                return original.call(this, self, pluginName, commandName, args);
            } finally {
                if (screen) {
                    if (previous === undefined) delete screen.__cheatDTextRawSource;
                    else screen.__cheatDTextRawSource = previous;
                }
            }
        };
        manager.__cheatDTextRawCommandHook = true;
    }

    installLegacySetDTextPictureHook() {
        const modern =
            typeof window.Game_Picture?.prototype.updateDText === 'function' &&
            typeof Game_Screen.prototype.getDTextPictureInfo === 'function';
        if (modern) {
            const getInfo = Game_Screen.prototype.getDTextPictureInfo;
            Game_Screen.prototype.getDTextPictureInfo = function (...args) {
                const info = getInfo.apply(this, args);
                const source = this.__cheatDTextPreparedSource;
                if (typeof source === 'string') {
                    const prefix =
                        info.value.slice(0, info.value.length - this.dTextValue.length) +
                        (this.dTextSize > 0 ? `\\fs[${this.dTextSize}]` : '');
                    info.__cheatDTextSource = source;
                    info.__cheatDTextPrefix = prefix;
                    info.value = prefix + source;
                }
                return info;
            };
        }
        const original = Game_Screen.prototype.setDTextPicture;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const getCacheType = this.getCacheType.bind(this);
        const translator = this;

        Game_Screen.prototype.setDTextPicture = function (value, size) {
            const runtime = getRuntime();
            if (modern) {
                this.__cheatDTextPreparedSource = this.__cheatDTextRawSource ?? value;
                return original.apply(this, arguments);
            }
            if (
                !this.__cheatDTextSourceTranslated &&
                runtime &&
                isRuntimeTranslationActive(runtime)
            ) {
                arguments[0] = resolveRuntimeTranslation(value, runtime, getCacheType(), {
                    missValue: value,
                    requireRuntimeTranslationActive: true,
                });
            }

            const sourceOriginal = this.dTextOriginal || '';
            const result = translator.displayTexts.withDisplay(() =>
                original.apply(this, arguments)
            );
            // Native MV stores its argument for real-time updates. Keep the source,
            // while dTextValue contains only the presentation result.
            if (typeof this.dTextOriginal === 'string')
                this.dTextOriginal = sourceOriginal + value + '\n';
            return result;
        };
    }

    installModifiedInterpreterHook() {
        const original = Game_Interpreter.prototype.pluginCommandDTextPicture;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const buildTranslatedModifiedDTextArgs = this.buildTranslatedModifiedDTextArgs.bind(this);

        Game_Interpreter.prototype.pluginCommandDTextPicture = function (command, args) {
            const runtime = getRuntime();
            if (
                runtime &&
                isRuntimeTranslationActive(runtime) &&
                normalizeCommandName(command) === 'D_TEXT' &&
                Array.isArray(args) &&
                args.length > 0
            ) {
                const translatedArgs = buildTranslatedModifiedDTextArgs(args, runtime);
                if (translatedArgs) {
                    arguments[1] = translatedArgs;
                }
            }

            const screen = window.$gameScreen;
            const previous = screen?.__cheatDTextSourceTranslated;
            if (screen && normalizeCommandName(command) === 'D_TEXT')
                screen.__cheatDTextSourceTranslated = true;
            try {
                return original.apply(this, arguments);
            } finally {
                if (screen) screen.__cheatDTextSourceTranslated = previous;
            }
        };
    }

    buildTranslatedModifiedDTextArgs(args, runtime) {
        const workingArgs = args.slice();
        let trailingSizeToken = null;

        if (workingArgs.length > 1) {
            const lastToken = String(workingArgs[workingArgs.length - 1] || '');
            if (/^[+-]?\d+$/.test(lastToken)) {
                trailingSizeToken = workingArgs.pop();
            }
        }

        const sourceText = workingArgs.join(' ');
        if (!this.isUsableText(sourceText)) {
            return null;
        }

        const translatedText = this.resolveRuntimeTranslation(
            sourceText,
            runtime,
            this.getCacheType(),
            {
                missValue: sourceText,
                requireRuntimeTranslationActive: true,
            }
        );

        if (translatedText === sourceText) {
            return null;
        }

        const translatedArgs = [String(translatedText)];
        if (trailingSizeToken !== null) {
            translatedArgs.push(trailingSizeToken);
        }
        return translatedArgs;
    }

    async precomputeCounts() {
        if (this._scanPrepared) {
            return;
        }

        if (this._scanPromise) {
            return this._scanPromise;
        }

        this._scanPromise = this.buildScanEntries()
            .then((entries) => {
                this._scanEntries = Array.isArray(entries) ? entries : [];
                this._scanPrepared = true;
            })
            .catch((error) => {
                console.warn('[DTextPictureTranslator] Scan failed', error);
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    async buildScanEntries() {
        const entries = [];
        for (const list of await readOriginalPluginEventLists())
            this.collectDTextCommandsFromList(list, { scope: 'originalEvent' }, entries);
        for (const entry of entries) this.displayTexts.collectDisplayReferences(entry.text);
        await this.displayTexts.buildCatalog();
        for (const entry of this.displayTexts.entries.values())
            entries.push({ ...entry, cacheType: entry.cacheType || this.getCacheType() });
        return entries;
    }

    collectCommonEventEntries(output) {
        if (!Array.isArray(window.$dataCommonEvents)) {
            return;
        }

        for (let commonEventId = 0; commonEventId < $dataCommonEvents.length; commonEventId++) {
            const commonEvent = $dataCommonEvents[commonEventId];
            if (!commonEvent || !Array.isArray(commonEvent.list)) {
                continue;
            }

            this.collectDTextCommandsFromList(
                commonEvent.list,
                {
                    scope: 'commonEvent',
                    commonEventId,
                },
                output
            );
        }
    }

    async collectMapEntries(output) {
        const mapInfos = Array.isArray(window.$dataMapInfos) ? window.$dataMapInfos : [];
        for (const mapInfo of mapInfos) {
            const mapId = Number(mapInfo?.id);
            if (!mapId) {
                continue;
            }

            try {
                const mapData = await loadMapDataById(mapId);
                if (!mapData || !Array.isArray(mapData.events)) {
                    continue;
                }

                this.collectMapEventEntries(mapData.events, mapId, output);
            } catch (error) {
                console.warn(
                    `[DTextPictureTranslator] Failed to scan map ${mapId} for DTextPicture commands`,
                    error
                );
            }
        }
    }

    collectMapEventEntries(events, mapId, output) {
        for (let eventIdx = 0; eventIdx < events.length; eventIdx++) {
            const event = events[eventIdx];
            if (!event || !Array.isArray(event.pages)) {
                continue;
            }

            for (let pageIdx = 0; pageIdx < event.pages.length; pageIdx++) {
                const page = event.pages[pageIdx];
                if (!page || !Array.isArray(page.list)) {
                    continue;
                }

                this.collectDTextCommandsFromList(
                    page.list,
                    {
                        scope: 'mapEvent',
                        mapId,
                        eventIdx,
                        pageIdx,
                    },
                    output
                );
            }
        }
    }

    collectDTextCommandsFromList(list, baseMeta, output) {
        if (!Array.isArray(list) || !Array.isArray(output)) {
            return;
        }

        for (let cmdIdx = 0; cmdIdx < list.length; cmdIdx++) {
            const cmd = list[cmdIdx];
            if (!cmd) {
                continue;
            }

            const entry = this.extractDTextEntry(cmd);
            if (!entry || !this.isUsableText(entry.text)) {
                continue;
            }

            output.push({
                text: entry.text,
                commandName: entry.commandName,
                engine: entry.engine,
                source: {
                    ...baseMeta,
                    cmdIdx,
                },
            });
        }
    }

    extractDTextEntry(cmd) {
        const commandCode = Number(cmd?.code);
        if (commandCode === 357) {
            return this.extractMZDTextEntry(cmd);
        }

        if (commandCode === 356) {
            return this.extractMVDTextEntry(cmd);
        }

        return null;
    }

    extractMZDTextEntry(cmd) {
        const parameters = Array.isArray(cmd.parameters) ? cmd.parameters : [];
        const pluginName = String(parameters[0] || '').trim();
        const commandName = String(parameters[1] || '').trim();
        const args = parameters[3] && typeof parameters[3] === 'object' ? parameters[3] : null;
        const text = args && typeof args.text === 'string' ? args.text : '';

        if (pluginName.split('/').pop().toLowerCase() !== 'dtextpicture') {
            return null;
        }

        if (commandName !== 'dText') {
            return null;
        }

        if (!this.isUsableText(text)) {
            return null;
        }

        return {
            text,
            commandName,
            engine: 'MZ',
        };
    }

    extractMVDTextEntry(cmd) {
        const commandLine =
            Array.isArray(cmd.parameters) && typeof cmd.parameters[0] === 'string'
                ? cmd.parameters[0]
                : '';

        return this.parseMVDTextCommandLine(commandLine);
    }

    parseMVDTextCommandLine(commandLine) {
        const line = String(commandLine || '');
        if (!line.trim()) {
            return null;
        }

        const firstSpaceIndex = line.indexOf(' ');
        const commandToken = firstSpaceIndex >= 0 ? line.slice(0, firstSpaceIndex) : line;
        if (normalizeCommandName(commandToken) !== 'D_TEXT') {
            return null;
        }

        // Remove exactly one ASCII separator between command token and value.
        // Any additional leading spaces (including full-width spaces) are part of
        // the text payload and must be preserved in cache keys.
        let textWithArgs = firstSpaceIndex >= 0 ? line.slice(firstSpaceIndex + 1) : '';

        // Keep legacy behavior: trailing numeric argument is treated as size,
        // but do it without trimming leading text spacing.
        const lastSeparatorIndex = textWithArgs.lastIndexOf(' ');
        if (lastSeparatorIndex > 0) {
            const trailingToken = textWithArgs.slice(lastSeparatorIndex + 1);
            if (/^[+-]?\d+$/.test(trailingToken)) {
                textWithArgs = textWithArgs.slice(0, lastSeparatorIndex);
            }
        }

        if (!textWithArgs) {
            return null;
        }

        return {
            text: textWithArgs,
            commandName: 'D_TEXT',
            engine: 'MV',
        };
    }

    buildUniquePendingItems(runtime) {
        if (this.displayTexts.templates.length) this.displayTexts.prepareDynamicValueTag(runtime);
        const byCacheKey = new Map();

        for (const entry of this._scanEntries) {
            const text = typeof entry.text === 'string' ? entry.text : '';
            if (!this.isUsableText(text)) {
                continue;
            }

            const cacheType = entry.cacheType || this.getCacheType();
            const cacheKey = runtime.getCacheKey(text, cacheType);
            if (!byCacheKey.has(cacheKey)) {
                byCacheKey.set(cacheKey, {
                    type: cacheType,
                    id: `plugin_dtext_${byCacheKey.size}`,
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

/** Native MV info fields contain primitive values and a variable-ID array. */
export function equalDTextInfo(previous, next) {
    const keys = Object.keys(next);
    if (keys.length !== Object.keys(previous).length) return false;
    return keys.every((key) => {
        const a = previous[key],
            b = next[key];
        return Array.isArray(a) && Array.isArray(b)
            ? a.length === b.length && a.every((value, index) => value === b[index])
            : a === b;
    });
}
