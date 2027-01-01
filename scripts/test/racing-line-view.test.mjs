// the driving line drawn on the road: it only shows when a mode is on and
// the line's speeds are known, it sits on the road with the drawn road's
// height under each point, and the colours say what to do with the speed
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';
import * as THREE from 'three';

const RacingLineView = (await import('../../src/Application/Racing/Visuals/RacingLineView.ts')).default;

// four points on a 10 m circle, flat road (the sampler always answers the
// same height and an up normal)
const COUNT = 4;
const line = {
    count: COUNT,
    x: new Float32Array([10, 0, -10, 0]),
    y: new Float32Array([0, 0, 0, 0]),
    z: new Float32Array([0, 10, 0, -10]),
    offset: new Float32Array(COUNT),
    length: (2 * Math.PI * 10) / COUNT,
};

test('the view is built into the parent and starts invisible', () => {
    const parent = new THREE.Group();
    const view = new RacingLineView(parent, line, () => 0);
    const mesh = parent.children.find((child) => child.name === 'race-driving-line');
    assert.ok(mesh, 'the mesh is in the parent');
    assert.equal(mesh.visible, false, 'nothing shown before the modes say so');
    assert.equal(mesh.frustumCulled, false, 'it moves with the car, never culled');
    assert.ok(mesh.renderOrder > 2, 'drawn over the road, under the marks');
    view.dispose();
    assert.equal(parent.children.length, 0, 'the dispose takes the mesh back out');
});

test('a mode off or no line speeds: nothing is drawn', () => {
    const parent = new THREE.Group();
    const view = new RacingLineView(parent, line, () => 0);
    view.mode = 'always';
    view.update(0, 0, 40);
    assert.equal(view.mesh.visible, false, 'no targets yet');
    view.targets = new Float32Array(COUNT).fill(50);
    view.update(0, 0, 40);
    assert.equal(view.mesh.visible, true);
    view.mode = 'off';
    view.update(0, 0, 40);
    assert.equal(view.mesh.visible, false, 'off is off even with targets');
    view.dispose();
});

test('the road height under each point is asked once and kept', () => {
    const parent = new THREE.Group();
    const asked = [];
    const view = new RacingLineView(parent, line, (index, offset, normal) => {
        asked.push(index);
        normal.set(0, 1, 0);
        return 0.5 + index / 10;
    });
    view.mode = 'always';
    view.targets = new Float32Array(COUNT).fill(50);
    view.update(10, 0, 40);
    const first = asked.length;
    view.update(10, 0, 40);
    assert.equal(asked.length, first, 'the second update asks for nothing new');
    view.dispose();
});

test('the colour says brake, ease or go by how the speed is over the line', () => {
    const parent = new THREE.Group();
    const view = new RacingLineView(parent, line, (index, offset, normal) => {
        normal.set(0, 1, 0);
        return 0;
    });
    view.mode = 'always';
    view.targets = new Float32Array(COUNT).fill(50);
    // the car at 60 m/s over a 50 m/s line: 10 over is a brake
    view.update(10, 0, 60);
    const read = (view) => {
        const colors = view.colors.array;
        // the first vertex of the window
        return [colors[0], colors[1], colors[2], colors[3]];
    };
    assert.deepEqual(
        read(view).slice(0, 3).map((v) => Math.round(v * 100) / 100),
        [1, 0.12, 0.08],
        'braking red'
    );
    view.update(10, 0, 52);
    assert.deepEqual(
        read(view).slice(0, 3).map((v) => Math.round(v * 100) / 100),
        [1, 0.8, 0.05],
        '2 over is a yellow ease'
    );
    view.update(10, 0, 50);
    assert.deepEqual(
        read(view).slice(0, 3).map((v) => Math.round(v * 100) / 100),
        [0.2, 1, 0.35],
        'at the line speed is green'
    );
    view.dispose();
});
