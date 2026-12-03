import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { getCatalogDrawingContext } from '../CatalogDrawingContext.js';
import { TAG_TYPE, TAG_STYLE } from '../../ai-engine/constants.js';

/** SeparateChoiceWindow (MV, 2017/2018 build): command-authored choice captions.
 * The closure-local renderer measures commandName before drawing. Supply a
 * presentation-only command list for both operations; selection indices stay native.
 */
export class SeparateChoiceWindowTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'SeparateChoiceWindow';
    }
    getPluginLabel() {
        return 'Separate Choice Window';
    }
    getCacheType() {
        return 'plugin_separate_choice_window';
    }
    getSourcePluginNames() {
        return [];
    }
    shouldScanEventData() {
        return false;
    }
    collectCommandTexts(list = []) {
        for (const command of list) {
            if (command.code !== 356) continue;
            // Native command356 splits on ASCII spaces and this plugin uses args[0].
            const [token, text] = String(command.parameters[0]).split(' ');
            if (token === '選択肢：' && this.isUsableText(text)) this.entries.set(text, { text });
        }
    }
    async collectAdditionalTexts() {
        const read = async (name) => {
            const response = await fetch(`data/${name}.json`);
            if (!response.ok) throw new Error(`Cannot read original ${name}: ${response.status}`);
            return response.json();
        };
        const [events, maps] = await Promise.all([read('CommonEvents'), read('MapInfos')]);
        for (const event of events) if (event) this.collectCommandTexts(event.list);
        for (const info of maps) {
            if (!info?.id) continue;
            const map = await read(`Map${String(info.id).padStart(3, '0')}`);
            for (const event of map.events || [])
                for (const page of event?.pages || []) this.collectCommandTexts(page.list);
        }
    }
    enablePluginTranslation() {
        const prototype = window.Window_Selectable?.prototype;
        if (typeof prototype?.drawAllItems !== 'function') return false;
        this.registerPluginCustomTags(
            ['S', 'E'].map((tagSymbol) => ({
                tagSymbol,
                description: 'SeparateChoiceWindow fixed-position custom icon',
                type: TAG_TYPE.WITH_NUMERIC_PARAMETER,
                style: TAG_STYLE.ESCAPE,
                requiredConsistency: true,
                reservedWidth: 0,
            }))
        );
        const original = prototype.drawAllItems;
        const translator = this;
        prototype.drawAllItems = function (...args) {
            if (
                this.constructor.name !== 'Window_OriginalSepChoiceList' ||
                !translator.isRuntimeTranslationActive()
            )
                return original.apply(this, args);
            const source = this._list;
            this._list = source.map((command) => ({
                ...command,
                name: translator.resolveRuntimeTranslation(command.name),
            }));
            const drawing = getCatalogDrawingContext();
            drawing.depth++;
            try {
                return original.apply(this, args);
            } finally {
                drawing.depth--;
                this._list = source;
            }
        };
        this.precomputeCounts().catch((error) =>
            console.error('[SeparateChoiceWindowTranslator] Source scan failed', error)
        );
        return true;
    }
}
