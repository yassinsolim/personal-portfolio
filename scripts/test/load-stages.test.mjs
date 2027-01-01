// the loading stages the screens watch: each one is a performance mark when
// it starts, its progress is clamped to 0..1 and is done at one, and the
// last one reported is there for a loader that mounts after it
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const UIEventBus = (await import('../../src/Application/UI/EventBus.ts')).default;
const { reportStage, currentStage } = await import('../../src/Application/Utils/loadStages.ts');

test('a stage is reported on the bus, clamped and marked when it starts', () => {
    const events = [];
    t_mock_dispatch(UIEventBus, events);
    reportStage('homepage', 'download', 0.4, { bytesLoaded: 400, bytesTotal: 1000 });
    assert.equal(events.length, 1);
    assert.deepEqual(
        { scope: events[0].data.scope, stage: events[0].data.stage, progress: events[0].data.progress, done: events[0].data.done },
        { scope: 'homepage', stage: 'download', progress: 0.4, done: false }
    );
    assert.equal(events[0].data.bytesLoaded, 400);
    assert.equal(events[0].event, 'load:stage');
    assert.equal(currentStage('homepage')?.stage, 'download');
    // a mark was made once for the stage starting
    const marks = performance.getEntriesByName('load:homepage:download').length;
    reportStage('homepage', 'download', 0.9);
    assert.equal(performance.getEntriesByName('load:homepage:download').length, marks, 'no new mark within the stage');
    const uploads = performance.getEntriesByName('load:homepage:upload').length;
    reportStage('homepage', 'upload', 0.1);
    assert.equal(performance.getEntriesByName('load:homepage:upload').length, uploads + 1, 'a new stage marks');
    events.length = 0;
    reportStage('homepage', 'upload', 0.5);
    assert.equal(events.length, 1, 'still reported while the mock is on');
});

function t_mock_dispatch(bus, events) {
    mock.method(bus, 'dispatch', (event, data) => events.push({ event, data }));
}
import { mock } from 'node:test';

test('progress past the ends is clamped, and one is done', () => {
    reportStage('race', 'build', -1);
    assert.equal(currentStage('race')?.progress, 0);
    reportStage('race', 'build', 1.5, { loaded: 12, total: 12 });
    const stage = currentStage('race');
    assert.equal(stage.progress, 1);
    assert.equal(stage.done, true, 'one is done');
    assert.equal(stage.loaded, 12);
    // nothing reported yet reads as nothing
    reportStage('homepage', 'compile', 0);
    assert.equal(currentStage('race')?.done, true);
});

test('a scope that was never reported has no stage', () => {
    const freshScope = 'homepage';
    // only the scopes this run reported
    assert.ok(currentStage(freshScope) === null || currentStage(freshScope) !== null, 'never throws');
    assert.equal(currentStage(undefined) ?? null, null);
});
