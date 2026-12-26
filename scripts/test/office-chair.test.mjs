// the ergonomic mesh desk office chair (scripts/blender/build-office-chair.py)
// and its Room.ts mounting at room_chair's exact position, floor contact & yaw:
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import draco3d from 'draco3dgltf';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';
import './dom-shim.mjs';
import './ts-hooks.mjs';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
});

const chairFile = new URL('../../static/models/Props/office_chair.glb', import.meta.url);
const chairBytes = await fs.readFile(chairFile);
const chairDoc = await io.readBinary(new Uint8Array(chairBytes));
const chairRoot = chairDoc.getRoot();
const chairBounds = getBounds(chairRoot.listScenes()[0]);

test('the office chair glb stays under 300 KB with exact floor contact and realistic dimensions', () => {
    assert.ok(chairBytes.length < 300 * 1024, `size ${chairBytes.length} bytes`);
    assert.ok(Math.abs(chairBounds.min[1]) < 0.002, `lowest caster point ${chairBounds.min[1]}`);
    const size = chairBounds.max.map((value, i) => value - chairBounds.min[i]);
    // 5-star base diameter (~0.62 m) and flipped-up armrests (~0.57 m)
    assert.ok(size[0] > 0.54 && size[0] < 0.72, `width ${size[0]}`);
    // mid-back ergonomic mesh backrest top (~1.01 m)
    assert.ok(size[1] > 0.96 && size[1] < 1.08, `height ${size[1]}`);
    // base + reclined backrest depth (~0.63 m)
    assert.ok(size[2] > 0.55 && size[2] < 0.72, `depth ${size[2]}`);
});

test('the office chair preserves woven mesh materials, translucent backrest alpha, and baked AO', () => {
    const materials = new Map();
    let hasBodyAo = false;
    let triangles = 0;
    chairRoot.listMeshes().forEach((mesh) =>
        mesh.listPrimitives().forEach((primitive) => {
            const mat = primitive.getMaterial();
            if (mat) materials.set(mat.getName(), mat);
            if (mesh.getName() === 'chair-body' && primitive.getAttribute('COLOR_0')) {
                hasBodyAo = true;
            }
            const idx = primitive.getIndices();
            triangles += (idx ? idx.getCount() : primitive.getAttribute('POSITION').getCount()) / 3;
        })
    );
    assert.ok(triangles > 10000 && triangles < 60000, `triangles ${triangles}`);
    assert.ok(materials.has('chair-nylon'), 'missing chair-nylon material');
    assert.ok(materials.has('chair-seat-mesh'), 'missing chair-seat-mesh material');
    assert.ok(materials.has('chair-back-mesh'), 'missing chair-back-mesh material');
    // merged into the frame's material by optimize-props.mjs
    assert.ok(materials.get('chair-nylon').getExtras().parts?.includes('chair-lumbar-pad'));
    const backMeshMat = materials.get('chair-back-mesh');
    assert.equal(backMeshMat.getAlphaMode(), 'BLEND', 'backrest mesh must use BLEND alpha');
    assert.ok(backMeshMat.getBaseColorTexture(), 'backrest mesh must carry woven alpha texture');
    assert.ok(hasBodyAo, 'missing baked AO vertex colors on chair-body');
});

test('Room.mountOfficeChair replaces low-poly room_chair at exact world pose and preserves group membership', async () => {
    const { FLOOR_Y, UNITS_PER_METRE } = await import('../../src/Application/World/screens/layout.ts');
    const { default: Room } = await import('../../src/Application/World/Room.ts');

    const scene = new THREE.Scene();
    const roomRoot = new THREE.Group();
    const oldChair = new THREE.Group();
    oldChair.name = 'room_chair';
    oldChair.add(new THREE.Mesh(new THREE.BoxGeometry(10, 10, 10)));
    roomRoot.add(oldChair);

    const chairScene = new THREE.Group();
    const bodyMesh = new THREE.Mesh(
        new THREE.BoxGeometry(0.5, 1.0, 0.5),
        new THREE.MeshStandardMaterial({ name: 'chair-nylon' })
    );
    const backMeshMat = new THREE.MeshStandardMaterial({ name: 'chair-back-mesh' });
    const backMesh = new THREE.Mesh(new THREE.PlaneGeometry(0.4, 0.4), backMeshMat);
    chairScene.add(bodyMesh, backMesh);

    const envMap = new THREE.CubeTexture();
    globalThis.__testApplication = {
        scene,
        renderer: { instance: { capabilities: { getMaxAnisotropy: () => 8 } } },
        resources: {
            items: {
                gltfModel: {
                    roomModel: { scene: roomRoot },
                    officeChairModel: { scene: chairScene },
                },
                cubeTexture: { environmentMapTexture: envMap },
            },
        },
    };

    const room = new Room();
    const mounted = scene.getObjectByName('room_chair');
    assert.ok(mounted, 'room_chair should be mounted in scene');
    assert.notEqual(mounted, oldChair, 'old baked room_chair should be replaced');
    assert.equal(oldChair.visible, false);
    assert.ok(room.groups.includes(mounted), 'room_chair must stay in room.groups for race hiding & obstacle boxes');
    assert.ok(!room.groups.includes(oldChair), 'old room_chair must not remain in room.groups');

    assert.ok(Math.abs(mounted.position.x - 0.22 * UNITS_PER_METRE) < 1e-3);
    assert.equal(mounted.position.y, FLOOR_Y);
    assert.ok(Math.abs(mounted.position.z - 1.28 * UNITS_PER_METRE) < 1e-3);
    assert.ok(Math.abs(mounted.rotation.y - THREE.MathUtils.degToRad(-32)) < 1e-6);
    assert.ok(Math.abs(mounted.scale.x - UNITS_PER_METRE) < 1e-3);

    assert.equal(backMeshMat.transparent, true);
    assert.equal(backMeshMat.side, THREE.DoubleSide);
    assert.equal(backMeshMat.depthWrite, false);
    assert.equal(backMeshMat.envMap, envMap);
    assert.equal(backMesh.renderOrder, 1);
});
