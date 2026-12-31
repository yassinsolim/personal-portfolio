// checks the desk flipper's interactive room action registry, car cycling,
// rgb presets and badusb payloads (World/flipper/flipperRoomActions.ts).
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const {
    ACTION_SPECS,
    BADUSB_SCRIPTS,
    RGB_PRESETS,
    lookupActionSpec,
    nextRgbPresetIndex,
    pickNextCarId,
} = await import('../../src/Application/World/flipper/flipperRoomActions.ts');

test('every Flipper firmware room action resolves to a valid spec', () => {
    const expected = [
        ['subghz', 'car_unlock', 'car'],
        ['subghz', 'car_lock', 'car'],
        ['subghz', 'car_start', 'car'],
        ['subghz', 'car_panic', 'car'],
        ['subghz', 'car_lights', 'car'],
        ['subghz', 'car_next', 'car'],
        ['infrared', 'room_dim', 'room'],
        ['infrared', 'led_cycle', 'room'],
        ['infrared', 'led_party', 'room'],
        ['infrared', 'screens_toggle', 'room'],
        ['badusb', 'garage', 'terminal'],
        ['badusb', 'dolphin', 'terminal'],
        ['badusb', 'disco', 'room'],
        ['nfc', 'vip_welcome', 'car'],
        ['nfc', 'vip_start', 'car'],
        ['gpio', 'horn', 'car'],
        ['gpio', 'wave', 'car'],
    ];
    for (const [kind, action, glance] of expected) {
        const spec = lookupActionSpec(kind, action);
        assert.ok(spec, `missing spec for ${kind}:${action}`);
        assert.equal(spec.glance, glance);
        assert.ok(spec.glanceMs >= 2000);
        assert.ok(spec.badge.length > 0);
        assert.ok(spec.summary.length > 0);
    }
    assert.equal(Object.keys(ACTION_SPECS).length, expected.length);
    assert.equal(lookupActionSpec('subghz', 'nonexistent'), null);
});

test('pickNextCarId wraps around and handles unknown or empty lists', () => {
    const ids = ['a', 'b', 'c'];
    assert.equal(pickNextCarId(ids, 'a'), 'b');
    assert.equal(pickNextCarId(ids, 'c'), 'a');
    assert.equal(pickNextCarId(ids, 'unknown'), 'a');
    assert.equal(pickNextCarId([], 'a'), null);
});

test('nextRgbPresetIndex cycles across presets including party mode', () => {
    assert.ok(RGB_PRESETS.some((p) => p.party));
    let idx = 0;
    for (let i = 0; i < RGB_PRESETS.length; i++) {
        idx = nextRgbPresetIndex(idx);
    }
    assert.equal(idx, 0);
});

test('every BadUSB action has non-empty terminal lines', () => {
    for (const key of ['garage', 'dolphin', 'disco']) {
        const lines = BADUSB_SCRIPTS[key];
        assert.ok(Array.isArray(lines) && lines.length >= 3, `script ${key} too short`);
        for (const entry of lines) {
            assert.equal(typeof entry.text, 'string');
            assert.ok(entry.text.length > 0);
        }
    }
});
