// the garage's rear wings on all 21 cars: each stands in the car's lid with no
// gap under it, stays on the lid and clear of the glass, and nothing of it is
// buried in the body. measured against the body's own triangles, not the
// height map the wings are shaped from
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildCar, carOptions } from './race-cars.mjs';

const { applyCarLook, deckOf } = await import('../../src/Application/Racing/Garage/carLook.ts');
const { FACTORY_WINGS } = await import('../../src/Application/Racing/Garage/factoryWing.ts');
const { SPOILER_IDS, STOCK_LOOK } = await import('../../src/Application/Racing/Garage/garage.ts');

const KITS = SPOILER_IDS.filter((id) => id !== 'none');
const CELL = 0.05;

// the triangles over the back of the car by where they lie, in the car's frame
const skyline = (model, zMax, wanted) => {
    const cells = new Map();
    const toCar = model.parent.matrixWorld.clone().invert();
    const wheels = (model.userData.raceWheelMeta || []).map(({ objectName }) =>
        model.getObjectByName(objectName)
    );
    const visit = (node) => {
        if (!node.visible || node.userData.garageKit || node.userData.raceHub) return;
        if (wheels.includes(node) || /shadow/i.test(node.name)) return;
        const position = node.isMesh && node.geometry.attributes.position;
        if (position && !Array.isArray(node.material) && wanted(node.material)) {
            const matrix = toCar.clone().multiply(node.matrixWorld);
            const at = new Float32Array(position.count * 3);
            const v = new THREE.Vector3();
            for (let i = 0; i < position.count; i++)
                v.fromBufferAttribute(position, i).applyMatrix4(matrix).toArray(at, i * 3);
            const index = node.geometry.index;
            const count = index ? index.count : position.count;
            for (let i = 0; i + 2 < count; i += 3) {
                const t = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k) * 3);
                const xs = t.map((k) => at[k]);
                const zs = t.map((k) => at[k + 2]);
                if (Math.min(...zs) > zMax) continue;
                const triangle = t.map((k) => [at[k], at[k + 1], at[k + 2]]);
                for (let x = Math.floor(Math.min(...xs) / CELL); x <= Math.floor(Math.max(...xs) / CELL); x++)
                    for (let z = Math.floor(Math.min(...zs) / CELL); z <= Math.floor(Math.max(...zs) / CELL); z++) {
                        const key = `${x},${z}`;
                        if (!cells.has(key)) cells.set(key, []);
                        cells.get(key).push(triangle);
                    }
            }
        }
        node.children.forEach(visit);
    };
    visit(model);
    // the highest surface straight down at (x, z)
    return (x, z) => {
        let top = -Infinity;
        for (const [a, b, c] of cells.get(`${Math.floor(x / CELL)},${Math.floor(z / CELL)}`) || []) {
            const d = (b[2] - c[2]) * (a[0] - c[0]) + (c[0] - b[0]) * (a[2] - c[2]);
            if (Math.abs(d) < 1e-12) continue;
            const u = ((b[2] - c[2]) * (x - c[0]) + (c[0] - b[0]) * (z - c[2])) / d;
            const w = ((c[2] - a[2]) * (x - c[0]) + (a[0] - c[0]) * (z - c[2])) / d;
            if (u < -1e-6 || w < -1e-6 || u + w > 1 + 1e-6) continue;
            top = Math.max(top, u * a[1] + w * b[1] + (1 - u - w) * c[1]);
        }
        return top;
    };
};

// a kit's loose pieces, each a list of points in the car's frame
const piecesOf = (kit, toCar) => {
    const pieces = [];
    kit.traverse((mesh) => {
        if (!mesh.isMesh) return;
        const position = mesh.geometry.attributes.position;
        const index = mesh.geometry.index;
        const matrix = toCar.clone().multiply(mesh.matrixWorld);
        const ids = new Map();
        const points = [];
        const root = [];
        const find = (i) => {
            while (root[i] !== i) i = root[i] = root[root[i]];
            return i;
        };
        const vertex = Array.from({ length: position.count }, (_, i) => {
            const v = new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix);
            const key = v.toArray().map((n) => Math.round(n * 1e4)).join();
            if (!ids.has(key)) {
                ids.set(key, points.length);
                root.push(points.length);
                points.push(v);
            }
            return ids.get(key);
        });
        const count = index ? index.count : position.count;
        // an index past the last vertex draws from whatever lies behind the
        // buffer: triangles across the whole screen on some cars
        for (let i = 0; index && i < count; i++)
            assert.ok(index.getX(i) < position.count, `${mesh.name} index ${i} is past its vertices`);
        assert.ok(mesh.geometry.attributes.normal.array.every(Number.isFinite), `${mesh.name} normals`);
        for (let i = 0; i < count; i += 3) {
            const [a, b, c] = [0, 1, 2].map((k) => find(vertex[index ? index.getX(i + k) : i + k]));
            root[b] = a;
            root[find(c)] = a;
        }
        const groups = new Map();
        points.forEach((point, i) => {
            const at = find(i);
            if (!groups.has(at)) groups.set(at, []);
            groups.get(at).push(point);
        });
        groups.forEach((group) => pieces.push({ points: group, box: new THREE.Box3().setFromPoints(group) }));
    });
    return pieces;
};

for (const option of carOptions) {
    test(`${option.id}: every rear wing stands on the lid`, async () => {
        const { model } = await buildCar(option);
        const problems = [];
        applyCarLook(model, option.id, { ...STOCK_LOOK, spoiler: 'ducktail' });
        model.parent.updateMatrixWorld(true);
        const deck = deckOf(model);
        assert.ok(deck, 'the car has a lid to measure');
        const ahead = deck.z + 1;
        const body = skyline(model, ahead, (material) => !material.transparent);
        const glass = skyline(model, ahead, (material) => material.transparent);
        const toCar = model.parent.matrixWorld.clone().invert();

        for (const kind of KITS) {
            applyCarLook(model, option.id, { ...STOCK_LOOK, spoiler: kind });
            model.parent.updateMatrixWorld(true);
            const say = (text) => problems.push(`${kind}: ${text}`);
            const kit = model.getObjectByName('garage-kit');
            assert.ok(kit, `${kind} is fitted`);
            const pieces = piecesOf(kit, toCar);
            const whole = pieces.reduce((box, piece) => box.union(piece.box), new THREE.Box3());

            // on the lid: as wide as it, no further back than its edge's own
            // sweep and a hand's width, no further forward than it is clear
            const side = Math.max(deck.x - whole.min.x, whole.max.x - deck.x);
            if (side > deck.half + 0.045) say(`${(side - deck.half).toFixed(3)} m wider than the lid`);
            const rear = Math.min(...Array.from({ length: 20 }, (_, i) => deck.edge((deck.half * i) / 19).z));
            if (whole.min.z < rear - 0.09) say(`${(rear - whole.min.z).toFixed(3)} m past the tail`);
            // the P1's lid is 90 cm between its fins, the narrowest here
            if (whole.max.x - whole.min.x < 0.88) say('narrower than any lid');

            // depth of a point under the body's surface, negative above it
            const depth = (point) => body(point.x, point.z) - point.y;
            let buried = 0;
            let deepest = null;
            let inGlass = 0;
            pieces.forEach(({ points }) =>
                points.forEach((point) => {
                    if (depth(point) > buried) {
                        buried = depth(point);
                        deepest = point;
                    }
                    if (glass(point.x, point.z) > point.y + 0.004 && depth(point) < -0.004) inGlass++;
                })
            );
            if (buried > 0.03) {
                const at = `x ${(deepest.x - deck.x).toFixed(2)}, ${(deepest.z - deck.z).toFixed(2)} ahead of the tail`;
                say(`${(buried * 100).toFixed(1)} cm deep in the body at ${at}`);
            }
            if (inGlass) say(`${inGlass} points under glass or lamp covers`);

            // no gap: what bears on the lid goes into it along its whole length
            if (kind === 'ducktail') {
                const front = new Map();
                pieces[0].points.forEach((point) => {
                    const key = Math.round(point.x * 1000);
                    front.set(key, Math.max(front.get(key) ?? -Infinity, depth(point)));
                });
                const gaps = [...front].filter(([, deepest]) => deepest < 0);
                if (gaps.length)
                    say(`a gap at ${gaps.length} of ${front.size} places along it: ${gaps.map(([x, y]) => `x ${x / 1000} ${(-y * 1000).toFixed(1)} mm`)}`);
            } else {
                // the feet are the flat pieces; the sport wing is one piece
                // and stands on its two ends
                const feet =
                    kind === 'oem'
                        ? [-1, 1].map((end) =>
                              pieces[0].points.filter((p) => end * (p.x - deck.x) > whole.max.x - deck.x - 0.03)
                          )
                        : pieces
                              .filter(({ box }) => box.max.y - box.min.y < 0.11 && box.max.x - box.min.x < 0.08 && box.max.z - box.min.z > 0.08)
                              .map(({ points }) => points);
                if (feet.length !== 2) say(`${feet.length} feet`);
                feet.forEach((points) => {
                    // the deepest point at each place along the foot. the
                    // sport wing's end is its blade turned down, thin and open
                    // to the side: its rim is what comes within reach of the lid
                    if (kind === 'oem') {
                        const length = (all) => Math.max(...all.map(({ z }) => z)) - Math.min(...all.map(({ z }) => z));
                        const rim = points.filter((point) => depth(point) > -0.03);
                        if (!rim.length || length(rim) < length(points) * 0.85) say('an end is lifted off the lid');
                        points = rim;
                    }
                    const columns = new Map();
                    points.forEach((point) => {
                        const at = Math.round(point.z * 100);
                        const key = kind === 'oem' ? at : `${Math.round(point.x * 500)},${at}`;
                        columns.set(key, Math.max(columns.get(key) ?? -Infinity, depth(point)));
                    });
                    const floating = [...columns.values()].filter((deepest) => deepest < 0);
                    if (columns.size < 6) say('a foot barely touches');
                    if (floating.length)
                        say(`a foot is up to ${(-Math.min(...floating) * 1000).toFixed(1)} mm off the lid at ${floating.length}/${columns.size}: ${[...columns].filter(([, y]) => y < 0).map(([key]) => key)}`);
                });
                // and everything else hangs off them
                const held = new Set(pieces.filter(({ points }) => points.some((point) => depth(point) > 0)));
                for (let more = true; more; ) {
                    more = false;
                    pieces.forEach((piece) => {
                        if (held.has(piece) || ![...held].some(({ box }) => box.intersectsBox(piece.box))) return;
                        held.add(piece);
                        more = true;
                    });
                }
                if (held.size !== pieces.length) say(`${pieces.length - held.size} pieces hang loose`);
            }
        }

        // its own wing is off under an aftermarket one and back without it
        const own = [];
        model.traverse((node) => node.userData.factoryWing && own.push(node));
        assert.equal(own.length > 0, option.id in FACTORY_WINGS, 'its factory wing was found');
        assert.ok(own.every((node) => !node.visible));
        applyCarLook(model, option.id, STOCK_LOOK);
        assert.equal(model.getObjectByName('garage-kit'), undefined);
        assert.ok(own.every((node) => node.visible));
        assert.deepEqual(problems, []);
    });
}
