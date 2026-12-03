import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { CommonEvents } from '../../../../../../cheat-engine/www/cheat/translate-engines/translation-phases/CommonEvents.js';

describe('CommonEvents.createEntries', () => {
    const savedWindow = globalThis.window;
    const savedFetch = globalThis.fetch;

    beforeEach(() => {
        globalThis.window = {};
    });

    afterEach(() => {
        globalThis.window = savedWindow;
        globalThis.fetch = savedFetch;
        vi.restoreAllMocks();
    });

    it('loads plain CommonEvents.json directly via fetch', async () => {
        const plainEvents = [null, { id: 1, list: [{ code: 401, parameters: ['Hello'] }] }];
        globalThis.fetch = vi.fn(async () => ({
            ok: true,
            text: async () => JSON.stringify(plainEvents),
        }));

        const phase = new CommonEvents();
        const entries = await phase.createEntries();

        expect(entries).toHaveLength(1);
        expect(phase.sourceCommonEvents).toEqual(plainEvents);
    });

    it('falls back to DataManager.loadDataFile when CommonEvents.json is encrypted', async () => {
        const decryptedEvents = [
            null,
            { id: 1, list: [{ code: 401, parameters: ['Encrypted event'] }] },
        ];
        globalThis.fetch = vi.fn(async () => ({
            ok: true,
            text: async () => JSON.stringify({ uid: '1e05364d', bid: '1.9.0', data: 'fnw+GQE=' }),
        }));
        globalThis.window.DataManager = {
            _errors: [],
            loadDataFile(name, src) {
                expect(src).toBe('CommonEvents.json');
                globalThis.window[name] = decryptedEvents;
            },
        };

        const phase = new CommonEvents();
        const entries = await phase.createEntries();

        expect(entries).toHaveLength(1);
        expect(phase.sourceCommonEvents).toEqual(decryptedEvents);
    });

    it('falls back to window.$dataCommonEvents when fetch returns encrypted payload and DataManager is unavailable', async () => {
        const liveEvents = [null, { id: 1, list: [{ code: 401, parameters: ['Live fallback'] }] }];
        globalThis.fetch = vi.fn(async () => ({
            ok: true,
            text: async () => JSON.stringify({ uid: '1e05364d', data: 'encrypted' }),
        }));
        globalThis.window.$dataCommonEvents = liveEvents;

        const phase = new CommonEvents();
        const entries = await phase.createEntries();

        expect(entries).toHaveLength(1);
        expect(phase.sourceCommonEvents).toBe(liveEvents);
    });

    it('throws Invalid original common events when no valid array source exists', async () => {
        globalThis.fetch = vi.fn(async () => ({
            ok: true,
            text: async () => JSON.stringify({ uid: '1e05364d', data: 'encrypted' }),
        }));

        const phase = new CommonEvents();
        await expect(phase.createEntries()).rejects.toThrow('Invalid original common events');
    });
});
