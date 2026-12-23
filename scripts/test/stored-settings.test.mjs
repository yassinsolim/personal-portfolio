// settings and car ids read back from storage: a damaged or made up value
// falls back to the default instead of reaching the race
import './dom-shim.mjs';
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const store = new Map();
Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    },
});

const { ASSIST_PRESETS, readAssistSettings, writeAssistSettings } = await import(
    '../../src/Application/Racing/Vehicle/assists.ts'
);
const { STEERING_KEY, STEERING_MIN, readSteering } = await import('../../src/Application/Racing/Input/steering.ts');
const { sanitizeGhostPick } = await import('../../src/Application/Racing/Ghost/ghostMode.ts');
const { sanitizeBoardQuery } = await import('../../src/Application/Racing/Leaderboard/boardQuery.ts');
const { sanitizeCar, sanitizeGarage } = await import('../../src/Application/Racing/Profile/profile.ts');

// names every object has, so a plain lookup finds something
const INHERITED = ['constructor', 'toString', '__proto__'];

test('an assist preset that is not one falls back to standard', () => {
    writeAssistSettings({ preset: 'sport', autoGears: false });
    const [key] = store.keys();
    assert.deepEqual(readAssistSettings(), { preset: 'sport', autoGears: false });
    for (const preset of [...INHERITED, 'drift', null]) {
        store.set(key, JSON.stringify({ preset, autoGears: false }));
        const settings = readAssistSettings();
        assert.deepEqual(settings, { preset: 'standard', autoGears: false }, String(preset));
        assert.equal({ ...ASSIST_PRESETS[settings.preset] }.abs, true);
    }
});

test('an empty steering setting is the default, not the slowest', () => {
    for (const blank of ['', ' ']) {
        store.set(STEERING_KEY, blank);
        assert.equal(readSteering(), 1);
    }
    store.set(STEERING_KEY, '1.2');
    assert.equal(readSteering(), 1.2);
    store.set(STEERING_KEY, '0');
    assert.equal(readSteering(), STEERING_MIN);
    store.delete(STEERING_KEY);
    assert.equal(readSteering(), 1);
});

test('only a car of the garage is a car', () => {
    const lap = { id: 'a-1', name: 'Ann', lapTimeMs: 500_000 };
    assert.equal(sanitizeGhostPick({ ...lap, carId: 'amg-one' })?.carId, 'amg-one');
    assert.equal(sanitizeBoardQuery({ carId: 'amg-one' }).carId, 'amg-one');
    assert.equal(sanitizeCar('amg-one'), 'amg-one');
    for (const carId of INHERITED) {
        assert.equal(sanitizeGhostPick({ ...lap, carId }), null, carId);
        assert.equal(sanitizeBoardQuery({ carId }).carId, null, carId);
        assert.equal(sanitizeCar(carId), null, carId);
    }
});

test('a garage keeps its cars and nothing else', () => {
    const codes = { look: 'a', tune: 'b' };
    // JSON.parse makes __proto__ an own key, a literal would not
    const garage = sanitizeGarage(
        JSON.parse(`{"__proto__":${JSON.stringify(codes)},"constructor":{"look":"","tune":""},"amg-one":${JSON.stringify(codes)}}`)
    );
    assert.deepEqual(Object.keys(garage), ['amg-one']);
    assert.deepEqual(garage['amg-one'], codes);
    assert.equal(Object.getPrototypeOf(garage), Object.prototype);
});
