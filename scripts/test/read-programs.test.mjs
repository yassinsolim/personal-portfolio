// the shader programs are read back a few a frame, and only once, and only
// when three says the link is done: reading one still linking would wait
// for it and stall
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

let nextFrame = 0;
const frames = new Map();
globalThis.requestAnimationFrame = (run) => {
    frames.set(++nextFrame, run);
    return nextFrame;
};
globalThis.cancelAnimationFrame = (id) => frames.delete(id);
const page = new EventTarget();
page.hidden = false;
globalThis.document = page;

// node's port would keep the test process open
const Channel = globalThis.MessageChannel;
const channels = [];
globalThis.MessageChannel = class extends Channel {
    constructor() {
        super();
        channels.push(this);
    }
};
test.after(() => channels.forEach((channel) => channel.port1.close()));

const { readPrograms } = await import('../../src/Application/Utils/readPrograms.ts');

const program = (ready = true, uniformCalls = []) => {
    const p = {
        isReady: () => ready,
        getUniforms: () => uniformCalls.push('uniforms'),
        getAttributes: () => uniformCalls.push('attributes'),
    };
    uniformCalls.program = p;
    return p;
};

const read = async (programs) => {
    const ready = readPrograms({ info: { programs } });
    while (frames.size) {
        const run = [...frames.values()].shift();
        frames.delete([...frames.keys()][0]);
        run();
        await new Promise((resolve) => setImmediate(resolve));
    }
    return ready;
};

test('the first few programs are read in the first frame, the rest in the next', async () => {
    const calls = [];
    const programs = Array.from({ length: 8 }, () => program(true, calls));
    await read(programs);
    assert.equal(calls.length, 16, 'eight programs, uniforms and attributes');
    assert.equal(calls.filter((call) => call === 'uniforms').length, 8);
});

test('a program still linking is left for later, and a read one is not read twice', async () => {
    let reads = 0;
    const linking = { isReady: () => false, getUniforms: () => reads++, getAttributes: () => {} };
    let doneCalls = 0;
    const done = { isReady: () => true, getUniforms: () => doneCalls++, getAttributes: () => {} };
    await read([linking, done]);
    assert.equal(doneCalls, 1, 'the read one went through');
    assert.equal(reads, 0, 'the one still linking waits');
    await read([linking, done]);
    assert.equal(doneCalls, 1, 'a second pass reads nothing new');
    assert.equal(reads, 0, 'still waiting for the link');
});

test('no programs, nothing to wait for', async () => {
    await read([]);
    await read(undefined);
});
