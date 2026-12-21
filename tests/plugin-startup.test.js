import { afterEach, expect, it, vi } from 'vitest';
import { DynamicDatabaseTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/DynamicDatabaseTranslator.js';
import { AutoSkillDescriptionTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/AutoSkillDescriptionTranslator.js';

afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

it('retries DynamicDatabase before installing any hooks, including when the manager is incomplete', async () => {
    vi.useFakeTimers();
    const drawItemName = vi.fn();
    const setItem = vi.fn();
    const root = {
        Window_Base: { prototype: { drawItemName } },
        Window_Help: { prototype: { setItem } },
        $plugins: [{ name: 'PluginCommonBase', status: true }],
    };
    vi.stubGlobal('window', root);
    const t = new DynamicDatabaseTranslator();
    t.markDetectedFromPluginManifest();
    await vi.advanceTimersByTimeAsync(0);
    root.PluginManagerEx = { convertEscapeCharacters: (s) => s + '!' };
    await vi.advanceTimersByTimeAsync(100);
    root.DynamicDatabaseManager = {};
    await vi.advanceTimersByTimeAsync(100);
    expect(root.Window_Base.prototype.drawItemName).toBe(drawItemName);
    expect(root.Window_Help.prototype.setItem).toBe(setItem);
    root.DynamicDatabaseManager._makePropertyString = vi.fn();
    await vi.advanceTimersByTimeAsync(100);
    const hook = root.Window_Base.prototype.drawItemName;
    expect(hook).not.toBe(drawItemName);
    expect(root.Window_Help.prototype.setItem).not.toBe(setItem);
    const item = {};
    root.DynamicDatabaseManager._makePropertyString(item, 'name', 'source');
    expect(item.name).toBe('source!');
    item.name = 'new';
    expect(item._name).toBe('new');
    await vi.advanceTimersByTimeAsync(300);
    expect(root.Window_Base.prototype.drawItemName).toBe(hook);
    expect(vi.getTimerCount()).toBe(0);
});

function skillFixture() {
    const db = {
        Skills: [null, { id: 1, stypeId: 1, note: 'base' }],
        States: [],
        Items: [],
        System: { terms: { params: ['HP'] } },
    };
    const root = {
        Window_Help: { prototype: { setItem: vi.fn() } },
        $dataSkills: ['live'],
        DataManager: {
            extractMetadata: vi.fn(function (item) {
                item.note += this._tmpEXNote.get('Skills')[0];
            }),
        },
        RYBA_CreateSkillDescriptionForCommand: vi.fn((skill) => skill.note),
    };
    vi.stubGlobal('window', root);
    vi.stubGlobal(
        'fetch',
        vi.fn(async (path) => ({
            ok: true,
            json: async () => structuredClone(db[path.slice(5, -5)]),
        }))
    );
    return root;
}

it('defers the AutoSkill scan until SoR loads skill notes, even after the hook retry window', async () => {
    vi.useFakeTimers();
    const root = skillFixture();
    root.$plugins = [{ name: 'SoR_DataNoteExtension_MZ', status: true }];
    const t = new AutoSkillDescriptionTranslator();
    const waiting = t.collectAdditionalTexts();
    await vi.advanceTimersByTimeAsync(2300);
    expect(root.$dataSkills).toEqual(['live']);
    expect(fetch).not.toHaveBeenCalled();
    root.DataManager.ExtendedNoteFiles = ['Skills0001_note', 'Enemies0001_note'];
    root.DataManager._tmpEXNote = new Map();
    await vi.advanceTimersByTimeAsync(100);
    expect(root.DataManager.extractMetadata).not.toHaveBeenCalled();
    root.DataManager._tmpEXNote.set('Skills', [' extended']);
    await vi.advanceTimersByTimeAsync(100);
    await waiting;
    expect(t.descriptions.get(1)).toBe('base extended');
    expect(root.$dataSkills).toEqual(['live']);
    expect(root.DataManager.extractMetadata).toHaveBeenCalledOnce();
});

it('allows a new scan after a failed compilation and shares concurrent retries', async () => {
    const root = skillFixture();
    root.DataManager._tmpEXNote = new Map([['Skills', [' extended']]]);
    root.RYBA_CreateSkillDescriptionForCommand.mockImplementationOnce(() => {
        throw Error('compiler failure');
    });
    const t = new AutoSkillDescriptionTranslator();
    await expect(t.precomputeCounts()).rejects.toThrow('compiler failure');
    expect(root.$dataSkills).toEqual(['live']);
    await Promise.all([t.precomputeCounts(), t.precomputeCounts()]);
    expect(root.RYBA_CreateSkillDescriptionForCommand).toHaveBeenCalledTimes(2);
    expect(t.descriptions.get(1)).toBe('base extended');
});
