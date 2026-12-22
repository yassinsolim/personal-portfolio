// the driver's head in the cockpit cam: bounded whatever the car does, still
// on the first frame, and it looks into the corner, not away from it
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: HeadMotion, roadAhead } = await import(
    '../../src/Application/Racing/Camera/headMotion.ts'
);

const input = (over = {}) => ({
    lateralG: 0,
    longitudinalG: 0,
    verticalSpeed: 0,
    speed: 50,
    slip: 0,
    slideFollow: 0.45,
    road: 0,
    pitch: 0,
    roll: 0,
    ...over,
});
const STEP = 1 / 60;

test('the head stays in the seat through a crash and a jump', () => {
    const head = new HeadMotion();
    head.reset(input());
    for (let i = 0; i < 600; i++) {
        const sign = i % 40 < 20 ? 1 : -1;
        head.update(
            input({
                lateralG: 30 * sign,
                longitudinalG: -30 * sign,
                verticalSpeed: 12 * sign,
                slip: 3 * sign,
                road: 0.6 * sign,
                pitch: 0.5 * sign,
                roll: 0.5 * sign,
            }),
            STEP
        );
        assert.ok(Math.hypot(head.x.value, head.y.value, head.z.value) < 0.06);
        assert.ok(Math.abs(head.yaw) < 0.8);
        assert.ok(Math.abs(head.pitch) <= 0.03 && Math.abs(head.roll) <= 0.03);
    }
});

test('a cut to the view in a bend on a hill starts where it stays', () => {
    const steady = input({ lateralG: 1, road: 0.4, slip: 0.1, pitch: 0.08, roll: -0.05, verticalSpeed: 3 });
    const head = new HeadMotion();
    head.reset(steady);
    const start = [head.x.value, head.z.value, head.yaw, head.pitch, head.roll];
    for (let i = 0; i < 120; i++) head.update(steady, STEP);
    const end = [head.x.value, head.z.value, head.yaw, head.pitch, head.roll];
    start.forEach((value, i) => assert.ok(Math.abs(value - end[i]) < 1e-9));
});

test('a bump is held against, a hill is followed', () => {
    const head = new HeadMotion();
    head.reset(input());
    head.update(input({ pitch: 0.02 }), STEP);
    assert.ok(head.pitch < -0.005);
    for (let i = 0; i < 240; i++) head.update(input({ pitch: 0.02 }), STEP);
    assert.ok(Math.abs(head.pitch) < 1e-3);
});

// a 2 km circle turning toward +x from +z at sample 0
const COUNT = 400;
const RADIUS = 2000 / (2 * Math.PI);
const circle = {
    length: 2000,
    framePoints: Float32Array.from({ length: COUNT * 3 }, (_, i) => {
        const angle = (Math.floor(i / 3) / COUNT) * 2 * Math.PI;
        return [RADIUS - RADIUS * Math.cos(angle), 0, RADIUS * Math.sin(angle)][i % 3];
    }),
};

test('the eyes go into the corner, across the lap seam too', () => {
    const settle = (road) => {
        const head = new HeadMotion();
        head.reset(input({ road }));
        return head.yaw;
    };
    assert.ok(settle(roadAhead(circle, 0, 0, 50)) > 0.01);
    // the last sample looks past the start
    assert.ok(roadAhead(circle, COUNT - 1, 0, 50) > 0);
    assert.ok(Math.abs(roadAhead(circle, COUNT - 1, 0, 50)) < 0.3);
    // spun round, the road is no longer where the driver looks
    assert.equal(Math.abs(settle(roadAhead(circle, 0, Math.PI, 50))), 0);
});
