import { defineHookFlag } from './TranslatorHelpers.js';
/**
 * SimpleFileLayoutTranslator
 *
 * Translator for SimpleFileLayout.js
 * Supported versions:
 * - v1.0.0 - v1.0.3 (MV)
 *
 * Text sources:
 * - Hardcoded save list labels rendered in Window_SavefileList.drawContents.
 */

import { ExternBaseTranslator } from '../ExternBaseTranslator.js';

const LABEL_CURRENT_LOCATION = '現在位置：';
const LABEL_PLAYTIME = 'プレイ時間：';

export class SimpleFileLayoutTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'SimpleFileLayout';
    }

    getPluginLabel() {
        return 'SimpleFileLayout';
    }

    getCacheType() {
        return 'plugin_simple_file_layout';
    }

    buildScanEntries() {
        return [
            {
                text: LABEL_CURRENT_LOCATION,
                source: { scope: 'pluginLiteral', field: 'locationLabel' },
            },
            {
                text: LABEL_PLAYTIME,
                source: { scope: 'pluginLiteral', field: 'playtimeLabel' },
            },
        ];
    }

    enablePluginTranslation() {
        const savefileListProto = window.Window_SavefileList?.prototype;
        if (
            !savefileListProto ||
            typeof savefileListProto.drawContents !== 'function' ||
            typeof savefileListProto.drawText !== 'function'
        ) {
            return false;
        }

        this._hookDrawContentsContext(savefileListProto);
        this._hookDrawText(savefileListProto);
        return true;
    }

    _hookDrawContentsContext(prototype) {
        if (prototype.__CHEAT_SIMPLE_FILE_LAYOUT_DRAW_CONTENTS_PATCHED__) {
            return;
        }

        const original = prototype.drawContents;
        prototype.drawContents = function (info, rect, valid) {
            this.__CHEAT_SIMPLE_FILE_LAYOUT_IN_DRAW_CONTENTS__ = true;
            try {
                return original.call(this, info, rect, valid);
            } finally {
                this.__CHEAT_SIMPLE_FILE_LAYOUT_IN_DRAW_CONTENTS__ = false;
            }
        };

        defineHookFlag(prototype, '__CHEAT_SIMPLE_FILE_LAYOUT_DRAW_CONTENTS_PATCHED__');
    }

    _hookDrawText(prototype) {
        if (prototype.__CHEAT_SIMPLE_FILE_LAYOUT_DRAW_TEXT_PATCHED__) {
            return;
        }

        const labels = new Set(this.buildScanEntries().map((entry) => entry.text));
        const original = prototype.drawText;
        const getRuntime = this.getRuntime.bind(this);
        const isRuntimeTranslationActive = this.isRuntimeTranslationActive.bind(this);
        const resolveRuntimeTranslation = this.resolveRuntimeTranslation.bind(this);

        prototype.drawText = function (text, x, y, maxWidth, align) {
            if (!this.__CHEAT_SIMPLE_FILE_LAYOUT_IN_DRAW_CONTENTS__ || !labels.has(text)) {
                return original.call(this, text, x, y, maxWidth, align);
            }

            const runtime = getRuntime();
            if (!isRuntimeTranslationActive(runtime)) {
                return original.call(this, text, x, y, maxWidth, align);
            }

            const translated = resolveRuntimeTranslation(
                text,
                runtime,
                'plugin_simple_file_layout',
                {
                    requireRuntimeTranslationActive: true,
                    missValue: text,
                }
            );

            return original.call(this, translated, x, y, maxWidth, align);
        };

        defineHookFlag(prototype, '__CHEAT_SIMPLE_FILE_LAYOUT_DRAW_TEXT_PATCHED__');
    }
}
