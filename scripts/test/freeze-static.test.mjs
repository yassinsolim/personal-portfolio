// the static scene is composed once: after freezing, three stops touching
// the matrices of everything under it, the world matrix is correct from the
// one update, and the collider debug box is left to move
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';
import * as THREE from 'three';

const { freezeStatic } = await import('../../src/Application/Utils/freezeStatic.ts');

test('every object is composed once and stops updating its matrix', () => {
    const root = new THREE.Group();
    const inner = new THREE.Group();
    inner.position.set(1, 2, 3);
    inner.add(new THREE.Mesh(new THREE.BoxGeometry()));
    root.add(inner);
    freezeStatic(root);
    assert.equal(root.matrixAutoUpdate, false);
    assert.equal(inner.matrixAutoUpdate, false);
    assert.equal(inner.children[0].matrixAutoUpdate, false, 'the meshes too');
    // the world matrix reflects where it was placed
    inner.updateMatrixWorld(true);
    const world = new THREE.Vector3();
    inner.children[0].getWorldPosition(world);
    assert.deepEqual([...world.toArray()].map((v) => Math.round(v * 1000) / 1000), [1, 2, 3]);
});

test('the collider debug box keeps its updates and its own world matrix', () => {
    const debug = new THREE.Mesh(new THREE.BoxGeometry());
    debug.name = 'nordschleife-collider-ray-debug';
    debug.matrixAutoUpdate = true;
    const root = new THREE.Group();
    root.add(debug);
    freezeStatic(root);
    assert.equal(debug.matrixAutoUpdate, true, 'the debug box is not frozen');
    debug.position.set(5, 0, 0);
    debug.updateMatrixWorld(true);
    const world = new THREE.Vector3();
    debug.getWorldPosition(world);
    assert.equal(world.x, 5, 'its world matrix follows it still');
});

test('the freeze pushes a late move into the composed matrix', () => {
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry()));
    group.children[0].position.set(2, 0, 0);
    freezeStatic(group);
    const world = new THREE.Vector3();
    group.children[0].getWorldPosition(world);
    assert.equal(world.x, 2, 'the move before the freeze is in');
});
