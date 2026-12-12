import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import { withCatalogDrawing, getCatalogDrawingContext } from '../CatalogDrawingContext.js';
import { parseJsonSafely, readOriginalPluginJson } from './TranslatorHelpers.js';

const PLUGINS = [
    'Core',
    'H',
    'HFx',
    'Message',
    'Battle',
    'Screen',
    'Town',
    'Debug',
    'Credits',
    'UI',
    'BattleUI',
    'HTouch',
    'Minimap',
    'Guild',
    'Extras',
    'Steal',
    'Seduce',
    'Kudoki',
    'Story',
    'DunLook',
].map((name) => 'YN_' + name);

const TABLE_FIELDS = {
    Flow: ['title', 'waitWhy', 'place', 'name', 'chap'],
    HTouch: ['lines', 'scenes'],
    Quests: ['title', 'rewardText', 'ask', 'found', 'report'],
    Requests: ['title', 'note', 'hint', 'offer', 'thanks'],
    TownRoofs: ['name'],
    Lines: ['*'],
    Npc: ['*'],
    Skin: ['*'],
    HLines: ['フェイラ', 'ベリッセ', 'リサ', 'pose'],
    Steal: ['*'],
    Seduce: [
        'say',
        'r',
        'r0',
        'r1',
        'r2',
        'r3',
        'do',
        'do2',
        'do3',
        'fail',
        'block',
        'giveup',
        'bridge',
        'early',
        'fall',
        'lightYield',
        'toPhase',
    ],
};
const MESSAGE_TABLES = new Set(['Lines', 'Npc', 'Skin', 'HLines', 'Steal', 'Seduce']);
const MESSAGE_GLYPH_FRAME = /\b(?:flushTextState|processNormalCharacter)\b/;
const DUNGEON_NAME = /^(迷宮\d+層)（(.+)）$/;
const COMPOSITE_LABEL = /(\u3000|（|）| (?=\d+\/\d+))/;
const REPEAT_CHOICES = new Set(['もう一度抱く', '口でしてもらう', '終わりにする']);
const SCRIPT_SPEAKER = /^(?:地の文|ブレン|セルム|ベリッセ|フェイラ|リサ)(?:［[^］]*］)?：(.+)$/;
const RECORD_MARK = /^([◆◇] )(.+?)(（断られた）)?$/;

function touchMessageSources(value) {
    const body = stripTouchTags(value);
    return body.split('／').flatMap((fragment) => {
        const line = fragment.trim().replace(/^(.+?)［[^］]*］：/, '$1：');
        if (/^音：\S|^合図：(?:キスをやめる|キスする)/.test(line)) return [];
        return [/^(.+?)：(.*)$/.exec(line)?.[2] ?? line];
    });
}

function stripTouchTags(value) {
    return value.replace(/^《(?:心|前)》\s*/, '').replace(/^〔[^〕]+〕\s*/, '');
}

function classifySuiteText(ancestors, node, plugin) {
    if (REPEAT_CHOICES.has(node.value)) return { cacheType: 'choice' };
    for (let index = ancestors.length - 1; index >= 0; index--) {
        const call = ancestors[index];
        if (call.type === 'ObjectExpression') {
            const parameters = ancestors[index + 1];
            if (parameters?.key?.name !== 'parameters') continue;
            const code = call.properties.find(({ key }) => key?.name === 'code')?.value?.value;
            if (code === 401) return { cacheType: 'message' };
            if (code === 402) return { cacheType: 'choice' };
        }
        if (call.type !== 'CallExpression') continue;
        const argument = ancestors[index + 1] || node;
        const method = call.callee.name || call.callee.property?.name;
        if (method === 'msg' && argument === call.arguments[plugin === 'YN_UI' ? 1 : 0])
            return { cacheType: 'message' };
        if (argument !== call.arguments[0]) continue;
        if (method === 'sysMsg') return { cacheType: 'message', prefix: '\\C[6]' };
        if (
            ['msgList', 'choiceList'].includes(method) ||
            (method === 'add' && call.callee.object?.name === '$gameMessage')
        )
            return { cacheType: 'message' };
        if (method === 'setChoices' && call.callee.object?.name === '$gameMessage')
            return { cacheType: 'choice' };
    }
}

function collectTableText(value, fields, add, visible = fields.includes('*'), field = '') {
    if (typeof value === 'string') {
        if (visible && value.trim()) add(value, field);
        return;
    }
    if (Array.isArray(value)) {
        for (const child of value) collectTableText(child, fields, add, visible, field);
    } else if (value && typeof value === 'object') {
        for (const [key, child] of Object.entries(value)) {
            if (key.startsWith('_')) continue;
            collectTableText(child, fields, add, visible || fields.includes(key), key);
        }
    }
}

// YushaNakama 1.0.0 (MZ). The author suite draws custom windows and sprite bitmaps.
export class YushaNakamaTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'YN_Core';
    }

    getPluginAliases() {
        return PLUGINS;
    }

    getPluginLabel() {
        return 'YushaNakama custom UI';
    }

    getCacheType() {
        return 'plugin_yusha_nakama';
    }

    shouldScanEventData() {
        return false;
    }

    collectSourceCatalog(source, plugin) {
        const catalog = this.extractCatalog(source, (ancestors, node) =>
            classifySuiteText(ancestors, node, plugin)
        );
        if (plugin === 'YN_H') {
            for (const entry of [...catalog.entries]) {
                const match = SCRIPT_SPEAKER.exec(entry.text);
                if (!match) continue;
                catalog.entries.push({
                    ...entry,
                    text: match[1],
                    parts: entry.parts && [
                        entry.parts[0].slice(entry.text.indexOf('：') + 1),
                        ...entry.parts.slice(1),
                    ],
                    cacheType: 'message',
                });
            }
        }
        return catalog;
    }

    isDisplayFragment() {
        return false;
    }

    async collectAdditionalTexts() {
        this.touchBubbleSources = new Set();
        const commonEvents = await readOriginalPluginJson('CommonEvents');
        for (const event of commonEvents) {
            const heading = /^(?:\d-|[A-Z]+-)\S+\s+(.+)$/.exec(event?.name)?.[1];
            if (!heading || /^H(?:途中|事後)/.test(heading)) continue;
            const text = heading
                .replace(/【.*$/, '')
                .replace(/（[^）]*）?/g, '')
                .trim();
            if (text) this.entries.set(text, { text });
        }
        const mapInfos = await fetch('data/MapInfos.json');
        if (!mapInfos.ok) throw new Error('Cannot read YushaNakama map names');
        this.mapNames = new Set();
        for (const info of parseJsonSafely(await mapInfos.text(), [])) {
            if (this.isUsableText(info?.name)) this.mapNames.add(info.name);
            const match = DUNGEON_NAME.exec(info?.name);
            if (!match) continue;
            for (const text of match.slice(1))
                this.entries.set(text, { text, cacheType: 'map_name' });
        }
        await Promise.all(
            Object.entries(TABLE_FIELDS).map(async ([name, fields]) => {
                const response = await fetch('data/YN_' + name + '.json');
                if (!response.ok) throw new Error('Cannot read YushaNakama table ' + name);
                const data = parseJsonSafely(await response.text());
                if (name === 'Quests')
                    for (const section of Object.values(data.hidden || {}))
                        for (const [, text] of section)
                            if (this.isUsableText(text))
                                this.entries.set(text, { text, cacheType: 'message' });
                if (name === 'HLines')
                    for (const text of Object.keys(data.pose || {}))
                        if (!this.entries.has(text)) this.entries.set(text, { text });
                collectTableText(data, fields, (value, field) => {
                    if (name === 'HTouch') {
                        for (const text of touchMessageSources(value)) {
                            if (this.isUsableText(text))
                                this.entries.set(text, { text, cacheType: 'message' });
                        }
                        this.touchBubbleSources.add(stripTouchTags(value));
                        return;
                    }
                    let cacheType = MESSAGE_TABLES.has(name) ? 'message' : this.getCacheType();
                    if (cacheType === 'message' && field === 'place') return;
                    let text = value;
                    if (name === 'HLines') {
                        text = /^(.+?)：(.*)$/.exec(value)?.[2] ?? value;
                        if (field.startsWith('bubble_')) {
                            text = text.replace(/^「|」$/g, '');
                            cacheType = this.getCacheType();
                        }
                    }
                    if (name === 'Seduce' || name === 'Quests')
                        text = SCRIPT_SPEAKER.exec(text)?.[1] ?? text;
                    if (name === 'Quests' && ['ask', 'found', 'report'].includes(field))
                        cacheType = 'message';
                    if (this.isUsableText(text) && this.entries.get(text)?.cacheType !== 'map_name')
                        this.entries.set(text, { text, cacheType });
                });
            })
        );
    }

    resolveText(text, runtime, depth = 0) {
        if (
            !depth &&
            this.isRuntimeTranslationActive(runtime) &&
            (this.mapNames?.has(text) || DUNGEON_NAME.test(text))
        )
            return this.resolveMapName(text, runtime);
        const translated = super.resolveText(text, runtime, depth, false);
        if (
            translated === text &&
            !depth &&
            this.touchBubbleSources?.has(text) &&
            this.isRuntimeTranslationActive(runtime)
        ) {
            const previous = this.resolveRuntimeTranslation(text, runtime, this.getCacheType(), {
                trackUsage: false,
            });
            if (previous !== text) return previous;
        }
        if (translated === text && depth === 1 && text.startsWith('→ ')) {
            const [, reward, more = ''] = /^→ (.+?)(ほか)?$/.exec(text) || [];
            if (reward)
                return (
                    '→ ' +
                    this.resolveText(reward, runtime, 2) +
                    (more ? ' ' + this.resolveText(more, runtime, 2) : '')
                );
        }
        if (
            translated !== text ||
            depth ||
            !this.isUsableText(text) ||
            !this.isRuntimeTranslationActive(runtime)
        )
            return translated;
        if (text.startsWith('次の「')) {
            const withHeart = text.replace('次の「', '次の♥「');
            const resolved = super.resolveText(withHeart, runtime, 0, false);
            if (resolved !== withHeart) return resolved.replace(/\s*♥\s*/, ' ').trim();
        }
        const record = RECORD_MARK.exec(text);
        if (record) {
            const [, mark, name, suffix = ''] = record;
            return mark + this.resolveText(name, runtime, 1) + this.resolveText(suffix, runtime, 1);
        }
        const parts = text.split(COMPOSITE_LABEL);
        if (parts.length === 1) return text;
        return parts.map((part) => this.resolveText(part, runtime, 1)).join('');
    }

    resolveMapName(text, runtime) {
        const translated = this.resolveRuntimeTranslation(text, runtime, 'map_name');
        const match = DUNGEON_NAME.exec(text);
        if (!match) return translated;
        const [, floor, area] = match;
        if (translated !== text)
            return translated.replace(area, () => this.resolveText(area, runtime));
        return this.resolveText(floor, runtime) + '（' + this.resolveText(area, runtime) + '）';
    }

    resolveMessageText(text, runtime) {
        const complete = super.resolveText(text, runtime, 0, false);
        if (complete !== text) return complete;
        if (text.startsWith('\\C[6]')) {
            const body = text.slice(5);
            const previous = this.resolveRuntimeTranslation(body, runtime, this.getCacheType(), {
                trackUsage: false,
            });
            if (previous !== body) return text.slice(0, 5) + previous;
        }
        return text
            .split('\n')
            .map((line) => {
                const resolved = super.resolveText(line, runtime, 0, false);
                return resolved !== line
                    ? resolved
                    : this.resolveRuntimeTranslation(
                          line,
                          runtime,
                          ['message', 'message_portrait', this.getCacheType()],
                          { trackUsage: false }
                      );
            })
            .join('\n');
    }

    hookSuiteDrawing(prototype, method, suiteFrame) {
        const original = prototype[method];
        const translator = this;
        prototype[method] = function (text, ...args) {
            const runtime = translator.getRuntime();
            if (
                !translator.isUsableText(text) ||
                !translator.isRuntimeTranslationActive(runtime) ||
                getCatalogDrawingContext().depth
            )
                return original.call(this, text, ...args);
            if (translator.optionWindow !== this) {
                const stack = new Error().stack || '';
                if (!suiteFrame.test(stack) || MESSAGE_GLYPH_FRAME.test(stack))
                    return original.call(this, text, ...args);
            }

            return withCatalogDrawing(translator, text, (translated) =>
                original.call(this, translated, ...args)
            );
        };
    }

    enablePluginTranslation() {
        const bitmap = window.Bitmap?.prototype;
        const base = window.Window_Base?.prototype;
        const options = window.Window_Options?.prototype;
        const message = window.Window_Message?.prototype;
        if (!bitmap?.drawText || !base?.drawTextEx || !base.drawText || !options?.drawItem)
            return false;
        const enabled = PLUGINS.filter((name) => this.findPluginEntry(name)?.status);
        const suiteFrame = new RegExp(
            '[\\\\/]js[\\\\/]plugins[\\\\/](?:' + enabled.join('|') + ')\\.js:\\d+:\\d+'
        );
        this.hookSuiteDrawing(bitmap, 'drawText', suiteFrame);
        this.hookSuiteDrawing(base, 'drawText', suiteFrame);
        this.hookSuiteDrawing(base, 'drawTextEx', suiteFrame);
        const drawItem = options.drawItem;
        const translator = this;
        if (message?.convertEscapeCharacters) {
            const convert = message.convertEscapeCharacters;
            message.convertEscapeCharacters = function (text) {
                const runtime = translator.getRuntime();
                if (
                    translator.isRuntimeTranslationActive(runtime) &&
                    text === window.$gameMessage?._translateOriginalText
                ) {
                    return convert.call(this, translator.resolveMessageText(text, runtime));
                }
                return convert.call(this, text);
            };
        }
        options.drawItem = function (index) {
            if (!/^yn[A-Z]/.test(this.commandSymbol(index))) return drawItem.call(this, index);
            const previous = translator.optionWindow;
            translator.optionWindow = this;
            try {
                return drawItem.call(this, index);
            } finally {
                translator.optionWindow = previous;
            }
        };
        this.precomputeCounts().catch((error) =>
            console.error('[YushaNakama] Catalog scan failed', error)
        );
        return true;
    }
}
