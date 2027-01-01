// the cars touch: the overlap says how deep and which way out, stale
// poses too far away hit nobody, a reset's ghost wears off only once the
// car is clear, and the lighter car gives more of the push
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

globalThis.WebGL2RenderingContext = class Fake {};
globalThis.__testApplication = {
    resources: { sources: [], items: {} },
    scene: { traverse() {}, children: [] },
    renderer: { instance: { getContext: () => ({}), info: { programs: null } } },
};

const { default: CarCollisions } = await import('../../src/Application/Racing/Multiplayer/CarCollisions.ts');

// a car facing +z (fx=0, fz=1), 4.6 m long, 2 m wide
const box = (over = {}) => ({ x: 0, z: 0, fx: 0, fz: 1, hl: 2.3, hw: 1, ...over });

test('the overlap says how deep and which way out, or nothing at all', () => {
    const cars = new CarCollisions({});
    const hit = cars.overlap(box(), box({ z: 1 }));
    assert.ok(hit, 'a car a metre behind is touching');
    assert.ok(hit.depth >= 2, `the push-out along the side is the smallest way: ${hit.depth}`);
    assert.ok(hit.nx !== 0 || hit.nz !== 0, 'a direction is given');
    // a nose to tail pull of five metres is a clear miss
    assert.equal(cars.overlap(box(), box({ z: 5 })), null, 'two and a half car lengths of gap is out');
    // and the clear away
    assert.equal(cars.overlap(box(), box({ z: 6 })), null, 'nobody touches from six metres');
});

test('a turned car still finds the overlap from either box', () => {
    const cars = new CarCollisions({});
    // the other car points across the road
    const hit = cars.overlap(box(), box({ z: 0.5, fx: 1, fz: 0 }));
    assert.ok(hit, 'a car across the bow touches');
    assert.ok(hit.depth > 0 && hit.depth < 3, `a shallow depth: ${hit.depth}`);
    // two at 45 degrees
    const s = Math.SQRT1_2;
    const cross = cars.overlap(
        box({ x: 0.5, fx: s, fz: s }),
        box({ x: -0.5, fx: -s, fz: s })
    );
    assert.ok(cross, 'two cars at an angle touch');
});

test('a stale pose is too far off to hit and a ghost wears off only clear', () => {
    const cars = new CarCollisions({});
    const bumps = [];
    cars.sendBump = (bump) => bumps.push(bump);
    cars.ghostFor(3);
    cars.lastResets = 0;
    assert.ok(cars.ghost, 'the ghost is on after a reset');
    assert.ok(cars.ghostUntil > performance.now());
    // the car sits nose to tail with the other: someone is touching
    const remote = {
        sessionId: 'other',
        x: 0, z: 0, y: 0, yaw: 0,
        vx: 0, vz: 0, yawRate: 0,
        halfLength: 2.3, halfWidth: 1,
        massKg: 1500, ghost: false,
        ageMs: 0,
    };
    cars.vehicle = {
        position: { x: 0, y: 0, z: 0 },
        yaw: 0,
        bodySize: { x: 2, z: 4.6 },
        startResets: 0,
        impact: 0,
        physics: { spec: { massKg: 1500 }, pointVelocity: () => ({ x: 0, y: 0 }), effectiveMass: () => 1000, applyImpulse: () => {} },
        barrierPoint: { set() {} },
        syncFromPhysics() {},
    };
    cars.resolve([remote]);
    assert.equal(cars.contacts, 0, 'no contact counted while the ghost holds');
    assert.ok(cars.ghost, 'still a ghost, someone is touching');
    // the ghost wears off only once clear of everyone: pull the other car
    // away and let the three seconds pass
    cars.ghostUntil = 0;
    cars.resolve([{ ...remote, x: 20 }]);
    assert.ok(!cars.ghost, 'clear of everyone and the time past, the ghost is off');
    // the ghost could not come back: no reset since
    cars.resolve([{ ...remote, x: 0 }]);
    assert.equal(cars.contacts, 1, 'and now the contact counts');
    // a pose older than a moment is not hit even when it is in the way
    cars.resolve([{ ...remote, ageMs: 1000 }]);
    assert.equal(cars.contacts, 0, 'a stale pose touches nobody');
    // neither is one three metres up in the air
    cars.resolve([{ ...remote, y: 10 }]);
    assert.equal(cars.contacts, 0, 'a car up in the air touches nobody');
    // two at rest push apart their share of the overlap but there is no
    // impulse without a closing speed
    assert.equal(cars.lastImpact, 0, 'no impact without a closing speed');
    // a car crossing my nose from the right with its own closing speed
    // lands on the side axis, which is where the overlap is smallest
    const tBone = { sessionId: 't-bone', x: 1.5, z: 0, y: 0, yaw: Math.PI / 2,
        vx: -2, vz: 0, yawRate: 0, halfLength: 2.3, halfWidth: 1, massKg: 1500, ghost: false, ageMs: 0 };
    cars.resolve([tBone]);
    assert.ok(cars.lastImpact > 0, 'the crossing car lands its bump');
    assert.ok(cars.lastImpact <= 14, 'no bump changes the speed past the cap');
    assert.ok(bumps.some((bump) => bump.target === 't-bone'), 'the other half went out');
    // once more within the cooldown is nothing
    const sent = bumps.length;
    cars.resolve([tBone]);
    assert.ok(bumps.length === sent, 'no second bump for the pair in a moment');
    assert.ok(bumps[0].target === 't-bone');
});
