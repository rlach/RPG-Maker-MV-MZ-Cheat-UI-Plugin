import { afterEach, expect, it, vi } from 'vitest';
import { KmsQuickNotificationTranslator } from '../cheat-engine/www/cheat/translate-engines/plugins/translators/KmsQuickNotificationTranslator.js';

afterEach(() => vi.unstubAllGlobals());

const points = String.raw`\C[17]【ポイントを５０獲得！】\C[0]`;
const energy = String.raw`\C[14]【元気の最大値が５上がった！】\C[0]`;

it('scans all conditional paths to the next registered notification and direct show commands', () => {
    const cmd = (code, indent, ...parameters) => ({ code, indent, parameters });
    const translator = new KmsQuickNotificationTranslator();
    const entries = [];
    translator.collectNotificationEntriesFromList(
        [
            cmd(356, 0, 'QuickNotification register'),
            cmd(111, 0),
            cmd(101, 1, '', 0, 0, 0),
            cmd(401, 1, points),
            cmd(411, 0),
            cmd(101, 1, '', 0, 0, 0),
            cmd(401, 1, energy),
            cmd(401, 1, points),
            cmd(412, 0),
            cmd(101, 0, '', 0, 0, 0),
            cmd(401, 0, 'Ordinary dialogue'),
            cmd(356, 0, 'QuickNotification show none 0 First line<br>Second line'),
            cmd(356, 0, 'QuickNotification register'),
            cmd(356, 0, 'QuickNotification unregister'),
            cmd(101, 0, '', 0, 0, 0),
            cmd(401, 0, 'Also ordinary dialogue'),
        ],
        {},
        entries
    );
    expect(entries.map(({ text }) => text)).toEqual([
        'First line\nSecond line',
        points,
        energy,
        points,
    ]);
});

it('translates combined rewards independently while preserving the game notification object', () => {
    class Game_Temp {
        registerQuickNotification(notification) {
            return notification;
        }
    }
    vi.stubGlobal('window', { Game_Temp });
    const translator = new KmsQuickNotificationTranslator();
    const runtime = {
        isTranslationEnabled: () => true,
        getCacheKey: (text) => text,
        trackCacheKeyUsage: vi.fn(),
        translationCache: new Map([[points, 'Points gained!']]),
    };
    runtime.hasUsableCacheValue = (key) => runtime.translationCache.has(key);
    translator.getRuntime = () => runtime;
    expect(translator.enablePluginTranslation()).toBe(true);
    const notification = { text: points + '\n' + energy, faceIndex: 2 };
    expect(new Game_Temp().registerQuickNotification(notification)).toEqual({
        text: 'Points gained!\n' + energy,
        faceIndex: 2,
    });
    expect(runtime.trackCacheKeyUsage.mock.calls).toEqual([[points], [energy]]);
    expect(notification.text).toBe(points + '\n' + energy);
});
