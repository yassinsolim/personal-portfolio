// the mouse position the desk camera drifts with, along the window's edges
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { default: Mouse } = await import('../../src/Application/Utils/Mouse.ts');

const move = (mouse, clientX, clientY) => {
    mouse.trigger('mousemove', [{ clientX, clientY }]);
    return [mouse.x, mouse.y];
};

test('the mouse is followed along the left and top edges', () => {
    const mouse = new Mouse();
    assert.deepEqual(move(mouse, 640, 360), [640, 360]);
    assert.deepEqual(move(mouse, 0, 500), [0, 500]);
    assert.deepEqual(move(mouse, 900, 0), [900, 0]);
});

test('the very corner keeps the last position, 0,0 means no mouse yet', () => {
    const mouse = new Mouse();
    move(mouse, 3, 2);
    assert.deepEqual(move(mouse, 0, 0), [3, 2]);
});
