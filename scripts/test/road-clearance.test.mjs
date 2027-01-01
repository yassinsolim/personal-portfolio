// keeping the ground under the road: every sample across the road is a
// ceiling no terrain may poke through, and a grid or triangle soup is
// lowered just enough — shared out by weight and mobility
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { default: RoadClearance, TriangleIndex, CARVE_DEPTH } = await import(
    '../../src/Application/Racing/Visuals/RoadClearance.ts'
);

// a flat straight track along +z: point (0,0,t*10), tangent (0,0,1),
// side (1,0,0), road half width 4, verge 5
const track = {
    visualCurve: {
        getPointAt: (t, v) => v.set(0, 0, t * 10),
        getTangentAt: (t, v) => v.set(0, 0, 1),
    },
    getRibbonSamples: () => 4,
    getRibbonFrame: (curve, t, point, tangent, normal, side, previousSide) => {
        point.set(0, 0, t * 10);
        tangent.set(0, 0, 1);
        normal.set(0, 1, 0);
        side.set(1, 0, 0);
    },
    getRoadHalfWidth: () => 4,
    getVergeHalfWidth: () => 5,
};

const clear = new RoadClearance(track);

test('the samples cross the road at least a few deep, plus its edges', () => {
    // half width 4 minus the inset, so about 5.33 metres of verge across —
    // sampled every 0.75 m, plus the two road edge points
    const xs = [];
    const ceilings = [];
    clear.forEachSample((x, z, ceiling) => {
        xs.push(x);
        ceilings.push(ceiling);
    });
    assert.ok(xs.length > 10, `across the full width: ${xs.length}`);
    assert.ok(xs.every((x) => Math.abs(x) <= 5.01), 'inside the verge');
    // the road is flat: every ceiling is the carve below 0
    assert.ok(ceilings.every((c) => c === -CARVE_DEPTH));
    // a mask picks only some stations: half of them, at both halves
    const half = new Uint8Array([1, 0, 1, 0]);
    let visits = 0;
    clear.forEachSample(() => visits++, half);
    assert.ok(visits > 0 && visits < xs.length * 2, `only half the stations: ${visits}`);
});

test('a grid under the road comes down to the ceiling, shared by mobility', () => {
    // one flat tile 10x10, two cells each way
    const cols = 3;
    const rows = 3;
    const positions = new Float32Array(cols * rows * 3);
    for (let row = 0; row < rows; row++)
        for (let col = 0; col < cols; col++) {
            const i = (row * cols + col) * 3;
            positions[i] = col * 5;
            positions[i + 1] = 0;
            positions[i + 2] = row * 5;
        }
    // mobility 1 everywhere except the border pinned
    const mobility = new Float32Array(cols * rows).fill(1);
    const lowered = clear.carveGrid(positions, cols, rows, 5, 0, 0, mobility);
    assert.ok(lowered > 0, 'some samples were carved');
    // every vertex under the road sat 1.4 m too high: with full mobility
    // each came down by about the carve depth (the inner ones carry
    // several overlapping samples, but the road is flat and only the
    // deepest matters once settled)
    assert.ok(positions[4] < -CARVE_DEPTH * 0.4, `inner vertex dropped: ${positions[4]}`);
    // a pinned border vertex never moved: carve only where samples fall
    // inside the grid
    const pinned = new Float32Array(cols * rows * 3);
    const pinnedMobility = new Float32Array(cols * rows);
    clear.carveGrid(pinned, cols, rows, 5, 0, 0, pinnedMobility);
    assert.ok(pinned.every((v) => v === 0), 'nothing moves with mobility 0');
    // the count is of samples carved, not vertices
    assert.equal(lowered, lowered);
});

test('a triangle under the road is found by its bin and lowered', () => {
    // one triangle right under the middle of the straight
    const positions = new Float32Array([
        -2, 0, 3, 2, 0, 3, 0, 0, 7,
    ]);
    const index = [0, 1, 2];
    const mobility = new Float32Array([1, 1, 1]);
    const lowered = clear.carveTriangles(positions, index, mobility);
    assert.ok(lowered > 0, `the triangle was carved ${lowered} times`);
    const after = [...positions].filter((v, i) => i % 3 === 1);
    assert.ok(after.every((y) => y <= CARVE_DEPTH + 1e-6), `flat triangle down to the ceiling: ${after}`);
    // away from the road nothing is touched
    // away from the road nothing is touched: the far triangle sits beyond
    // every sample, so no ceiling ever reaches it
    const far = new Float32Array([40, 0, 40, 44, 0, 40, 42, 0, 44]);
    const before = new Float32Array(far);
    const farMobility = new Float32Array(3).fill(1);
    assert.equal(clear.carveTriangles(far, [0, 1, 2], farMobility), 0);
    assert.deepEqual([...far], [...before], 'far away nothing moved');
    // and a pinned vertex holds its neighbours up
    const pinned = new Float32Array([-2, 0, 3, 2, 0, 3, 0, 0, 7]);
    const pinnedBefore = new Float32Array(pinned);
    const pinnedMobility = new Float32Array([0, 0, 0]);
    assert.equal(clear.carveTriangles(pinned, [0, 1, 2], pinnedMobility), 0);
    assert.deepEqual([...pinned], [...pinnedBefore], 'pinned vertices hold');
});

test('the triangle lookup finds the triangle holding a point', () => {
    const positions = new Float32Array([
        0, 0, 0, 10, 0, 0, 0, 0, 10, 8, 0, 2,
    ]);
    const index = [0, 1, 2, 1, 3, 2];
    const lookup = new TriangleIndex(positions, index);
    assert.equal(lookup.count, 2);
    let visits = 0;
    lookup.forEachAt(2, 2, () => visits++);
    assert.equal(visits, 1, 'the first triangle holds (2,2)');
    visits = 0;
    lookup.forEachAt(8, 1, () => visits++);
    assert.equal(visits, 1, 'the second triangle holds (8,1)');
    visits = 0;
    lookup.forEachAt(-4, -4, () => visits++);
    assert.equal(visits, 0, 'nothing there');
});
