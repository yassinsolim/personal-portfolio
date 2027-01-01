// the urls the site fetches: a file of this site is versioned by the build
// hash so it can be cached for a year, everything else comes back as it is
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { assetUrl, assetSize, versionLoaderUrls } = await import('../../src/Application/Utils/assetUrl.ts');
import * as THREE from 'three';

// no versions in node tests: the build record is empty
test('a plain path is passed through when the build knows no hash', () => {
    assert.equal(assetUrl('models/bmw.glb'), 'models/bmw.glb');
    assert.equal(assetUrl(''), '');
    assert.equal(assetSize('models/bmw.glb'), 0, 'no sizes in dev');
});

test('blobs and data urls are never touched, cross origin neither', () => {
    for (const url of ['blob:https://yassin.app/abc', 'data:model/gltf;base64,AAA']) {
        assert.equal(assetUrl(url), url);
    }
    assert.equal(
        assetUrl('https://other.example/models/bmw.glb'),
        'https://other.example/models/bmw.glb',
        'another origin is left alone'
    );
    assert.equal(
        assetUrl('https://yassin.app/models/bmw.glb'),
        'https://yassin.app/models/bmw.glb',
        'same origin, nothing hashed: unchanged'
    );
});

test('a url that already has a query is left as it is', () => {
    assert.equal(assetUrl('models/x.glb?v=9'), 'models/x.glb?v=9');
    assert.equal(assetUrl('models/x.glb?workshop=1'), 'models/x.glb?workshop=1');
});

test('the loader urls get the same treatment', () => {
    const loader = new THREE.FileLoader();
    assert.equal(loader['resolveURL'] || loader['url'], undefined, 'internal detail');
    versionLoaderUrls();
    assert.equal(THREE.DefaultLoadingManager['resolveURL']('models/b.glb'), 'models/b.glb');
});
