// the start line is the end of one lap and the start of the next: past it the
// new lap reads from 0, so the live gap keeps working after the first lap
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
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

const { default: LapDelta } = await import('../../src/Application/Racing/Lap/LapDelta.ts');
const { default: LapTimer } = await import('../../src/Application/Racing/Lap/LapTimer.ts');

// a round lap of about 20 km
const RADIUS = 3200;
const LAP_MS = 400_000;
const STEP_MS = 50;
const curve = new THREE.CatmullRomCurve3(
    Array.from({ length: 64 }, (_, i) => {
        const angle = (i / 64) * Math.PI * 2;
        return new THREE.Vector3(Math.cos(angle) * RADIUS, 0, Math.sin(angle) * RADIUS);
    }),
    true
);
curve.arcLengthDivisions = 4000;
const at = (lap) => curve.getPointAt(((lap % 1) + 1) % 1);
const heading = (lap) => curve.getTangentAt(((lap % 1) + 1) % 1);

test('the second lap starts at 0 and has a live gap', () => {
    store.clear();
    const timer = new LapTimer(curve);
    const delta = new LapDelta();
    delta.setKey('bmw-e92-m3', false);
    timer.startLap(0, at(0));

    let laps = 0;
    let afterLine = null;
    // off the samples, so the car never stands exactly on the line
    for (let ms = 13; ms < LAP_MS * 1.5; ms += STEP_MS) {
        const lap = timer.update(ms, at(ms / LAP_MS), 50, heading(ms / LAP_MS));
        if (lap.completedLapTimeMs) {
            laps++;
            assert.equal(lap.validLap, true);
            delta.complete(lap.completedLapTimeMs, true);
            afterLine = lap.exact;
        }
        delta.update(lap.exact, lap.lapTimeMs);
    }
    assert.equal(laps, 1);
    assert.ok(afterLine < 0.01, `just past the line reads ${afterLine}`);
    assert.ok(Math.abs(delta.lastProgress - 0.5) < 0.01, `half way reads ${delta.lastProgress}`);
    assert.ok(Math.abs(delta.gap()) < 100, `the same pace is ${delta.gap()} ms off`);
});

test('backing over the line is not the lap driven', () => {
    store.clear();
    const timer = new LapTimer(curve);
    const delta = new LapDelta();
    delta.setKey('bmw-e92-m3', false);
    timer.startLap(0, at(0.002));
    for (let i = 0; i <= 80; i++) {
        const where = 0.002 - i * 0.00005;
        const lap = timer.update(i * STEP_MS, at(where), -20, heading(where));
        delta.update(lap.exact, lap.lapTimeMs);
    }
    delta.complete(200_000, true);
    assert.equal(delta.bestLapMs, 0);
});

test('a best lap saved without its times has no gap but keeps its lap time', () => {
    store.clear();
    const saved = new LapDelta();
    saved.setKey('bmw-e92-m3', false);
    saved.best = new Array(1001).fill(0);
    saved.bestLapMs = 480_000;
    saved.save();

    const delta = new LapDelta();
    delta.setKey('bmw-e92-m3', false);
    delta.update(0.01, 5_000);
    assert.equal(delta.gap(), null);
    assert.equal(delta.bestLapMs, 480_000);
});
