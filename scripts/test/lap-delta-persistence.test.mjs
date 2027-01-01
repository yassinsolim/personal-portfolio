// the saved best lap for a car+setup and the live gap: a stored lap carries
// its per-bucket clock (damaged ones fall back to the lap time alone), the
// gap reads the bucket ahead of the car, and a lap taken off the board
// clears what it was the best of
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

const { default: LapDelta } = await import(
    '../../src/Application/Racing/Lap/LapDelta.ts'
);

// drives a flat out lap: progress 0..1 at a constant speed over lapMs
const drive = (delta, lapMs, clean = true) => {
    const steps = 200;
    for (let i = 1; i <= steps; i++) {
        delta.update((i / steps) * 0.999, Math.round((lapMs * i) / steps));
        delta.update(1, lapMs);
    }
    delta.complete(lapMs, clean);
};

const EVEN_90S = () => {
    // a best lap saved the way save() does: 90 s over 1000 buckets
    const lap = new Array(1001).fill(0).map((_, b) => Math.round((b / 1000) * 90_000));
    return { lapMs: 90_000, lap };
};

test('a saved best is loaded per car and setup and becomes the gap reference', () => {
    const { lapMs, lap } = EVEN_90S();
    store.set('yassinverse:raceDelta@v8:bmw:stock', JSON.stringify({ lapMs, lap }));
    const delta = new LapDelta();
    assert.equal(delta.setKey('bmw', false), true);
    assert.equal(delta.bestLapMs, 90_000, 'the saved lap time');
    assert.equal(delta.best?.length, 1001, 'the saved clock, bucket by bucket');
    // a third of the way through a matching lap the gap is zero, not null
    for (let i = 1; i <= 300; i++) delta.update((i / 1000) * 1.0, Math.round((90_000 * i) / 1000));
    const gap = delta.gap();
    assert.ok(gap !== null && Math.abs(gap) < 100, `the matching lap reads ~0, got ${gap}`);
});

test('a damaged stored lap falls back to what still holds', () => {
    // a full-length clock stuck at the line has no times to compare with,
    // but its lap time is right
    store.set('yassinverse:raceDelta@v8:bmw:stock', JSON.stringify({ lapMs: 88_000, lap: new Array(1001).fill(0) }));
    store.set('yassinverse:raceDelta@v8:amg:stock', JSON.stringify({ lapMs: 0, lap: EVEN_90S().lap }));
    store.set('yassinverse:raceDelta@v8:gt3:stock', JSON.stringify({ lapMs: 77_000, lap: [0, 100, 200] }));
    store.set('yassinverse:raceDelta@v8:bmw:tuned', 'not json');
    const first = new LapDelta();
    first.setKey('bmw', false);
    assert.equal(first.best, null, 'a clock stuck at the line is not a lap');
    assert.equal(first.bestLapMs, 88_000, 'the lap time is still read');
    assert.equal(first.gap(), null, 'no reference, no gap');
    const second = new LapDelta();
    second.setKey('amg', false);
    assert.equal(second.best, null, 'a lap that ended on the line has no times');
    assert.equal(second.bestLapMs, 0, 'the broken row is not trusted at all');
    const third = new LapDelta();
    third.setKey('gt3', false);
    assert.equal(third.bestLapMs, 0, 'a cut up clock is not a lap either');
    const fourth = new LapDelta();
    fourth.setKey('bmw', true);
    assert.equal(fourth.bestLapMs, 0, 'a broken row reads as nothing saved');
});

test('a quicker clean lap is saved with its clock, a dirty one is not', () => {
    const delta = new LapDelta();
    delta.setKey('amg', false);
    drive(delta, 80_000);
    assert.equal(delta.bestLapMs, 80_000);
    const saved = JSON.parse(store.get('yassinverse:raceDelta@v8:amg:stock'));
    assert.equal(saved.lapMs, 80_000);
    assert.equal(saved.lap.length, 1001);
    assert.ok(saved.lap[1000] > 0 && saved.lap[1000] <= 80_000, 'the last bucket has the lap time');

    // the same speed but dirty: it was rewind's frame, the saved best stands
    const dirty = new LapDelta();
    dirty.setKey('amg', false);
    drive(dirty, 70_000, false);
    assert.equal(dirty.bestLapMs, 80_000, 'the stored best is kept');
    assert.equal(JSON.parse(store.get('yassinverse:raceDelta@v8:amg:stock')).lapMs, 80_000, 'nothing was overwritten');
});

test('a partly covered lap is not the best even when it was quicker', () => {
    const delta = new LapDelta();
    delta.setKey('bmw', false);
    // a reset right after the line: progress never got past a third
    for (let i = 1; i <= 300; i++) delta.update(i / 3000, i * 30);
    delta.complete(60_000, true);
    assert.equal(delta.bestLapMs, 88_000, 'the saved best stands: a third of a lap is not a lap');
    assert.equal(JSON.parse(store.get('yassinverse:raceDelta@v8:bmw:stock')).lapMs, 88_000, 'nothing was overwritten');
});

test("a lap taken off the board stops being this device's best", () => {
    const delta = new LapDelta();
    delta.setKey('bmw', false);
    drive(delta, 85_000);
    delta.forget('bmw', false, 85_000);
    assert.equal(delta.best, null, 'the best is dropped in place');
    assert.equal(delta.bestLapMs, 0);
    assert.equal(store.has('yassinverse:raceDelta@v8:bmw:stock'), false);
    // a different lap time on the board is not the one this device saved
    delta.setKey('bmw', false);
    drive(delta, 90_000);
    delta.forget('bmw', false, 120_000);
    assert.ok(delta.bestLapMs > 0, 'the kept best stays');
});
