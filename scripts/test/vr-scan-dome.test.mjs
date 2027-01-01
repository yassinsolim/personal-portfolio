// the hologram that brings the ring in: the scan's radius grows along the
// same curve as the real reveal, the light rises and dissolves, and the
// sweep over the cockpit only while it runs
//
//   npm test
import './dom-shim.mjs';
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { default: VrScanDome, vrScanRadiusAt } = await import(
    '../../src/Application/Racing/Visuals/VrScanDome.ts'
);

test('the scan radius leads the road out to the horizon', () => {
    assert.equal(vrScanRadiusAt(0), 1.6);
    assert.ok(vrScanRadiusAt(-1) === 1.6 && vrScanRadiusAt(2) === vrScanRadiusAt(1), 'clamped');
    // brisk past the car, then out across the whole circuit
    assert.ok(vrScanRadiusAt(0.35) > 10 && vrScanRadiusAt(0.35) < 30);
    assert.ok(vrScanRadiusAt(0.85) > 120, `the horizon by ${vrScanRadiusAt(0.85)}`);
    // leading the real wavefront: at every t the scan is farther than the
    // start radius
    assert.ok(vrScanRadiusAt(0.6) > vrScanRadiusAt(0.35));
});

test('the dome rises, holds the grid, dissolves and hides', () => {
    const parent = { add() {} };
    const dome = new VrScanDome(parent);
    assert.ok(!dome.active);
    assert.equal(dome.root.visible, false);
    dome.start({ x: 5, y: 2, z: 7 }, 1.2);
    assert.ok(dome.active);
    assert.equal(dome.root.visible, true);
    // swift rise, full presence in the middle
    dome.update(0.5);
    assert.ok(dome.uniforms.uOpacity.value > 0.9, `opacity ${dome.uniforms.uOpacity.value}`);
    assert.equal(dome.uniforms.uScanRadius.value, vrScanRadiusAt(0.5));
    // the sweep over the cockpit ran its window by the middle
    assert.equal(dome.uniforms.uCockpitSweep.value, 0, 'the sweep is done by the middle');
    // late in the phase the light dissolves
    dome.update(0.9);
    assert.ok(dome.uniforms.uOpacity.value < 0.9 && dome.uniforms.uOpacity.value > 0);
    // past the end the whole thing hides itself
    dome.update(1);
    assert.ok(!dome.active);
    assert.equal(dome.root.visible, false);
    assert.equal(dome.uniforms.uOpacity.value, 0);
    // and an update while hidden does nothing
    dome.update(0.5);
    assert.equal(dome.uniforms.uOpacity.value, 0);
    dome.dispose();
});

test('the cockpit sweep only runs over its window and only with a look target', () => {
    const dome = new VrScanDome({ add() {} });
    dome.start({ x: 0, y: 0, z: 0 }, 0, { x: 0, y: 1, z: 0 }, { x: 0, y: 1, z: 1 });
    // a fifth in, a bit under half the window has run
    dome.update(0.2);
    assert.ok(dome.uniforms.uCockpitSweep.value > 0.4, `sweep ${dome.uniforms.uCockpitSweep.value}`);
    dome.update(0.3);
    assert.ok(dome.uniforms.uCockpitSweep.value > 0.7, `sweep ${dome.uniforms.uCockpitSweep.value}`);
    // past the window the sweep is over and out
    dome.update(0.5);
    assert.equal(dome.uniforms.uCockpitSweep.value, 0);
    dome.dispose();
    // a start without a look target hides the cockpit ring but the phase
    // runs the same
    const dome2 = new VrScanDome({ add() {} });
    dome2.start({ x: 0, y: 0, z: 0 }, 0);
    dome2.update(0.3);
    assert.ok(dome2.uniforms.uCockpitSweep.value > 0.7, `sweep ${dome2.uniforms.uCockpitSweep.value}`);
    dome2.dispose();
});
