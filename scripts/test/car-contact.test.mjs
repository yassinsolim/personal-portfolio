// a spinning car's corner hits the way it's turning: into you it's a hit, away
// from you it isn't
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './ts-hooks.mjs';

const { default: CarCollisions } = await import(
    '../../src/Application/Racing/Multiplayer/CarCollisions.ts'
);

// your car stands at the origin facing +z, the other one is ahead of it and
// to its left (+x), its rear right corner over your front left one
const hitBy = (yawRate) => {
    const hits = [];
    const vehicle = {
        startResets: 0,
        yaw: 0,
        position: new THREE.Vector3(),
        bodySize: new THREE.Vector3(2, 1.3, 4.6),
        barrierPoint: new THREE.Vector3(),
        impact: 0,
        syncFromPhysics() {},
        physics: {
            spec: { massKg: 1500 },
            pointVelocity: () => ({ x: 0, y: 0 }),
            effectiveMass: () => 1500,
            applyImpulse: (...impulse) => hits.push(impulse),
        },
    };
    const collisions = new CarCollisions(vehicle);
    collisions.localSessionId = 'a';
    collisions.lastResets = 0;
    collisions.ghost = false;
    collisions.resolve([
        {
            sessionId: 'b',
            x: 1.6,
            y: 0,
            z: 3.5,
            yaw: 0,
            vx: 0,
            vz: 0,
            yawRate,
            halfLength: 2.3,
            halfWidth: 1,
            massKg: 1500,
            ghost: false,
            ageMs: 0,
        },
    ]);
    assert.equal(collisions.contacts, 1);
    return hits.length;
};

test('a car turning its tail into you hits you, one turning it away does not', () => {
    // yaw goes from +z to +x, so a positive rate swings the tail to -x
    assert.equal(hitBy(2), 1);
    assert.equal(hitBy(-2), 0);
});
