// more than a pad plugged in: sim pedals and wheels, whose axes rest at one
// end, and the photo camera when the pad lets go in the middle of a move
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { registerHooks } from 'node:module';
import './ts-hooks.mjs';
import './dom-shim.mjs';

registerHooks({
    load: (url, context, nextLoad) =>
        url.endsWith('.css') ? { format: 'module', source: '', shortCircuit: true } : nextLoad(url, context),
});

const pad = await import('../../src/Application/Gamepad/pad.ts');
const { default: DrivingInput } = await import('../../src/Application/Racing/Input/DrivingInput.ts');
const { default: GamepadController } = await import('../../src/Application/Gamepad/GamepadController.ts');
const { default: UIEventBus } = await import('../../src/Application/UI/EventBus.ts');

const device = (index, { axes = [0, 0, 0, 0], pressed = [], buttons = 17, mapping = 'standard' } = {}) => ({
    index,
    connected: true,
    mapping,
    axes,
    buttons: Array.from({ length: buttons }, (_, i) => ({
        pressed: pressed.includes(i),
        value: pressed.includes(i) ? 1 : 0,
    })),
});
// a wheel whose pedals come first, both let go
const wheel = (axes, more = {}) => device(1, { axes, mapping: '', buttons: 12, ...more });

test('pedals at rest do not take the page from an idle pad', () => {
    const picker = new pad.PadPicker();
    const xbox = device(0);
    assert.equal(picker.pick([xbox, null], 0), xbox);
    assert.equal(picker.pick([xbox, wheel([-1, -1, 0])], 16), xbox);
    // pressed and let go, through the middle
    [-0.4, 0.05, 1, 0.05, -1].forEach((v, i) => {
        assert.equal(picker.pick([xbox, wheel([v, -1, 0])], 32 + i * 16), xbox, `pedal at ${v}`);
    });
    // its buttons still can
    const used = wheel([-1, -1, 0], { pressed: [0] });
    assert.equal(picker.pick([xbox, used], 200), used);
    // and the pad gets the page back from the resting pedals
    const back = device(0, { pressed: [pad.BUTTON.A] });
    assert.equal(picker.pick([back, wheel([-1, -1, 0])], 216), back);
    picker.pick([], 232);
});

test('a device without buttons is never the pad', () => {
    const picker = new pad.PadPicker();
    const pedals = device(0, { axes: [1, 1, 1], buttons: 0, mapping: '' });
    const xbox = device(1);
    assert.equal(picker.pick([pedals, null], 0), null);
    assert.equal(picker.pick([pedals, xbox], 16), xbox);
    picker.pick([], 32);
});

test('a resting pedal is not a held direction, and wakes nothing when it comes back up', () => {
    const picker = new pad.PadPicker();
    const activity = new pad.PadActivity();
    const step = (axes, now) => {
        const held = picker.pick([null, wheel(axes)], now);
        return { direction: pad.padDirection(held), woke: activity.update(held) };
    };
    [-1, 0, 1, 0, -1].forEach((v, i) => {
        assert.deepEqual(step([v, -1, 0], i * 16), { direction: null, woke: false }, `pedal at ${v}`);
    });
    picker.pick([], 200);
});

test('a stick held while the pad connects is read once it was let go', () => {
    const picker = new pad.PadPicker();
    const read = (x, now) => pad.padDirection(picker.pick([null, wheel([x, 0])], now));
    assert.equal(read(1, 0), null);
    assert.equal(read(0.02, 100), null);
    read(0.02, 700);
    assert.equal(read(1, 716), 'right');
    // unplugged and back at rest: a fresh start
    picker.pick([], 732);
    read(0, 748);
    assert.equal(read(-1, 764), 'left');
    picker.pick([], 780);
});

test('a resting pedal does not steer the car', () => {
    const picker = new pad.PadPicker();
    const input = Object.create(DrivingInput.prototype);
    Object.assign(input, { look: { x: 0, y: 0, back: false }, padButtons: [], sensitivity: 0.5 });
    input.getGamepad = () => picker.pick([null, wheel([-1, -1, 0])], 0);
    pad.padShared.active = true;
    pad.padShared.menuOpen = false;
    try {
        assert.equal(Math.abs(input.readGamepad().steer), 0);
    } finally {
        pad.padShared.active = false;
        picker.pick([], 16);
    }
});

// a controller in photo mode with the left stick held
const inPhoto = () => {
    const nothing = { classList: { remove() {}, toggle() {} } };
    const controller = Object.create(GamepadController.prototype);
    Object.assign(controller, {
        context: 'menu',
        key: 'menu:race-photo',
        memory: new Map(),
        current: null,
        ring: nothing,
        hints: nothing,
        prev: [],
        setCurrent() {},
        releaseFlipper() {},
        releaseThor() {},
        releaseOs() {},
        setRev() {},
        overlay: () => ({ matches: (selector) => selector === '.race-photo', querySelector: () => null }),
    });
    controller.photoMoving = true;
    document.documentElement ||= nothing;
    return controller;
};

for (const [name, leave] of [
    ['another input takes over or the pad is unplugged', (c) => ((pad.padShared.active = true), c.setActive(false))],
    ['the menu goes away', (c) => c.enter('race', 'race', 0)],
]) {
    test(`the photo camera stops when ${name}`, (t) => {
        const moves = [];
        t.mock.method(UIEventBus, 'dispatch', (event, data) => event === 'race:photoMove' && moves.push(data));
        const controller = inPhoto();
        leave(controller);
        assert.deepEqual(moves, [{ x: 0, y: 0, z: 0, fast: false }]);
        controller.enter('room', 'room', 1);
        assert.equal(moves.length, 1);
    });
}
