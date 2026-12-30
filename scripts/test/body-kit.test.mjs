// the garage's ducktail is a closed solid with every face pointing out: its
// carbon is drawn one sided, so a cap wound the other way is a hole
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

const THREE = await import('three');
const { buildKit } = await import('../../src/Application/Racing/Garage/bodyKit.ts');
const { measureDeck } = await import('../../src/Application/Racing/Garage/rearDeck.ts');

const WIDTH = 1.9;
const LENGTH = 4.6;
// a flat boot lid whose trailing edge is the back of the car
const lid = (x, z) =>
    Math.abs(x) < WIDTH / 2 && z > -LENGTH / 2 && z < LENGTH / 2 ? 1 : null;

const ducktail = () => {
    const deck = measureDeck(lid, () => null, 0, WIDTH / 2, -LENGTH / 2);
    const { children } = buildKit('ducktail', deck);
    assert.equal(children.length, 1);
    return children[0].geometry;
};

const triangles = (geometry) => {
    const position = geometry.getAttribute('position');
    const count = geometry.index ? geometry.index.count : position.count;
    const at = (i) =>
        new THREE.Vector3().fromBufferAttribute(
            position,
            geometry.index ? geometry.index.getX(i) : i
        );
    return Array.from({ length: count / 3 }, (_, i) => [
        at(i * 3),
        at(i * 3 + 1),
        at(i * 3 + 2),
    ]);
};

test('neighbouring ducktail faces are wound the same way', () => {
    const name = (v) => v.toArray().map((n) => n.toFixed(6)).join();
    const edges = new Map();
    for (const corners of triangles(ducktail()))
        corners.forEach((from, i) => {
            const key = `${name(from)}>${name(corners[(i + 1) % 3])}`;
            edges.set(key, (edges.get(key) || 0) + 1);
        });
    for (const [key, uses] of edges) {
        assert.equal(uses, 1, `${key} used ${uses} times`);
        const [from, to] = key.split('>');
        assert.ok(edges.has(`${to}>${from}`), `${key} has no neighbour`);
    }
});

test('the ducktail ends face away from the car', () => {
    const faces = triangles(ducktail());
    const xs = faces.flat().map((v) => v.x);
    for (const [end, side] of [
        [Math.min(...xs), -1],
        [Math.max(...xs), 1],
    ]) {
        const cap = faces.filter((f) => f.every((v) => Math.abs(v.x - end) < 1e-6));
        assert.ok(cap.length > 3, `no cap at x ${end}`);
        // summed, so a sliver in the concave profile doesn't decide it
        const area = cap.reduce(
            (sum, [a, b, c]) =>
                sum + b.clone().sub(a).cross(c.clone().sub(a)).x / 2,
            0
        );
        assert.ok(area * side > 0, `the cap at x ${end} faces in`);
    }
});
