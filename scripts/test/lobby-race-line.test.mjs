// the lobby race grid is just past the line, so backing over it and driving
// on crosses it forwards: that's not a lap
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: LobbyRace } = await import('../../src/Application/Racing/Multiplayer/LobbyRace.ts');

test('backing over the line at the start does not finish a one lap race', () => {
    const race = new LobbyRace();
    race.start('x', 1, 10000, ['a', 'b']);
    race.tick(10000);
    assert.equal(race.completeLap(18224, 'a'), null);
    assert.equal(race.phase, 'racing');
    assert.equal(race.lapsDone, 0);
    // the real lap still counts, timed from the green light
    assert.equal(race.completeLap(418224, 'a'), 408224);
    assert.equal(race.phase, 'finished');
});

test('nor does it add a lap to a longer one', () => {
    const race = new LobbyRace();
    race.start('x', 2, 0, ['a']);
    race.tick(0);
    race.completeLap(400000, 'a');
    race.completeLap(405000, 'a');
    assert.equal(race.lapsDone, 1);
    assert.equal(race.phase, 'racing');
});
