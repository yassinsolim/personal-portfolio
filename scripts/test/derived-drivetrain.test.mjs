// the engine note of ghosts and other players, worked out from their speed: a
// car id that isn't a car can't break it, and a car first heard at speed starts
// in the right gear instead of sounding like it launched from a standstill
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

const { carOptionsById, defaultCarId } = await import('../../src/Application/carOptions.ts');
const { default: DerivedDrivetrain } = await import(
    '../../src/Application/Racing/Audio/derivedDrivetrain.ts'
);
const { default: LeaderboardService } = await import(
    '../../src/Application/Racing/Leaderboard/LeaderboardService.ts'
);
const { default: MultiplayerService } = await import(
    '../../src/Application/Racing/Multiplayer/MultiplayerService.ts'
);

const FRAME = 1 / 60;
const NOT_CARS = ['constructor', 'toString', 'valueOf', 'hasOwnProperty', '__proto__'];

test('names every object has are not car ids', () => {
    for (const id of NOT_CARS) {
        assert.equal(carOptionsById[id], undefined, id);
        for (const Service of [LeaderboardService, MultiplayerService])
            assert.equal(Service.prototype.sanitizeCarId(id), defaultCarId, id);
    }
    assert.equal(MultiplayerService.prototype.sanitizeCarId('m4'), carOptionsById.m4 ? 'm4' : defaultCarId);
});

test('a car id that is not a car gets the default engine', () => {
    for (const id of NOT_CARS) {
        const { rpm } = new DerivedDrivetrain(id).update(40, FRAME);
        assert.ok(rpm > 0, id);
    }
});

test('a car first heard at speed is already in gear and cruising', () => {
    for (const id of Object.keys(carOptionsById)) {
        const { race } = carOptionsById[id];
        const drivetrain = new DerivedDrivetrain(id);
        const first = drivetrain.update(60, FRAME);
        assert.equal(first.shifted, 0, id);
        assert.ok(
            first.rpm <= race.shiftUpRpm || first.gear === race.gearRatios.length,
            `${id} at ${first.rpm} rpm in gear ${first.gear}`
        );
        for (let i = 0; i < 60; i++) {
            const { gear, throttle } = drivetrain.update(60, FRAME);
            assert.equal(gear, first.gear, id);
            assert.ok(throttle < 0.5, `${id} throttle ${throttle}`);
        }
    }
});

test('the first gear hint is not a shift, the next change is', () => {
    const drivetrain = new DerivedDrivetrain(defaultCarId);
    assert.equal(drivetrain.update(50, FRAME, 4).shifted, 0);
    assert.equal(drivetrain.update(50, FRAME, 5).shifted, 1);
    assert.equal(drivetrain.update(50, FRAME, 4).shifted, -1);
});

test('pulling away still reads as throttle and shifts up', () => {
    const drivetrain = new DerivedDrivetrain(defaultCarId);
    let shifts = 0;
    let state;
    for (let i = 0; i < 300; i++) {
        state = drivetrain.update(i * FRAME * 12, FRAME);
        if (state.shifted === 1) shifts++;
    }
    assert.ok(shifts > 0);
    assert.ok(state.throttle > 0.8);
});
