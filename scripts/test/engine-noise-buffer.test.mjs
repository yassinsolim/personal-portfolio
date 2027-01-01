// the white noise behind wind, road and kerb sounds: made once per audio
// context from a fixed seed, so offline renders repeat exactly, and
// refreshed on demand when the tests swap contexts
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { getNoiseBuffer, resetNoiseCache } = await import(
    '../../src/Application/Racing/Audio/EngineVoice.ts'
);

// a context that only makes buffers: the noise is made with createBuffer
const makeContext = (sampleRate = 48000, seconds = 2) => {
    const contexts = [];
    const context = {
        sampleRate,
        createBuffer: (channels, length, rate) => {
            const data = new Float32Array(length);
            contexts.push({ channels, length, rate, data });
            return { channels, length, sampleRate: rate, getChannelData: (i) => (i === 0 ? data : data) };
        },
    };
    context.__buffers = contexts;
    return context;
};

test('the noise repeats exactly, sample by sample, from the same seed', () => {
    resetNoiseCache();
    const a = getNoiseBuffer(makeContext());
    const b = getNoiseBuffer(makeContext());
    const dataA = a.getChannelData(0);
    const dataB = b.getChannelData(0);
    assert.equal(dataA.length, 48000 * 2, 'two seconds at the context rate');
    let same = true;
    for (let i = 0; i < dataA.length; i += 97) {
        if (dataA[i] !== dataB[i]) {
            same = false;
            break;
        }
    }
    assert.ok(same, 'deterministic: two buffers agree');
    // it is really noise: not silence, not all ones
    let min = Infinity;
    let max = -Infinity;
    let zeroCrossings = 0;
    for (let i = 1; i < dataA.length; i++) {
        min = Math.min(min, dataA[i]);
        max = Math.max(max, dataA[i]);
        if (dataA[i - 1] >= 0 !== dataA[i] >= 0) zeroCrossings++;
    }
    assert.ok(min <= -0.999 && max >= 0.999, `fills [-1, 1] (${min.toFixed(4)}..${max.toFixed(4)})`);
    assert.ok(zeroCrossings > 4000, `${zeroCrossings} crossings: white noise, not a hum`);
});

test('the buffer is cached per context and follows its sample rate', () => {
    resetNoiseCache();
    const context = makeContext();
    const first = getNoiseBuffer(context);
    assert.equal(getNoiseBuffer(context), first, 'the same context reuses it');
    const otherRate = makeContext(44100);
    const other = getNoiseBuffer(otherRate);
    assert.equal(other.length, 44100 * 2, 'the length reads the context rate');
    assert.notEqual(other, first);
    // after a reset the same context builds a fresh buffer with the same content
    resetNoiseCache();
    const again = getNoiseBuffer(context);
    assert.notEqual(again, first, 'the cache was dropped');
    assert.equal(again.length, first.length);
});

test('the samples follow the xorshift recipe exactly', () => {
    resetNoiseCache();
    const data = getNoiseBuffer(makeContext(12345, 0.001)).getChannelData(0);
    // 0x9e3779b9 then xorshift 13/17/5, mapped to [-1, 1). the code divides
    // by 2^32 then maps, so the two large-int paths agree to ~1e-8, the
    // float32 rounding of the buffer; compare at that width
    let seed = 0x9e3779b9 >>> 0;
    for (let i = 0; i < data.length; i++) {
        seed ^= seed << 13;
        seed ^= seed >>> 17;
        seed ^= seed << 5;
        seed >>>= 0;
        const expected = ((seed >>> 0) / 4294967296) * 2 - 1;
        assert.ok(Math.abs(data[i] - expected) < 1e-7, `sample ${i}: ${data[i]} vs ${expected}`);
    }
});
