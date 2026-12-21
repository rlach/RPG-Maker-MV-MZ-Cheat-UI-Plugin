/**
 * RecollectionModeMZTranslator
 *
 * Translator for RecollectionModeMZ.js v1.0.0 and the d_586735 dynamic common-event title variant
 * Target engine: MZ
 *
 * RecollectionModeMZ stores most user-facing strings in plugin parameters,
 * plus recollection entry titles loaded from the plugin's JSON data file.
 *
 * Runtime integration:
 * - Window_TitleCommand.addCommand: translates the recollection title command label.
 * - Window_RecollectionCommand.addCommand: translates selection command labels when present.
 * - Window_RecList.drawItem: translates recollection title and locked display text.
 */

import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import {
    defineHookFlag,
    parseJsonSafely,
    readOriginalPluginParameters,
} from './TranslatorHelpers.js';

const CACHE_TYPE = 'plugin_recollection_mode_mz';

const PARAM_TITLE_ENTRY = 'recModeSelectWindowRecoTitle';
const PARAM_SELECT_RECOLLECTION = 'recModeSelectWindowSelectReco';
const PARAM_SELECT_CG = 'recModeSelectWindowSelectCg';
const PARAM_SELECT_BACK = 'recModeSelectWindowBackTitle';
const PARAM_NEVER_WATCH_TEXT = 'recModeListNeverWatchTextName';
const PARAM_RECO_DATA_FILE = 'recoCgSettingList';
const PARAM_EVENTS = 'recollectionEvents';

const TITLE_SYMBOL_RECOLLECTION = 'recollection';
const RECOLLECTION_COMMAND_SYMBOLS = new Set([
    'select_recollection',
    'select_cg',
    'select_back_title',
]);

export class RecollectionModeMZTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'RecollectionModeMZ';
    }

    getPluginLabel() {
        return 'RecollectionModeMZ';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    enablePluginTranslation() {
        const titleProto = this._resolvePrototype('Window_TitleCommand', 'addCommand');
        const recListProto = this._resolvePrototype('Window_RecList', 'drawItem');

        if (!titleProto || !recListProto) {
            return false;
        }

        this.precomputeCounts();
        this._installTitleCommandHook(titleProto);

        const recoCommandProto = this._resolvePrototype('Window_RecollectionCommand', 'addCommand');
        if (recoCommandProto) {
            this._installRecollectionCommandHook(recoCommandProto);
        }

        this._installRecListDrawItemHook(recListProto);

        return true;
    }

    async buildScanEntries() {
        const entries = [];
        const parameters = await readOriginalPluginParameters(this.getPluginAliases());

        if (!parameters) {
            return entries;
        }

        this._pushParameterEntry(parameters, PARAM_TITLE_ENTRY, 'titleCommand', entries);
        this._pushParameterEntry(
            parameters,
            PARAM_SELECT_RECOLLECTION,
            'recollectionCommand',
            entries
        );
        this._pushParameterEntry(parameters, PARAM_SELECT_CG, 'cgCommand', entries);
        this._pushParameterEntry(parameters, PARAM_SELECT_BACK, 'backCommand', entries);
        this._pushParameterEntry(parameters, PARAM_NEVER_WATCH_TEXT, 'lockedDefaultText', entries);

        this._pushParameterEntry(
            parameters,
            'recModeListProductOnlyTextName',
            'lockedProductText',
            entries
        );
        this._collectEventDescriptionsFromParameters(parameters, entries);
        await this._collectRuntimeRecollectionTitles(parameters, entries);

        return entries;
    }

    _pushParameterEntry(parameters, key, field, output) {
        const text = typeof parameters?.[key] === 'string' ? parameters[key] : '';
        if (!this.isUsableText(text)) {
            return;
        }

        const cacheType =
            field === 'titleCommand' ||
            field === 'recollectionCommand' ||
            field === 'cgCommand' ||
            field === 'backCommand'
                ? 'command'
                : this.getCacheType();

        output.push({
            text,
            cacheType,
            source: {
                scope: 'pluginParameter',
                key,
                field,
            },
        });
    }

    _collectEventDescriptionsFromParameters(parameters, output) {
        const events = this._parseRecollectionEvents(parameters?.[PARAM_EVENTS]);
        for (let index = 0; index < events.length; index++) {
            const event = events[index];
            if (!event || typeof event !== 'object') {
                continue;
            }

            const description = typeof event.description === 'string' ? event.description : '';
            const lockedDescription =
                typeof event.lockedDescription === 'string' ? event.lockedDescription : '';

            if (this.isUsableText(description)) {
                output.push({
                    text: description,
                    cacheType: this.getCacheType(),
                    source: {
                        scope: 'pluginParameter',
                        key: PARAM_EVENTS,
                        field: 'description',
                        index,
                    },
                });
            }

            if (this.isUsableText(lockedDescription)) {
                output.push({
                    text: lockedDescription,
                    cacheType: this.getCacheType(),
                    source: {
                        scope: 'pluginParameter',
                        key: PARAM_EVENTS,
                        field: 'lockedDescription',
                        index,
                    },
                });
            }
        }
    }

    async _collectRuntimeRecollectionTitles(parameters, output) {
        const recoDataList = await this._resolveRecollectionDataList(parameters);
        if (!Array.isArray(recoDataList)) {
            return;
        }

        for (let index = 0; index < recoDataList.length; index++) {
            const entry = recoDataList[index];
            const title = typeof entry?.title === 'string' ? entry.title : '';

            if (!this.isUsableText(title)) {
                continue;
            }

            output.push({
                text: title,
                cacheType: this.getCacheType(),
                source: {
                    scope: 'recollectionDataFile',
                    field: 'title',
                    index,
                },
            });
        }
    }

    _parseRecollectionEvents(rawValue) {
        const parsedArray = this._parseNestedJson(rawValue, []);
        if (!Array.isArray(parsedArray)) {
            return [];
        }

        return parsedArray
            .map((entry) => this._parseNestedJson(entry, null))
            .filter((entry) => entry && typeof entry === 'object');
    }

    _parseNestedJson(value, fallback) {
        let current = value;

        for (let depth = 0; depth < 4; depth++) {
            if (typeof current !== 'string') {
                break;
            }

            const trimmed = current.trim();
            if (!trimmed) {
                return fallback;
            }

            const parsed = parseJsonSafely(trimmed, current);
            if (parsed === current) {
                break;
            }

            current = parsed;
        }

        return current ?? fallback;
    }

    _installTitleCommandHook(prototype) {
        if (prototype.__CHEAT_RECOLLECTION_MODE_MZ_TITLE_ADD_COMMAND_PATCHED__) {
            return;
        }

        const originalAddCommand = prototype.addCommand;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const resolveCommandTranslation = this._resolveCommandRuntimeText.bind(this);

        prototype.addCommand = function (name, symbol, enabled, ext) {
            let translatedName = name;

            try {
                const runtime = getRuntime();
                if (
                    isRuntimeTranslationActive(runtime) &&
                    symbol === TITLE_SYMBOL_RECOLLECTION &&
                    isUsableText(name)
                ) {
                    translatedName = resolveCommandTranslation(name, runtime);
                }
            } catch (error) {
                console.warn(
                    '[RecollectionModeMZTranslator] Failed to translate title recollection label',
                    error
                );
            }

            return originalAddCommand.call(this, translatedName, symbol, enabled, ext);
        };

        defineHookFlag(prototype, '__CHEAT_RECOLLECTION_MODE_MZ_TITLE_ADD_COMMAND_PATCHED__');
    }

    _installRecollectionCommandHook(prototype) {
        if (prototype.__CHEAT_RECOLLECTION_MODE_MZ_RECO_COMMAND_ADD_COMMAND_PATCHED__) {
            return;
        }

        const originalAddCommand = prototype.addCommand;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const resolveCommandTranslation = this._resolveCommandRuntimeText.bind(this);

        prototype.addCommand = function (name, symbol, enabled, ext) {
            let translatedName = name;

            try {
                const runtime = getRuntime();
                if (
                    isRuntimeTranslationActive(runtime) &&
                    RECOLLECTION_COMMAND_SYMBOLS.has(symbol) &&
                    isUsableText(name)
                ) {
                    translatedName = resolveCommandTranslation(name, runtime);
                }
            } catch (error) {
                console.warn(
                    '[RecollectionModeMZTranslator] Failed to translate recollection command label',
                    error
                );
            }

            return originalAddCommand.call(this, translatedName, symbol, enabled, ext);
        };

        defineHookFlag(
            prototype,
            '__CHEAT_RECOLLECTION_MODE_MZ_RECO_COMMAND_ADD_COMMAND_PATCHED__'
        );
    }

    _installRecListDrawItemHook(prototype) {
        if (prototype.__CHEAT_RECOLLECTION_MODE_MZ_DRAW_ITEM_PATCHED__) {
            return;
        }

        const convert = prototype.convertEscapeCharactersRecollectionModeMZ;
        if (typeof convert === 'function') {
            const translator = this;
            prototype.convertEscapeCharactersRecollectionModeMZ = function (source, ...args) {
                const translated = translator._resolveRuntimeText(source, translator.getRuntime());
                return convert.call(this, translated, ...args);
            };
            defineHookFlag(prototype, '__CHEAT_RECOLLECTION_MODE_MZ_DRAW_ITEM_PATCHED__');
            return;
        }
        const originalDrawItem = prototype.drawItem;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const isUsableText = this.isUsableText.bind(this);
        const translateRuntimeText = this._resolveRuntimeText.bind(this);

        prototype.drawItem = function (index) {
            let originalDrawText = null;
            let drawTarget = null;
            let runtime = null;

            try {
                runtime = getRuntime();
                if (!isRuntimeTranslationActive(runtime)) {
                    return originalDrawItem.call(this, index);
                }

                drawTarget = this?.contents;
                originalDrawText = drawTarget?.drawText;
                if (typeof originalDrawText !== 'function') {
                    return originalDrawItem.call(this, index);
                }

                drawTarget.drawText = function (text, ...rest) {
                    const rendered = isUsableText(text)
                        ? translateRuntimeText(text, runtime)
                        : text;
                    return originalDrawText.call(this, rendered, ...rest);
                };
            } catch (error) {
                console.warn(
                    '[RecollectionModeMZTranslator] Failed to patch rec list drawText',
                    error
                );
            }

            try {
                return originalDrawItem.call(this, index);
            } finally {
                if (drawTarget && typeof originalDrawText === 'function') {
                    drawTarget.drawText = originalDrawText;
                }
            }
        };

        defineHookFlag(prototype, '__CHEAT_RECOLLECTION_MODE_MZ_DRAW_ITEM_PATCHED__');
    }

    _resolveRuntimeText(text, runtime) {
        return this._scanPrepared ? this.translateKnownText(text, runtime) : text;
    }

    _resolveCommandRuntimeText(text, runtime) {
        return this.resolveRuntimeTranslation(text, runtime, 'command', {
            requireRuntimeTranslationActive: true,
            missValue: text,
        });
    }

    _resolvePrototype(globalName, methodName) {
        const ctor = this._resolveGlobalConstructor(globalName);
        const prototype = ctor?.prototype;
        if (!prototype || typeof prototype[methodName] !== 'function') {
            return null;
        }
        return prototype;
    }

    _resolveGlobalConstructor(globalName) {
        const fromGlobalThis = globalThis?.[globalName];
        if (typeof fromGlobalThis === 'function') {
            return fromGlobalThis;
        }

        const fromWindow = typeof window === 'undefined' ? null : window?.[globalName];
        if (typeof fromWindow === 'function') {
            return fromWindow;
        }

        return null;
    }

    async _resolveRecollectionDataList(parameters) {
        const dataFileName = this._resolveRecoDataFileName(parameters);
        if (!this.isUsableText(dataFileName)) {
            return [];
        }

        const fromFile = await this._loadRecollectionDataListFromFile(dataFileName);
        if (Array.isArray(fromFile)) {
            return fromFile;
        }

        return [];
    }

    _resolveRecoDataFileName(parameters) {
        const raw =
            typeof parameters?.[PARAM_RECO_DATA_FILE] === 'string'
                ? parameters[PARAM_RECO_DATA_FILE]
                : '';
        return raw.trim();
    }

    async _loadRecollectionDataListFromFile(dataFileName) {
        const normalized = dataFileName.replace(/^\/+/, '').replace(/^img\/system\//i, '');
        if (!this.isUsableText(normalized)) {
            return [];
        }

        const url = `img/system/${normalized}`;

        try {
            const rawText = await this._loadTextViaXhr(url);
            const parsed = parseJsonSafely(rawText, null);
            if (!Array.isArray(parsed)) {
                return [];
            }

            return parsed.filter((entry) => entry && typeof entry === 'object');
        } catch (error) {
            console.warn(
                `[RecollectionModeMZTranslator] Failed to load recollection data file: ${url}`,
                error
            );
            return [];
        }
    }

    _loadTextViaXhr(url) {
        return new Promise((resolve, reject) => {
            const request = new XMLHttpRequest();
            request.open('GET', url);
            request.overrideMimeType('application/json');
            request.onload = () => {
                if (request.status >= 200 && request.status < 400) {
                    resolve(request.responseText || '');
                    return;
                }
                reject(new Error(`HTTP ${request.status}`));
            };
            request.onerror = () => reject(new Error('XMLHttpRequest failed'));
            request.send();
        });
    }
}
