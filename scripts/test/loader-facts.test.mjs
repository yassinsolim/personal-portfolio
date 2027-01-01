// the names the loading screen gives a file: the name off the end of the
// url, the known decoder files by their names, the folder for a cube map
// and the same file named once however the request asks for it
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { fileLabel, baseName, sourceLabel, sourceSize } = await import(
    '../../src/Application/UI/loaders/facts.ts'
);
const { DRACO_GLTF_CONFIG } = await import(
    'three/examples/jsm/loaders/DRACOLoader.js'
);

test('the name of a file comes off the end of the url', () => {
    assert.equal(baseName('/models/cars/bmw.glb'), 'bmw.glb');
    assert.equal(baseName('https://yassin.app/static/textures/grass.ktx2'), 'grass.ktx2');
    assert.equal(baseName('/models/bmw.glb?v=1a2b'), 'bmw.glb', 'the query is not part of the name');
    assert.equal(baseName('/models/a%20car.glb'), 'a car.glb', 'the escapes are undone');
    assert.equal(baseName('no-path'), 'no-path');
    // a known file is said by what it is, not by its hash
    assert.equal(fileLabel(DRACO_GLTF_CONFIG.js), 'draco_wasm_wrapper.js (draco decoder)');
    assert.equal(fileLabel(DRACO_GLTF_CONFIG.wasm), 'draco_decoder.wasm (draco decoder)');
    assert.equal(fileLabel('/models/bmw.glb'), 'bmw.glb', 'an unknown file keeps its name');
    // a video is marked as the one the index asks for
    assert.equal(fileLabel('/static/monitors/idle.mp4'), 'idle.mp4 (video in index.html)');
    assert.equal(fileLabel('/models/room.webp'), 'room.webp', 'nothing else is marked');
});

test('a cube map is named by its folder, with the count', () => {
    assert.equal(
        sourceLabel({ path: ['/textures/sky/px.webp', '/textures/sky/nx.webp'], name: 'sky' }),
        'sky/ (2 faces)'
    );
    assert.equal(sourceLabel({ path: '/models/bmw.glb' }), 'bmw.glb');
    assert.equal(sourceLabel({ path: '/models/room.webp?v=9' }), 'room.webp');
});
