// the tier rule and the device checks behind it: what the room and the race
// auto tier decide for real browsers, without a gpu
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

// no navigator faking in the shim: hardwareConcurrency is a getter here, so
// the tests below stub Object.defineProperty to set it, and no matchMedia
// either: a desktop default until a test sets one
globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, addListener() {} });

const { isLowPowerDevice, isMobileDevice } = await import('../../src/Application/Utils/Device.ts');
const { roomTier } = await import('../../src/Application/Utils/roomTier.ts');

const withNavigator = (hints, run) => {
    const entries = Object.entries(hints).map(([key, value]) => {
        const saved = { key, get: Object.getOwnPropertyDescriptor(globalThis.navigator, key)?.get };
        Object.defineProperty(globalThis.navigator, key, { value, configurable: true });
        return saved;
    });
    try {
        return run();
    } finally {
        for (const { key, get } of entries) {
            if (get) Object.defineProperty(globalThis.navigator, key, { get, configurable: true });
            else delete globalThis.navigator[key];
        }
    }
};

const withMatchMedia = (matches, run) => {
    globalThis.matchMedia = (query) => ({ matches: matches(query) });
    try {
        return run();
    } finally {
        delete globalThis.matchMedia;
    }
};

test('a desktop machine without deviceMemory counts as fine', () => {
    // the doc promise: safari and firefox hide deviceMemory, so unknown must
    // not read as low or every mac in safari drops to the low tier
    const tier = withNavigator({ hardwareConcurrency: 12 }, () => ({
        low: isLowPowerDevice(),
        mobile: isMobileDevice(),
    }));
    assert.equal(tier.low, false);
    assert.equal(tier.mobile, false);
});

test('a known small memory or few cores still goes low', () => {
    assert.equal(withNavigator({ deviceMemory: 4, hardwareConcurrency: 12 }, () => isLowPowerDevice()), true);
    assert.equal(withNavigator({ hardwareConcurrency: 4, deviceMemory: 16 }, () => isLowPowerDevice()), true);
    // four is the boundary: five of either is enough
    assert.equal(withNavigator({ deviceMemory: 5, hardwareConcurrency: 12 }, () => isLowPowerDevice()), false);
    assert.equal(withNavigator({ hardwareConcurrency: 5, deviceMemory: 16 }, () => isLowPowerDevice()), false);
});

test('brave makes numbers up, so only the phone check counts', () => {
    // a farbling navigator reporting 4 cores and 4 gb must not go low on a
    // desktop, where the same numbers would
    assert.equal(withNavigator({ brave: {}, hardwareConcurrency: 4, deviceMemory: 4 }, () => isLowPowerDevice()), false);
});

test('phone shapes go low through the media queries', () => {
    const phone = withMatchMedia((query) => query === '(pointer: coarse)', () => isLowPowerDevice());
    assert.equal(phone, true);
    const narrow = withMatchMedia((query) => query === '(max-width: 820px)', () => isLowPowerDevice());
    assert.equal(narrow, true);
});

// a fresh module instance per tier: the tier is cached in the module, so each
// forced value needs its own copy
const tierModule = (fresh) => import(`${new URL('../../src/Application/Utils/roomTier.ts', import.meta.url).href}?tier=${fresh}`);

test('the forced raceTier pins the room tier before anything is probed', async () => {
    // ?raceTier=low|high wins without touching webgl, so a tier can be checked
    // on a machine whose real tier differs
    globalThis.location.search = '?raceTier=low';
    assert.equal((await tierModule('forced-low')).roomTier(), 'low');
    globalThis.location.search = '?raceTier=high';
    assert.equal((await tierModule('forced-high')).roomTier(), 'high');
    globalThis.location.search = '';
});

test('an unforced tier on the shim (no webgl available) is high', async () => {
    globalThis.location.search = '';
    // the dom shim has no webgl2, so probeWebGL says unavailable and the tier
    // does not matter — the site shows its own error instead
    const { roomTier } = await tierModule('unforced');
    assert.equal(roomTier(), 'high');
});
