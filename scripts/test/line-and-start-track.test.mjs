// the driving line assist and the track solo driving starts on: both are
// choices kept between visits, and a value that is not one of the offered
// ones reads as the default rather than reaching the race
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

const { readLineMode, writeLineMode, LINE_MODES } = await import(
    '../../src/Application/Racing/Track/lineMode.ts'
);
const { readStartTrack, writeStartTrack } = await import(
    '../../src/Application/Racing/Track/startTrack.ts'
);

test('the driving line mode is kept and a made up one falls back to off', () => {
    store.set('yassinverse:nordschleife:drivingLine:v1', 'braking');
    assert.equal(readLineMode(), 'braking');
    writeLineMode('full');
    assert.equal(readLineMode(), 'full');
    writeLineMode('off');
    assert.equal(readLineMode(), 'off');
    for (const broken of ['always', 'OFF', '2', null, {}]) {
        store.set('yassinverse:nordschleife:drivingLine:v1', broken);
        assert.equal(readLineMode(), 'off', String(broken));
    }
    assert.deepEqual([...LINE_MODES], ['off', 'braking', 'full']);
});

test('the start track is kept, and anything but drift is the ring', () => {
    store.set('yassinverse:startTrack:v1', 'drift');
    assert.equal(readStartTrack(), 'drift');
    writeStartTrack('ring');
    assert.equal(readStartTrack(), 'ring');
    writeStartTrack('drift');
    assert.equal(readStartTrack(), 'drift');
    for (const broken of ['DRIFT', 'nurburgring', '1', undefined]) {
        store.set('yassinverse:startTrack:v1', broken);
        assert.equal(readStartTrack(), 'ring', String(broken));
    }
    store.delete('yassinverse:startTrack:v1');
    assert.equal(readStartTrack(), 'ring', 'unset reads as the ring');
});

test('a blocked store leaves both choices at their defaults', () => {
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
    assert.equal(readLineMode(), 'off');
    assert.equal(readStartTrack(), 'ring');
    writeLineMode('full');
    writeStartTrack('drift');
    assert.equal(readLineMode(), 'off', 'the write was dropped');
    assert.equal(readStartTrack(), 'ring', 'the write was dropped');
    globalThis.window.localStorage = real;
});
