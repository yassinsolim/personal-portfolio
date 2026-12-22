// whether the 3D site can start: three needs webgl2, so a browser with only
// webgl1 has to get the no-webgl screen, and asking must not hold contexts
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const made = [];
let supported = [];
let released = 0;
globalThis.window = globalThis;
globalThis.WebGLRenderingContext = class {};
globalThis.document = {
    createElement: () => ({
        getContext(kind) {
            if (!supported.includes(kind)) return null;
            made.push(kind);
            return {
                getExtension: (name) =>
                    name === 'WEBGL_lose_context' ? { loseContext: () => released++ } : null,
            };
        },
    }),
};

const { isWebGLAvailable } = await import('../../src/Application/Utils/webgl.ts');

// in this order: a yes is remembered
test('webgl1 alone is not enough', () => {
    supported = ['webgl', 'experimental-webgl'];
    assert.equal(isWebGLAvailable(), false);
});

test('webgl2 is, and asking again makes no more contexts', () => {
    supported = ['webgl', 'webgl2'];
    made.length = 0;
    released = 0;
    for (let i = 0; i < 3; i++) assert.equal(isWebGLAvailable(), true);
    assert.deepEqual(made, ['webgl2']);
    assert.equal(released, 1);
});
