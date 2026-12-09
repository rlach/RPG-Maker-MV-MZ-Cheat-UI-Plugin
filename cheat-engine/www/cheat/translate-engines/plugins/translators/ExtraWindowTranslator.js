/**
 * ExtraWindow (MZ, unversioned triacontane release bundled with RJ01084274 v1.01).
 * Catalogs WindowList.Text and translates before escape expansion in drawAllText.
 * Preserves original templates, live variable updates, and original-key seen tracking.
 */
import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { parseStructArraySafely } from './TranslatorHelpers.js';
import { withVariableDisplayContext } from '../../../js/translation-runtime/VariableDisplayContext.js';
import { escapeCatalogPattern } from './JavaScriptTextCatalog.js';

export class ExtraWindowTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'ExtraWindow';
    }

    getPluginLabel() {
        return 'ExtraWindow';
    }

    getCacheType() {
        return 'plugin_extra_window';
    }

    appendEntriesFromWindowList(rawWindowList, scope, output) {
        const windowEntries = parseStructArraySafely(rawWindowList);
        for (let index = 0; index < windowEntries.length; index++) {
            const entry = windowEntries[index];
            const text = typeof entry.Text === 'string' ? entry.Text : '';
            if (!this.isUsableText(text)) {
                continue;
            }

            output.push({
                text,
                source: {
                    scope,
                    windowIndex: index,
                },
            });
        }
    }

    enablePluginTranslation() {
        if (
            !window.Window_SceneExtra?.prototype ||
            typeof Window_SceneExtra.prototype.drawAllText !== 'function'
        ) {
            return false;
        }

        const translator = this;
        const original = Window_SceneExtra.prototype.drawAllText;

        Window_SceneExtra.prototype.drawAllText = function () {
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime)) {
                return withVariableDisplayContext(() => original.apply(this, arguments));
            }

            const sourceText = this._data.Text;
            let translated = translator.resolveRuntimeTranslation(sourceText, runtime);
            // Literal actor captions can remain in an otherwise translated HUD.
            // Reuse proven database sources, never harvest the displayed template.
            const actorNames = (window.$dataActors || [])
                .filter(Boolean)
                .map((actor) => actor._translateOriginal?.name || actor.name)
                .filter((name) => typeof name === 'string' && name && sourceText.includes(name));
            const names = [...new Set(actorNames)].sort((a, b) => b.length - a.length);
            if (names.length) {
                const pattern = new RegExp(
                    '(^|[\\s\\]])(' +
                        names.map(escapeCatalogPattern).join('|') +
                        ')(?=$|[\\s\\\\:：])',
                    'g'
                );
                translated = translated.replace(
                    pattern,
                    (_, prefix, name) =>
                        prefix +
                        translator.resolveRuntimeTranslation(name, runtime, 'actor_name', {
                            harvestMissing: false,
                        })
                );
            }
            if (translated === sourceText)
                return withVariableDisplayContext(() => original.apply(this, arguments));

            this._data.Text = translated;
            try {
                return withVariableDisplayContext(() => original.apply(this, arguments));
            } finally {
                this._data.Text = sourceText;
            }
        };
        return true;
    }

    buildScanEntries() {
        const entries = [];

        const pluginEntry = this.findPluginEntry(this.getPluginName());
        this.appendEntriesFromWindowList(
            pluginEntry?.parameters?.WindowList,
            'pluginEntry',
            entries
        );

        return entries;
    }
}
