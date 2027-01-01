// the engine sound derived from a garage sound spec: the loops pass through
// the exhaust's tone (bass, rasp, top), the turbo grows with two turbines,
// four with bigger boost, and the straight pipe makes the loudest, raspier
// car with more overrun pops
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { engineProfile, getCarAudioProfile, bankOf, DEFAULT_CAR_AUDIO_PROFILE, CAR_AUDIO_PROFILES } =
    await import('../../src/Application/Racing/Audio/carAudioProfiles.ts');

const SOUND = {
    sound: 'bmw-e92-m3',
    turbo: 'none',
    supercharger: false,
    exhaust: 'stock',
    redlineRpm: 8200,
};

test('an unknown car keeps the default profile and its bank', () => {
    assert.equal(getCarAudioProfile('made-up-car'), DEFAULT_CAR_AUDIO_PROFILE);
    assert.equal(bankOf('made-up-car'), 'made-up-car', 'no bank entry means the id names the sprite');
    assert.ok(CAR_AUDIO_PROFILES['bmw-e92-m3'], 'the default is a real entry');
    assert.equal(bankOf('bmw-e92-m3'), 'bmw-e92-m3', 'its own entry names its own bank');
});

test('the exhaust tone leaves the loops until an option asks for more', () => {
    const stock = engineProfile(SOUND);
    assert.equal(stock.limiterRpm, 8200, 'the redline comes from the spec');
    assert.equal(stock.turbo, null, 'naturally aspirated');
    const sport = engineProfile({ ...SOUND, exhaust: 'sport' });
    assert.ok(sport.onDb[0] > stock.onDb[0] && sport.onDb[1] > stock.onDb[1], 'the valves open: louder');
    const straight = engineProfile({ ...SOUND, exhaust: 'straight' });
    assert.ok(
        straight.onDb[0] > sport.onDb[0] && straight.offDb[1] > sport.offDb[1],
        'no mufflers: the loudest of the three'
    );
    assert.ok(straight.pops.rate > sport.pops.rate * 1.5, 'the straight pipe pops far more');
    assert.ok(straight.tone.midDb > sport.tone.midDb, 'the rasp band jumps');
    assert.ok(straight.shiftCrackle > sport.shiftCrackle);
});

test('the turbo scales with the turbine count and spools by the redline', () => {
    const base = engineProfile(SOUND).turbo;
    assert.equal(base, null, 'the base profile has no turbo');
    const twin = engineProfile({ ...SOUND, turbo: 'twin' });
    assert.ok(twin.turbo.whistleGain > 0, 'twin adds its own whistle');
    const quad = engineProfile({ ...SOUND, turbo: 'quad' });
    assert.ok(quad.turbo.whistleGain > twin.turbo.whistleGain, 'quad whistles louder');
    assert.ok(quad.turbo.spool[0] > twin.turbo.spool[0], 'quad spools later, more boost');
    assert.ok(quad.turbo.spool[0] > 0.4 * 8200 - 1 && quad.turbo.spool[0] <= 0.4 * 8200 + 1, 'spool reads the redline');
    assert.ok(quad.turbo.spool[1] <= 0.62 * 8200);
});

test('a supercharger adds its whine and a base turbo is kept, not replaced', () => {
    const blown = engineProfile({ ...SOUND, supercharger: true });
    assert.deepEqual(blown.superWhine, { ratio: 9, gain: 0.018 });
    assert.equal(engineProfile({ ...SOUND, supercharger: false }).superWhine, undefined);
    // a car with a turbo of its own keeps it under the twin option
    const turboCar = Object.keys(CAR_AUDIO_PROFILES).find((id) => CAR_AUDIO_PROFILES[id].turbo);
    assert.ok(turboCar, 'one profile in the table has a turbo');
    const kept = engineProfile({ ...SOUND, sound: turboCar, turbo: 'twin' });
    assert.deepEqual(kept.turbo, CAR_AUDIO_PROFILES[turboCar].turbo, 'the recorded turbo stands');
});
