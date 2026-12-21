import { SourceTextCatalogTranslator } from '../SourceTextCatalogTranslator.js';
import {
    getCatalogDrawingContext,
    registerCatalogTextNormalizer,
} from '../CatalogDrawingContext.js';
import { parseJsonSafely, readOriginalPluginParameters } from './TranslatorHelpers.js';
import { escapeCatalogPattern } from './JavaScriptTextCatalog.js';

const SYSTEM_PREFIX =
    /^(?:SaveList_(?:purpose|nowmap|playtime|savetime)|Altmenu_(?:mainQuestCount|nextEXP|EquipATK|EquipDEF)|EquipScn_(?!NON)|MapLv|MapExp|mind_less_o)/;

function normalizeKaniDisplay(text) {
    const raw = text.split('\x1b').join('\\');
    const source = raw.replace(/^(?:\\[{}])+|(?:\\[{}])+$/g, '');
    if (!source || source === text) return null;
    const startLength = raw.match(/^(?:\\[{}])+/)?.[0].length || 0;
    const endLength = raw.match(/(?:\\[{}])+$/)?.[0].length || 0;
    const start = text.slice(0, startLength);
    const end = endLength ? text.slice(-endLength) : '';
    return {
        text: source,
        restore: (display) =>
            start + (text.includes('\x1b') ? display.replace(/\\/g, '\x1b') : display) + end,
    };
}

/** iii/KANI author suite (MZ, RJ01187104). Original UI scripts, Purpose and
 * SystemTexts catalogs cover HUD, menu, upgrades, adult status and save details.
 * Only display-owned ADT note values are collected; item metadata stays original. */
export class KaniUiTranslator extends SourceTextCatalogTranslator {
    getPluginName() {
        return 'AltMenuScreenKANI';
    }
    getPluginAliases() {
        return [
            'AltMenuScreenKANI',
            'TMMapHpGauge_Custom',
            'iiiOriginalDatabases',
            'IIISaveInfoEx',
            'iiiAltSaveScreen_k',
            'iiiKANIUpgrade',
            'iiiKANIscriptCommand',
            'iiiFormulaWeapon',
            'IIISceneItem',
        ];
    }
    getCacheType() {
        return 'plugin_kani_ui';
    }
    shouldScanEventData() {
        return false;
    }
    upgradeLabel(text) {
        if (typeof text !== 'string') return null;
        const label =
            text.match(/^(【現在の[^\n]+Lv】：)\\c\[2\]\d+\\c\[0\]$/i)?.[1] ||
            text.match(/^(\[所持強化ポイント\][^\n]+\\c\[17\])\d+\\c\[0\]$/i)?.[1];
        return this.entries.has(label) ? label : null;
    }
    isComposedMessage(lines) {
        return (
            lines?.length === 4 &&
            /^強化ポイントを.*？$/.test(lines[1]) &&
            typeof lines[2] === 'string' &&
            !lines[2].trim() &&
            /^\[所持強化ポイント\].*消費ポイント：\\c\[17\]\d+\\c\[0\]$/i.test(lines[3])
        );
    }
    cacheMessageTranslation(text, message, runtime) {
        if (/^(?:強化ポイントを.*？$|\[所持強化ポイント\])/.test(text) || this.upgradeLabel(text))
            return;
        super.cacheMessageTranslation(text, message, runtime);
    }
    isCatalogMessageSource(text) {
        return super.isCatalogMessageSource(text) || !!this.upgradeLabel(text);
    }
    resolveText(text, runtime, depth = 0, allowFragments = true) {
        const label = this.upgradeLabel(text);
        if (!label) return super.resolveText(text, runtime, depth, allowFragments);
        return super.resolveText(label, runtime, depth, false) + text.slice(label.length);
    }
    addScriptDisplayText(script, inline = false) {
        const source = inline
            ? script.replace(/\\v\[\d+\]/gi, '0').replace(/\\(?=c\[)/gi, '\\\\')
            : script;
        try {
            for (const { text, parts } of this.extractCatalog(source).entries) {
                if (parts) continue;
                for (const line of text.replace(/\\c\[\d+\]/gi, '').split(/\\n|\n/)) {
                    if (!/\p{L}/u.test(line)) continue;
                    this.scriptLabels.add(line);
                    this.entries.set(line, { text: line });
                }
            }
        } catch (error) {
            console.warn('[KaniUi] Cannot parse text script', error);
        }
    }

    collectInlinePictureScripts(events) {
        for (const event of events)
            for (const list of event?.pages?.map(({ list }) => list) || [event?.list])
                for (const command of list || []) {
                    const [plugin, name, , args] = command.parameters || [];
                    if (command.code !== 357 || !/DTextPicture$/i.test(plugin) || name !== 'dText')
                        continue;
                    for (const [, script] of (args?.text || '').matchAll(/\\js<([^\r\n]+?)>/gi))
                        this.addScriptDisplayText(script, true);
                }
    }

    async collectAdditionalTexts() {
        this.scriptLabels = new Set();
        const textScript = this.findPluginEntry('TextScriptBase');
        if (this.findPluginEntry('DescriptionTemplate')?.status && this.extractCatalog) {
            const parameters = await readOriginalPluginParameters(['DescriptionTemplate']);
            for (const field of ['weaponTemplate', 'armorTemplate']) {
                for (const template of parseJsonSafely(parameters?.[field], []) || [])
                    for (const [, text] of template.matchAll(/\[([^\\[\]]+):\$\{\w+\}\]/g))
                        this.entries.set(text, { text });
            }
        }
        if (textScript?.status && this.extractCatalog) {
            const parameters = await readOriginalPluginParameters(['TextScriptBase']);
            for (const row of parseJsonSafely(parameters?.TextList, []) || []) {
                const entry = parseJsonSafely(row, row);
                if (typeof entry?.Text === 'string' && !entry.Text.trimStart().startsWith('\\'))
                    this.addScriptDisplayText(entry.Text);
            }
            const response = await fetch('data/CommonEvents.json');
            if (response.ok)
                this.collectInlinePictureScripts(parseJsonSafely(await response.text(), []));
        }
        if (this.findPluginEntry('iiiOriginalDatabases')?.status) {
            for (const filename of ['Purpose', 'SystemTexts']) {
                const response = await fetch(`data/${filename}.json`);
                if (!response.ok) throw new Error(`Cannot read KANI source: ${filename}`);
                const data = parseJsonSafely(await response.text());
                if (!data || typeof data !== 'object')
                    throw new Error(`Invalid KANI source: ${filename}`);
                if (filename === 'Purpose') {
                    for (const row of data)
                        if (row?.purposeText)
                            this.entries.set(row.purposeText, { text: row.purposeText });
                } else {
                    for (const [key, text] of Object.entries(data)) {
                        if (!key.startsWith('_') && typeof text === 'string' && text.trim()) {
                            this.entries.set(text, { text });
                            if (SYSTEM_PREFIX.test(key)) {
                                const template = text + '\\COT[0]';
                                this.entries.set(template, { text: template, parts: [text, ''] });
                            }
                        }
                    }
                }
            }
        }
        const mapInfosResponse = await fetch('data/MapInfos.json');
        if (!mapInfosResponse.ok) throw new Error('Cannot read KANI map captions');
        const mapInfos = parseJsonSafely(await mapInfosResponse.text());
        if (!Array.isArray(mapInfos)) throw new Error('Invalid KANI map captions');
        const { loadMapDataById } =
            await import('../../../js/translation-runtime/ObjectTranslationModalMethods.js');
        for (const info of mapInfos) {
            if (!info?.id) continue;
            const map = await loadMapDataById(info.id);
            if (textScript?.status && this.extractCatalog && map?.events)
                this.collectInlinePictureScripts(map.events);
            if (map?.displayName)
                this.entries.set(map.displayName, { text: map.displayName, cacheType: 'map_name' });
        }
        for (const filename of ['Items', 'Weapons', 'Armors']) {
            const response = await fetch(`data/${filename}.json`);
            if (!response.ok) throw new Error(`Cannot read KANI notes: ${filename}`);
            const rows = parseJsonSafely(await response.text());
            if (!Array.isArray(rows)) throw new Error(`Invalid KANI notes: ${filename}`);
            for (const row of rows) {
                if (row?.description && /<SG(?:説明|Description)/i.test(row.note || ''))
                    this.entries.set(row.description, {
                        text: row.description,
                        cacheType: filename.slice(0, -1).toLowerCase() + '_description',
                    });
                for (const match of (row?.note || '').matchAll(/<ADTs?:([^>]+)>/gi)) {
                    const text = match[1].trim();
                    if (text) this.entries.set(text, { text });
                }
            }
        }
    }
    enablePluginTranslation() {
        if (!super.enablePluginTranslation()) return false;
        registerCatalogTextNormalizer(this.getPluginName(), normalizeKaniDisplay);
        this.hookDrawing(window.Window_Base.prototype, 'createTextState');
        this.hookDrawing(window.Window_Base.prototype, 'textWidth');
        this.hookDrawing(window.Window_Base.prototype, 'convertEscapeCharacters');
        const translator = this;
        const help = window.Window_Help?.prototype;
        if (help?.refresh) {
            const refresh = help.refresh;
            help.refresh = function (...args) {
                const text = this._text;
                const display = translator.resolveText(text, translator.getRuntime(), 0, false);
                const context = getCatalogDrawingContext();
                if (display === text) return refresh.apply(this, args);
                context.depth++;
                this._text = display;
                try {
                    return refresh.apply(this, args);
                } finally {
                    this._text = text;
                    context.depth--;
                }
            };
        }
        const glossary = window.Window_Glossary?.prototype;
        if (glossary?.drawTextEx) this.hookDrawing(glossary, 'drawTextEx');
        const manager = window.PluginManagerEx;
        const picture = window.Game_Picture?.prototype;
        if (
            this.findPluginEntry('TextScriptBase')?.status &&
            manager?.convertEscapeCharactersEx &&
            picture?.updateDText
        ) {
            const update = picture.updateDText;
            picture.updateDText = function (...args) {
                if (!/\\JS(?:<|\[)/i.test(this.dTextInfo?.value || ''))
                    return update.apply(this, args);
                const convert = manager.convertEscapeCharactersEx;
                manager.convertEscapeCharactersEx = function (text, ...values) {
                    const result = convert.call(this, text, ...values);
                    return /\\JS(?:<|\[)/i.test(text.split('\x1b').join('\\'))
                        ? translator.translateScriptOutput(result)
                        : result;
                };
                try {
                    return update.apply(this, args);
                } finally {
                    manager.convertEscapeCharactersEx = convert;
                }
            };
        }
        this.precomputeCounts().catch((error) =>
            console.error('[KaniUi] Source hydration failed', error)
        );
        return true;
    }

    translateScriptOutput(text) {
        const runtime = this.getRuntime();
        if (!this.scriptLabelPattern || !this.isRuntimeTranslationActive(runtime)) return text;
        return text.replace(this.scriptLabelPattern, (source) =>
            this.resolveRuntimeTranslation(source, runtime)
        );
    }

    compileSourceEntries() {
        super.compileSourceEntries();
        const labels = [...(this.scriptLabels || [])].sort((a, b) => b.length - a.length);
        this.scriptLabelPattern = labels.length
            ? new RegExp(labels.map(escapeCatalogPattern).join('|'), 'g')
            : null;
    }
}
