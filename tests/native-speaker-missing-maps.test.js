import { afterEach, expect, it, vi } from 'vitest';
const loaders = vi.hoisted(() => ({loadMapDataById: vi.fn(), loadDataFileViaDataManager: vi.fn()}));
vi.mock('../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js', () => loaders);
import {loadNativeSpeakerEvidence} from '../cheat-engine/www/cheat/js/translation-runtime/NativeSpeakerEvidence.js';
afterEach(() => {vi.unstubAllGlobals(); vi.resetAllMocks();});
it('keeps confirmed missing maps out of speaker evidence without retrying their load', async () => {
    vi.stubGlobal('window', {});
    const message = (name, text) => [{code:101, parameters:['',0,0,2,name]}, {code:401, parameters:[text]}];
    const fetch = vi.fn(async () => ({ok:true, json:async () => [null, {list:message('Alice', 'Common')}]}));
    vi.stubGlobal('fetch', fetch);
    loaders.loadMapDataById.mockImplementation(async id => id === 1 ? null : {events:[null, {pages:[{list:message('Bob', 'Map')}]}]});
    const names = new Set();
    const evidence = await loadNativeSpeakerEvidence([1,1,3], undefined, null, names);
    expect(evidence).toEqual({total:2, named:2});
    expect([...names].sort()).toEqual(['Alice','Bob']);
    expect(fetch.mock.calls.map(([url]) => url).sort()).toEqual(['data/CommonEvents.json','data/Troops.json']);
    expect(loaders.loadMapDataById.mock.calls.map(([id]) => id)).toEqual([1,3]);
    expect(loaders.loadDataFileViaDataManager).not.toHaveBeenCalled();
});
it('still rejects malformed map evidence instead of treating it as missing', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('fetch', vi.fn(async () => ({ok:true, json:async () => []})));
    loaders.loadMapDataById.mockResolvedValue({events:'invalid'});
    await expect(loadNativeSpeakerEvidence([2])).rejects.toThrow('Invalid native speaker evidence: Map002');
});
