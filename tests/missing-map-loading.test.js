import { afterEach, expect, it, vi } from 'vitest';
import { loadDataFileViaDataManager, loadMapDataById } from '../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js';
afterEach(() => vi.unstubAllGlobals());
it('isolates concurrent scan failures from engine errors and restores its handler', async () => {
    vi.stubGlobal('window', {});
    const original = vi.fn();
    const manager = { onXhrError: original, loadDataFile(name, src) {
        setTimeout(() => this.onXhrError(name, src, `data/${src}`), 1);
    }};
    const first = loadDataFileViaDataManager(manager, 'Map001.json');
    manager.onXhrError('$dataActors', 'Actors.json', 'data/Actors.json');
    const results = await Promise.allSettled([first, loadDataFileViaDataManager(manager, 'Map002.json')]);
    expect(results.every(result => result.status === 'rejected')).toBe(true);
    expect(original).toHaveBeenCalledExactlyOnceWith('$dataActors', 'Actors.json', 'data/Actors.json');
    expect(manager.onXhrError).toBe(original);
});
it('tries the game loader before skipping absent plaintext maps and caches missing results', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', { baseURI: 'file:///D:/__cheat_missing_map_test__/index.html' });
    vi.stubGlobal('require', name => name === 'fs' ? { statSync: () => { throw Object.assign(new Error('Missing'), {code: 'ENOENT'}); } } : { fileURLToPath: value => value });
    vi.stubGlobal('XMLHttpRequest', class { open() {} send() { this.status = 404; this.onload(); } });
    const manager = { onXhrError() {}, loadDataFile: vi.fn(function(name, src) { this.onXhrError(name, src, src); }) };
    vi.stubGlobal('DataManager', manager);
    expect(await loadMapDataById(1)).toBeNull();
    expect(await loadMapDataById(1)).toBeNull();
    expect(manager.loadDataFile).toHaveBeenCalledTimes(1);
    manager.loadDataFile.mockImplementation(name => { window[name] = {data: [], events: []}; });
    expect(await loadMapDataById(3)).toEqual({data: [], events: []});
});

it('keeps failures visible when absence cannot be confirmed', async () => {
    vi.stubGlobal('window', {});
    vi.stubGlobal('document', {baseURI: 'https://example.test/index.html'});
    vi.stubGlobal('XMLHttpRequest', class { open() {} send() { this.status = 500; this.onload(); } });
    vi.stubGlobal('DataManager', {onXhrError() {}, loadDataFile(name, src) { this.onXhrError(name, src, src); }});
    await expect(loadMapDataById(4)).rejects.toThrow('Failed to load Map004.json');
});
