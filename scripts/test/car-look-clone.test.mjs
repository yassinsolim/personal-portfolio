// other drivers' cars are clones of the car model you're driving, which may
// have your garage look on it: a stock driver's car has to come out stock
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './ts-hooks.mjs';

const { applyCarLook } = await import('../../src/Application/Racing/Garage/carLook.ts');
const { STOCK_LOOK } = await import('../../src/Application/Racing/Garage/garage.ts');

const PAINT = 0x3355aa;
const CALIPER = 0x222222;

// painted body, a caliper, and a wheel node that is a mesh itself (the e92's)
const car = () => {
    const model = new THREE.Group();
    const mesh = (geometry, name, color, metalness = 0) =>
        new THREE.Mesh(geometry, new THREE.MeshPhysicalMaterial({ name, color, metalness }));
    const body = mesh(new THREE.BoxGeometry(2, 1, 4.5), 'e92_paint', PAINT);
    body.name = 'body';
    body.position.y = 0.8;
    const caliper = mesh(new THREE.BoxGeometry(0.1, 0.1, 0.1), 'e92_caliper', CALIPER);
    caliper.name = 'caliper';
    const wheel = mesh(new THREE.CylinderGeometry(0.35, 0.35, 0.3).rotateZ(Math.PI / 2), 'rim', 0x888888, 1);
    wheel.name = 'wheel_fl';
    wheel.position.set(0.9, 0.35, 1.4);
    model.add(body, caliper, wheel);
    model.userData.raceWheelMeta = [{ objectName: 'wheel_fl' }];
    model.updateMatrixWorld(true);
    return model;
};
const material = (model, name) => model.getObjectByName(name).material;

test('a stock car cloned from a painted one has the factory colors', () => {
    const mine = car();
    applyCarLook(mine, 'bmw-e92-m3', {
        ...STOCK_LOOK,
        paint: '#ff0000',
        finish: 'matte',
        calipers: '#ffff00',
    });
    const theirs = mine.clone(true);
    applyCarLook(theirs, 'bmw-e92-m3', STOCK_LOOK);
    assert.equal(material(theirs, 'body').color.getHex(), PAINT);
    assert.equal(material(theirs, 'caliper').color.getHex(), CALIPER);
    assert.equal(material(mine, 'body').color.getHex(), 0xff0000, 'yours keeps its paint');
    assert.equal(material(mine, 'caliper').color.getHex(), 0xffff00);
});

test('a stock car cloned from one on swapped wheels gets its own wheels back', () => {
    const mine = car();
    applyCarLook(mine, 'bmw-e92-m3', { ...STOCK_LOOK, wheels: 'amg-one' }, { donor: car() });
    assert.equal(material(mine, 'wheel_fl').visible, false, 'the swap hides your own wheel');

    const theirs = mine.clone(true);
    applyCarLook(theirs, 'bmw-e92-m3', STOCK_LOOK);
    const wheel = theirs.getObjectByName('wheel_fl');
    assert.equal(wheel.material.isMaterial, true);
    assert.equal(wheel.material.visible, true);
    assert.ok(!wheel.children.some((child) => child.userData.garageRim), 'no swapped rim left on it');
    assert.equal(material(mine, 'wheel_fl').visible, false, 'yours stays swapped');
});
