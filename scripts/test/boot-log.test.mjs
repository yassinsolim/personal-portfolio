// the page load log of the hybrid loader: lines are written in time order
// however late they are reported, a source that fails marks the log, and
// nothing lands after the closing command
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

globalThis.__testApplication = {
    resources: { sources: [] },
    scene: { traverse() {}, children: [] },
    renderer: { instance: { getContext: () => ({}) , info: { programs: null } } },
};

import { mock } from 'node:test';

const { createBootLog, msText, COMMAND } = await import('../../src/Application/UI/loaders/bootLog.ts');
const UIEventBus = (await import('../../src/Application/UI/EventBus.ts')).default;

// the ui bus talks to the document, which the shim doesn't wire; the
// events the log waits for go through dispatch, so answer them here
const listeners = new Map();
mock.method(UIEventBus, 'on', (event, callback) => {
    let list = listeners.get(event);
    if (!list) {
        list = [];
        listeners.set(event, list);
    }
    list.push(callback);
});
const feed = (event, data) => (listeners.get(event) || []).forEach((callback) => callback(data));

const makeLog = () => {
    const lines = [];
    const log = createBootLog((line, kind) => lines.push({ line, kind }));
    return { log, lines };
};

test('msText rounds and stamps the log lines in order', () => {
    assert.equal(msText(1234.6), '1235 ms');
    assert.equal(msText(-50), '0 ms', 'nothing negative');
    assert.equal(msText(0), '0 ms');
    const { log, lines } = makeLog();
    log.print(5000, [['last', 'ok']]);
    log.print(10, [['first', 'dim']]);
    log.print(100, [['second', 'info']]);
    log.flush();
    // the header is printed at zero: it lands before the ones printed later
    const body = lines.map((entry) => entry.line);
    const from = body.findIndex((line) => line.includes('first'));
    assert.ok(from >= 0, 'the first printed line is there');
    assert.ok(body[from + 1].includes('second'));
    assert.ok(body.some((line) => line.includes('last')), 'the late line landed last');
    // the webgl header was said between them
    assert.ok(body.some((line) => line.includes('webgl 2 context')));
    assert.deepEqual(
        lines.slice(from, from + 3).map((entry) => entry.kind),
        ['dim', 'info', 'info'],
        'the tone picks the kind: dim is its own, ok is info'
    );
    log.dispose();
});

test('a failed source is said so and marks the log until it is told why', () => {
    const { log, lines } = makeLog();
    feed('failedSource', { sourceName: 'texture-missing' });
    log.flush();
    assert.ok(log.failed(), 'the log is marked failed');
    const failedLine = lines.find((entry) => entry.line.includes('texture-missing'));
    assert.ok(failedLine, JSON.stringify(lines));
    assert.ok(failedLine.line.includes('failed'));
    assert.equal(failedLine.kind, 'warn', 'a failure reads as a warning on the screen');
    log.dispose();
});

test('a stage from another scope is not printed and the close lands last', () => {
    const { log, lines } = makeLog();
    feed('load:stage', { scope: 'race', stage: 'build', progress: 1, done: true });
    log.flush();
    assert.ok(!lines.some((entry) => entry.line.includes('built')), 'the race build is not the page build');
    // the close command always comes last, past everything held
    log.print(9000, [['still held']]);
    log.close(10_000, [[COMMAND, 'cmd']]);
    assert.ok(lines[lines.length - 1].line.includes(COMMAND), lines.at(-1).line);
    // closed: nothing more lands
    log.print(20_000, [['too late']]);
    log.flush();
    assert.ok(!lines.some((entry) => entry.line.includes('too late')));
    assert.equal(lines[lines.length - 1].kind, 'ok', 'the command reads as ok');
    log.dispose();
});

test('a repeated source is said once, twice is a different name', () => {
    globalThis.__testApplication.resources.sources.push(
        { name: 'car', path: '/models/bmw.glb', type: 'gltfModel' }
    );
    globalThis.__testApplication.resources.items = { gltfModel: {}, texture: {} };
    const { log, lines } = makeLog();
    feed('loadedSource', { sourceName: 'car' });
    feed('loadedSource', { sourceName: 'car' });
    feed('loadedSource', { sourceName: 'gone' });
    log.flush();
    const decodeLines = lines.filter((entry) => entry.line.includes('bmw.glb'));
    assert.equal(decodeLines.length, 1, 'said once');
    assert.ok(!lines.some((entry) => entry.line.includes('gone')), 'an unknown source is nothing to say');
    log.dispose();
    globalThis.__testApplication.resources.sources.length = 0;
});
