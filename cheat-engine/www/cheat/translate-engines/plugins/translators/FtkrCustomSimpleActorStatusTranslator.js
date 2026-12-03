import { createDisplayReferenceCatalogEntry, readOriginalPluginJson } from './TranslatorHelpers.js';
import { escapeCatalogPattern } from './JavaScriptTextCatalog.js';
import { readOriginalUiPlugins } from './MyGameTextCatalog.js';
import { readFtkrStatusSources, readFtkrItemLabels } from './FtkrStatusSources.js';
import { BasePluginTranslator } from '../BasePluginTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';
import { TAG_TYPE, TAG_STYLE, TAG_BRACKET } from '../../ai-engine/constants.js';

/**
 * FTKR_CustomSimpleActorStatus translator
 *
 * Plugin: FTKR_CustomSimpleActorStatus.js
 * Supported versions:
 * - v3.5.3 (MV): plugin parameter labels/formats and CSS custom gauge names.
 *
 * Notes:
 * - Most translatable text is stored in plugin parameters and exposed via
 *   FTKR.CSS.cssStatus runtime structures.
 * - Additional display labels can be loaded from actor/class note tags into
 *   cssGauges; this translator reads original note tags and actor fields.
 * - Runtime hooks patch narrow FTKR draw methods only and preserve plugin code
 *   tokens/command syntax.
 */

const CACHE_TYPE = 'plugin_ftkr_custom_simple_actor_status';

// Parameter keys for new and old versions
const SIMPLE_PARAMETER_KEYS_NEW = [
    'Display LevelUp Message',
    'Equip Right Arrow',
    'Format PDIFF Plus',
    'Format PDIFF Minus',
    'Format EDIFF Plus',
    'Format EDIFF Minus',
    'Format AOPDIFF Plus',
    'Format AOPDIFF Minus',
    'Format EDIFFAOP Plus',
    'Format EDIFFAOP Minus',
];
const SIMPLE_PARAMETER_KEYS_OLD = ['Display LevelUp Message', 'Equip Right Arrow'];

// Old versions have fewer custom/gauge slots and no XPARAM/SPARAM Name fields
const CUSTOM_PARAM_COUNT_NEW = 20;
const CUSTOM_PARAM_COUNT_OLD = 10;
const GAUGE_PARAM_COUNT_NEW = 10;
const GAUGE_PARAM_COUNT_OLD = 10;

function isOldFtkrCssParams(parameters) {
    // Heuristic: old versions lack Format PDIFF Plus, XPARAM Name, SPARAM Name
    return (
        !('Format PDIFF Plus' in parameters) &&
        !('XPARAM Name' in parameters) &&
        !('SPARAM Name' in parameters)
    );
}

export class FtkrCustomSimpleActorStatusTranslator extends BasePluginTranslator {
    constructor() {
        super();
        this._scanPrepared = false;
        this._scanEntries = [];
        this._scanPromise = null;
    }

    getPluginName() {
        return 'FTKR_CustomSimpleActorStatus';
    }

    getPluginLabel() {
        return 'FTKR CustomSimpleActorStatus';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    appendTextEntry(text, source, output) {
        if (!this.isUsableText(text)) {
            return;
        }

        output.push({
            text,
            source,
        });
    }

    collectSimpleParameterEntries(parameters, scope, output) {
        const isOld = isOldFtkrCssParams(parameters);
        const keys = isOld ? SIMPLE_PARAMETER_KEYS_OLD : SIMPLE_PARAMETER_KEYS_NEW;
        for (const key of keys) {
            this.appendTextEntry(parameters[key], { scope, field: key }, output);
        }
    }

    collectCustomParameterEntries(parameters, scope, output) {
        const isOld = isOldFtkrCssParams(parameters);
        const count = isOld ? CUSTOM_PARAM_COUNT_OLD : CUSTOM_PARAM_COUNT_NEW;
        for (let index = 0; index < count; index++) {
            this.appendTextEntry(
                parameters[`Custom ${index} Display Name`],
                { scope, field: `Custom ${index} Display Name`, index },
                output
            );
            this.appendTextEntry(
                parameters[`Custom ${index} Unit`],
                { scope, field: `Custom ${index} Unit`, index },
                output
            );
        }
    }

    collectGaugeParameterEntries(parameters, scope, output) {
        const isOld = isOldFtkrCssParams(parameters);
        const count = isOld ? GAUGE_PARAM_COUNT_OLD : GAUGE_PARAM_COUNT_NEW;
        for (let index = 0; index < count; index++) {
            this.appendTextEntry(
                parameters[`Gauge ${index} Display Name`],
                { scope, field: `Gauge ${index} Display Name`, index },
                output
            );
        }
    }

    collectStructLabelEntries(parameters, fieldName, scope, output) {
        // Only present in newer versions
        if (!(fieldName in parameters)) return;
        const parsed = parseJsonSafely(parameters[fieldName], null);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
            return;
        }
        for (const [key, value] of Object.entries(parsed)) {
            this.appendTextEntry(value, { scope, field: fieldName, key }, output);
        }
    }

    collectParameterEntries(parameters, scope, output) {
        if (!parameters || typeof parameters !== 'object') {
            return;
        }
        this.collectSimpleParameterEntries(parameters, scope, output);
        this.collectCustomParameterEntries(parameters, scope, output);
        this.collectGaugeParameterEntries(parameters, scope, output);
        // Only scan XPARAM/SPARAM Name if present (newer versions)
        if ('XPARAM Name' in parameters) {
            this.collectStructLabelEntries(parameters, 'XPARAM Name', scope, output);
        }
        if ('SPARAM Name' in parameters) {
            this.collectStructLabelEntries(parameters, 'SPARAM Name', scope, output);
        }
    }

    translateCssText(text, runtime) {
        if (!this._scanEntries.some((entry) => entry.text === text)) return text;
        return this.resolveRuntimeTranslation(text, runtime, this.getCacheType(), {
            requireRuntimeTranslationActive: true,
            harvestMissing: false,
        });
    }

    enablePluginTranslation() {
        this.registerPluginCustomTags(
            ['CSS_画像', 'CSS_IMAGE', 'CSS_カスタム', 'CSS_CUSTOM'].flatMap((tagSymbol) => [
                {
                    tagSymbol,
                    description: 'FTKR CSS image or custom status section identifier',
                    style: TAG_STYLE.XML,
                    bracket: TAG_BRACKET.NONE,
                    type: TAG_TYPE.WITH_CUSTOM_PARAMETER,
                    maskValue: true,
                    requiredConsistency: true,
                },
                {
                    tagSymbol: `/${tagSymbol}`,
                    description: 'FTKR CSS section closing delimiter',
                    style: TAG_STYLE.XML,
                    type: TAG_TYPE.WITHOUT_PARAMETER,
                    requiredConsistency: true,
                },
            ])
        );
        const windowBasePrototype = window.Window_Base?.prototype;
        if (!windowBasePrototype) {
            console.log(
                '[FtkrCustomSimpleActorStatusTranslator] Window_Base not found, cannot enable translation'
            );
            return false;
        }

        const requiredMethods = [
            'drawCssActorCustom',
            'drawCssActorGauge',
            'drawCssActorMessage',
            'drawCssActorStatusBase',
            'drawText',
            'drawTextEx',
        ];
        if (
            requiredMethods.some(
                (methodName) => typeof windowBasePrototype[methodName] !== 'function'
            )
        ) {
            console.log(
                '[FtkrCustomSimpleActorStatusTranslator] Not all required Window_Base methods found, cannot enable translation',
                requiredMethods.find(
                    (methodName) => typeof windowBasePrototype[methodName] !== 'function'
                )
            );
            return false;
        }

        // Native CSS splits profiles into rows, so resolve the whole profile first.
        if (typeof windowBasePrototype.drawCssProfile === 'function') {
            const native = windowBasePrototype.drawCssProfile;
            const translator = this;
            windowBasePrototype.drawCssProfile = function (actor, ...args) {
                if (!translator.isRuntimeTranslationActive())
                    return native.call(this, actor, ...args);
                const view = Object.create(actor);
                view.profile = () => {
                    const rendered = actor.profile();
                    const source =
                        translator._profileSources?.find(
                            (entry) => entry.text === rendered || entry.pattern?.test(rendered)
                        )?.text || rendered;
                    return translator._scanEntries.some(
                        (entry) => entry.cacheType === 'actor_profile' && entry.text === source
                    )
                        ? translator.resolveRuntimeTranslation(
                              source,
                              translator.getRuntime(),
                              'actor_profile'
                          )
                        : source;
                };
                return native.call(this, view, ...args);
            };
        }

        if (this._pluginDetected)
            this.ensureSourceCatalog().catch((error) =>
                console.error(
                    '[FtkrCustomSimpleActorStatusTranslator] Source hydration failed',
                    error
                )
            );
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const translateCssText = this.translateCssText.bind(this);
        const ownsText = (text) => this._scanEntries.some((entry) => entry.text === text);

        const nativeGauge = windowBasePrototype.drawCssActorGauge;
        const translator = this;
        windowBasePrototype.drawCssActorGauge = function (actor, x, y, width, gauge) {
            const source = gauge?.name?.replaceAll(String.fromCharCode(27), '\\');
            if (!translator.isRuntimeTranslationActive() || !ownsText(source))
                return nativeGauge.apply(this, arguments);
            const previous = this.__ftkrCssTranslatedRender;
            this.__ftkrCssTranslatedRender = true;
            try {
                return nativeGauge.call(this, actor, x, y, width, {
                    ...gauge,
                    name: translateCssText(source, getRuntime()),
                });
            } finally {
                this.__ftkrCssTranslatedRender = previous;
            }
        };

        const originalDrawCssActorStatusBase = windowBasePrototype.drawCssActorStatusBase;
        windowBasePrototype.drawCssActorStatusBase = function () {
            this.__ftkrCssTranslationDepth = (Number(this.__ftkrCssTranslationDepth) || 0) + 1;
            try {
                return originalDrawCssActorStatusBase.apply(this, arguments);
            } finally {
                this.__ftkrCssTranslationDepth = Math.max(
                    0,
                    (Number(this.__ftkrCssTranslationDepth) || 1) - 1
                );
            }
        };

        for (const method of ['drawText', 'drawTextEx']) {
            const original = windowBasePrototype[method];
            windowBasePrototype[method] = function (text, ...args) {
                if (this.__ftkrCssTranslatedRender || !(Number(this.__ftkrCssTranslationDepth) > 0))
                    return original.call(this, text, ...args);
                if (!ownsText(text)) return original.call(this, text, ...args);
                const translated = translateCssText(text, getRuntime());
                this.__ftkrCssTranslatedRender = true;
                try {
                    return original.call(this, translated, ...args);
                } finally {
                    this.__ftkrCssTranslatedRender = false;
                }
            };
        }

        const originalDrawCssActorMessage = windowBasePrototype.drawCssActorMessage;
        windowBasePrototype.drawCssActorMessage = function () {
            const cssStatus = globalThis.FTKR?.CSS?.cssStatus;
            const messageSettings = cssStatus?.message;
            const sourceTemplate = messageSettings?.levelUp;

            if (!messageSettings || !sourceTemplate) {
                return originalDrawCssActorMessage.apply(this, arguments);
            }

            let translatedTemplate = sourceTemplate;
            try {
                const runtime = getRuntime();
                if (isRuntimeTranslationActive(runtime)) {
                    translatedTemplate = translateCssText(sourceTemplate, runtime);
                }
            } catch (error) {
                console.warn(
                    '[FtkrCustomSimpleActorStatusTranslator] Failed to translate level up template',
                    error
                );
            }

            if (translatedTemplate === sourceTemplate) {
                return originalDrawCssActorMessage.apply(this, arguments);
            }

            messageSettings.levelUp = translatedTemplate;
            const previousRender = this.__ftkrCssTranslatedRender;
            this.__ftkrCssTranslatedRender = true;
            try {
                return originalDrawCssActorMessage.apply(this, arguments);
            } finally {
                messageSettings.levelUp = sourceTemplate;
                this.__ftkrCssTranslatedRender = previousRender;
            }
        };

        return true;
    }

    async precomputeCounts() {
        return this.ensureSourceCatalog();
    }

    async ensureSourceCatalog() {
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
                console.warn('[FtkrCustomSimpleActorStatusTranslator] Scan failed', error);
                throw error;
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    async buildScanEntries() {
        const entries = [];
        this._profileSources = [];
        for (const actor of await readOriginalPluginJson('Actors')) {
            if (!actor?.profile) continue;
            const reference = createDisplayReferenceCatalogEntry(actor.profile);
            this._profileSources.push({
                text: actor.profile,
                pattern: reference.parts
                    ? new RegExp(
                          '^' + reference.parts.map(escapeCatalogPattern).join('[\\s\\S]*?') + '$'
                      )
                    : null,
            });
            entries.push({ text: actor.profile, cacheType: 'actor_profile' });
        }
        for (const plugin of await readOriginalUiPlugins([this.getPluginName()])) {
            this.collectParameterEntries(plugin.parameters, 'originalPluginParameter', entries);
            const response = await fetch(`js/plugins/${plugin.name}.js`);
            if (!response.ok) throw new Error('Cannot read FTKR item labels');
            for (const text of readFtkrItemLabels(await response.text()))
                this.appendTextEntry(text, { scope: 'originalItemLabel' }, entries);
        }
        const profileRows = new Set(
            this._profileSources.flatMap((entry) => [entry.text, ...entry.text.split(/\r?\n/)])
        );
        for (const text of await readFtkrStatusSources())
            if (!profileRows.has(text))
                this.appendTextEntry(text, { scope: 'originalActorDisplay' }, entries);

        const { collectEventScriptDisplaySources } =
            await import('../EventScriptDisplaySources.js');
        const { readOriginalPluginEventLists } = await import('./TranslatorHelpers.js');
        for (const list of await readOriginalPluginEventLists())
            for (const text of collectEventScriptDisplaySources(list).profiles)
                entries.push({ text, cacheType: 'actor_profile' });
        return entries;
    }

    buildUniquePendingItems(runtime) {
        const byCacheKey = new Map();

        for (const entry of this._scanEntries) {
            const text = entry?.text;
            if (!this.isUsableText(text)) {
                continue;
            }

            const cacheType = entry.cacheType || this.getCacheType();
            const cacheKey = runtime.getCacheKey(text, cacheType);
            if (byCacheKey.has(cacheKey)) {
                continue;
            }

            byCacheKey.set(cacheKey, {
                type: cacheType,
                id: `plugin_ftkr_custom_simple_actor_status_${byCacheKey.size}`,
                value: text,
                cacheKey,
            });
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
