// the race's bloom runs at half the size each way, and a resize that changes
// nothing (a quality change, the hand over from the homepage, a saved photo)
// keeps its targets instead of allocating all of them again
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { PerspectiveCamera, Scene } = await import('three');
const { default: RacePostProcessing } = await import(
    '../../src/Application/Racing/Visuals/RacePostProcessing.ts'
);

const makePost = (width, height, ratio) => {
    const screen = { width, height, ratio };
    const renderer = {
        getSize: (out) => out.set(screen.width, screen.height),
        getPixelRatio: () => screen.ratio,
        getDrawingBufferSize: (out) =>
            out
                .set(screen.width * screen.ratio, screen.height * screen.ratio)
                .floor(),
    };
    const post = new RacePostProcessing(
        renderer,
        new Scene(),
        new PerspectiveCamera(),
        {}
    );
    const targets = [
        post.bloom.renderTargetBright,
        ...post.bloom.renderTargetsHorizontal,
        ...post.bloom.renderTargetsVertical,
    ];
    const freed = { count: 0 };
    for (const target of targets)
        target.addEventListener('dispose', () => {
            freed.count++;
        });
    return { screen, post, targets, freed };
};

const brightSize = ({ post }) => [
    post.bloom.renderTargetBright.width,
    post.bloom.renderTargetBright.height,
];

test('bloom draws at a quarter of the pixels from the start', () => {
    // the pass halves what it is given once more for its first level
    assert.deepEqual(brightSize(makePost(1600, 800, 1)), [400, 200]);
    assert.deepEqual(brightSize(makePost(1600, 800, 1.5)), [600, 300]);
});

test('a resize to the same size keeps every bloom target', () => {
    const made = makePost(1600, 800, 1.5);
    made.post.resize();
    made.post.resize();
    assert.equal(made.freed.count, 0);
    assert.deepEqual(brightSize(made), [600, 300]);
});

test('a real resize or a new pixel ratio replaces each target once', () => {
    const made = makePost(1600, 800, 1);
    made.screen.width = 1200;
    made.post.resize();
    assert.deepEqual(brightSize(made), [300, 200]);
    assert.equal(made.freed.count, made.targets.length);

    made.freed.count = 0;
    made.screen.ratio = 2;
    made.post.resize();
    assert.deepEqual(brightSize(made), [600, 400]);
    assert.equal(made.freed.count, made.targets.length);
    assert.equal(made.post.grade.uniforms.uAspect.value, 1.5);
});
