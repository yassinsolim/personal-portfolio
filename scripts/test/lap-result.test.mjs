// what the hud says once a lap is in: a new best, how far off the old one
// it was, or why nothing was taken — the board offline, the replay not
// checking out, or the lap only for this device
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { lapVerdict } = await import('../../src/Application/Racing/Leaderboard/lapResult.ts');

const clock = (ms) => `${(ms / 60000).toFixed(0)}:${String((ms / 1000) % 60).padStart(2, '0')}`;
const result = (over = {}) => ({
    id: 'lap-1',
    lapTimeMs: 300_000,
    board: 'stock',
    saved: true,
    online: true,
    standing: null,
    ...over,
});

test('a first lap on the board is a new personal best', () => {
    const verdict = lapVerdict(
        result({ standing: { verified: true, rank: 0, drivers: 12 } }),
        clock
    );
    assert.equal(verdict.tone, 'best');
    assert.equal(verdict.title, 'New PB');
    assert.equal(verdict.detail, 'On the Stock board');
    // a rank is said with the field
    const placed = lapVerdict(
        result({ standing: { verified: true, rank: 4, drivers: 12 } }),
        clock
    );
    assert.equal(placed.detail, '#4 of 12 on the Stock board');
    assert.equal(placed.tone, 'best');
});

test('a faster lap says by how much and a slower one by how far', () => {
    const faster = lapVerdict(
        result({ lapTimeMs: 290_000, standing: { verified: true, rank: 2, drivers: 9, previousMs: 300_000 } }),
        clock
    );
    assert.equal(faster.tone, 'best');
    assert.equal(faster.title, 'New PB, 10.000 s faster');
    const slower = lapVerdict(
        result({ lapTimeMs: 309_500, standing: { verified: true, rank: 2, drivers: 9, previousMs: 300_000 } }),
        clock
    );
    assert.equal(slower.tone, 'slower');
    assert.equal(slower.title, '+9.500 off your PB');
    assert.ok(slower.detail.includes('5:00'), 'the old best is said in clock time');
    const matched = lapVerdict(
        result({ lapTimeMs: 300_000, standing: { verified: true, rank: 2, drivers: 9, previousMs: 300_000 } }),
        clock
    );
    assert.equal(matched.title, 'Matched your PB');
    assert.equal(matched.tone, 'slower');
});

test('the tuned board says why, and nothing saved is said so', () => {
    const tuned = lapVerdict(
        result({ board: 'tuned', standing: { verified: true, rank: 1, drivers: 3 } }),
        clock
    );
    assert.ok(tuned.detail.includes('garage changes'), tuned.detail);
    const notSaved = lapVerdict(result({ saved: false, online: true }));
    assert.equal(notSaved.tone, 'off');
    assert.equal(notSaved.title, 'Saved on this device only');
    assert.ok(notSaved.detail.includes('didn’t take it'), notSaved.detail);
    const offline = lapVerdict(result({ saved: false, online: false }));
    assert.equal(offline.detail, 'The board is offline');
    // a lap sent without a standing yet
    const sent = lapVerdict(result({ standing: null }));
    assert.equal(sent.title, 'Lap sent');
    // the replay did not check out
    const unverified = lapVerdict(
        result({ standing: { verified: false, rank: 0, drivers: 0 } }),
        clock
    );
    assert.equal(unverified.title, 'Not on the board');
    assert.ok(unverified.detail.includes('replay'));
});
