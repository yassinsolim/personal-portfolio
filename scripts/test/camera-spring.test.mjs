// the critically damped spring every camera follows its target with: it
// moves at the same pace whatever the frame rate, a stiffer spring catches
// up sooner, the longest freeze frame stays in bounds, and setting the
// value leaves nothing chasing it
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { Spring } = await import('../../src/Application/Racing/Camera/spring.ts');

const settle = (target, omega, dt, until) => {
    const spring = new Spring();
    spring.value = 10;
    let value = 10;
    for (let i = 0; i < until; i++) value = spring.step(target, omega, dt);
    return value;
};

test('the frame rate does not change where the spring gets to', () => {
    // 100 ms at 10, 30 and 120 fps lands within a whisker of the same value
    const byDt = [1 / 10, 1 / 30, 1 / 120].map((dt) => {
        const spring = new Spring();
        spring.value = 10;
        let value = 10;
        for (let i = 0; i < Math.round(0.1 / dt); i++) value = spring.step(0, 8, dt);
        return value;
    });
    for (const value of byDt) assert.ok(Math.abs(value - byDt[0]) < 0.05, `dt ${value} vs ${byDt[0]}`);
});

test('a stiffer spring catches up sooner', () => {
    const soft = settle(0, 4, 1 / 60, 30);
    const stiff = settle(0, 12, 1 / 60, 30);
    assert.ok(Math.abs(stiff) < Math.abs(soft), `${stiff} vs ${soft}`);
    // and both end at the target once they settle
    assert.ok(Math.abs(settle(0, 4, 1 / 60, 600)) < 0.001);
    assert.ok(Math.abs(settle(0, 12, 1 / 60, 600)) < 0.001);
});

test('a long freeze frame stays in bounds instead of exploding', () => {
    for (const dt of [0.25, 1, 10, 1000]) {
        const spring = new Spring();
        spring.value = 5;
        const value = spring.step(0, 10, dt);
        assert.ok(Number.isFinite(value), `dt ${dt}: ${value}`);
        assert.ok(Math.abs(value) <= 5.001, `dt ${dt} lands inside the travel (${value})`);
    }
});

test('set snaps to the value with no velocity left behind', () => {
    const spring = new Spring();
    spring.step(0, 10, 1 / 60);
    spring.set(3);
    assert.equal(spring.value, 3);
    assert.equal(spring.velocity, 0);
    assert.equal(spring.step(3, 10, 1 / 60), 3, 'nothing to chase: it stays');
    // a cut to a new view starts still, and from the value it lands on
    spring.set(-2);
    assert.equal(spring.step(-2, 4, 0.5), -2);
});
