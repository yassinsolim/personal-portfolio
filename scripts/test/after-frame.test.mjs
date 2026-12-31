// the race world builds between frames, and carries on when the tab is hidden
// while it waits for one (frames stop there)
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

let frames = new Map();
let nextFrame = 0;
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

const { afterFrame } = await import('../../src/Application/Racing/slicing.ts');

const settled = async (promise) => {
    let done = false;
    void promise.then(() => (done = true));
    await new Promise((resolve) => setTimeout(resolve, 50));
    return done;
};

const drawFrame = () => {
    const due = [...frames.values()];
    frames = new Map();
    due.forEach((run) => run());
};

test('waits for the frame', async () => {
    const waiting = afterFrame();
    assert.equal(await settled(waiting), false);
    drawFrame();
    assert.equal(await settled(waiting), true);
});

test('a tab hidden while waiting does not hold the build up', async () => {
    const waiting = afterFrame();
    page.hidden = true;
    page.dispatchEvent(new Event('visibilitychange'));
    assert.equal(await settled(waiting), true);

    // the frame it no longer needs must not finish somebody else's wait
    page.hidden = false;
    const next = afterFrame();
    assert.equal(frames.size, 1);
    drawFrame();
    assert.equal(await settled(next), true);
});
