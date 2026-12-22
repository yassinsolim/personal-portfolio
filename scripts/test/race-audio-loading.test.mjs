// engine sounds that come in late or fail: the car on screen is the one heard,
// and a failed download is tried again
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const { default: AudioBank } = await import('../../src/Application/Racing/Audio/AudioBank.ts');
const { default: CarAudio } = await import('../../src/Application/Racing/Audio/CarAudio.ts');

// a web audio context that makes no sound: every create is a node, and
// whatever a node is asked for is one of its params
const param = () => {
    const self = { value: 0 };
    for (const method of [
        'setValueAtTime',
        'setTargetAtTime',
        'linearRampToValueAtTime',
        'exponentialRampToValueAtTime',
        'cancelScheduledValues',
    ])
        self[method] = () => self;
    return self;
};
const node = () =>
    new Proxy(
        { connect() {}, disconnect() {}, start() {}, stop() {}, addEventListener() {} },
        { get: (target, key) => (target[key] ??= param()) }
    );
const buffer = () => ({ duration: 60, sampleRate: 48000, getChannelData: () => new Float32Array(96000) });
const context = new Proxy(
    { currentTime: 0, sampleRate: 48000, destination: node(), createBuffer: buffer },
    { get: (target, key) => target[key] ?? (String(key).startsWith('create') ? node : undefined) }
);

const bank = (id) => {
    const manifest = JSON.parse(
        fs.readFileSync(new URL(`../../static/sounds/race/${id}.json`, import.meta.url), 'utf8')
    );
    return { id, manifest, buffer: buffer(), format: 'opus', bytes: 1, shotsByKind: {} };
};

test('going back to the first car while the second loads keeps the first', async (t) => {
    const loads = new Map();
    t.mock.method(AudioBank.prototype, 'load', (_context, id) =>
        new Promise((resolve) => loads.set(id, resolve))
    );
    const audio = new CarAudio({ context });

    const first = audio.setCar('bmw-e92-m3');
    loads.get('bmw-e92-m3')(bank('bmw-e92-m3'));
    await first;
    assert.equal(audio.voiceCarId, 'bmw-e92-m3');

    const second = audio.setCar('amg-one');
    await audio.setCar('bmw-e92-m3');
    loads.get('amg-one')(bank('amg-one'));
    await second;
    assert.equal(audio.voiceCarId, 'bmw-e92-m3');
});

test('an engine whose download failed is fetched again', async (t) => {
    t.mock.method(console, 'warn', () => {});
    const { manifest } = bank('bmw-e92-m3');
    let down = true;
    t.mock.method(globalThis, 'fetch', async (url) => {
        if (down) return new Response(JSON.stringify({ error: 'busy' }), { status: 503 });
        return String(url).includes('.json')
            ? new Response(JSON.stringify(manifest))
            : new Response(new Uint8Array(8));
    });
    const decoder = { decodeAudioData: async () => buffer() };
    const banks = new AudioBank();
    assert.equal(await banks.load(decoder, 'bmw-e92-m3'), null);
    down = false;
    assert.equal((await banks.load(decoder, 'bmw-e92-m3'))?.id, 'bmw-e92-m3');
});
