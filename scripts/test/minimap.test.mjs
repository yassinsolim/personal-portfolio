// what the race minimap draws for a given outline, splits and car state
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

globalThis.document.addEventListener ??= () => undefined;

const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server.js');
const { default: Minimap } = await import('../../src/Application/UI/components/Minimap.tsx');
const { TRACK_OUTLINES } = await import('../../src/Application/UI/trackOutlines.ts');

const square = [
    [0, 0],
    [100, 0],
    [100, 100],
    [0, 100],
];

test('the outline fills the map with an even margin and the car sits on its point', () => {
    const html = renderToStaticMarkup(
        createElement(Minimap, {
            outline: square,
            bounds: [0.5],
            x: 50,
            z: 50,
            heading: 0,
            remotes: [],
        })
    );
    assert.match(html, /viewBox="0 0 180 180"/);
    // 160 = SIZE - PAD*2: the widest axis is fitted exactly, the margin splits the rest
    assert.match(html, /M10\.0 10\.0 L170\.0 10\.0 L170\.0 170\.0 L10\.0 170\.0/);
    // the car sits centered in the square outline, heading up (rotated 180°)
    assert.match(html, /translate\(90 90\) rotate\(180\)/);
});

test('a tall outline scales by the taller axis and centers on the other', () => {
    const tall = [
        [0, 0],
        [10, 0],
        [10, 1000],
        [0, 1000],
    ];
    const html = renderToStaticMarkup(
        createElement(Minimap, { outline: tall, bounds: [], x: 5, z: 500, heading: 0, remotes: [] })
    );
    // height fitted: z from 10 to 170; the 10-unit width is centered at (180-1.6)/2
    assert.match(html, /M89\.2 10\.0 L90\.8 10\.0/);
});

test('fewer than two outline points draws nothing', () => {
    const html = renderToStaticMarkup(
        createElement(Minimap, { outline: [[0, 0]], bounds: [], x: 0, z: 0, heading: 0, remotes: [] })
    );
    assert.doesNotMatch(html, /race-minimap/);
});

test('sector marks sit at their lap fraction and the first is the start circle', () => {
    const html = renderToStaticMarkup(
        createElement(Minimap, {
            outline: square,
            bounds: [0.25, 0.75],
            x: 0,
            z: 0,
            heading: 0,
            remotes: [],
        })
    );
    assert.match(html, /r="3\.2"[^/]*class="start"/);
    // quarter and three-quarter marks land on the top edge of the square
    assert.match(html, /cx="170" cy="10" r="2\.4" class="split"/);
    assert.match(html, /cx="10" cy="170" r="2\.4" class="split"/);
});

test('remote cars get their own dot at their mapped position', () => {
    const html = renderToStaticMarkup(
        createElement(Minimap, {
            outline: square,
            bounds: [],
            x: 0,
            z: 0,
            heading: 0,
            remotes: [{ x: 100, z: 0 }],
        })
    );
    assert.match(html, /class="remote"/);
});

test('the shipped track outlines keep their start point inside the map', () => {
    for (const [track, { viewBox, start, path }] of Object.entries(TRACK_OUTLINES)) {
        const [, , w, h] = viewBox.split(' ').map(Number);
        const [x, z] = start;
        assert(x >= 0 && x <= w && z >= 0 && z <= h, `${track} start is outside its viewBox`);
        assert(path.startsWith(`M${x} ${z}L`), `${track} path must start at its start point`);
    }
});
