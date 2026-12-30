// what the race and the room draw with: auto's last step down also lowers the
// resolution the race starts at, and the room gets its own field of view back
// in free cam too
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { default: RaceVisuals } = await import('../../src/Application/Racing/Visuals/RaceVisuals.ts');
const { default: Camera } = await import('../../src/Application/Camera/Camera.ts');
const { roomFov } = await import('../../src/Application/Camera/CameraKeyframes.ts');

test('auto stepped all the way down starts the race at the low resolution', () => {
    const visuals = (fields) =>
        Object.assign(Object.create(RaceVisuals.prototype), {
            renderMode: 'auto',
            effectsLow: false,
            graphicsOff: new Set(),
            autoStep: 0,
            tier: 'high',
            ...fields,
        });
    const slow = visuals({ autoStep: 2 }).maxPixelRatio();
    assert.equal(slow, visuals({ tier: 'low', autoStep: 2 }).maxPixelRatio());
    assert.ok(slow < visuals({}).maxPixelRatio());
});

test("free cam after a race has the room's field of view", () => {
    const sizes = { width: 1600, height: 900 };
    const camera = Object.assign(Object.create(Camera.prototype), {
        sizes,
        instance: new THREE.PerspectiveCamera(88, 16 / 9),
        raceModeActive: false,
        externalControl: null,
        freeCam: true,
        position: new THREE.Vector3(),
        focalPoint: new THREE.Vector3(),
        orbitControls: { object: new THREE.Object3D(), target: new THREE.Vector3(), update() {} },
    });
    camera.update();
    assert.equal(camera.instance.fov, roomFov(sizes));
});
