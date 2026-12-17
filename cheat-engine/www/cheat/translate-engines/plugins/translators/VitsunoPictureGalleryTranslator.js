import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalPluginEventLists, readOriginalPluginParameters } from './TranslatorHelpers.js';

const GALLERY_COMMAND = /^PictureGallery(?:(_varID)(?:\[([\d,]+)\])?)?$/;

export class VitsunoPictureGalleryTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'Vitsuno_PictureGallery';
    }

    getSourcePluginNames() {
        return [];
    }

    shouldScanEventData() {
        return false;
    }

    async collectAdditionalTexts() {
        const [parameters, lists] = await Promise.all([
            readOriginalPluginParameters(this.getPluginAliases()),
            readOriginalPluginEventLists(),
        ]);
        const menuLabel = parameters['Command Name'];
        if (parameters['On Menu'] === '1' && this.isUsableText(menuLabel)) {
            this.entries.set(menuLabel, { text: menuLabel });
        }
        for (const list of lists) {
            for (const command of list) {
                if (command.code !== 356) continue;
                const [name, action, , text] = command.parameters[0].split(' ');
                const match = GALLERY_COMMAND.exec(name);
                if (!match || action !== 'SetText' || !this.isUsableText(text)) continue;
                if (match[1] && (!match[2] || match[2].split(',').includes('3')) && /\d/.test(text))
                    continue;
                this.entries.set(text, { text });
            }
        }
    }

    enablePluginTranslation() {
        const gallery = window.Window_PictureGalleryList?.prototype;
        if (!gallery?.updateHelp) return false;

        const translator = this;
        const updateHelp = gallery.updateHelp;
        gallery.updateHelp = function (...args) {
            const runtime = translator.getRuntime();
            const help = this._helpWindow;
            if (!help || !translator.isRuntimeTranslationActive(runtime))
                return updateHelp.apply(this, args);

            const setText = help.setText;
            const descriptor = Object.getOwnPropertyDescriptor(help, 'setText');
            help.setText = function (text, ...params) {
                return setText.call(
                    this,
                    translator.resolveRuntimeTranslation(text, runtime),
                    ...params
                );
            };
            try {
                return updateHelp.apply(this, args);
            } finally {
                if (descriptor) Object.defineProperty(help, 'setText', descriptor);
                else delete help.setText;
            }
        };

        const manager = window.TextManager;
        const menuLabel = manager && Object.getOwnPropertyDescriptor(manager, 'picGallery');
        if (menuLabel?.configurable && menuLabel.get) {
            Object.defineProperty(manager, 'picGallery', {
                ...menuLabel,
                get() {
                    const text = menuLabel.get.call(this);
                    const runtime = translator.getRuntime();
                    return translator.isRuntimeTranslationActive(runtime)
                        ? translator.resolveRuntimeTranslation(text, runtime)
                        : text;
                },
            });
        }

        this.precomputeCounts().catch((error) =>
            console.error('[Vitsuno_PictureGallery] Source scan failed', error)
        );
        return true;
    }
}
