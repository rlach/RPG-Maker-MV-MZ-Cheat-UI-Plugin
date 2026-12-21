import { readOriginalPluginParameters } from './TranslatorHelpers.js';

/** SoR_DataNoteExtension_MZ (d_586735 variant). Read authored notes through the game's decoder. */
export async function readExtendedNotes(owner, kind) {
    const name = 'SoR_DataNoteExtension_MZ';
    const manager = window.DataManager;
    if (!owner.findPluginEntry(name)?.status || !manager?.ExtractExtendedNotesJson) return [];
    const settings = await readOriginalPluginParameters([name]);
    const files =
        manager.ExtendedNoteFiles ??
        window.require('fs').readdirSync(settings.ExNotePath || 'data/SoRNote/');
    const suffix = (settings.ExNoteSuffix ?? '_note') + (settings.ExNoteExtension ?? '');
    const notes = [];
    for (const file of files) {
        if (!file.startsWith(kind) || !file.endsWith(suffix)) continue;
        const id = file.slice(kind.length, file.length - suffix.length);
        if (!/^\d+$/.test(id)) continue;
        const { val } = manager.ExtractExtendedNotesJson(file);
        if (typeof val === 'string')
            notes.push({
                id: Number(id),
                text: val.replace(/\r\n?/g, '\n').replace(/^\uFEFF/, ''),
            });
    }
    return notes;
}
