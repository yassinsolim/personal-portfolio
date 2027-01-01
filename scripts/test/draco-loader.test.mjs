// the draco decoder runs in a same origin worker file the build emits, not
// a blob worker, so the page's strict content security policy holds; the
// wasm binary goes to the workers in their init message
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';
import './dom-shim.mjs';

globalThis.WebGL2RenderingContext = class Fake {};
globalThis.__testApplication = {
    resources: { sources: [], items: {} },
    scene: { traverse() {}, children: [] },
    renderer: { instance: { getContext: () => ({}), info: { programs: null } } },
};

const { SameOriginDRACOLoader } = await import('../../src/Application/Utils/draco.ts');

const fetches = [];
// the FileLoader builds a Request before fetching: a stub Request keeps the
// relative urls of the loader's paths, and the answer answers both shapes
globalThis.Request = class Request {
    constructor(input) {
        this.url = String(input);
    }
};
globalThis.fetch = async (request) => {
    const url = request.url;
    const response = url.endsWith('.wasm')
        ? {
              ok: true,
              status: 200,
              arrayBuffer: async () => new ArrayBuffer(8),
              arraybuffer: async () => new ArrayBuffer(8),
          }
        : { ok: true, status: 200, text: async () => 'wrapper' };
    fetches.push({ url, response });
    return response;
};
test.after(() => {
    delete globalThis.fetch;
    delete globalThis.Request;
});

test('the wasm path fetches the real wasm and points the workers at the real file', async () => {
    fetches.length = 0;
    const loader = new SameOriginDRACOLoader(true);
    await loader._initDecoder();
    const urls = fetches.map((entry) => entry.url);
    // the wasm is fetched once; the worker file is served by the site, the
    // workers start from its url without anyone fetching a blob
    assert.deepEqual(urls, ['draco/draco_decoder.wasm']);
    assert.equal(loader.workerSourceURL, 'draco/draco-worker.js');
    assert.ok(loader.decoderConfig.wasmBinary, 'the wasm binary was kept for the init message');
    assert.ok(!loader.workerSourceURL.startsWith('blob:'), 'no blob url for the workers');
});

test('the asm.js path picks the js worker and fetches nothing at all', async () => {
    fetches.length = 0;
    const loader = new SameOriginDRACOLoader(false);
    await loader._initDecoder();
    assert.deepEqual(fetches.map((entry) => entry.url), [], 'no fetch on the asm path');
    assert.equal(loader.workerSourceURL, 'draco/draco-worker-js.js');
});

test('the init is asked once: the second call waits for the first', async () => {
    fetches.length = 0;
    const loader = new SameOriginDRACOLoader(true);
    const first = loader._initDecoder();
    const second = loader._initDecoder();
    assert.equal(first, second, 'the same promise');
    await first;
    assert.equal(fetches.filter((entry) => entry.url === 'draco/draco_decoder.wasm').length, 1);
    // the same loader never re-reads the wasm
    await loader._initDecoder();
    assert.equal(fetches.filter((entry) => entry.url === 'draco/draco_decoder.wasm').length, 1);
});
