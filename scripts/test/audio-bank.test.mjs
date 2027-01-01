// the car's audio bank: the manifest and the sprite fetched and decoded, the
// format the browser couldn't play falls through to the other one, and the
// second car doesn't fetch what the first proved
//
//   npm test
import './dom-shim.mjs';
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

globalThis.WebGL2RenderingContext = class Fake {};
globalThis.__testApplication = {
    resources: { sources: [], items: {} },
    scene: { traverse() {}, children: [] },
    renderer: { instance: { getContext: () => ({}), info: { programs: null } } },
};

const { default: AudioBank, RACE_AUDIO_BASE } = await import(
    '../../src/Application/Racing/Audio/AudioBank.ts'
);

// the format order is per run: what opus answers decides it
const canPlay = { answer: 'probably' };
globalThis.document = Object.create(globalThis.document ?? Object.prototype, {});
const realCreate = globalThis.document.createElement;
globalThis.document.createElement = (tag) =>
    tag === 'audio'
        ? { canPlayType: () => canPlay.answer }
        : realCreate
          ? realCreate.call(globalThis.document, tag)
          : { style: {} };

const manifest = {
    version: 3,
    carId: 'gt3',
    sampleRate: 48000,
    source: 'iracing',
    notes: 'sorted',
    files: { opus: 'gt3.webm', aac: 'gt3.m4a' },
    bytes: { opus: 900, aac: 1200 },
    duration: 12,
    loops: [{ id: 'idle', kind: 'idle', rpm: 1200, start: 0, duration: 3 }],
    shots: [{ id: 'shift', kind: 'shift', start: 10, duration: 0.3, gain: 1 }],
};

const decodeCalls = [];
const makeContext = () => ({
    decodeAudioData(data, done, fail) {
        decodeCalls.push(data);
        done({ duration: 12, length: 576000, sampleRate: 48000 });
        return undefined;
    },
});

test.after = test.after || (() => {});
const fetches = [];
const originalFetch = globalThis.fetch;
const originalDocument = globalThis.document;

test('the opus sprite is fetched and decoded, the shots sorted by kind', async () => {
    canPlay.answer = 'probably';
    const bank = new AudioBank();
    assert.equal(bank.base, RACE_AUDIO_BASE);
    fetches.length = 0;
    globalThis.fetch = async (url) => {
        fetches.push(String(url));
        const path = String(url);
        if (path.endsWith('.json'))
            return { ok: true, json: async () => manifest };
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(900) };
    };
    const data = await bank.load(makeContext(), 'gt3');
    assert.ok(data, 'loaded');
    assert.equal(data.format, 'opus');
    assert.equal(data.bytes, 900);
    assert.equal(bank.loadedBytes, 900);
    assert.deepEqual(Object.keys(data.shotsByKind), ['shift']);
    assert.deepEqual(
        fetches.map((url) => url.replace(/^.*\/sounds/, 'sounds')),
        ['sounds/race/gt3.json', 'sounds/race/gt3.webm'],
    );
    assert.equal(decodeCalls.length, 1);
    // the bank answers the same promise twice
    const again = bank.load(makeContext(), 'gt3');
    assert.equal(again, bank.cache.get('gt3'));
});

test('a format the browser cannot decode falls through to the other one', async () => {
    canPlay.answer = '';
    const bank = new AudioBank();
    fetches.length = 0;
    let opusAsked = 0;
    globalThis.fetch = async (url) => {
        const path = String(url);
        fetches.push(path);
        if (path.endsWith('.json')) return { ok: true, json: async () => manifest };
        if (path.endsWith('.webm')) {
            opusAsked++;
            // the fetch worked but nothing could be made of the bytes
            return { ok: true, arrayBuffer: async () => { throw new Error('no'); } };
        }
        return { ok: true, arrayBuffer: async () => new ArrayBuffer(1200) };
    };
    const data = await bank.load(makeContext(), 'gt3');
    assert.ok(data, 'the aac answered');
    assert.equal(data.format, 'aac');
    assert.equal(data.bytes, 1200);
    assert.ok(opusAsked === 1, `opus tried first: ${opusAsked}`);
    // and the next car skips the opus that failed
    fetches.length = 0;
    const second = new AudioBank();
    const next = await second.load(makeContext(), 'gt3');
    assert.equal(next.format, 'aac');
    assert.ok(!fetches.some((url) => url.endsWith('.webm')), 'opus was not tried again');
    // a failed load is not kept as a promise to await
    const broken = new AudioBank();
    globalThis.fetch = async () => ({ ok: false, status: 404, json: async () => ({}) });
    assert.equal(await broken.load(makeContext(), 'gt3'), null);
    // and may be retried once the network is back
    globalThis.fetch = async (url) => ({ ok: true, json: async () => manifest, arrayBuffer: async () => new ArrayBuffer(1) });
    assert.ok(await broken.load(makeContext(), 'gt3'), 'the retry works');
});

test.after(() => {
    globalThis.fetch = originalFetch;
    globalThis.document = originalDocument;
});
