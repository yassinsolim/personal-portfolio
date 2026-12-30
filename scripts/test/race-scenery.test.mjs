// scenery where the lap needs it: trees all the way round, bridge parapets
// right behind the armco on both sides, fences and landmarks on the ground as
// it's drawn
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadTrack, buildTerrain, THREE } from './race-world.mjs';
import { SurfaceField, meshesUnder } from './terrain-clearance.mjs';

const visuals = '../../src/Application/Racing/Visuals';
const track = await loadTrack();
const { default: RaceForest } = await import(`${visuals}/RaceForest.ts`);
const { default: RaceTrackside } = await import(`${visuals}/RaceTrackside.ts`);
const { default: RaceTracksideExtras } = await import(`${visuals}/RaceTracksideExtras.ts`);

test('the low tier has trees all the way round the lap', async () => {
    const terrain = await buildTerrain('low');
    const chunks = RaceForest.prototype.placeTrees.call({}, track, terrain, 8000);
    const bare = chunks.flatMap((trees, i) => (trees.length ? [] : [i]));
    assert.deepEqual(bare, [], 'chunks of the lap without a tree');
});

test('bridge parapets stand just behind the verge on their own side', () => {
    const root = new THREE.Group();
    const trackside = Object.assign(Object.create(RaceTrackside.prototype), { track, root });
    trackside.buildTrackBridges();
    const position = root.getObjectByName('race-track-bridges').geometry.getAttribute('position');
    const frame = track.createFrame();
    // the walls come first, four points a ring, the first two on the inside
    let rings = 0;
    for (const span of track.spans) {
        const steps = Math.max(2, Math.ceil((span.end - span.start + 8) / 1.5));
        rings += (steps + 1) * 2;
    }
    const off = [];
    for (let ring = 0; ring < rings; ring++) {
        const x = position.getX(ring * 4);
        const z = position.getZ(ring * 4);
        track.queryFrame(x, z, frame, -1);
        const verge = frame.lateral >= 0 ? frame.barrierLeft : frame.barrierRight;
        const gap = Math.abs(frame.lateral) - verge;
        // the verge is read at the nearest of its samples, a little off the
        // parapet's own
        if (Math.abs(gap - 0.15) > 0.5) off.push(+gap.toFixed(2));
    }
    assert.deepEqual(off, [], 'meters from the verge to the parapet');
});

test('fences stand on the ground as drawn', async () => {
    const terrain = await buildTerrain('high');
    const ground = new SurfaceField(meshesUnder(terrain.root));
    const root = new THREE.Group();
    const extras = Object.assign(Object.create(RaceTracksideExtras.prototype), { root, fenceCells: [] });
    extras.buildFences(track, terrain);
    root.updateMatrixWorld(true);
    // the foot of the fence at each station
    const feet = new Map();
    const v = new THREE.Vector3();
    for (const mesh of meshesUnder(root).filter((m) => !/posts/.test(m.name))) {
        const position = mesh.geometry.getAttribute('position');
        for (let i = 0; i < position.count; i++) {
            v.fromBufferAttribute(position, i).applyMatrix4(mesh.matrixWorld);
            const key = `${v.x.toFixed(2)},${v.z.toFixed(2)}`;
            const foot = feet.get(key);
            if (!foot || v.y < foot.y) feet.set(key, v.clone());
        }
    }
    assert.ok(feet.size > 1000, 'expected fences');
    const hit = { y: -Infinity, mesh: null };
    const off = [];
    for (const foot of feet.values()) {
        ground.heightAt(foot.x, foot.z, hit);
        const gap = foot.y - hit.y;
        if (Math.abs(gap) > 0.3) off.push(gap);
    }
    // the fence crosses one bridge, where the drawn ground is below the deck
    assert.ok(off.length <= 2 && off.every((gap) => gap > 3), `${off.length} stations off the ground`);
});
