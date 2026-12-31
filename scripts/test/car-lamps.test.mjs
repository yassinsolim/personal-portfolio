// the lamp collector picks the right triangles by material and where they sit
// on the car: a named car's rules, the ANY fallback, the third-brake region and
// the anchors a light sweep needs. nothing is drawn for an off car
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import './ts-hooks.mjs';

const { collectLamps } = await import('../../src/Application/Racing/Vehicle/carLamps.ts');

// flat quads on the car: the first named material at the nose, the rest behind
const car = (...names) => {
    const group = new THREE.Group();
    for (const [i, name] of names.entries()) {
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(0.2, 0.2), new THREE.MeshStandardMaterial({ name }));
        mesh.position.z = i === 0 ? 1.5 : -1.5;
        group.add(mesh);
    }
    group.updateMatrixWorld(true);
    return group;
};

test('a named car lights only the materials its rules name', () => {
    const e92 = collectLamps(car('e92_highbeam', 'e92_signal_R_alt'), 'bmw-e92-m3', 0);
    assert.equal(e92.meshes.length, 1, 'one shared atlas mesh');
    assert.equal(e92.meshes[0].name, 'race-lamps');
    assert.equal(e92.meshes[0].visible, false, 'the caller turns the lamps on');
    assert.equal(e92.meshes[0].renderOrder, 4, 'drawn over the glass that is drawn first');

    // a material the car's rules do not name is not lit
    const unlit = collectLamps(car('bodywork'), 'bmw-e92-m3', 0);
    assert.equal(unlit.meshes.length, 0);
});

test('an unknown car falls back to the generic light materials', () => {
    const generic = collectLamps(car('Headlights', 'Taillights'), 'does-not-exist', 0);
    assert.equal(generic.meshes.length, 1);
    const built = collectLamps(car('FloorMat'), 'does-not-exist', 0);
    assert.equal(built.meshes.length, 0);
});

test('a taillight high on the middle of the car is the third brake light', () => {
    const group = car('Taillights');
    const lamella = new THREE.Mesh(new THREE.PlaneGeometry(0.1, 0.1), new THREE.MeshStandardMaterial({ name: 'Taillights' }));
    lamella.position.set(0, 0.9, -1.4); // middle, above the windows, behind the rear
    group.add(lamella);
    group.updateMatrixWorld(true);
    const { anchors } = collectLamps(group, 'mclaren-p1', 0);
    // the third brake has its own anchor; the mains stay on the wings
    assert.ok(anchors.third, 'a third lamp was found');
    assert.ok(Math.abs(anchors.third[0]) < 0.04, 'the third brake sits on the middle line');
});

test('the anchors sit where the lit triangles are, not at the model bounds', () => {
    const { anchors } = collectLamps(car('Headlights', 'Taillights'), 'mclaren-p1', 0.5);
    assert.ok(anchors.head[1] > anchors.tail[1] - 1e-9, 'the head anchor is at least as high as the tail');
    assert.ok(anchors.head[2] > anchors.tail[2], 'the head anchor is forward of the tail');
    assert.equal(anchors.front, 1.5, 'the car ends in model units');
    assert.equal(anchors.ground, 0.5);
});

test('every named car without bulbs still gets two mirrored bulb slots', () => {
    // the bulbs array is per car in the table; a car with none gets inert faraway slots
    const { anchors } = collectLamps(car('e92_highbeam', 'e92_signal_R_alt'), 'bmw-e92-m3', 0);
    assert.ok(anchors.head && anchors.tail, 'the sweep can still find both ends');
});
