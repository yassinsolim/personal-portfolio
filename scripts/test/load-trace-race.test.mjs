// load-trace.mjs --race: how a launch from the car click is told apart and
// timed. a solo launch ends with the transition's done mark and nothing else
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { raceOutcome, raceTimes } from '../perf/race-times.mjs';

const lock = (t, locked) => ({ name: 'race:transitionLock', t, detail: { locked } });

test('a launch is over at the done mark, or when the page is let go without it', (t) => {
    let marks = [];
    t.mock.method(performance, 'getEntriesByName', (name) => marks.filter((m) => m.name === name));
    const had = globalThis.window;
    t.after(() => (globalThis.window = had));
    globalThis.window = { __perf: { events: [lock(900, false), lock(1010, true)] } };
    assert.equal(raceOutcome(1000), false);
    window.__perf.events.push(lock(5000, false));
    assert.equal(raceOutcome(1000), 'failed');
    // the lock is let go on arrival too, right after the mark
    marks = [{ name: 'race-transition:done', startTime: 4999 }];
    assert.equal(raceOutcome(1000), 'driving');
    // an earlier launch's mark isn't this one's
    assert.equal(raceOutcome(4999.5), 'failed');
});

test('a solo launch has a drive time without the lobby card, counted from its own click', () => {
    const perf = {
        events: [
            { name: 'raceMode:changed', t: 200, detail: { active: true } },
            { name: 'raceMode:changed', t: 3100, detail: { active: true } },
        ],
        marks: [
            { name: 'race-transition:done', t: 300 },
            { name: 'race-transition:start', t: 1001 },
            { name: 'race-transition:reveal', t: 3500 },
            { name: 'race-transition:done', t: 5000.4 },
        ],
    };
    assert.deepEqual(raceTimes(perf, 1000, 995), {
        clickToActive: 2100,
        clickToReveal: 2500,
        clickToDrive: 4000,
        phases: { 'race-transition:start': 1, 'race-transition:reveal': 2500, 'race-transition:done': 4000 },
    });
    assert.equal(raceTimes({ events: [], marks: [] }, 1000, 995).clickToDrive, null);
});
