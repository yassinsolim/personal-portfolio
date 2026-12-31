// this device's lap replays when the browser's storage is full: the newest
// laps keep theirs
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const store = new Map();
let quota = Infinity;
globalThis.window = {
    localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => {
            if (String(value).length > quota) throw new Error('QuotaExceededError');
            store.set(key, String(value));
        },
        removeItem: (key) => store.delete(key),
    },
    location: { search: '' },
};

const { default: LocalLeaderboard } = await import('../../src/Application/Racing/Leaderboard/LocalLeaderboard.ts');
const { default: LeaderboardService } = await import('../../src/Application/Racing/Leaderboard/LeaderboardService.ts');

test('a full storage drops the oldest replays, not the lap just driven', () => {
    const local = new LocalLeaderboard();
    const service = new LeaderboardService(local);
    const ids = [470_000, 460_000, 450_000].map((lapTimeMs) => {
        const { id } = local.add({ name: 'Ann', lapTimeMs, carId: 'bmw-e92-m3' });
        // room for two of the replays
        if (lapTimeMs === 450_000) quota = [...store.values()].at(-1).length * 1.2;
        service.cacheGhostReplay(id, {
            lapTimeMs,
            carId: 'bmw-e92-m3',
            samples: Array.from({ length: 50 }, (_, i) => ({
                t: i * 100, x: i, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1,
            })),
        });
        return id;
    });

    const reloaded = new LeaderboardService(new LocalLeaderboard());
    assert.deepEqual(
        ids.map((id) => reloaded.ghostReplayCache.has(id)),
        [false, true, true]
    );
});

test('the last replay of a removed lap goes from the storage too', () => {
    store.clear();
    quota = Infinity;
    const local = new LocalLeaderboard();
    const service = new LeaderboardService(local);
    const { id } = local.add({ name: 'Ann', lapTimeMs: 400_000, carId: 'bmw-e92-m3' });
    service.cacheGhostReplay(id, {
        lapTimeMs: 400_000,
        carId: 'bmw-e92-m3',
        samples: Array.from({ length: 50 }, (_, i) => ({
            t: i * 100, x: i, y: 0, z: 0, qx: 0, qy: 0, qz: 0, qw: 1,
        })),
    });
    assert.ok(new LeaderboardService(new LocalLeaderboard()).ghostReplayCache.has(id));

    service.forgetRemovedLaps([{ lapTimeMs: 400_000, carId: 'bmw-e92-m3', tuned: false }]);
    assert.ok(!new LeaderboardService(new LocalLeaderboard()).ghostReplayCache.has(id));
});
