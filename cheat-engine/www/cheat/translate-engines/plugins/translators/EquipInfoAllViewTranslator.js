import { defineHookFlag } from './TranslatorHelpers.js';
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

/*
 * EquipInfoAllView.js translator.
 *
 * Supported versions:
 * - EquipInfoAllView.js Ver1.0.0 (MV)
 *
 * Translation notes:
 * - Translatable text is plugin-parameter driven (manual1/manual2/manual3).
 * - Runtime hook targets Window_ShopStatus.drawManual, translating only the
 *   rendered manual lines and preserving original drawing/layout behavior.
 */

const PLUGIN_NAME = 'EquipInfoAllView';
const CACHE_TYPE = 'plugin_equip_info_all_view';
const PARAM_KEYS = ['manual1', 'manual2', 'manual3'];

export class EquipInfoAllViewTranslator extends ExternBaseTranslator {
    constructor() {
        super();
        this._knownSourceTexts = new Set();
    }

    getPluginName() {
        return PLUGIN_NAME;
    }

    getPluginLabel() {
        return 'EquipInfoAllView';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    async precomputeCounts() {
        if (!this.ensureDetection()) {
            return;
        }

        if (this._scanPrepared) {
            return;
        }

        if (this._scanPromise) {
            return this._scanPromise;
        }

        this._scanPromise = Promise.resolve(this.buildScanEntries())
            .then((entries) => {
                this._scanEntries = Array.isArray(entries) ? entries : [];
                this._scanPrepared = true;
                this._knownSourceTexts = new Set(
                    this._scanEntries
                        .map((entry) => (typeof entry?.text === 'string' ? entry.text : ''))
                        .filter((text) => this.isUsableText(text))
                );
            })
            .catch((error) => {
                console.warn('[EquipInfoAllViewTranslator] Scan failed', error);
            })
            .finally(() => {
                this._scanPromise = null;
            });

        return this._scanPromise;
    }

    buildScanEntries() {
        const entries = [];

        for (const source of this._resolveParameterSources()) {
            for (const key of PARAM_KEYS) {
                const text = source.parameters?.[key];
                if (typeof text !== 'string' || !this.isUsableText(text)) {
                    continue;
                }

                entries.push({
                    text,
                    source: {
                        scope: source.scope,
                        field: key,
                    },
                });
            }
        }

        return entries;
    }

    enablePluginTranslation() {
        const shopStatusProto = window.Window_ShopStatus?.prototype;
        if (!shopStatusProto || typeof shopStatusProto.drawManual !== 'function') {
            return false;
        }

        if (shopStatusProto.__CHEAT_EQUIP_INFO_ALL_VIEW_TRANSLATOR_HOOKED__) {
            return true;
        }

        this._ensureScanEntriesPreparedForRuntime();

        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const knownSourceTexts = this._knownSourceTexts;

        const originalDrawManual = shopStatusProto.drawManual;
        shopStatusProto.drawManual = function () {
            const runtime = getRuntime();
            if (!runtime || !isRuntimeTranslationActive(runtime)) {
                return originalDrawManual.apply(this, arguments);
            }

            const originalDrawText = this.drawText;
            this.drawText = function (text) {
                let nextText = text;
                if (typeof text === 'string' && knownSourceTexts.has(text)) {
                    nextText = resolveRuntimeTranslation(text, runtime, CACHE_TYPE, {
                        requireRuntimeTranslationActive: true,
                        missValue: text,
                    });
                }

                const nextArguments = Array.from(arguments);
                nextArguments[0] = nextText;
                return originalDrawText.apply(this, nextArguments);
            };

            try {
                return originalDrawManual.apply(this, arguments);
            } finally {
                this.drawText = originalDrawText;
            }
        };

        defineHookFlag(shopStatusProto, '__CHEAT_EQUIP_INFO_ALL_VIEW_TRANSLATOR_HOOKED__');

        return true;
    }

    _resolveParameterSources() {
        return this.collectPluginParameterSources();
    }

    _ensureScanEntriesPreparedForRuntime() {
        if (this._scanPrepared) {
            return;
        }

        this._scanEntries = this.buildScanEntries();
        this._scanPrepared = true;
        this._knownSourceTexts = new Set(
            this._scanEntries
                .map((entry) => (typeof entry?.text === 'string' ? entry.text : ''))
                .filter((text) => this.isUsableText(text))
        );
    }
}
