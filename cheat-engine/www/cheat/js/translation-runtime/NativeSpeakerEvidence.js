import { loadDataFileViaDataManager, loadMapDataById } from './ObjectTranslationModalMethods.js';

/** Count authored Show Text blocks, not lines or unique cache keys. */
export function countNativeSpeakerMessages(lists, nativeSources = null, speakerNames = null) {
    let total = 0;
    let named = 0;
    for (const list of lists) {
        for (let index = 0; index < list.length; index++) {
            const command = list[index];
            if (command.code !== 101) continue;
            const speaker = command.parameters?.[4];
            let hasText = false;
            const lines = [];
            while (list[index + 1]?.code === 401) {
                const text = list[++index].parameters?.[0];
                lines.push(typeof text === 'string' ? text : '');
                if (typeof text === 'string' && text.trim()) hasText = true;
            }
            if (!hasText) continue;
            total++;
            if (typeof speaker === 'string' && speaker.trim()) {
                named++;
                speakerNames?.add(speaker.trim());
                nativeSources?.add(lines.join('\n').replace(/\n+$/, ''));
            }
        }
    }
    return { total, named };
}

/** Threshold basis is exactly the active message/message_portrait cache entries. */
export function countCachedNativeSpeakerMessages(keys, languagePrefix, nativeSources) {
    let total = 0;
    let named = 0;
    for (const key of keys) {
        const colon = key.indexOf(':');
        if (!['message', 'message_portrait'].includes(key.slice(0, colon))) continue;
        const payload = key.slice(colon + 1);
        if (!payload.startsWith(languagePrefix)) continue;
        total++;
        if (nativeSources.has(payload.slice(languagePrefix.length))) named++;
    }
    return { total, named };
}

export function hasNativeSpeakerCoverage(engine, evidence, minimumPercent) {
    return (
        engine === 'MZ' &&
        evidence.total > 0 &&
        evidence.named * 100 >= evidence.total * minimumPercent
    );
}

function isValidNativeSpeakerSource(file, source) {
    const data = file.startsWith('Map') ? source?.events : source;
    return Array.isArray(data);
}

async function readSource(file) {
    if (file.startsWith('Map')) {
        const mapId = Number(file.slice(3)) || 0;
        if (mapId > 0) {
            try {
                const mapData = await loadMapDataById(mapId);
                if (mapData === null || isValidNativeSpeakerSource(file, mapData)) {
                    return mapData;
                }
            } catch {
                // Fall through to direct fetch / DataManager fallback.
            }
        }
    }

    try {
        const response = await fetch(`data/${file}.json`);
        if (response.ok) {
            const parsed = await response.json();
            if (isValidNativeSpeakerSource(file, parsed)) {
                return parsed;
            }
        }
    } catch {
        // Fall through to DataManager decryption / live database fallback.
    }

    if (typeof window?.DataManager?.loadDataFile === 'function') {
        try {
            const decrypted = await loadDataFileViaDataManager(window.DataManager, `${file}.json`);
            if (isValidNativeSpeakerSource(file, decrypted)) {
                return decrypted;
            }
        } catch {
            // Fall through to live database fallback.
        }
    }

    if (file === 'CommonEvents' && Array.isArray(window?.$dataCommonEvents)) {
        return window.$dataCommonEvents;
    }
    if (file === 'Troops' && Array.isArray(window?.$dataTroops)) {
        return window.$dataTroops;
    }

    throw new Error(`Invalid native speaker evidence: ${file}`);
}

/** Read immutable source files; runtime command lists may already be localized. */
export async function loadNativeSpeakerEvidence(
    mapIds,
    read = readSource,
    cacheEvidence = null,
    speakerNames = null
) {
    const nativeSources = new Set();
    const sources = [
        ['CommonEvents', (data) => data.map((event) => event?.list || [])],
        [
            'Troops',
            (data) => data.flatMap((troop) => (troop?.pages || []).map((page) => page.list || [])),
        ],
        ...[...new Set(mapIds)].map((id) => [
            'Map' + String(id).padStart(3, '0'),
            (data) => data.flatMap((event) => (event?.pages || []).map((page) => page.list || [])),
        ]),
    ];
    const counts = await Promise.all(
        sources.map(async ([file, lists]) => {
            const source = await read(file);
            if (file.startsWith('Map') && source === null) return { total: 0, named: 0 };
            const data = file.startsWith('Map') ? source?.events : source;
            if (!Array.isArray(data)) throw new Error(`Invalid native speaker evidence: ${file}`);
            return countNativeSpeakerMessages(lists(data), nativeSources, speakerNames);
        })
    );
    if (cacheEvidence)
        return countCachedNativeSpeakerMessages(
            cacheEvidence.keys,
            cacheEvidence.languagePrefix,
            nativeSources
        );
    return counts.reduce(
        (sum, count) => ({ total: sum.total + count.total, named: sum.named + count.named }),
        { total: 0, named: 0 }
    );
}
