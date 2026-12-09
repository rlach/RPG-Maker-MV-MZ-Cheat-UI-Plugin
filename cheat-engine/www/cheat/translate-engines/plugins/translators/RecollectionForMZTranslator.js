import { defineHookFlag } from './TranslatorHelpers.js';
/**
 * RecollectionForMZTranslator
 *
 * Translator for RecollectionForMZ.js (version not specified in source)
 * Target engine: MZ
 *
 * RecollectionForMZ exposes three player-facing command labels via plugin
 * parameters and renders them through Window_TitleCommand.addCommand:
 * - CG/Recollection entry command shown on title command window
 * - Recollection scene command
 * - CG scene command
 *
 * This translator scans those parameter values and hooks addCommand so labels
 * are translated at render time without altering command symbols.
 */

import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

const CACHE_TYPE = 'plugin_recollection_for_mz';
const PARAM_TITLE_ENTRY = 'ＣＧ/回想シーンコマンド名';
const PARAM_RECOLLECTION = '回想コマンド名';
const PARAM_CG = 'ＣＧコマンド名';

export class RecollectionForMZTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'RecollectionForMZ';
    }

    getPluginLabel() {
        return 'RecollectionForMZ';
    }

    getCacheType() {
        return CACHE_TYPE;
    }

    buildScanEntries() {
        const entries = [];
        const parameters = this._resolvePluginParameters();
        if (!parameters) {
            return entries;
        }

        this._pushParameterEntry(parameters, PARAM_TITLE_ENTRY, 'titleCommand', entries);
        this._pushParameterEntry(parameters, PARAM_RECOLLECTION, 'recollectionCommand', entries);
        this._pushParameterEntry(parameters, PARAM_CG, 'cgCommand', entries);

        return entries;
    }

    enablePluginTranslation() {
        const titleCommandCtor = window.Window_TitleCommand;
        if (
            !titleCommandCtor?.prototype ||
            typeof titleCommandCtor.prototype.addCommand !== 'function'
        ) {
            return false;
        }

        const prototype = titleCommandCtor.prototype;
        if (prototype.__CHEAT_RECOLLECTION_FOR_MZ_ADD_COMMAND_PATCHED__) {
            return true;
        }

        const originalAddCommand = prototype.addCommand;
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const getRuntime = this.getRuntime.bind(this);

        prototype.addCommand = function (name, symbol, enabled, ext) {
            let translatedName = name;

            try {
                const runtime = getRuntime();
                if (
                    isRuntimeTranslationActive(runtime) &&
                    (symbol === 'recollection' || symbol === 'CG')
                ) {
                    translatedName = resolveRuntimeTranslation(name, runtime, 'command', {
                        requireRuntimeTranslationActive: true,
                        missValue: name,
                    });
                }
            } catch (error) {
                console.warn(
                    '[RecollectionForMZTranslator] Failed to translate recollection command label',
                    error
                );
            }

            return originalAddCommand.call(this, translatedName, symbol, enabled, ext);
        };

        defineHookFlag(prototype, '__CHEAT_RECOLLECTION_FOR_MZ_ADD_COMMAND_PATCHED__');

        return true;
    }

    _resolvePluginParameters() {
        return this.resolvePluginParameters();
    }

    _pushParameterEntry(parameters, key, field, output) {
        const text = typeof parameters?.[key] === 'string' ? parameters[key] : '';
        if (!this.isUsableText(text)) {
            return;
        }

        output.push({
            text,
            source: {
                scope: 'pluginParameter',
                key,
                field,
            },
        });
    }
}
