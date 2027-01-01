// the grip and rolling drag of the surfaces, and the patchiness of the
// grass: every surface has its own grip and drag, and the grass varies
// smoothly cell by cell, never outside its band
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { SURFACE_GRIP, SURFACE_DRAG, grassPatch } = await import(
    '../../src/Application/Racing/Vehicle/surfaceGrip.ts'
);

test('every surface is slower than the road, and the rough ones drag more', () => {
    assert.equal(SURFACE_GRIP.asphalt, 1, 'the road is the measure');
    for (const surface of ['kerb', 'grass', 'off']) {
        assert.ok(SURFACE_GRIP[surface] > 0 && SURFACE_GRIP[surface] < 1, surface);
        assert.ok(SURFACE_DRAG[surface] > SURFACE_DRAG.asphalt, `${surface} drags`);
    }
    assert.ok(SURFACE_GRIP.kerb > SURFACE_GRIP.grass, 'a kerb keeps most of the grip');
    assert.ok(SURFACE_GRIP.grass > SURFACE_GRIP.off, 'the grass beats the rough');
    assert.ok(SURFACE_DRAG.grass > SURFACE_DRAG.kerb && SURFACE_DRAG.off > SURFACE_DRAG.grass);
});

test('the grass under a wheel squirms between its band, smoothly', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let x = 0; x < 40; x += 0.13) {
        for (let z = 0; z < 40; z += 0.17) {
            const grip = grassPatch(x, z);
            assert.ok(grip >= 0.849 && grip <= 1.101, `${grip} at ${x},${z}`);
            min = Math.min(min, grip);
            max = Math.max(max, grip);
        }
    }
    assert.ok(min < 0.87 && max > 1.08, `both ends of the band are reached (${min}..${max})`);
    // smooth: a step of a millimeter moves the value by a whisker
    const here = grassPatch(10, 10);
    const there = grassPatch(10.001, 10.001);
    assert.ok(Math.abs(here - there) < 0.01, `${here} vs ${there}`);
    // the same spot twice is the same patch
    assert.equal(grassPatch(3.7, 8.2), grassPatch(3.7, 8.2));
});
