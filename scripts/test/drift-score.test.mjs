// the drift park's score: a chain builds while the car is sideways and it
// banks into the run when a moment straight comes, a wall or a spin loses
// it, and the multiplier climbs the longer the slide is held
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: DriftScore, DRIFT_SCORE } = await import(
    '../../src/Application/Racing/Lap/DriftScore.ts'
);

const input = (over = {}) => ({
    angle: 30,
    speedKph: 80,
    onRoad: true,
    impact: 0,
    ...over,
});

test('the chain builds from the angle and the speed, and climbs a multiplier', () => {
    const score = new DriftScore();
    score.update(0.1, input());
    assert.ok(score.chain > 0, 'a slide at full speed starts the chain');
    const held = new DriftScore();
    for (let i = 0; i < 40; i++) held.update(0.1, input());
    assert.ok(held.held >= 4, `${held.held} seconds held`);
    assert.equal(held.multiplier, 2, 'two steps of half in four seconds');
    assert.ok(held.chain > score.chain * 2, `a long slide outruns a short one (${held.chain} vs ${score.chain})`);
    assert.ok(held.chainPoints > held.chain, 'the multiplier is on top of the chain');
    // capped at five
    const capped = new DriftScore();
    for (let i = 0; i < 200; i++) capped.update(0.1, input({ angle: 40 }));
    assert.equal(capped.multiplier, DRIFT_SCORE.maxMultiplier, 'the cap holds');
});

test('a moment straight banks the chain into the run', () => {
    const score = new DriftScore();
    for (let i = 0; i < 20; i++) score.update(0.1, input());
    const chain = score.chainPoints;
    assert.ok(chain > 0);
    // straight but still on the road: the chain holds out for the grace period
    assert.equal(score.update(0.3, input({ angle: 0 })), null, 'within the grace it waits');
    const banked = score.update(0.6, input({ angle: 0 }));
    assert.deepEqual(banked, { kind: 'banked', points: chain }, 'past the grace it banks');
    assert.equal(score.total, chain);
    assert.equal(score.chain, 0, 'the chain is spent');
    // the next chain starts from one
    assert.equal(score.multiplier, 1);
});

test('a wall hit, the grass and a spin lose the chain, each with its reason', () => {
    const wall = new DriftScore();
    for (let i = 0; i < 10; i++) wall.update(0.1, input());
    const lost = wall.update(0.01, input({ impact: DRIFT_SCORE.wallImpact * 1.01 }));
    assert.deepEqual(lost, { kind: 'lost', points: lost.points, reason: 'wall' });
    assert.equal(wall.chain, 0, 'the chain is gone');
    assert.equal(wall.total, 0, 'and nothing was banked');

    const grass = new DriftScore();
    for (let i = 0; i < 10; i++) grass.update(0.1, input());
    assert.equal(grass.update(0.15, input({ onRoad: false })), null, 'a moment on the grass is grace');
    assert.equal(grass.update(0.15, input({ onRoad: false })), null, 'still within the grace');
    const lostGrass = grass.update(0.2, input({ onRoad: false }));
    assert.equal(lostGrass.reason, 'grass');
    assert.equal(grass.chain, 0);

    const spin = new DriftScore();
    for (let i = 0; i < 10; i++) spin.update(0.1, input());
    const lostSpin = spin.update(0.01, input({ angle: DRIFT_SCORE.spinAngle + 1 }));
    assert.equal(lostSpin.reason, 'spin');
    assert.equal(spin.chain, 0);
    // a moment straight ended nothing yet: the chain banks on the straight,
    // not on the spin, so the lost points are what the chain had grown
    assert.ok(lostSpin.points > 0);
});

test('the lap ends while a chain is still building: it counts', () => {
    const score = new DriftScore();
    for (let i = 0; i < 15; i++) score.update(0.1, input());
    const chain = score.chainPoints;
    assert.ok(chain > 0);
    assert.equal(score.finish(), chain, 'the chain still out banks whole');
    assert.equal(score.total, chain);
    assert.equal(score.chain, 0, 'and the chain is spent');
    // a run with nothing held banks nothing
    assert.equal(new DriftScore().finish(), 0);
});
