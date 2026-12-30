// the race audio starts at the volume and mute saved last visit: the ui sends
// both when it mounts, before the race (and its audio) is built
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: { getItem: (key) => (store.has(key) ? store.get(key) : null) },
});
globalThis.document.addEventListener ??= () => undefined;

const { default: RaceEngineAudio } = await import('../../src/Application/Racing/Audio/RaceEngineAudio.ts');

test('muted and turned down last visit stays that way in a race', () => {
    store.set('yassinverse:muted', '1');
    store.set('yassinverse:masterVolume', '0.2');
    const { carAudio } = new RaceEngineAudio();
    assert.equal(carAudio.muted, true);
    assert.equal(carAudio.volume, 0.2);
});

test('volume 0 is a choice too, and nothing saved leaves the default', () => {
    store.clear();
    const usual = new RaceEngineAudio().carAudio;
    assert.equal(usual.muted, false);
    assert.ok(usual.volume > 0);
    store.set('yassinverse:masterVolume', '0');
    assert.equal(new RaceEngineAudio().carAudio.volume, 0);
});
