import { afterEach, expect, it, vi } from 'vitest';
import { loadDataFileViaDataManager, loadMapDataById, isMissingLocalMap } from '../cheat-engine/www/cheat/js/translation-runtime/ObjectTranslationModalMethods.js';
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


it('checks NW.js chrome-extension maps in the game root from a separate UI window', async () => {
    const inspected = [];
    const game = {
        document: {baseURI: 'chrome-extension://game-id/index.html'},
        process: {mainModule: {filename: 'D:/Games/Game/index.html'}},
        require(name) {
            if (name === 'path') return {dirname: value => value.slice(0, value.lastIndexOf('/')), join: (...parts) => parts.join('/')};
            if (name === 'fs') return {statSync(path) {
                inspected.push(path);
                if (path.endsWith('Map001.json')) throw Object.assign(new Error('Missing'), {code: 'ENOENT'});
                if (path.endsWith('Map002.json')) throw Object.assign(new Error('Denied'), {code: 'EACCES'});
                return {};
            }};
            throw new Error('Unexpected module');
        },
    };
    vi.stubGlobal('window', {__CHEAT_EXTERNAL_WINDOW__: true, opener: game});
    vi.stubGlobal('document', {baseURI: 'chrome-extension://game-id/cheat/window.html'});
    expect(isMissingLocalMap('Map001.json')).toBe(true);
    expect(isMissingLocalMap('Map002.json')).toBe(false);
    expect(isMissingLocalMap('Map003.json')).toBe(false);
    expect(inspected).toEqual(['D:/Games/Game/data/Map001.json', 'D:/Games/Game/data/Map002.json', 'D:/Games/Game/data/Map003.json']);
    vi.stubGlobal('XMLHttpRequest', class {open() {} send() {this.onerror();}});
    vi.stubGlobal('DataManager', {onXhrError() {}, loadDataFile(name, src) {this.onXhrError(name, src, `data/${src}`);}});
    await expect(loadMapDataById(1)).resolves.toBeNull();
    await expect(loadMapDataById(3)).rejects.toThrow('Failed to load Map003.json');
});
