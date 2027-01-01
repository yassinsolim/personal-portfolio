// the colors tuned by eye on three r137: a hex read as srgb that stays as
// it is when the renderer works in linear, so the paints and trims match
// what was picked in 2020
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { legacyColor, setLegacyHex, LEGACY_LIGHT_SCALE } = await import(
    '../../src/Application/Utils/LegacyColor.ts'
);
import * as THREE from 'three';

test('a tuned hex keeps its values exactly as they were picked', () => {
    const hex = 0x6fe7ff;
    const color = legacyColor(hex);
    assert.equal(color.getHex(THREE.LinearSRGBColorSpace), hex, 'read back linear, unchanged');
    assert.notEqual(color.getHex(THREE.SRGBColorSpace), hex, 'the default read would shift it');
    assert.ok(Math.abs(color.r - 0x6f / 255) < 1e-6 && Math.abs(color.g - 0xe7 / 255) < 1e-6);
    // the same hex through the two entries agrees
    const other = new THREE.Color();
    setLegacyHex(other, 0xff00ff);
    assert.equal(other.getHex(THREE.LinearSRGBColorSpace), 0xff00ff);
});

test('the lights were scaled by pi on r137', () => {
    assert.ok(Math.abs(LEGACY_LIGHT_SCALE - Math.PI) < 1e-9);
});
