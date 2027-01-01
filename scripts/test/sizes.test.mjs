// the canvas size and the pixel ratio: the ratio never goes past two, and
// a resize of the window reads the new size back into the app
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const listeners = new Map();
globalThis.window = {
    innerWidth: 1920,
    innerHeight: 1080,
    devicePixelRatio: 3,
    addEventListener: (event, callback) => {
        (listeners.get(event) || listeners.set(event, []).get(event)).push(callback);
    },
    removeEventListener: () => {},
    location: { search: '' },
};
globalThis.document = { addEventListener: () => {}, removeEventListener: () => {} };

const { default: Sizes } = await import('../../src/Application/Utils/Sizes.ts');

const resize = () => listeners.get('resize').forEach((callback) => callback());

test('the size is read from the window and the ratio is capped at two', () => {
    const sizes = new Sizes();
    assert.equal(sizes.width, 1920);
    assert.equal(sizes.height, 1080);
    assert.equal(sizes.pixelRatio, 2, 'three times the dots is capped at two');
    globalThis.window.devicePixelRatio = 1.5;
    resize();
    assert.equal(sizes.pixelRatio, 1.5, 'under two it is kept as it is');
});

test('a resize says so on the emitter with the new size', () => {
    const sizes = new Sizes();
    const events = [];
    sizes.on('resize', () => events.push({ w: sizes.width, h: sizes.height }));
    globalThis.window.innerWidth = 1280;
    globalThis.window.innerHeight = 720;
    resize();
    assert.equal(events.length, 1);
    assert.deepEqual(events[0], { w: 1280, h: 720 });
    assert.deepEqual(
        [sizes.pixelRatio, globalThis.window.innerWidth],
        [1.5, 1280]
    );
    sizes.off('resize', events.length ? undefined : () => {});
});
