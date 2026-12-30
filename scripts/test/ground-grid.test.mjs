// the ground lookup against the raycaster it stands in for: same height and
// normal everywhere, on the ring's own collider and on roads that cross
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

const THREE = await import('three');
const { GroundGrid, createGroundHit } = await import(
    '../../src/Application/Racing/Track/GroundGrid.ts'
);
const { buildDriftParkData } = await import(
    '../../src/Application/Racing/Track/driftPark.ts'
);

let seed = 7;
const random = () => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed / 2147483648;
};

const raycaster = new THREE.Raycaster();
const down = new THREE.Vector3(0, -1, 0);
const cast = (collider, x, y, z, reach) => {
    raycaster.layers.enableAll();
    raycaster.far = reach;
    raycaster.set(new THREE.Vector3(x, y, z), down);
    const hit = raycaster.intersectObject(collider, true)[0];
    if (!hit) return null;
    return { y: hit.point.y, normal: hit.face.normal.clone().transformDirection(hit.object.matrixWorld) };
};

const compare = (collider, points) => {
    const grid = new GroundGrid(collider);
    const hit = createGroundHit();
    let hits = 0;
    for (const [x, y, z, reach] of points) {
        const expected = cast(collider, x, y, z, reach);
        const actual = grid.cast(x, y, z, reach, hit);
        assert.equal(Boolean(actual), Boolean(expected), `hit at ${x}, ${y}, ${z}`);
        if (!expected) continue;
        hits++;
        assert.ok(Math.abs(actual.point.y - expected.y) < 1e-3, `${actual.point.y} != ${expected.y}`);
        assert.ok(actual.normal.distanceTo(expected.normal) < 1e-3);
    }
    return hits;
};

test('the ground grid answers like a raycast on a track', async () => {
    globalThis.__testApplication = {
        resources: { items: { json: {} } },
        scene: new THREE.Scene(),
        renderer: null,
        time: { elapsed: 0, delta: 16 },
    };
    const { default: Track } = await import(
        '../../src/Application/Racing/Track/NordschleifeTrack.ts'
    );
    const track = new Track(globalThis.__testApplication.scene, false, buildDriftParkData());
    track.root.updateMatrixWorld(true);
    const points = [];
    for (let i = 0; i < 400; i++) {
        const p = track.getCurve().getPointAt(random());
        points.push([p.x + (random() - 0.5) * 60, p.y + 300, p.z + (random() - 0.5) * 60, 1200]);
    }
    assert.ok(compare(track.colliderMesh, points) > 150);
});

test('the ground grid keeps crossing roads, moved meshes and the reach apart', () => {
    const collider = new THREE.Group();
    const road = (width, length, x, y, z, tilt, turn) => {
        const geometry = new THREE.PlaneGeometry(width, length, 6, 30).rotateX(-Math.PI / 2);
        const mesh = new THREE.Mesh(geometry, new THREE.MeshBasicMaterial());
        mesh.position.set(x, y, z);
        mesh.rotation.set(tilt, turn, 0);
        collider.add(mesh);
    };
    road(14, 200, 0, 0, 0, 0.05, 0.3);
    road(14, 200, 3, 9, 5, -0.04, 1.7);
    // a ceiling: faces down, a ray from above goes through
    road(60, 60, 0, 14, 0, Math.PI, 0);
    collider.position.set(500, 20, -300);
    collider.updateMatrixWorld(true);
    const points = [];
    for (let i = 0; i < 1500; i++)
        points.push([
            500 + (random() - 0.5) * 60,
            // over both, between them, or under both
            20 + [40, 5, -20][i % 3],
            -300 + (random() - 0.5) * 60,
            i % 2 ? 1000 : 24,
        ]);
    assert.ok(compare(collider, points) > 200);
});
