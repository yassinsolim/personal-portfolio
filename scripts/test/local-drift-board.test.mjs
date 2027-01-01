// the drift park's runs kept on this device: only rows that hold a name,
// a score and a lap time stay, the best score leads and a tie is decided
// by the quicker lap, and the board keeps the best sixty four
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const store = new Map();
globalThis.window = {
    localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    },
    location: { search: '' },
};

const { default: LocalDriftBoard, byScore } = await import(
    '../../src/Application/Racing/Leaderboard/LocalDriftBoard.ts'
);

const KEY = 'yassinverse:driftpark:scores:v1';
const run = (score, lapTimeMs = 100_000, name = 'Yassin') => ({ name, score, lapTimeMs, carId: 'bmw-e92-m3' });

test('a run kept is sorted by score and read back whole', () => {
    const board = new LocalDriftBoard();
    board.add(run(1000));
    board.add(run(3000));
    board.add(run(2000));
    assert.deepEqual(board.getTop().map((entry) => entry.score), [3000, 2000, 1000]);
    assert.equal(board.entries[0].source, 'local', 'the runs of this device are marked local');
    assert.ok(board.entries[0].id.startsWith('local-'));
    // a fresh board reads the same rows
    const again = new LocalDriftBoard();
    assert.deepEqual(again.getTop().map((entry) => entry.score), [3000, 2000, 1000]);
    assert.equal(again.entries.length, 3);
});

test('a tie on score is the quicker lap first, and a damaged row is dropped', () => {
    store.set(KEY, JSON.stringify([
        { name: 'Tie B', score: 500, lapTimeMs: 120_000, carId: 'bmw-e92-m3' },
        { name: 'Tie A', score: 500, lapTimeMs: 90_000, carId: 'bmw-e92-m3' },
        { name: 'No time', score: 900, lapTimeMs: 'fast' },
        { name: null, score: 950, lapTimeMs: 100_000 },
        { score: 940, lapTimeMs: 100_000 },
        'garbage',
        null,
    ]));
    const board = new LocalDriftBoard();
    assert.deepEqual(board.getTop().map((entry) => entry.name), ['Tie A', 'Tie B']);
    assert.ok(byScore({ score: 500, lapTimeMs: 90_000 }, { score: 500, lapTimeMs: 120_000 }) < 0, 'the quicker lap leads');
    assert.equal(byScore({ score: 100, lapTimeMs: 1 }, { score: 200, lapTimeMs: 1 }), 100, 'the bigger score leads');
    store.delete(KEY);
});

test('the board keeps the best sixty four and a blocked store loses nothing', () => {
    const board = new LocalDriftBoard();
    for (let i = 0; i < 70; i++) board.add(run(i * 100));
    assert.equal(board.entries.length, 64, 'the board is capped');
    assert.equal(board.entries[0].score, 6900, 'the best are the ones kept');
    assert.equal(new LocalDriftBoard().entries.length, 64);
    store.delete(KEY);
    // a blocked store: the run is given out, it just isn't kept
    globalThis.window.localStorage = {
        getItem: () => null,
        setItem: () => {
            throw new Error('blocked');
        },
        removeItem: () => {},
    };
    const stuck = new LocalDriftBoard();
    assert.ok(stuck.add(run(500)));
    globalThis.window = globalThis.window;
});
