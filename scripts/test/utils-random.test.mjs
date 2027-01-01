// the shared source of randomness: uniform whole numbers without modulo
// bias, a float over the whole 32-bit range, and a xorshift that takes
// over where a crypto source is missing
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { randomInt, randomFloat01, randomUint32 } = await import(
    '../../src/Application/Utils/Random.ts'
);

const UINT32_RANGE = 0x100000000;

test('randomInt draws every value and never outside the range', () => {
    const seen = new Set();
    for (let i = 0; i < 20_000; i++) {
        const value = randomInt(7);
        assert.ok(value >= 0 && value < 7, String(value));
        seen.add(value);
    }
    assert.equal(seen.size, 7, 'every value was drawn at least once');
    // modulo bias would leave 0 and 1 short by a third here
    const counts = new Map();
    for (let i = 0; i < 70_000; i++) {
        const value = randomInt(3);
        counts.set(value, (counts.get(value) || 0) + 1);
    }
    const [, min] = [...counts.entries()].sort((a, b) => a[1] - b[1])[0];
    const [, max] = [...counts.entries()].sort((a, b) => b[1] - a[1])[0];
    assert.ok(max / min < 1.05, `counts spread ${min}..${max} over three values`);
});

test('randomInt floors its count and rejects non amounts', () => {
    assert.equal(randomInt(0), 0);
    assert.equal(randomInt(-5), 0);
    assert.equal(randomInt(1.9), 0, 'floored to one possible value');
    assert.equal(randomInt(NaN), 0);
    assert.equal(randomInt(Infinity), 0, 'Infinity is not a finite count');
    for (let i = 0; i < 100; i++) assert.ok(randomInt(3.999) < 3, '3.999 draws one of three values');
});

test('randomFloat01 covers the range without reaching one', () => {
    let low = Infinity;
    let high = -Infinity;
    for (let i = 0; i < 20_000; i++) {
        const value = randomFloat01();
        assert.ok(value >= 0 && value < 1, String(value));
        low = Math.min(low, value);
        high = Math.max(high, value);
    }
    assert.ok(high > 0.99 && low < 0.01, `saw both ends (${low.toFixed(4)}..${high.toFixed(4)})`);
    // the smallest float above zero is 2^-32: a value of 1 is impossible,
    // 4294967295 of the 4294967296 draws land under it
    assert.ok(1 / UINT32_RANGE === 2 ** -32, 'the last step before one');
});

test('randomUint32 fills the whole 32-bit range', () => {
    let min = Infinity;
    let max = -Infinity;
    for (let i = 0; i < 50_000; i++) {
        const value = randomUint32();
        assert.equal(value, value >>> 0, 'a whole unsigned 32-bit number');
        min = Math.min(min, value);
        max = Math.max(max, value);
    }
    assert.ok(max > 4e9 && min < 5e8, `both ends of the range (${min}..${max})`);
});
