// the season tags stamped on car ids and storage keys: laps stop being
// comparable when the physics of the walls and the grass change, so each
// season gets its own tag, the last one stays readable, and the local
// laps and ghost keep their own keys
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { SEASON_TAG, LAST_SEASON_TAG, LOCAL_LAPS_KEY, LOCAL_GHOST_KEY, seasonTag } = await import(
    '../../src/Application/Racing/Leaderboard/season.ts'
);

test('the current tag is one ahead of the last season and both read back', () => {
    assert.equal(SEASON_TAG, '@v7');
    assert.equal(LAST_SEASON_TAG, '@v6');
    assert.equal(seasonTag(), SEASON_TAG, 'the default is the current season');
    assert.equal(seasonTag('current'), SEASON_TAG);
    assert.equal(seasonTag('last'), LAST_SEASON_TAG);
    assert.notEqual(SEASON_TAG, LAST_SEASON_TAG, 'the two seasons never share a tag');
});

test('the storage keys carry the current tag so old laps stay put', () => {
    assert.ok(LOCAL_LAPS_KEY.includes(`leaderboard:${SEASON_TAG.slice(1)}`), LOCAL_LAPS_KEY);
    assert.ok(LOCAL_GHOST_KEY.includes(`ghost:${SEASON_TAG.slice(1)}`), LOCAL_GHOST_KEY);
    assert.notEqual(LOCAL_LAPS_KEY, LOCAL_GHOST_KEY, 'the laps and the ghost have their own keys');
    // last season's key, built the same way, is distinct from this one's
    const last = LOCAL_LAPS_KEY.replace('v7', LAST_SEASON_TAG.slice(1));
    assert.equal(last.endsWith('v6'), true, last);
    assert.ok(last !== LOCAL_LAPS_KEY);
});
