// looking around in the garage, photo mode and replays by dragging, and which
// focused controls keep a shortcut's key to themselves
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { createDrag } = await import('../../src/Application/UI/drag.ts');
const { usesKey } = await import('../../src/Application/UI/keyTargets.ts');

const pointer = (pointerId, clientX, clientY, isPrimary = pointerId === 1) => ({
    pointerId,
    clientX,
    clientY,
    isPrimary,
    target: {},
});

const dragging = () => {
    const moves = [];
    return { moves, drag: createDrag((dx, dy) => moves.push([dx, dy])) };
};

test('a second finger leaves the first one dragging', () => {
    const { moves, drag } = dragging();
    drag.onPointerDown(pointer(1, 100, 100));
    drag.onPointerDown(pointer(2, 400, 300));
    drag.onPointerMove(pointer(1, 105, 102));
    drag.onPointerMove(pointer(2, 390, 310));
    drag.onPointerUp(pointer(2, 390, 310));
    drag.onPointerMove(pointer(1, 110, 102));
    assert.deepEqual(moves, [[5, 2], [5, 0]]);
});

test('a lifted or taken over drag stops, and the next one starts fresh', () => {
    for (const end of ['onPointerUp', 'onPointerCancel']) {
        const { moves, drag } = dragging();
        drag.onPointerDown(pointer(1, 100, 100));
        drag[end](pointer(1, 100, 100));
        drag.onPointerMove(pointer(1, 300, 300));
        assert.deepEqual(moves, [], end);
        // the browser gives every touch a new id
        drag.onPointerDown(pointer(7, 10, 10, true));
        drag.onPointerMove(pointer(7, 12, 13, true));
        assert.deepEqual(moves, [[2, 3]], end);
    }
});

test('a drag whose end was missed does not block the next', () => {
    const { moves, drag } = dragging();
    drag.onPointerDown(pointer(1, 100, 100));
    drag.onPointerDown(pointer(7, 10, 10, true));
    drag.onPointerMove(pointer(7, 11, 10, true));
    assert.deepEqual(moves, [[1, 0]]);
});

test('a slider keeps its arrows and leaves the letters', () => {
    const input = (type) => ({ tagName: 'INPUT', type });
    assert.equal(usesKey(input('range'), 'KeyW'), false);
    assert.equal(usesKey(input('range'), 'ArrowUp'), true);
    assert.equal(usesKey(input('text'), 'KeyW'), true);
    assert.equal(usesKey({ tagName: 'SELECT' }, 'KeyW'), true);
    assert.equal(usesKey({ tagName: 'BUTTON' }, 'KeyW'), false);
    assert.equal(usesKey(null, 'KeyW'), false);
});
