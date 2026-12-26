// usage: node scripts/room/pack-room.mjs [--in ~/Assets/portfolio-room/v2/export] [--out static/models/Room]
//   [--webp-quality 88]
// packs the raw room glbs from scripts/room/export.py for the site, one per tier (room_v2[.low].glb):
// draco geometry, webp atlases. there is no ktx2 twin: it was twice the download.
// the baked materials, the leds and the screens get KHR_materials_unlit (the site draws them with
// MeshBasicMaterial anyway), normals are dropped everywhere except the glass, the glass blends.
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS, KHRMaterialsUnlit } from '@gltf-transform/extensions';
import { draco, textureCompress } from '@gltf-transform/functions';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

const args = process.argv.slice(2);
const opt = (name, fallback) => {
    const i = args.indexOf(name);
    return i >= 0 ? args[i + 1] : fallback;
};
const inDir = path.resolve(opt('--in', path.join(os.homedir(), 'Assets/portfolio-room/v2/export')));
const outDir = path.resolve(opt('--out', 'static/models/Room'));
const webpQuality = Number(opt('--webp-quality', 88));

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
    'draco3d.encoder': await draco3d.createEncoderModule(),
});
const dracoOptions = {
    method: 'edgebreaker',
    quantizePosition: 16,
    quantizeNormal: 12,
    quantizeTexcoord: 14,
    quantizeColor: 8,
    quantizeGeneric: 12,
};
const UNLIT = /^(bake_(setup|pc|shell)|led|screen)$/;

function prepare(doc) {
    const unlit = doc.createExtension(KHRMaterialsUnlit);
    for (const mat of doc.getRoot().listMaterials()) {
        const name = mat.getName();
        if (UNLIT.test(name)) {
            mat.setExtension('KHR_materials_unlit', unlit.createUnlit());
            mat.setMetallicFactor(0).setRoughnessFactor(1);
        }
        if (name === 'glass') mat.setAlphaMode('BLEND').setDoubleSided(true);
    }
    for (const mesh of doc.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
            const mat = prim.getMaterial();
            if (mat && mat.getName() !== 'glass') {
                const normal = prim.getAttribute('NORMAL');
                if (normal) prim.setAttribute('NORMAL', null);
            }
            // only the atlas uvs are used; the screens keep theirs for the site
            if (!mat || /^(led|glass)$/.test(mat.getName())) prim.setAttribute('TEXCOORD_0', null);
        }
    }
    // drop the accessors that were only used by the removed attributes
    for (const acc of doc.getRoot().listAccessors()) {
        if (acc.listParents().every((p) => p.propertyType === 'Root')) acc.dispose();
    }
    return doc;
}

await fs.mkdir(outDir, { recursive: true });
for (const tier of ['', '.low']) {
    const raw = path.join(inDir, `room_v2${tier}.raw.glb`);
    try {
        await fs.access(raw);
    } catch {
        console.log(`skip ${raw} (not exported)`);
        continue;
    }
    const doc = prepare(await io.read(raw));
    await doc.transform(textureCompress({ encoder: sharp, targetFormat: 'webp', quality: webpQuality }), draco(dracoOptions));
    const out = path.join(outDir, `room_v2${tier}.glb`);
    await io.write(out, doc);
    console.log(`room_v2${tier}: ${((await fs.stat(out)).size / 1e3).toFixed(0)} KB`);
}
