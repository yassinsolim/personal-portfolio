// the shared event bus underneath the site and the race: events carry a
// namespace after a dot, names are cleaned of stray characters, off can
// take one callback, one event or a whole namespace, and trigger answers
// with null: the listener's return value is dropped, callers only fire
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: EventEmitter } = await import('../../src/Application/Utils/EventEmitter.ts');

test('on and trigger pass arguments and run every listener', () => {
    const bus = new EventEmitter();
    const seen = [];
    const first = bus.on('race:hudUpdate', (...args) => {
        seen.push(args);
        return 'first';
    });
    bus.on('race:hudUpdate', () => 'second');
    assert.equal(first, bus, 'on returns the bus for chaining');
    assert.equal(bus.trigger('race:hudUpdate', [1, 'two']), null, 'the return value is dropped');
    assert.deepEqual(seen, [[1, 'two']], 'both listeners ran, the first saw the arguments');
    // a trigger with no array still calls with nothing
    seen.length = 0;
    bus.trigger('race:hudUpdate', 'not an array');
    assert.deepEqual(seen, [[]], 'non array arguments become none');
});

test('off removes one callback, the whole event, or a whole namespace', () => {
    const bus = new EventEmitter();
    let count = 0;
    const bump = () => count++;
    bus.on('a.save', bump).on('b.save', bump);
    bus.trigger('a.save');
    bus.trigger('b.save');
    assert.equal(count, 2, 'each namespaced event fires its own listeners');
    bus.off('a.save');
    bus.trigger('a.save');
    assert.equal(count, 2, 'a.save is gone, b.save untouched');
    bus.trigger('b.save');
    assert.equal(count, 3, 'b.save still fires');
    bus.off('b');
    bus.trigger('b.save');
    assert.equal(count, 3, 'a bare name empties the whole namespace');
});

test('a trigger with a namespace finds the event there and only there', () => {
    const bus = new EventEmitter();
    bus.on('ui.render', () => 'ui');
    bus.on('render', () => 'base');
    assert.equal(bus.trigger('ui.render'), null, 'fired the ui copy, dropped the value');
    // both ran: check by side effect
    let baseRan = false;
    let uiRan = false;
    const other = new EventEmitter();
    other.on('ui.render', () => (uiRan = true));
    other.on('render', () => (baseRan = true));
    other.trigger('ui.render');
    assert.ok(uiRan && !baseRan, 'the namespace pick is exact');
    other.trigger('render');
    assert.ok(baseRan, 'a bare name reaches the base namespace');
});

test('malformed names and callbacks are warned away, not thrown', () => {
    const bus = new EventEmitter();
    const warnings = [];
    const original = console.warn;
    console.warn = (message) => warnings.push(String(message));
    try {
        assert.equal(bus.on(undefined, () => {}), false);
        assert.equal(bus.on('', () => {}), false);
        assert.equal(bus.on('a.b'), false, 'no callback');
        assert.equal(bus.trigger(''), false, 'an empty name is refused');
        bus.on('ghost.tick', () => {});
        assert.equal(bus.trigger('ghost.'), null, 'a missing value is nothing to fire');
        assert.equal(bus.trigger('never-registered'), null, 'nothing listens, nothing happens');
    } finally {
        console.warn = original;
    }
    assert.deepEqual(warnings, ['wrong names', 'wrong names', 'wrong callback', 'wrong name']);
    // dots and other marks are cleaned out of names
    let ran = 0;
    bus.on('a,b,c', () => ran++);
    bus.trigger('a b c');
    assert.equal(ran, 1, 'a,b,c collapsed to one event');
});

test('an event keeps firing after its callback returns a value', () => {
    const bus = new EventEmitter();
    let calls = 0;
    bus.on('loop.tick', () => {
        calls++;
        return 'kept nowhere';
    });
    bus.trigger('loop.tick');
    bus.trigger('loop.tick');
    assert.equal(calls, 2, 'nothing was removed by returning');
});
