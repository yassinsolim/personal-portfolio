// the ghost of your stored best lap is the car that set it, whatever is being
// driven now, until a faster lap takes its place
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
globalThis.__testApplication = { resources: { items: {} } };

const { default: GhostReplay } = await import('../../src/Application/Racing/Ghost/GhostReplay.ts');

const ghosts = () => new GhostReplay(new THREE.Group(), () => new THREE.Group());

const lap = (ghost, carId, lapTimeMs) => {
    ghost.startLap(0);
    for (let t = 0; t < lapTimeMs; t += 100) {
        ghost.capture(t, {
            position: new THREE.Vector3(t / 100, 0, 0),
            quaternion: new THREE.Quaternion(),
            carId,
        });
    }
    ghost.completeLap(true, lapTimeMs);
};

test('driving another car leaves the best lap its own', () => {
    store.clear();
    lap(ghosts(), 'bmw-e92-m3', 2_000);

    const ghost = ghosts();
    ghost.setActive(true);
    ghost.setExternalReplay(null);
    lap(ghost, 'amg-one', 3_000);
    assert.equal(ghost.ghostCarId, 'bmw-e92-m3', 'the car shown');
    assert.equal(ghost.lastCompletedLapReplay.carId, 'amg-one', 'the lap just driven');
    assert.equal(ghosts().carId, 'bmw-e92-m3', 'the car saved');

    lap(ghost, 'amg-one', 1_500);
    assert.equal(ghost.ghostCarId, 'amg-one', 'a faster lap brings its car');
    assert.equal(ghosts().carId, 'amg-one');
});

test('the ghost is between the samples around its time', () => {
    store.clear();
    const ghost = ghosts();
    ghost.setActive(true);
    lap(ghost, 'bmw-e92-m3', 2_000);
    for (const [time, x] of [[0, 0], [50, 0.5], [1_000, 10], [1_275, 12.75]]) {
        ghost.update(0, time);
        assert.ok(Math.abs(ghost.ghostMesh.position.x - x) < 1e-6, `${time} ms`);
    }
});
