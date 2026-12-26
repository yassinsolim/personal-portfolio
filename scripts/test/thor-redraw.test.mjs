// when the thor's two screens are drawn and sent to the gpu again, and how
// big their canvases are (World/thor/redraw)
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: Redraw, DESK_SCALE, fitMipmaps, fitScale } = await import(
    '../../src/Application/World/thor/redraw.ts'
);

const DESK = {
    version: 1,
    minute: 100,
    status: 1,
    picture: 0,
    score: 0,
    playing: false,
    alive: false,
    topMoving: false,
    bottomMoving: false,
    single: false,
};
const HOME = { ...DESK, alive: true };
const GAME = { ...DESK, playing: true };

// runs a display at hz for some seconds, counts what is drawn. state gets the
// time in ms and gives what the software says then
const run = (redraw, hz, seconds, state, from = 1000) => {
    const count = { top: 0, bottom: 0 };
    for (let i = 0; i < hz * seconds; i++) {
        const ms = (i * 1000) / hz;
        const due = redraw.next(from + ms, state(ms));
        if (due.top) count.top++;
        if (due.bottom) count.bottom++;
    }
    return count;
};

// a redraw that has already shown this state
const shown = (state) => {
    const redraw = new Redraw();
    assert.deepEqual(redraw.next(0, state), { top: true, bottom: true });
    return redraw;
};

test('on the desk the screens are drawn once, then once a minute for the clock', () => {
    const count = run(shown(DESK), 60, 300, (ms) => ({
        ...DESK,
        minute: 100 + Math.floor((ms + 30000) / 60000),
    }));
    assert.deepEqual(count, { top: 5, bottom: 0 });
});

test('a battery or storage reading draws the top screen once', () => {
    const count = run(shown(DESK), 60, 5, (ms) => ({
        ...DESK,
        status: ms < 2000 ? 1 : 2,
    }));
    assert.deepEqual(count, { top: 1, bottom: 0 });
});

test('a change draws both screens once', () => {
    const count = run(shown(DESK), 60, 5, (ms) => ({
        ...DESK,
        version: ms < 2000 ? 1 : 2,
    }));
    assert.deepEqual(count, { top: 1, bottom: 1 });
});

test('a change after a pause is drawn in the same frame', () => {
    const redraw = shown(HOME);
    assert.deepEqual(redraw.next(5000, { ...DESK, version: 2 }), {
        top: true,
        bottom: true,
    });
});

test('a change inside the cap is not lost', () => {
    const redraw = shown(DESK);
    const changed = { ...DESK, version: 2 };
    assert.deepEqual(redraw.next(8, changed), { top: false, bottom: false });
    assert.deepEqual(redraw.next(33.4, changed), { top: true, bottom: true });
});

test('what changed while nobody looked is drawn on the first look', () => {
    const redraw = shown(DESK);
    const later = { ...DESK, minute: 160, version: 9 };
    assert.deepEqual(redraw.next(3.6e6, later), { top: true, bottom: true });
    assert.deepEqual(redraw.next(3.7e6, later), { top: false, bottom: false });
});

test('in use both screens move at 30 hz on any display, never above', () => {
    for (const hz of [60, 75, 90, 120, 144, 165, 240]) {
        const { top, bottom } = run(shown(HOME), hz, 10, () => HOME);
        assert.equal(top, bottom);
        assert.ok(top <= 301, `${top / 10} a second at ${hz} hz`);
        assert.ok(top >= 285, `${top / 10} a second at ${hz} hz`);
    }
});

test('changes in every frame are held to 30 hz too', () => {
    const { top } = run(shown(HOME), 120, 10, (ms) => ({
        ...HOME,
        version: Math.round(ms),
    }));
    assert.ok(top <= 301 && top >= 299, `${top / 10} a second`);
});

test('in use with nothing moving nothing is drawn', () => {
    // a cart that is paused, with its screens standing still
    const count = run(shown(DESK), 60, 5, () => DESK);
    assert.deepEqual(count, { top: 0, bottom: 0 });
});

test('a running cart shows every picture it makes', () => {
    for (const hz of [60, 144]) {
        // it makes 60 a second, on a faster display some frames have none
        const { top, bottom } = run(shown(GAME), hz, 10, (ms) => ({
            ...GAME,
            picture: Math.floor((ms * 60) / 1000 + 1e-6) + 1,
        }));
        assert.equal(top, 600, `at ${hz} hz`);
        assert.equal(bottom, 0);
    }
});

test('a score draws the bottom screen, and nothing else', () => {
    const redraw = shown(GAME);
    assert.deepEqual(redraw.next(1000, { ...GAME, score: 10 }), {
        top: false,
        bottom: true,
    });
});

test('what stops moving gets one last frame', () => {
    const redraw = shown({ ...DESK, topMoving: true });
    assert.deepEqual(redraw.next(50, DESK), { top: true, bottom: false });
    assert.deepEqual(redraw.next(100, DESK), { top: false, bottom: false });
});

test('with one screen in use the top one follows the bottom one', () => {
    const single = { ...DESK, single: true };
    const redraw = shown(single);
    assert.deepEqual(redraw.next(50, { ...single, bottomMoving: true }), {
        top: true,
        bottom: true,
    });
});

test('new canvases are drawn at once, whatever the cap says', () => {
    const redraw = shown(HOME);
    redraw.forget();
    assert.deepEqual(redraw.next(1, HOME), { top: true, bottom: true });
    assert.deepEqual(redraw.next(9, HOME), { top: false, bottom: false });
});

test('the canvases are the smallest that are not softer than the display', () => {
    // on the desk
    assert.equal(fitScale(90, 1.5, DESK_SCALE), 0.5);
    assert.equal(fitScale(270, 2, DESK_SCALE), 0.5);
    // in use at 1080p, 1440p, 1080p at two pixels a point, 5k
    assert.equal(fitScale(399, 1.5, 1), 1);
    assert.equal(fitScale(532, 1.5, 1), 1);
    assert.equal(fitScale(798, 2, 1), 1.5);
    assert.equal(fitScale(1064, 2, 1), 2);
    // never above what the display was given before
    assert.equal(fitScale(1064, 1, 1), 1);
    assert.equal(fitScale(Infinity, 1.5, 1), 1.5);
});

test('mipmaps only where the canvas is much finer than the display', () => {
    // on the desk, and a sharp canvas still far away
    assert.equal(fitMipmaps(0.5, 90, true), true);
    assert.equal(fitMipmaps(1, 90, true), true);
    // in use, with and without the browser's own bars
    assert.equal(fitMipmaps(1, 399, true), false);
    assert.equal(fitMipmaps(1, 340, true), false);
    assert.equal(fitMipmaps(1, 200, false), true);
});

test('a camera swaying around the limit does not flip the mipmaps', () => {
    for (const had of [true, false])
        for (const rows of [280, 285, 290])
            assert.equal(fitMipmaps(1, rows, had), had);
});
