// the glass that loses its transmission: a material that refracts would
// re-render the whole scene every frame, so every physical material with
// transmission is swapped to plain blended glass
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { disableTransmission } = await import('../../src/Application/Utils/Transmission.ts');
import * as THREE from 'three';

test('every transmissive material becomes blended glass, opaque or not', () => {
    const transmissive = new THREE.MeshPhysicalMaterial({ transmission: 0.9 });
    const clear = new THREE.MeshPhysicalMaterial({ transmission: 0 });
    const plain = new THREE.MeshStandardMaterial();
    const group = new THREE.Group();
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), transmissive));
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), [clear, clear]));
    group.add(new THREE.Mesh(new THREE.BoxGeometry(), plain));
    disableTransmission(group);
    assert.equal(transmissive.transmission, 0);
    assert.equal(transmissive.transparent, true);
    assert.equal(transmissive.depthWrite, false);
    assert.ok('needsUpdate' in transmissive, 'the flag exists');
    assert.ok(transmissive.opacity < 0.95, 'an opaque glass thins out');
    assert.equal(clear.transmission, 0, 'it was already without');
    assert.equal(clear.transparent, false, 'a clear one stays as it was');
    assert.equal(plain.transparent, false, 'the plain material is untouched');
});

test('a see-through glass keeps its transparency and only loses the transmission', () => {
    const glass = new THREE.MeshPhysicalMaterial({ transmission: 0.5, transparent: true, opacity: 0.3 });
    disableTransmission(new THREE.Mesh(new THREE.BoxGeometry(), glass));
    assert.equal(glass.transmission, 0);
    assert.equal(glass.opacity, 0.3, 'the opacity was already thin, it stays');
    assert.equal(glass.transparent, true);
    assert.equal(glass.depthWrite, false);
});

test('the fallback opacity covers the material arrays and deep trees', () => {
    const inner = new THREE.MeshPhysicalMaterial({ transmission: 1 });
    const outer = new THREE.MeshPhysicalMaterial({ transmission: 1, opacity: 0.7, transparent: true });
    const root = new THREE.Group();
    const child = new THREE.Group();
    child.add(new THREE.Mesh(new THREE.BoxGeometry(), outer));
    root.add(new THREE.Mesh(new THREE.BoxGeometry(), [inner, inner]));
    root.add(child);
    disableTransmission(root);
    assert.equal(inner.opacity, 0.4, 'the opaque fallback');
    assert.equal(outer.opacity, 0.7, 'a thin one keeps its own');
    assert.equal(child.children[0].material.transmission, 0);
});
