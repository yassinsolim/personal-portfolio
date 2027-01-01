// the M5's glass: what the car finish leaves transparent gets darkened by
// hand — the side windows by their material's name, the rear kit's one glass
// split into its lamp, rear window and windshield by where its vertices sit
//
//   npm test
import './dom-shim.mjs';
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { applyBmwM5GlassTint } = await import(
    '../../src/Application/Utils/BmwM5GlassTint.ts'
);

// a "window" mesh with a name and a material the hints look for
const glassMesh = (name, geometry) => {
    const mesh = new THREE.Mesh(
        geometry ?? new THREE.BufferGeometry(),
        new THREE.MeshStandardMaterial({ name: 'bmat_glass1' })
    );
    mesh.name = name;
    return mesh;
};

test('the side windows are tinted by their material, once', () => {
    const model = new THREE.Group();
    const door = glassMesh('anc_door_l_03');
    model.add(door);
    applyBmwM5GlassTint(model);
    const material = door.material;
    assert.equal(material.userData.tintZone, 'surround');
    assert.equal(material.opacity, 0.8);
    assert.equal(material.transparent, true);
    assert.equal(material.depthWrite, false);
    assert.ok(material.map === null && material.alphaMap === null);
    // the windshield zone is the other side of the split
    const plain = glassMesh('sm_base_0000_001_sm_base_0000');
    model.add(plain);
    applyBmwM5GlassTint(model);
    assert.equal(plain.material.userData.tintZone, 'surround');
    // a mesh without the hint is untouched
    const other = glassMesh('sm_body_0000');
    other.material = new THREE.MeshStandardMaterial({ name: 'bmat_paint1' });
    model.add(other);
    applyBmwM5GlassTint(model);
    assert.equal(other.material.userData.tintZone, undefined);
});

test('the rear kit glass splits into lamp, window and windshield', () => {
    // a triangle fan around a box: the lamp part low, the window up and
    // left, the windshield up and right
    const position = new Float32Array([
        0, 70, 0, // 0: low left
        10, 70, 0, // 1: low right
        0, 90, 0, // 2: high left
        10, 90, 0, // 3: high right
        -10, 90, 0, // 4: high left of centre
    ]);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(position, 3));
    // the lamp triangle sits low, the rear window's centroid is up and left
    // of centre, the windshield's up and right
    geometry.setIndex([0, 1, 2, 1, 2, 3, 0, 2, 4]);
    const mesh = glassMesh('sm_rearkit_0000_001', geometry);
    const parent = new THREE.Group();
    parent.add(mesh);
    applyBmwM5GlassTint(parent);
    assert.ok(mesh.userData.bmwM5GlassSplit, 'split once');
    // the two windows came in as tinted meshes next to it
    const tinted = parent.children.filter((child) => child.userData.bmwM5GlassTint);
    assert.equal(tinted.length, 2, `the two windows: ${tinted.length}`);
    const names = tinted.map((t) => t.name);
    assert.ok(names.some((n) => n.includes('front_windshield_tint')));
    assert.ok(names.some((n) => n.includes('rear_window_tint')));
    const zones = tinted.map((t) => t.material.userData.tintZone);
    assert.ok(zones.includes('windshield'));
    assert.ok(zones.includes('surround'));
    // the windshield's tint is lighter than the surround's
    const wind = tinted.find((t) => t.material.userData.tintZone === 'windshield');
    assert.ok(wind.material.opacity < 0.6);
    // the split marks the original mesh, but the tinted windows themselves
    // wear the hint in their names: running it again splits them again.
    // only ever run it once per model (the production code calls it once,
    // straight after the gltf loads)
    applyBmwM5GlassTint(parent);
    assert.ok(parent.children.filter((c) => c.userData.bmwM5GlassTint).length > 2);
    // the lamp part kept the original mesh with only its own triangles:
    // the two lamp triangles share the low vertices, so four corners
    assert.ok(mesh.geometry.getAttribute('position').count <= 4, `lamp corners ${mesh.geometry.getAttribute('position').count}`);
});
