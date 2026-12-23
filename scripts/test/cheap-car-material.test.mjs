// the weak gpu's copy of a car material keeps the relief the model asked for
import './dom-shim.mjs';
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';

const { toCheapCarMaterial } = await import('../../src/Application/Racing/Visuals/cheapMaterials.ts');

test('a flipped or toned down normal map stays that way', () => {
    // what GLTFLoader makes of a mesh without tangents, and of a texture scale
    for (const scale of [[1, -1], [0.00457, 0.00457]]) {
        const source = new THREE.MeshPhysicalMaterial({ normalMap: new THREE.Texture() });
        source.normalScale.fromArray(scale);
        const cheap = toCheapCarMaterial(source, null);
        assert.equal(cheap.normalMap, source.normalMap);
        assert.deepEqual(cheap.normalScale.toArray(), scale);
        // its own copy, so changing one leaves the other
        cheap.normalScale.set(0.5, 0.5);
        assert.deepEqual(source.normalScale.toArray(), scale);
    }
});
