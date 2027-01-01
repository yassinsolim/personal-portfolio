// the switches that take things out of the render preset: what's switched
// off is kept between visits, nothing unknown survives the reading, and
// every switch only ever takes something away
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

const { readGraphicsOff, writeGraphicsOff, withGraphicsOff, GRAPHICS_OPTIONS } = await import(
    '../../src/Application/Racing/Visuals/graphicsOptions.ts'
);
const { PRESETS } = await import('../../src/Application/Racing/Visuals/qualityPresets.ts');

test('the switches are kept between visits and unknown ones are refused', () => {
    writeGraphicsOff(['bloom', 'shadows']);
    assert.deepEqual(readGraphicsOff(), ['bloom', 'shadows']);
    writeGraphicsOff([]);
    assert.deepEqual(readGraphicsOff(), []);
    for (const broken of ['bogus', 'BLOOM', 'off', '1']) {
        store.set('yassinverse:graphicsOff:v1', JSON.stringify([broken]));
        assert.deepEqual(readGraphicsOff(), [], `${broken} is not a switch`);
    }
    store.set('yassinverse:graphicsOff:v1', 'not json');
    assert.deepEqual(readGraphicsOff(), [], 'a broken row reads as none');
    // the same name never lands twice
    writeGraphicsOff(['bloom', 'bloom']);
    assert.deepEqual(readGraphicsOff(), ['bloom']);
});

test('every switch only takes something away from the preset', () => {
    const quality = PRESETS.quality;
    const all = new Set(GRAPHICS_OPTIONS);
    const reduced = withGraphicsOff(quality, all);
    for (const [key, value] of Object.entries(reduced)) {
        if (typeof value === 'boolean') assert.equal(value, false, `${key} is off`);
        else assert.ok(value <= quality[key], `${key} ${value} <= ${quality[key]}`);
    }
    // the distance cap kicks in when the preset reaches past it
    assert.equal(reduced.drawDistance, 1600);
    assert.deepEqual(withGraphicsOff(quality, new Set()), { ...quality }, 'nothing off changes nothing');
});

test('the real preset survives its switches in a sensible order', () => {
    const quality = PRESETS.quality;
    const noBloom = withGraphicsOff(quality, new Set(['bloom']));
    assert.equal(noBloom.bloom, false, 'bloom is gone');
    assert.equal(noBloom.post, true, 'the rest of the pipeline stands');
    assert.equal(noBloom.msaa, quality.msaa, 'antialias untouched');
    const noDistance = withGraphicsOff(quality, new Set(['distance']));
    assert.equal(noDistance.drawDistance, 1600, 'the distance stops at the haze');
    assert.equal(noDistance.sky, true, 'the sky is not switched off with it');
    // shadows off takes the shadow range with it
    const noShadows = withGraphicsOff(quality, new Set(['shadows']));
    assert.equal(noShadows.treeShadowRange, 0);
    assert.equal(noShadows.shadows, false);
});

test('a blocked store still applies the switches for this visit', () => {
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
    assert.deepEqual(readGraphicsOff(), [], 'nothing can be read');
    writeGraphicsOff(['grain']);
    globalThis.window.localStorage = real;
    assert.deepEqual(readGraphicsOff(), ['bloom'], 'the write was dropped, the stored ones stand');
});
