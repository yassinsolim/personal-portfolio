// rewinding to a frame from before the car's model came in moves the car, and
// leaves what was measured off the model alone
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './ts-hooks.mjs';

const { captureVehicle, restoreVehicle } = await import('../../src/Application/Racing/Rewind.ts');

test('rewind keeps the wheels of a model that loaded since', () => {
    const vehicle = {
        position: new THREE.Vector3(1, 2, 3),
        speed: 40,
        startResets: 1,
        wheelRig: [],
        frontWheelRig: [],
        rearWheelRig: [],
        wheelRadius: 0.3,
        rideHeight: 0.1,
        bodySize: new THREE.Vector3(1.8, 1.2, 4),
        physics: { vx: 40 },
        physicsSurface: {},
        trackFrame: {},
        wheelFrame: {},
        carPivot: new THREE.Group(),
    };
    const frame = captureVehicle(vehicle, 0, {});

    const wheels = [{ node: 'fl' }, { node: 'fr' }];
    Object.assign(vehicle, { wheelRig: wheels, frontWheelRig: wheels, wheelRadius: 0.36, rideHeight: 0.14 });
    vehicle.bodySize.set(2, 1.1, 4.8);
    vehicle.position.set(9, 9, 9);
    vehicle.speed = 60;
    vehicle.physics.vx = 60;
    restoreVehicle(vehicle, frame);

    assert.deepEqual(vehicle.position.toArray(), [1, 2, 3]);
    assert.equal(vehicle.speed, 40);
    assert.equal(vehicle.physics.vx, 40);
    assert.equal(vehicle.wheelRig.length, 2);
    assert.equal(vehicle.frontWheelRig.length, 2);
    assert.equal(vehicle.wheelRadius, 0.36);
    assert.equal(vehicle.rideHeight, 0.14);
    assert.deepEqual(vehicle.bodySize.toArray(), [2, 1.1, 4.8]);
});
