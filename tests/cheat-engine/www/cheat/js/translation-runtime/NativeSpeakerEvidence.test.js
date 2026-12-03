import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { loadNativeSpeakerEvidence } from '../../../../../../cheat-engine/www/cheat/js/translation-runtime/NativeSpeakerEvidence.js';

describe('loadNativeSpeakerEvidence', () => {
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

    it('falls back to DataManager.loadDataFile when CommonEvents, Troops, and Map JSON files are encrypted', async () => {
        const decryptedFiles = {
            'CommonEvents.json': [
                null,
                {
                    id: 1,
                    list: [
                        { code: 101, parameters: ['', 0, 0, 2, 'Alice'] },
                        { code: 401, parameters: ['Hello from common event'] },
                    ],
                },
            ],
            'Troops.json': [
                null,
                {
                    id: 1,
                    pages: [
                        {
                            list: [
                                { code: 101, parameters: ['', 0, 0, 2, 'Bob'] },
                                { code: 401, parameters: ['Hello from troop'] },
                            ],
                        },
                    ],
                },
            ],
            'Map001.json': {
                events: [
                    null,
                    {
                        id: 1,
                        pages: [
                            {
                                list: [
                                    { code: 101, parameters: ['', 0, 0, 2, ''] },
                                    { code: 401, parameters: ['Narration line'] },
                                ],
                            },
                        ],
                    },
                ],
            },
        };

        globalThis.fetch = vi.fn(async () => ({
            ok: true,
            json: async () => ({ uid: '1e05364d', bid: '1.9.0', data: 'encrypted' }),
        }));
        globalThis.window.DataManager = {
            _errors: [],
            loadDataFile(name, src) {
                globalThis.window[name] = decryptedFiles[src];
            },
        };

        const evidence = await loadNativeSpeakerEvidence([1]);
        expect(evidence).toEqual({ total: 3, named: 2 });
    });

    it('falls back to live $dataCommonEvents and $dataTroops when DataManager is unavailable', async () => {
        globalThis.fetch = vi.fn(async () => ({
            ok: true,
            json: async () => ({ uid: '1e05364d', data: 'encrypted' }),
        }));
        globalThis.window.$dataCommonEvents = [
            null,
            {
                id: 1,
                list: [
                    { code: 101, parameters: ['', 0, 0, 2, 'Alice'] },
                    { code: 401, parameters: ['Line'] },
                ],
            },
        ];
        globalThis.window.$dataTroops = [null];

        const evidence = await loadNativeSpeakerEvidence([]);
        expect(evidence).toEqual({ total: 1, named: 1 });
    });
});
