import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { readOriginalPluginEventLists } from './TranslatorHelpers.js';

const HISTORY_COMMAND = /^(?:principalHistory|activeHistory|overHistory) (.+)$/;
const SAVE_LABELS = ['シッカリ', 'ソクヌキ', '体験版のデータは使用できません。'];

function withDrawText(target, resolveText, draw) {
    const drawText = target.drawText;
    const descriptor = Object.getOwnPropertyDescriptor(target, 'drawText');
    target.drawText = function (text, ...args) {
        return drawText.call(this, resolveText(text), ...args);
    };
    try {
        return draw();
    } finally {
        if (descriptor) Object.defineProperty(target, 'drawText', descriptor);
        else delete target.drawText;
    }
}

/** RJ305302 099_Integration (MV): history entries and save summaries from authored event commands. */
export class GfKatyHistoryTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return '099_Integration';
    }

    getCacheType() {
        return 'plugin_gf_katy_history';
    }

    getSourcePluginNames() {
        return [];
    }

    shouldScanEventData() {
        return false;
    }

    async collectAdditionalTexts() {
        for (const text of SAVE_LABELS) this.entries.set(text, { text });
        for (const list of await readOriginalPluginEventLists()) {
            for (const command of list) {
                if (command.code !== 356) continue;
                const text = HISTORY_COMMAND.exec(command.parameters?.[0])?.[1];
                if (this.isUsableText(text)) this.entries.set(text, { text });
            }
        }
    }

    enablePluginTranslation() {
        const history = window.Window_History?.prototype;
        const save = window.Window_SavefileList?.prototype;
        if (!history?.drawItem || !save?.drawMemo || !save?.drawDifficulty) return false;

        const translator = this;
        const drawHistory = history.drawItem;
        history.drawItem = function (...args) {
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime))
                return drawHistory.apply(this, args);
            return withDrawText(
                this.contents,
                (text) => {
                    if (typeof text !== 'string' || !text.startsWith(' ')) return text;
                    const source = text.slice(1);
                    return translator.entries.has(source)
                        ? ' ' + translator.resolveRuntimeTranslation(source, runtime)
                        : text;
                },
                () => drawHistory.apply(this, args)
            );
        };

        const drawMemo = save.drawMemo;
        save.drawMemo = function (info, ...args) {
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime))
                return drawMemo.call(this, info, ...args);
            const source = info?.memo;
            const preview = source?.length > 18 ? source.slice(0, 18) + '...' : source;
            return withDrawText(
                this,
                (text) => {
                    if (SAVE_LABELS.includes(text))
                        return translator.resolveRuntimeTranslation(text, runtime);
                    if (!info?.debug && text === preview && translator.entries.has(source)) {
                        const translated = translator.resolveRuntimeTranslation(source, runtime);
                        if (translated !== source) return translated;
                    }
                    return text;
                },
                () => drawMemo.call(this, info, ...args)
            );
        };

        const drawDifficulty = save.drawDifficulty;
        save.drawDifficulty = function (...args) {
            const runtime = translator.getRuntime();
            if (!translator.isRuntimeTranslationActive(runtime))
                return drawDifficulty.apply(this, args);
            return withDrawText(
                this,
                (text) =>
                    SAVE_LABELS.includes(text)
                        ? translator.resolveRuntimeTranslation(text, runtime)
                        : text,
                () => drawDifficulty.apply(this, args)
            );
        };
        this.precomputeCounts().catch((error) =>
            console.error(`[${this.getPluginName()}] History scan failed`, error)
        );
        return true;
    }
}
