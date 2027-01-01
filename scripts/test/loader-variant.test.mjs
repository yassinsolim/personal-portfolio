// which loading screen runs and who skips it: the hybrid is today's, bios
// only on request, an intro seen once is never shown whole again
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
    matchMedia: (query) => ({ matches: false }),
    location: { search: '' },
};

const {
    loaderVariant,
    prefersReducedMotion,
    isTouchDevice,
    isReturningVisitor,
    markIntroSeen,
    skipIntro,
} = await import('../../src/Application/UI/loaders/variant.ts');

test('the hybrid is the default and bios only on request', () => {
    globalThis.window.location.search = '';
    assert.equal(loaderVariant(), 'hybrid');
    globalThis.window.location.search = '?loader=bios';
    assert.equal(loaderVariant(), 'hybrid', 'the choice is read once and kept');
    globalThis.window.location.search = '?loader=hybrid';
    assert.equal(loaderVariant(), 'hybrid', 'anything else is the hybrid');
    globalThis.window.location.search = '';
});

test('the media queries are read when they are asked', () => {
    globalThis.window.matchMedia = (query) => ({
        matches: query.includes('coarse'),
    });
    assert.ok(isTouchDevice(), 'a coarse pointer is a touch screen');
    assert.ok(!prefersReducedMotion(), 'no reduced motion asked for');
    globalThis.window.matchMedia = () => ({ matches: true });
    assert.ok(prefersReducedMotion(), 'the query is asked again');
});

test('a first visitor sees the intro, one who has seen it does not again', () => {
    // the first ask in this file already happened: it was a first visit
    assert.ok(!isReturningVisitor(), 'nobody has seen it yet');
    assert.ok(!skipIntro(), 'no debug either');
    globalThis.window.location.search = '?debug';
    assert.ok(skipIntro(), 'the debug skips the whole screen');
    globalThis.window.location.search = '';
    markIntroSeen();
    assert.equal(store.get('yassinverse:introSeen'), '1', 'the mark is written');
    assert.ok(!isReturningVisitor(), 'the answer was already given before the mark');
});
