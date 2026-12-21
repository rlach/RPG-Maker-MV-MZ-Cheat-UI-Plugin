import { PluginDisplayVariables } from '../PluginDisplayVariables.js';
import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { DATA_CONTAINER_TRANSLATION_DEFINITIONS } from '../../translation-phases/DataContainerDefinitions.js';

const RUNTIME_HOOK_GUARD = '__CHEAT_DYNAMIC_DATABASE_TRANSLATOR_HOOKED__';

export class DynamicDatabaseTranslator extends BasePluginTranslator {
    constructor() {
        super();
        this._scanPrepared = false;
        this._scanEntries = [];
        this._scanPromise = null;
        this.sourceRecords = new Map();
        this.displayTexts = new PluginDisplayVariables(this);
    }

    getPluginName() {
        return 'DynamicDatabase';
    }

    getPluginLabel() {
        return 'DynamicDatabase';
    }

    getCacheType() {
        return 'plugin_dynamic_database';
    }

    resolveMappedCacheType(cachePrefix, field) {
        const normalizedPrefix = String(cachePrefix || '').trim();
        const normalizedField = String(field || '').trim();
        if (!normalizedPrefix || !normalizedField) {
            return '';
        }

        return `${normalizedPrefix}_${normalizedField}`;
    }

    getDataTypeByObject(dataObject) {
        if (!dataObject || typeof dataObject !== 'object') {
            return '';
        }

        const objectId = Number(dataObject.id) || 0;
        if (objectId <= 0) {
            return '';
        }

        if (Array.isArray(window.$dataItems) && window.$dataItems[objectId] === dataObject) {
            return 'item';
        }

        if (Array.isArray(window.$dataWeapons) && window.$dataWeapons[objectId] === dataObject) {
            return 'weapon';
        }

        if (Array.isArray(window.$dataArmors) && window.$dataArmors[objectId] === dataObject) {
            return 'armor';
        }

        if (Array.isArray(window.$dataSkills) && window.$dataSkills[objectId] === dataObject) {
            return 'skill';
        }

        return '';
    }

    getOriginalFieldValue(dataObject, field) {
        if (!dataObject || typeof dataObject !== 'object') {
            return '';
        }

        const type = this.getDataTypeByObject(dataObject);
        const source = this.sourceRecords.get(`${type}:${dataObject.id}`);
        if (source) return source[field] || '';

        const originalMap =
            dataObject._translateOriginal && typeof dataObject._translateOriginal === 'object'
                ? dataObject._translateOriginal
                : null;

        if (originalMap && this.isUsableText(originalMap[field])) {
            return originalMap[field];
        }

        return '';
    }

    resolveDatabaseFieldTranslation(runtime, dataObject, field) {
        if (!runtime || !this.isRuntimeTranslationActive(runtime)) {
            return null;
        }

        const originalText = this.getOriginalFieldValue(dataObject, field);
        const variable = /^\\V\[(\d+)\]$/i.exec(originalText);
        if (variable) {
            const value = window.$gameVariables?.value(Number(variable[1]));
            if (typeof value === 'string') {
                const type = this.getDataTypeByObject(dataObject);
                const translated = this.displayTexts.entries.has(value)
                    ? super.resolveRuntimeTranslation(value, runtime, `${type}_${field}`)
                    : this.displayTexts.resolveText(value, runtime);
                if (translated !== value) return translated;
            }
        }
        if (!this.isUsableText(originalText)) {
            return null;
        }

        const dataType = this.getDataTypeByObject(dataObject);
        if (dataType) {
            const dataCacheType = `${dataType}_${field}`;
            const directCached = super.resolveRuntimeTranslation(
                originalText,
                runtime,
                dataCacheType,
                { missValue: null }
            );
            if (this.isUsableText(directCached)) {
                return window.PluginManagerEx?.convertEscapeCharacters
                    ? window.PluginManagerEx.convertEscapeCharacters(directCached)
                    : directCached;
            }
        }

        return super.resolveRuntimeTranslation(originalText, runtime, this.getCacheType(), {
            missValue: null,
        });
    }

    enablePluginTranslation() {
        if (window[RUNTIME_HOOK_GUARD]) {
            return true;
        }

        if (
            !window.Window_Base?.prototype ||
            typeof window.Window_Base.prototype.drawItemName !== 'function'
        ) {
            return false;
        }

        const manager = window.DynamicDatabaseManager;
        if (window.PluginManagerEx || this.findPluginEntry('PluginCommonBase')?.status) {
            if (
                typeof window.PluginManagerEx?.convertEscapeCharacters !== 'function' ||
                typeof manager?._makePropertyString !== 'function'
            )
                return false;
            // DynamicDatabase removes set, which causes ItemNameEscape and other plugins to fail.
            manager._makePropertyString = function (parent, key, child) {
                Object.defineProperty(parent, key, {
                    get: function () {
                        return window.PluginManagerEx.convertEscapeCharacters(child);
                    },
                    set: function (value) {
                        parent['_' + key] = value;
                    },
                });
            };
        }

        const translator = this;
        const originalDrawItemName = window.Window_Base.prototype.drawItemName;
        window.Window_Base.prototype.drawItemName = function (item) {
            try {
                const runtime = translator.getRuntime();
                const translatedName = translator.resolveDatabaseFieldTranslation(
                    runtime,
                    item,
                    'name'
                );

                if (translator.isUsableText(translatedName) && item && typeof item === 'object') {
                    arguments[0] = {
                        ...item,
                        name: translatedName,
                    };
                }
            } catch (error) {
                console.warn(
                    '[DynamicDatabaseTranslator] Failed to apply runtime item name translation',
                    error
                );
            }

            return originalDrawItemName.apply(this, arguments);
        };

        if (
            window.Window_Help &&
            window.Window_Help.prototype &&
            typeof window.Window_Help.prototype.setItem === 'function'
        ) {
            const originalHelpSetItem = window.Window_Help.prototype.setItem;
            window.Window_Help.prototype.setItem = function (item) {
                try {
                    const runtime = translator.getRuntime();
                    const translatedDescription = translator.resolveDatabaseFieldTranslation(
                        runtime,
                        item,
                        'description'
                    );

                    if (
                        translator.isUsableText(translatedDescription) &&
                        item &&
                        typeof item === 'object'
                    ) {
                        arguments[0] = {
                            ...item,
                            description: translatedDescription,
                        };
                    }
                } catch (error) {
                    console.warn(
                        '[DynamicDatabaseTranslator] Failed to apply runtime description translation',
                        error
                    );
                }

                return originalHelpSetItem.apply(this, arguments);
            };
        }

        // FTKR bypasses drawItemName and reads DynamicDatabase getters directly.
        const prototype = window.Window_Base.prototype;
        if (typeof prototype.drawCssActorEquip === 'function') {
            const native = prototype.drawCssActorEquip;
            prototype.drawCssActorEquip = function (actor, ...args) {
                if (!translator.isRuntimeTranslationActive())
                    return native.call(this, actor, ...args);
                const view = Object.create(actor);
                view.equips = () =>
                    actor.equips().map((item) =>
                        item
                            ? {
                                  ...item,
                                  name:
                                      translator.resolveDatabaseFieldTranslation(
                                          translator.getRuntime(),
                                          item,
                                          'name'
                                      ) || item.name,
                              }
                            : item
                    );
                return native.call(this, view, ...args);
            };
        }

        window[RUNTIME_HOOK_GUARD] = true;
        return true;
    }

    async precomputeCounts() {
        if (this._scanPrepared) return;
        this._scanPromise ??= this.buildScanEntries()
            .then((entries) => {
                this._scanEntries = entries;
                this._scanPrepared = true;
            })
            .finally(() => {
                this._scanPromise = null;
            });
        return this._scanPromise;
    }

    async buildScanEntries() {
        const entries = [];
        const files = {
            item: 'Items',
            skill: 'Skills',
            class: 'Classes',
            enemy: 'Enemies',
            armor: 'Armors',
            weapon: 'Weapons',
            map: 'MapInfos',
            state: 'States',
        };
        const sources = new Map(
            await Promise.all(
                Object.entries(files).map(async ([type, file]) => {
                    const response = await fetch(`data/${file}.json`);
                    if (!response.ok)
                        throw new Error(`Cannot read original ${file}: ${response.status}`);
                    const records = await response.json();
                    for (const record of records)
                        if (record) this.sourceRecords.set(`${type}:${record.id}`, record);
                    return [type, records];
                })
            )
        );

        for (const definition of DATA_CONTAINER_TRANSLATION_DEFINITIONS) {
            const container = sources.get(definition.cachePrefix);
            const fields = Array.isArray(definition && definition.fields) ? definition.fields : [];
            const cachePrefix = String((definition && definition.cachePrefix) || '').trim();

            if (!Array.isArray(container) || fields.length === 0 || !cachePrefix) {
                continue;
            }

            for (let id = 1; id < container.length; id++) {
                const dataObject = container[id];
                if (!dataObject || typeof dataObject !== 'object') {
                    continue;
                }

                for (const field of fields) {
                    const text = dataObject[field];
                    if (!this.isUsableText(text)) {
                        continue;
                    }

                    entries.push({
                        text,
                        cachePrefix,
                        field,
                        source: {
                            kind: definition.kind || cachePrefix,
                            id,
                            field,
                        },
                    });
                }
            }
        }

        for (const entry of entries) this.displayTexts.collectDisplayReferences(entry.text);
        await this.displayTexts.buildCatalog();
        return entries;
    }

    buildUniquePendingItems(runtime) {
        const byCacheKey = new Map();

        for (const entry of this._scanEntries) {
            const text = typeof entry.text === 'string' ? entry.text : '';
            if (!this.isUsableText(text)) {
                continue;
            }

            const mappedType = this.resolveMappedCacheType(entry.cachePrefix, entry.field);
            if (!mappedType) {
                continue;
            }

            const cacheKey = runtime.getCacheKey(text, mappedType);
            const legacyCacheKey = runtime.getCacheKey(text, this.getCacheType());

            if (!byCacheKey.has(cacheKey)) {
                byCacheKey.set(cacheKey, {
                    type: mappedType,
                    id: `plugin_dynamic_database_${byCacheKey.size}`,
                    value: text,
                    cacheKey,
                    legacyCacheKey,
                });
            }
        }

        return Array.from(byCacheKey.values());
    }

    isEntryTranslated(runtime, item) {
        if (!runtime || !item) {
            return false;
        }

        if (runtime.hasUsableCacheValue(item.cacheKey)) {
            return true;
        }

        if (item.legacyCacheKey && runtime.hasUsableCacheValue(item.legacyCacheKey)) {
            return true;
        }

        return false;
    }

    collectUntranslated({ runtime }) {
        if (!runtime) {
            return [];
        }

        const items = this.buildUniquePendingItems(runtime);
        return items.filter((item) => !this.isEntryTranslated(runtime, item));
    }

    getCachedCountsSync({ runtime }) {
        if (!runtime) {
            return { total: 0, left: 0, totalStrings: 0, leftStrings: 0 };
        }

        const items = this.buildUniquePendingItems(runtime);
        const totalStrings = items.length;
        const leftStrings = items.filter((item) => !this.isEntryTranslated(runtime, item)).length;

        return {
            total: totalStrings,
            left: leftStrings,
            totalStrings,
            leftStrings,
        };
    }
}
