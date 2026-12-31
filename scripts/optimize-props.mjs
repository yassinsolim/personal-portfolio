// usage: node scripts/optimize-props.mjs [--src models-src] [--out static] [thor|pctower|officechair|quest3|simrig|room ...]
// reads the self-made props (scripts/blender/build-*.py) from --src and writes
// their web glbs to --out
// every plain material of a prop becomes one: its colors, metalness, roughness
// and so on go into a small palette texture, so the prop draws in a few calls
// and still looks the same. what the app looks up by name, textured materials
// and glass stay on their own. the merged material lists what it holds in
// extras.parts.
// "room" takes the baked chair and pc out of --out's room_v2 glbs (Room.ts puts
// the detailed ones there); run it again after scripts/room/pack-room.mjs
import fs from 'node:fs/promises';
import path from 'node:path';
import { NodeIO, TextureInfo } from '@gltf-transform/core';
import {
    ALL_EXTENSIONS,
    KHRMaterialsClearcoat,
    KHRMaterialsEmissiveStrength,
    KHRMaterialsSpecular,
} from '@gltf-transform/extensions';
import {
    compactPrimitive,
    dedup,
    draco,
    joinPrimitives,
    prune,
    textureCompress,
    weldPrimitive,
} from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';

// what simplifying may do on top of moving the surface: turn a normal, shift
// the baked ao (0..1) or a texture (repeats)
const TOLERANCE = { normal: 0.01, ao: 0.001, uv: 0.003 };

// error: how far simplifying may move the surface (meters). it follows from
// how close the camera gets, about half a pixel. a coarser copy for phones
// lost logos and round edges in every prop, so there is none
const PROPS = [
    {
        id: 'thor',
        modelPath: 'models/Props/ayn_thor.glb',
        merged: 'thor-shell',
        // glows on its own, Thor.ts
        separate: ['thor-led'],
        error: 0.00006,
    },
    {
        id: 'pctower',
        modelPath: 'models/Props/pc_tower.glb',
        merged: 'pc-gpu-body',
        // see-through and hover light, Room.ts
        separate: ['pc-glass-edge', 'pc-led'],
        error: 0.0003,
    },
    {
        id: 'officechair',
        modelPath: 'models/Props/office_chair.glb',
        merged: 'chair-nylon',
        separate: [],
        error: 0.0004,
    },
    {
        id: 'quest3',
        modelPath: 'models/Props/quest3.glb',
        merged: 'q3-white',
        separate: [],
        // the infinity logo breaks up into facets past this
        error: 0.00005,
    },
    {
        id: 'simrig',
        modelPath: 'models/SimRig/sim_rig.glb',
        merged: 'rig-frame',
        // glows on hover, SimRig.ts
        separate: ['rig-blue'],
        error: 0.0004,
    },
];
const ROOM = { id: 'room', files: ['room_v2.glb', 'room_v2.low.glb'] };
const ROOM_REPLACED = ['room_chair', 'room_pc'];

const args = process.argv.slice(2);
const readFlag = (flag, fallback) => {
    const index = args.indexOf(flag);
    if (index < 0) return fallback;
    const value = args[index + 1];
    args.splice(index, 2);
    return value;
};
const srcRoot = readFlag('--src', 'models-src');
const outRoot = readFlag('--out', 'static');
const wanted = (id) => !args.length || args.includes(id);

const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'draco3d.encoder': await draco3d.createEncoderModule(),
    });
await MeshoptSimplifier.ready;

const DRACO = {
    method: 'edgebreaker',
    quantizePosition: 16,
    quantizeNormal: 12,
    quantizeTexcoord: 14,
    quantizeColor: 8,
    quantizeGeneric: 12,
};

const listPrimitives = (document) =>
    document
        .getRoot()
        .listMeshes()
        .flatMap((mesh) => mesh.listPrimitives());

const countTriangles = (document) =>
    listPrimitives(document).reduce(
        (sum, prim) => sum + prim.getIndices().getCount() / 3,
        0
    );

const isTextured = (material) =>
    Boolean(material.getBaseColorTexture() || material.getNormalTexture());

// uvs nothing samples only keep the vertices apart
const dropUnusedUvs = (document) => {
    for (const prim of listPrimitives(document)) {
        prim.setAttribute('TEXCOORD_1', null);
        if (!isTextured(prim.getMaterial())) prim.setAttribute('TEXCOORD_0', null);
    }
};

const toByte = (value) => Math.round(Math.min(1, Math.max(0, value)) * 255);
const toSrgbByte = (value) =>
    toByte(value <= 0.0031308 ? value * 12.92 : 1.055 * value ** (1 / 2.4) - 0.055);

// what one material adds to the palette, in linear factors
const readSwatch = (material) => {
    const strength = material.getExtension('KHR_materials_emissive_strength');
    const specular = material.getExtension('KHR_materials_specular');
    const clearcoat = material.getExtension('KHR_materials_clearcoat');
    return {
        color: material.getBaseColorFactor().slice(0, 3),
        metalness: material.getMetallicFactor(),
        roughness: material.getRoughnessFactor(),
        emissive: material
            .getEmissiveFactor()
            .map((value) => value * (strength ? strength.getEmissiveStrength() : 1)),
        specular: specular ? specular.getSpecularFactor() : 1,
        clearcoat: clearcoat ? clearcoat.getClearcoatFactor() : 0,
        clearcoatRoughness: clearcoat ? clearcoat.getClearcoatRoughnessFactor() : 0,
    };
};

// one row of pixels, one pixel per material, read without filtering
const paletteTexture = async (document, name, swatches, toPixel) => {
    const pixels = Buffer.from(swatches.flatMap(toPixel));
    const channels = pixels.length / swatches.length;
    const image = await sharp(pixels, {
        raw: { width: swatches.length, height: 1, channels },
    })
        .png()
        .toBuffer();
    return document.createTexture(name).setImage(image).setMimeType('image/png');
};

const readPlain = (info) =>
    info
        .setMinFilter(TextureInfo.MinFilter.NEAREST)
        .setMagFilter(TextureInfo.MagFilter.NEAREST)
        .setWrapS(TextureInfo.WrapMode.CLAMP_TO_EDGE)
        .setWrapT(TextureInfo.WrapMode.CLAMP_TO_EDGE);

const createPaletteMaterial = async (document, name, materials) => {
    const swatches = materials.map(readSwatch);
    const material = document
        .createMaterial(name)
        .setDoubleSided(true)
        .setMetallicFactor(1)
        .setRoughnessFactor(1)
        .setExtras({ parts: materials.map((part) => part.getName()) });
    material
        .setBaseColorTexture(
            await paletteTexture(document, `${name}-color`, swatches, (swatch) =>
                swatch.color.map(toSrgbByte)
            )
        )
        .setMetallicRoughnessTexture(
            await paletteTexture(document, `${name}-metal-rough`, swatches, (swatch) => [
                0,
                toByte(swatch.roughness),
                toByte(swatch.metalness),
            ])
        );
    readPlain(material.getBaseColorTextureInfo());
    readPlain(material.getMetallicRoughnessTextureInfo());

    const brightest = Math.max(...swatches.flatMap((swatch) => swatch.emissive));
    if (brightest > 0) {
        // the palette holds 0..1, the brightest part sets the strength
        material
            .setEmissiveFactor([1, 1, 1])
            .setEmissiveTexture(
                await paletteTexture(document, `${name}-glow`, swatches, (swatch) =>
                    swatch.emissive.map((value) => toSrgbByte(value / brightest))
                )
            )
            .setExtension(
                'KHR_materials_emissive_strength',
                document
                    .createExtension(KHRMaterialsEmissiveStrength)
                    .createEmissiveStrength()
                    .setEmissiveStrength(brightest)
            );
        readPlain(material.getEmissiveTextureInfo());
    }

    if (swatches.some((swatch) => swatch.clearcoat > 0 || swatch.specular < 1)) {
        // each factor reads its own channel, so they share one texture
        const coat = await paletteTexture(document, `${name}-coat`, swatches, (swatch) => [
            toByte(swatch.clearcoat),
            toByte(swatch.clearcoatRoughness),
            0,
            toByte(swatch.specular),
        ]);
        const specular = document
            .createExtension(KHRMaterialsSpecular)
            .createSpecular()
            .setSpecularTexture(coat);
        const clearcoat = document
            .createExtension(KHRMaterialsClearcoat)
            .createClearcoat()
            .setClearcoatFactor(1)
            .setClearcoatTexture(coat)
            .setClearcoatRoughnessFactor(1)
            .setClearcoatRoughnessTexture(coat);
        readPlain(specular.getSpecularTextureInfo());
        readPlain(clearcoat.getClearcoatTextureInfo());
        readPlain(clearcoat.getClearcoatRoughnessTextureInfo());
        material
            .setExtension('KHR_materials_specular', specular)
            .setExtension('KHR_materials_clearcoat', clearcoat);
    }
    return material;
};

const mergeMaterials = async (document, name, separate) => {
    const root = document.getRoot();
    const parts = root
        .listMaterials()
        .filter(
            (material) =>
                material.getAlphaMode() === 'OPAQUE' &&
                !isTextured(material) &&
                !separate.includes(material.getName())
        );
    const merged = await createPaletteMaterial(document, name, parts);
    for (const mesh of root.listMeshes()) {
        const prims = mesh
            .listPrimitives()
            .filter((prim) => parts.includes(prim.getMaterial()));
        if (!prims.length) continue;
        for (const prim of prims) {
            const count = prim.getAttribute('POSITION').getCount();
            const u = (parts.indexOf(prim.getMaterial()) + 0.5) / parts.length;
            const uvs = new Float32Array(count * 2).fill(0.5);
            for (let i = 0; i < count; i++) uvs[i * 2] = u;
            prim.setAttribute(
                'TEXCOORD_0',
                document
                    .createAccessor()
                    .setType('VEC2')
                    .setArray(uvs)
                    .setBuffer(root.listBuffers()[0])
            ).setMaterial(merged);
        }
        const joined = joinPrimitives(prims);
        prims.forEach((prim) => prim.dispose());
        mesh.addPrimitive(joined);
    }
};

const readFloats = (accessor) => {
    const size = accessor.getElementSize();
    const floats = new Float32Array(accessor.getCount() * size);
    for (let i = 0; i < accessor.getCount(); i++) {
        floats.set(accessor.getElement(i, []), i * size);
    }
    return floats;
};

// materials of one mesh meet at shared edges and stay closed there: the
// palette uvs split those vertices, and meshoptimizer keeps such seams together
const simplify = (prim, error) => {
    const { normal, ao, uv } = TOLERANCE;
    const indices = new Uint32Array(prim.getIndices().getArray());
    const positions = readFloats(prim.getAttribute('POSITION'));
    const normals = readFloats(prim.getAttribute('NORMAL'));
    const color = prim.getAttribute('COLOR_0');
    const coords = prim.getAttribute('TEXCOORD_0');
    const count = positions.length / 3;
    const attributes = new Float32Array(count * 6);
    for (let i = 0; i < count; i++) {
        attributes.set(normals.subarray(i * 3, i * 3 + 3), i * 6);
        if (color) attributes[i * 6 + 3] = color.getElement(i, [])[1];
        if (coords) attributes.set(coords.getElement(i, []), i * 6 + 4);
    }
    // meshoptimizer adds the weighted differences to the distance, both
    // relative to the mesh's extent
    const relative = error / MeshoptSimplifier.getScale(positions, 3);
    const [result] = MeshoptSimplifier.simplifyWithAttributes(
        indices,
        positions,
        3,
        attributes,
        6,
        [normal, normal, normal, ao, uv, uv].map((tolerance) => relative / tolerance),
        null,
        0,
        relative
    );
    prim.getIndices().setArray(result);
    compactPrimitive(prim);
};

const kb = (bytes) => `${(bytes / 1e3).toFixed(0)} KB`;

const write = async (document, file, note, keepAttributes = false) => {
    await document.transform(
        prune({ keepLeaves: true, keepExtras: true, keepAttributes }),
        draco(DRACO)
    );
    await fs.mkdir(path.dirname(file), { recursive: true });
    await io.write(file, document);
    const { size } = await fs.stat(file);
    console.log(
        `${path.basename(file)}: ${kb(size)}, ${Math.round(countTriangles(document))} triangles, ` +
            `${listPrimitives(document).length} primitives${note}`
    );
};

for (const prop of PROPS.filter(({ id }) => wanted(id))) {
    const document = await io.read(path.join(srcRoot, prop.modelPath));
    const before = countTriangles(document);
    dropUnusedUvs(document);
    // before the palettes exist: those are a few exact pixels, webp would
    // change their colors
    await document.transform(
        dedup({ propertyTypes: ['Texture'] }),
        textureCompress({
            encoder: sharp,
            targetFormat: 'webp',
            quality: 85,
            slots: /^(?!normalTexture$)/,
        }),
        textureCompress({
            encoder: sharp,
            targetFormat: 'webp',
            quality: 95,
            slots: /^normalTexture$/,
        })
    );
    await mergeMaterials(document, prop.merged, prop.separate);
    for (const prim of listPrimitives(document)) {
        weldPrimitive(prim);
        simplify(prim, prop.error);
    }
    await write(
        document,
        path.join(outRoot, prop.modelPath),
        ` (from ${Math.round(before)} triangles)`
    );
}

if (wanted(ROOM.id)) {
    for (const name of ROOM.files) {
        const file = path.join(outRoot, 'models/Room', name);
        const document = await io.read(file);
        const nodes = document.getRoot().listNodes();
        const props = nodes.find((node) => node.getName() === 'room_props');
        const replaced = nodes.filter((node) => ROOM_REPLACED.includes(node.getName()));
        for (const node of replaced) {
            // the anchors stay where they are in the world
            for (const child of node.listChildren()) {
                if (/^anchor_|_spot$/.test(child.getName())) props.addChild(child);
                else child.dispose();
            }
            node.dispose();
        }
        // the screens keep their unused uvs, check-room.mjs checks them
        await write(document, file, ` (${replaced.length} groups removed)`, true);
    }
}
