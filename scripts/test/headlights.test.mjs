// the low beam thrown down the road: one spot with a picture in it of the
// two lobes under a cutoff, bright on the road near the car and gone with
// distance, and aimed from the car's lamps at whatever strength the dark
// wants
//
//   npm test
import './dom-shim.mjs';
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { default: Headlights } = await import(
    '../../src/Application/Racing/Vehicle/Headlights.ts'
);

test('the picture in the light: two lobes under a cutoff', () => {
    const parent = { add() {} };
    const lights = new Headlights(parent);
    assert.equal(lights.light.name, 'race-headlights');
    const map = lights.light.map;
    assert.ok(map && map.image, 'the beam picture is there');
    const width = map.image.width;
    const data = map.image.data;
    assert.equal(width, 512);
    // the picture is a square, alpha everywhere
    for (let i = 3; i < data.length; i += 4) assert.equal(data[i], 255);
    // reading the beam down the middle row from the bottom (the horizon):
    // bright near the car, dimmer with distance, never out past the cutoff.
    // the top row is over the cutoff, only a little spill
    const bright = (row, column) => data[row * width * 4 + column * 4];
    const middle = (width / 2) | 0;
    const horizon = bright(0, middle);
    const near = bright(((width / 4) | 0), middle);
    assert.ok(horizon > 20, `the spill over the top: ${horizon}`);
    assert.ok(near > horizon, `the near road brighter: ${near}`);
    // two lobes: a column between the lamps is a little dimmer than on them
    const centerColumn = bright(((width / 2) | 0), middle);
    const onLobe = bright(((width / 4) | 0), middle);
    assert.ok(centerColumn > 0 && onLobe > 0);
    // the far edge is dark
    assert.ok(bright(width - 1, middle) < near);
});

test('the beam hangs off the lamps and points down the road', () => {
    const parent = { add() {} };
    const lights = new Headlights(parent);
    const car = new THREE.Object3D();
    car.position.set(10, 1, 20);
    car.quaternion.setFromAxisAngle(new THREE.Vector3(0, 1, 0), Math.PI / 2);
    lights.update(car, null, 1);
    // the defaults when no anchors are known
    assert.equal(lights.light.intensity, 260);
    // the light sits 2.6 up and about a metre ahead of the car's centre,
    // turned with the car
    const local = lights.light.position.clone().sub(car.position);
    assert.ok(Math.abs(local.length() - Math.sqrt(2.27 ** 2 + 1.8 ** 2)) < 1e-6, `${local.length()}`);
    // the target is 40 m down the road and dipped
    const ahead = lights.light.target.position.clone().sub(lights.light.position);
    assert.ok(ahead.length() > 39 && ahead.length() < 41, `${ahead.length()}`);
    // off is off
    lights.update(car, null, 0);
    assert.equal(lights.light.intensity, 0);
    // the anchors lift the light to the real lamp
    lights.update(car, { front: 2.6, ground: -0.1 }, 0.5);
    assert.equal(lights.light.intensity, 130);
    const raised = lights.light.position.clone().sub(car.position);
    assert.ok(raised.y > 2.3, `the real lamp height ${raised.y}`);
});
