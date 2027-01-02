// the sector timer splits a lap into three parts and keeps the best per
// sector; only a forward crossing just past a split counts, an invalid lap
// never updates the bests, and the saved bests are per track and car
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

const { default: SectorTimer } = await import(
    '../../src/Application/Racing/Lap/SectorTimer.ts'
);

// drives one lap through the waypoints [progress, ms], sampling each leg at 50 ms
const driveLap = (timer, { points = [[0, 0], [0.3, 30_000], [0.7, 60_000], [1, 90_000]], valid = true } = {}) => {
    const lapMs = points[points.length - 1][1];
    for (let i = 1; i < points.length; i++) {
        const [p0, t0] = points[i - 1];
        const [p1, t1] = points[i];
        for (let ms = t0 + 50; ms <= t1; ms += 50) {
            timer.update(p0 + ((p1 - p0) * (ms - t0)) / (t1 - t0), ms, ms < lapMs);
        }
    }
    timer.completeLap(lapMs, valid);
};
const even = (s1 = 30_000, s2 = 60_000, lapMs = 90_000) => [[0, 0], [0.3, s1], [0.7, s2], [1, lapMs]];

test('a clean lap fills three sectors, the third takes the remainder', () => {
    const timer = new SectorTimer([0.3, 0.7], ['a', 'b', 'c']);
    driveLap(timer, { points: even(27_000, 63_000) });
    assert.deepEqual(timer.last, [27_000, 36_000, 27_000]);
    assert.equal(timer.index, 0, 'the timer reset for the next lap');
    assert.deepEqual(timer.current, [], 'nothing accumulates until a new crossing');
});

test('only a forward crossing just past a split counts', () => {
    const timer = new SectorTimer([0.3, 0.7], ['a', 'b', 'c']);
    // parked just before the split: no sector is recorded however long we wait
    for (let ms = 0; ms <= 10_000; ms += 100) timer.update(0.29, ms, true);
    assert.equal(timer.current.length, 0);
    // teleporting past the split (a reset or a shortcut) does not jump sectors
    timer.update(0.9, 11_000, true);
    assert.equal(timer.current.length, 0);
    // driving through it does; the sector starts when the timer last saw a
    // crossing, and the teleporting frame never started one
    for (let ms = 12_000; ms <= 40_000; ms += 50) timer.update(0.1 + (0.5 * (ms - 12_000)) / 28_000, ms, true);
    assert.equal(timer.current.length, 1);
    assert.equal(timer.current[0], 23_200, 'the split is crossed 23200 ms into the lap, measured from the lap start');
});

test('an invalid lap keeps the bests even when it was faster', () => {
    const timer = new SectorTimer([0.3, 0.7], ['a', 'b', 'c']);
    driveLap(timer);
    const best = timer.best.slice();
    // an 80 s lap that is quicker everywhere
    driveLap(timer, { points: [[0, 0], [0.3, 20_000], [0.7, 50_000], [1, 80_000]], valid: false });
    assert.equal(timer.last.length, 3, 'the lap itself is still reported');
    assert.deepEqual(timer.best, best, 'but an off-track lap never sets a best');
});

test('the bests improve per sector independently and persist per car and track', () => {
    const timer = new SectorTimer([0.3, 0.7], ['a', 'b', 'c'], 'ring');
    timer.setCar('bmw');
    driveLap(timer);
    driveLap(timer, { points: [[0, 0], [0.3, 25_000], [0.7, 65_000], [1, 90_000]] });
    assert.deepEqual(timer.best, [25_000, 30_000, 25_000], 'a sector 1 gain is kept even when the lap loses overall');
    assert.ok(store.get('yassinverse:raceSectors@v7:ringbmw').includes('25000'), 'the improved best is what got saved');
    assert.ok(store.has('yassinverse:raceSectors@v7:ringbmw'));

    // a different car starts from the saved bests of its own key, not the other's
    const other = new SectorTimer([0.3, 0.7], ['a', 'b', 'c'], 'ring');
    other.setCar('audi');
    assert.deepEqual(other.best, []);
    assert.deepEqual(other.last, []);

    // the same car on the same track reloads its bests
    const again = new SectorTimer([0.3, 0.7], ['a', 'b', 'c'], 'ring');
    again.setCar('bmw');
    assert.deepEqual(again.best, [25_000, 30_000, 25_000]);
});

test('saved garbage or a fresh car reads as no bests rather than crashing', () => {
    store.set('yassinverse:raceSectors@v7:ringx', 'not json at all');
    const timer = new SectorTimer([0.3, 0.7], ['a', 'b', 'c'], 'ring');
    timer.setCar('x');
    assert.deepEqual(timer.best, []);
    store.set('yassinverse:raceSectors@v7:ringx', '["-3", 0, 42.5, "junk"]');
    timer.setCar('y');
    timer.setCar('x');
    assert.deepEqual(timer.best, [0, 0, 42.5, 0], 'junk entries fall back to zero, not crash');
});

test('a lap that misses a split never replaces the last or the bests', () => {
    const timer = new SectorTimer([0.3, 0.7], ['a', 'b', 'c']);
    timer.setCar('z');
    driveLap(timer);
    // a lap with no recorded crossing at all (e.g. spawning past a split)
    timer.completeLap(88_000, true);
    assert.equal(timer.last.length, 3, 'the previous lap is still shown');
    assert.deepEqual(timer.best, [30_000, 30_000, 30_000], 'the clean lap keeps its bests');
});
