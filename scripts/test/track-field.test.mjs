// the map behind the terrain: the value noise that shapes it is smooth and
// repeats nowhere, and the field answers how far the road is and how high,
// even down a straight
//
//   npm test
import './dom-shim.mjs';
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { default: TrackField, valueNoise, fbm } = await import(
    '../../src/Application/Racing/Visuals/TrackField.ts'
);

const CELL = 48;

const track = (half = 100) => ({
    framePoints: new Float32Array([0, 5, 0, 0, 5, half, 0, 5, half * 2, 0, 5, half * 3]),
    getSampleCount: () => 4,
    terrain: {
        x: -CELL * 2,
        z: -CELL * 2,
        cols: 3,
        rows: 3,
        cell: CELL,
        heights: [10, 10, 10, 10, 12, 10, 10, 10, 10],
        forest: [0, 40, 80, 120, 160, 200, 240, 128, 64],
    },
});

test('the value noise is smooth, in bounds and different across space', () => {
    assert.ok(valueNoise(3.25, 4.75) >= 0 && valueNoise(3.25, 4.75) <= 1);
    // the noise floor and ceiling are smoothstep-blended between whole cells
    const a = valueNoise(2, 2);
    const b = valueNoise(2.5, 2);
    assert.ok(b !== a && b > a - 1 && b < a + 1, `smooth, not stepped: ${a} ${b}`);
    // whole cells are exact, and neighbours differ
    assert.ok(valueNoise(1, 1) !== valueNoise(2, 1));
    // more octaves fold more detail in but stay within the same bounds
    const wide = fbm(11.4, 6.7, 1);
    const detailed = fbm(11.4, 6.7, 4);
    assert.ok(wide >= 0 && wide <= 1 && detailed >= 0 && detailed <= 1);
    assert.ok(wide !== detailed);
});

test('the field finds the road near the samples and the ground far away', () => {
    const field = new TrackField(track(), 8);
    // the samples run up the z axis at x=0, one every 100 m
    const target = { distance: 0, roadY: 0, index: -1 };
    field.nearest(2, 110, target);
    assert.ok(target.index === 1, `sample ${target.index}`);
    assert.ok(target.distance <= 10.5, `the 10 m to the 100 m sample: ${target.distance}`);
    assert.equal(target.roadY, 5);
    // a point far off the line has no road, and the dem answers instead
    field.nearest(600, 600, target);
    assert.equal(target.index, -1);
    assert.equal(target.distance, Infinity);
    assert.ok(target.roadY > 9, `the ground's own height: ${target.roadY}`);
    // the height reads out of the dem grid bilinearly
    assert.equal(field.baseHeight(-CELL / 2, -CELL / 2), 10.5);
    assert.equal(field.baseHeight(-CELL * 2, -CELL * 2), 10);
});

test('the wood line and the other stretch of road are answered too', () => {
    const field = new TrackField(track(), 8);
    // the dem's middle cell, read at its centre: 160 at its own corner,
    // blended with the 200, 128 and 64 of the neighbours to 138
    assert.ok(Math.abs(field.woods(-CELL / 2, -CELL / 2) * 255 - 138) < 1e-3);
    // half a cell over, the blend is halfway to the next column's 138
    const side = field.woods(-CELL / 2 + CELL / 2, -CELL / 2) * 255;
    assert.ok(Math.abs(side - 138) < 60, `the wood line moves across the map: ${side}`);
    // a point next to the road also sees the lap further along: the
    // straight's own samples are within `apart` of each other and don't count
    const target = { distance: 0, roadY: 0, index: -1 };
    field.nearest(1, 105, target);
    const other = field.distanceToOther(1, 105, target.index, 3);
    assert.ok(other === Infinity, `three apart of four is nothing: ${other}`);
    const near = field.distanceToOther(1, 105, target.index, 2);
    assert.ok(near > 90, `the next stretch ${near} m away`);
});
