import { ExternBaseTranslator } from '../ExternBaseTranslator.js';
import { parseJsonSafely } from './TranslatorHelpers.js';

const SECTION_HEADER = /^####\s*([0-9A-Za-z_]+)/gm;
const BRANCH_MARKER = /^\s*<(?:掛け合い[^>]+|進行度\d+|\/掛け合い)>[ \t]*$/gm;

export function collectNovelEngineScenarioEntries(novel, documents, { maxChars, perPage }) {
    const entries = [];
    for (const raw of documents) {
        const normalized = novel.normalizeDailyTalkSections(raw);
        const headers = [...normalized.matchAll(SECTION_HEADER)];
        const seen = new Set();
        const sections = headers.length
            ? headers.flatMap((header, index) => {
                  const id = header[1];
                  if (seen.has(id)) return [];
                  seen.add(id);
                  return [
                      novel.extractChapterFromDoc(
                          normalized.slice(header.index, headers[index + 1]?.index),
                          id
                      ),
                  ];
              })
            : [normalized];
        for (const section of sections) {
            if (!section) continue;
            // The native parser picks one branch using the current game state.
            // Keep each authored branch's paragraphs for an offline catalog.
            for (const block of novel.parseScenario(section.replace(BRANCH_MARKER, '\n'))) {
                if (
                    !['chara', 'mob', 'protagonist', 'narration'].includes(block.type) ||
                    !block.text
                )
                    continue;
                if (block.name) entries.push({ text: block.name, cacheType: 'actor_name' });
                const lines = novel.wrapText(block.text, maxChars);
                for (const page of novel.paginate(lines, perPage))
                    entries.push({ text: page.join('\n'), cacheType: 'message' });
            }
        }
    }
    return entries;
}

async function readScenarioDocuments(pack) {
    const response = await fetch('data/Scenario.pack');
    if (!response.ok) throw new Error('Cannot read NovelEngine Scenario.pack');
    const bytes = Buffer.from(await response.arrayBuffer());
    if (bytes.subarray(0, 8).toString() !== 'SCPK0001')
        throw new Error('Unsupported NovelEngine scenario pack');
    const { algo, key, iv } = pack.CRYPTO;
    const decipher = require('crypto').createDecipheriv(
        algo,
        Buffer.from(key, 'hex'),
        Buffer.from(iv, 'hex')
    );
    const text = Buffer.concat([decipher.update(bytes.subarray(8)), decipher.final()]).toString(
        'utf8'
    );
    const documents = parseJsonSafely(text);
    if (!documents || typeof documents !== 'object')
        throw new Error('Invalid NovelEngine scenarios');
    return Object.values(documents).filter((value) => typeof value === 'string');
}

/** NovelEngine (MV, unversioned). Speaker keys also select portraits, colors and audio. */
export class NovelEngineSpeakerTranslator extends ExternBaseTranslator {
    getPluginName() {
        return 'NovelEngine';
    }

    getPluginLabel() {
        return 'NovelEngine dialogue and speaker names';
    }

    getCacheType() {
        return 'actor_name';
    }

    async buildScanEntries() {
        const novel = window.NovelEngine;
        const entries = Object.keys(novel?.DEFAULT_CHARA_COLORS || {}).map((text) => ({ text }));
        const pack = window.ScenarioPack;
        if (!pack?.available()) return entries;
        const parameters = this.resolvePluginParameters();
        const maxChars = Math.max(1, Number(parameters?.LineMaxChars || 40) || 40);
        const perPage = Math.max(1, Number(parameters?.LinesPerPage || 4) || 4);
        const documents = await readScenarioDocuments(pack);
        return entries.concat(
            collectNovelEngineScenarioEntries(novel, documents, { maxChars, perPage })
        );
    }

    enablePluginTranslation() {
        const message = window.Window_Message?.prototype;
        if (!message?.drawNovelSpeakerName) return false;
        const opening = window.Opening;
        if (opening?.isOpeningMap) {
            const isOpeningMap = opening.isOpeningMap;
            opening.isOpeningMap = function (...args) {
                const info = window.$dataMapInfos?.[window.$gameMap?.mapId()];
                return typeof info?._translateOriginal?.name === 'string'
                    ? info._translateOriginal.name === 'オープニング'
                    : isOpeningMap.apply(this, args);
            };
        }

        const translator = this;
        const drawSpeaker = message.drawNovelSpeakerName;
        message.drawNovelSpeakerName = function (...args) {
            const runtime = translator.getRuntime();
            if (
                !translator.isRuntimeTranslationActive(runtime) ||
                window.NovelEngine._speaker === 'PLAYER'
            )
                return drawSpeaker.apply(this, args);
            const bitmap = this.contents;
            const ownDraw = Object.getOwnPropertyDescriptor(bitmap, 'drawText');
            const draw = bitmap.drawText;
            bitmap.drawText = function (text, ...values) {
                return draw.call(
                    this,
                    translator.resolveRuntimeTranslation(text, runtime, ['actor_name', 'speaker']),
                    ...values
                );
            };
            try {
                return drawSpeaker.apply(this, args);
            } finally {
                if (ownDraw) Object.defineProperty(bitmap, 'drawText', ownDraw);
                else delete bitmap.drawText;
            }
        };
        return true;
    }
}
