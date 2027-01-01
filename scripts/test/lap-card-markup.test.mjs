// what a board lap's card shows: the setup words, the garage numbers, the
// performance index badge and the map with the replay's line
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

globalThis.document.addEventListener ??= () => undefined;

const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server.js');
const { setupLines, CarStats, PiBadge } = await import('../../src/Application/UI/components/LapCard.tsx');
const { formatTime } = await import('../../src/Application/UI/components/RaceHudGauges.tsx');

test('a stock tune code says nothing: the setup section falls back to factory', () => {
    assert.deepEqual(setupLines(undefined), []);
    assert.deepEqual(setupLines(''), []);
    // a garbage code is not a setup, not a crash
    assert.deepEqual(setupLines('not-a-tune'), []);
});

test('a tuned code lists only what the setup changes', () => {
    // zdiiiiiii9: every digit at its mid position still reads stock, power aside
    assert.deepEqual(setupLines('zdiiiiiii9'), [
        ['Engine map', '115%'],
        ['Tires', 'Race slick'],
        ['Brakes', 'Race, 110% pressure'],
    ]);
    // a lower code with no engine swap and no brake kit: nothing but the base tire
    const q = setupLines('q1');
    assert.deepEqual(q, []);
});

test('the garage numbers are labelled in their units and the pi badge names its class', () => {
    const stats = {
        powerKw: 338.5,
        torqueNm: 500.25,
        massKg: 1720.4,
        grip: 1.1234,
        topKph: 257.6,
        topLimitedBy: 'drag',
        downforce: 0,
        brakeFront: 60,
        stop100: 36.2,
        stop200: 108.4,
        rpmAt100: 0,
        rating: { pi: 78.4, class: 'S', bars: { speed: 7, handling: 6, acceleration: 5, launch: 5, braking: 6 } },
    };
    const html = renderToStaticMarkup(createElement(CarStats, { stats }));
    assert.match(html, /338\.5 kW/);
    assert.match(html, /500\.25 Nm/);
    assert.match(html, /1,720\.4 kg/);
    assert.match(html, /1\.12 g/);
    assert.match(html, /257\.6 km\/h <small>\(drag\)<\/small>/);
    assert.match(html, /36\.2 m/);
    const badge = renderToStaticMarkup(createElement(PiBadge, { stats: stats }));
    assert.match(badge, /pi-s/);
    assert.match(badge, /<strong>S<\/strong><span>78\.4<\/span>/);
    // without a rating there is no badge
    assert.equal(renderToStaticMarkup(createElement(PiBadge, { stats: { ...stats, rating: null } })), '');
    assert.equal(renderToStaticMarkup(createElement(PiBadge, { stats: undefined })), '');
});

test('lap times format as m:ss.mmm and impossible ones stay empty', () => {
    assert.equal(formatTime(119970), '1:59.970');
    assert.equal(formatTime(60000), '1:00.000');
    assert.equal(formatTime(0), '--:--.---');
    assert.equal(formatTime(-1), '--:--.---');
});
