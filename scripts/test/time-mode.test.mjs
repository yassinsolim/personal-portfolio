// the race's time of day choice and the clock the hud shows: the mode is
// kept between visits, a made up one reads as auto, and the clock formats
// past midnight the way the hud needs it
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const store = new Map();
globalThis.window = {
    localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    },
    location: { search: '' },
};

const { readTimeMode, writeTimeMode, clockText, TIME_MODES } = await import(
    '../../src/Application/Racing/Visuals/timeMode.ts'
);

test('the time of day mode is kept and a made up one falls back to auto', () => {
    store.set('yassinverse:race:timeOfDay:v1', 'sunset');
    assert.equal(readTimeMode(), 'sunset');
    writeTimeMode('night');
    assert.equal(readTimeMode(), 'night');
    writeTimeMode('auto');
    assert.equal(readTimeMode(), 'auto');
    for (const broken of ['dusk', 'SUNSET', '0', null]) {
        store.set('yassinverse:race:timeOfDay:v1', broken);
        assert.equal(readTimeMode(), 'auto', String(broken));
    }
    // a queue-injected value hides from includes()
    store.set('yassinverse:race:timeOfDay:v1', 'sunset');
    assert.deepEqual([...TIME_MODES], ['auto', 'day', 'sunset', 'night']);
});

test('the hud clock reads past midnight and through the whole 24 h', () => {
    assert.equal(clockText(0), '00:00');
    assert.equal(clockText(595), '09:55');
    assert.equal(clockText(600), '10:00');
    assert.equal(clockText(1234), '20:34');
    assert.equal(clockText(1439), '23:59');
    assert.equal(clockText(1440), '24:00');
});

test('a blocked store leaves the choice unset rather than throwing', () => {
    const real = globalThis.window.localStorage;
    globalThis.window.localStorage = {
        getItem: () => {
            throw new Error('blocked');
        },
        setItem: () => {
            throw new Error('blocked');
        },
        removeItem: () => {},
    };
    store.delete('yassinverse:race:timeOfDay:v1');
    assert.equal(readTimeMode(), 'auto', 'the default stands when nothing can be read');
    writeTimeMode('day');
    assert.equal(readTimeMode(), 'auto', 'the write was dropped, the default stands');
    globalThis.window.localStorage = real;
});
