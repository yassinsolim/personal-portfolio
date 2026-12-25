// the white phanteks nv5 pc tower model and thor screen binding:
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import draco3d from 'draco3dgltf';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import { getBounds } from '@gltf-transform/functions';

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
});

const pcFile = new URL('../../static/models/Props/pc_tower.glb', import.meta.url);
const pcBytes = await fs.readFile(pcFile);
const pcDoc = await io.readBinary(new Uint8Array(pcBytes));
const pcRoot = pcDoc.getRoot();
const pcBounds = getBounds(pcRoot.listScenes()[0]);

test('the pc tower glb stays under 450 KB and matches room_pc footprint on the floor', () => {
    assert.ok(pcBytes.length < 450 * 1024, `size ${pcBytes.length} bytes`);
    assert.ok(Math.abs(pcBounds.min[1]) < 0.003, `lowest point ${pcBounds.min[1]}`);
    const size = pcBounds.max.map((value, i) => value - pcBounds.min[i]);
    assert.ok(Math.abs(size[0] - 0.239) < 0.01, `width ${size[0]}`);
    assert.ok(Math.abs(size[1] - 0.477) < 0.01, `height ${size[1]}`);
    assert.ok(Math.abs(size[2] - 0.528) < 0.01, `depth ${size[2]}`);
});

test('the pc tower keeps glass, hover-lit led materials and baked AO vertex colors', () => {
    const materials = new Set();
    let hasBodyAo = false;
    pcRoot.listMeshes().forEach((mesh) =>
        mesh.listPrimitives().forEach((primitive) => {
            const mat = primitive.getMaterial()?.getName();
            if (mat) materials.add(mat);
            if (mesh.getName() === 'pc-body' && primitive.getAttribute('COLOR_0')) {
                hasBodyAo = true;
            }
        })
    );
    assert.ok(materials.has('pc-glass'), 'missing pc-glass material');
    assert.ok(materials.has('pc-led'), 'missing pc-led material');
    assert.ok(materials.has('pc-gpu-body'), 'missing RTX 5080 shroud material');
    assert.ok(hasBodyAo, 'missing baked AO vertex colors on pc-body');
});

test('ayn_thor.glb exposes both display meshes matching Thor.ts screen lookup', async () => {
    const thorFile = new URL('../../static/models/Props/ayn_thor.glb', import.meta.url);
    const thorDoc = await io.readBinary(new Uint8Array(await fs.readFile(thorFile)));
    const found = new Set();
    for (const node of thorDoc.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const matName = mesh.listPrimitives()[0]?.getMaterial()?.getName() || '';
        const match = /^thor[-_]screen[-_](top|bottom)/.exec(mesh.getName() || matName);
        if (match) found.add(match[1]);
    }
    assert.deepEqual([...found].sort(), ['bottom', 'top']);
});
