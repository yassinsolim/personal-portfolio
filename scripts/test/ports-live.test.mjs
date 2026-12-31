// yassin.app/ports' live players (static/ports/live.js): what the page shows for the relay's counts,
// and that the page's policy lets it ask the relay and nothing else new
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const root = new URL('../../', import.meta.url);
const sandbox = {};
vm.runInNewContext(fs.readFileSync(new URL('static/ports/live.js', root), 'utf8'), sandbox);
const { view, plural } = sandbox.portsLive;

const answer = {
    v: 1, sampled: 1796123605, every: 30, day: '2026-12-01',
    games: [
        { game: 'mw3', name: 'Modern Warfare 3', players: 3, lobbies: 1, peakToday: 5, peakYesterday: 7 },
        { game: 'mw2', name: 'Modern Warfare 2', players: 0, lobbies: 0, peakToday: 0, peakYesterday: 1 },
    ],
    total: { players: 4, lobbies: 1, peakToday: 6, peakYesterday: 8 },
};

test('the counts of each game and of all together', () => {
    const shown = view(answer);
    assert.deepEqual(JSON.parse(JSON.stringify(shown)), {
        games: { mw3: { players: 3, lobbies: 1, peak: 5 }, mw2: { players: 0, lobbies: 0, peak: 0 } },
        total: 4,
        peak: 6,
    });
});

test('anything that is not the relay\'s counts shows the offline state', () => {
    for (const wrong of [null, {}, { v: 2, games: [], total: {} }, { v: 1, games: 'x', total: {} }, { v: 1, games: [] }])
        assert.equal(view(wrong), null, JSON.stringify(wrong));
});

test('a count that is not a whole number shows as 0', () => {
    const shown = view({ v: 1, games: [{ game: 'aw', players: -1, lobbies: 1.5, peakToday: '9' }], total: { players: null } });
    assert.deepEqual(JSON.parse(JSON.stringify(shown.games.aw)), { players: 0, lobbies: 0, peak: 0 });
    assert.equal(shown.total, 0);
});

test('all nine titles are counted by name, whatever the page shows', () => {
    const games = ['mw3', 'mw2', 'cod4', 'aw', 'bo3', 'waw', 'bo1', 'ghosts', 'bo2'].map((game) => ({ game, players: 1, lobbies: 0, peakToday: 1 }));
    assert.equal(Object.keys(view({ v: 1, games, total: { players: 9 } }).games).length, 9);
});

test('one and many', () => {
    assert.equal(plural(1, 'lobby', 'lobbies'), '1 lobby');
    assert.equal(plural(0, 'lobby', 'lobbies'), '0 lobbies');
});

test('the tiles come from the cards (none for a title not yet released), and the policy may ask the relay', () => {
    const page = fs.readFileSync(new URL('static/ports/index.html', root), 'utf8');
    for (const game of ['mw3', 'mw2', 'cod4', 'aw', 'bo3', 'waw', 'bo1', 'ghosts', 'bo2']) assert.match(page, new RegExp(`<article class="card" id="${game}"`));
    // The relay counts Advanced Warfare's Switch players under aw, so its card has no id and gets no tile of its own.
    assert.match(page, /<article class="card" style="[^"]*">(?:(?!<\/article>)[\s\S])*Advanced Warfare for Nintendo Switch/);
    assert.doesNotMatch(page, /data-game=/, 'tiles are built from the cards, not listed twice');
    assert.match(page, /<script src="\/ports\/live\.js" defer><\/script>/);
    const rules = require('../../site.json').headers;
    const policy = (source) => rules.find((rule) => rule.source === source)
        .headers.find(({ key }) => key === 'Content-Security-Policy').value;
    assert.equal(policy('/ports/(.*)'), policy('/(.*)').replace(
        'wss://qdepbyxxzbdknkfgpwyl.supabase.co;', 'wss://qdepbyxxzbdknkfgpwyl.supabase.co https://mw3.yassin.app;'));
});
