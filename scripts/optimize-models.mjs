// usage: node scripts/optimize-models.mjs [--src models-src] [--out static] [--lite|--close] [carId|flipper|simrig|thor|pctower|officechair ...]
// reads the original sketchfab exports from --src and writes web-ready glbs to
// --out at the same relative path, so carOptions model paths stay unchanged.
// --lite and --close read the web glbs instead and write <model>.lite.glb or
// <model>.close.glb next to them: the cars weak gpus load (TIERS below)
import fs from 'node:fs/promises';
import path from 'node:path';
import { NodeIO, PropertyType } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import {
    dedup,
    draco,
    getBounds,
    prune,
    simplifyPrimitive,
    textureCompress,
    weld,
} from '@gltf-transform/functions';
import { MeshoptSimplifier } from 'meshoptimizer';
import draco3d from 'draco3dgltf';
import sharp from 'sharp';
import ts from 'typescript';
import { groupWheels } from './lib/wheel-groups.mjs';

// node 20 can't import .ts files, so strip the types with the compiler the
// app already uses and import the result from a data url
const loadCarOptions = async () => {
    const source = await fs.readFile(
        new URL('../src/Application/carOptions.ts', import.meta.url),
        'utf8'
    );
    const { outputText } = ts.transpileModule(source, {
        compilerOptions: {
            module: ts.ModuleKind.ESNext,
            target: ts.ScriptTarget.ES2020,
        },
    });
    const encoded = Buffer.from(outputText).toString('base64');
    const loaded = await import(`data:text/javascript;base64,${encoded}`);
    return loaded.carOptions;
};

const carOptions = await loadCarOptions();

// max geometric deviation allowed when simplifying, in real world meters
const SIMPLIFY_ERROR_METERS = 0.0003;
const TEXTURE_MAX_SIZE = 1024;

// simplification only runs on materials listed here. exterior stripes and
// decals float <1mm above the paint, so simplifying either layer lets the
// paint poke through. only list parts nothing else is layered on
const simplifyMaterialsByModel = {
    // four drilled discs are 620k of the car's 1.7M triangles
    'mercedes-gt63s-edition-one': ['Brake Disc'],
};

// the amg one loads with the homepage, so it's kept lean: no vertex tangents
// (three works them out per pixel) and small normal maps (they only show on
// grilles, lamps and discs)
const dropTangentsByModel = new Set(['amg-one']);
const normalMaxSizeByModel = { 'amg-one': 256 };

// self-made (scripts/blender/build-*.py), already low poly and baked
const extraModels = [
    {
        id: 'flipper',
        modelPath: 'models/Props/handheld.glb',
        lengthMeters: 0.1003,
        simplifyAll: false,
    },
    {
        id: 'simrig',
        modelPath: 'models/SimRig/sim_rig.glb',
        lengthMeters: 1.45,
        simplifyAll: false,
    },
    {
        id: 'thor',
        modelPath: 'models/Props/ayn_thor.glb',
        lengthMeters: 0.1626,
        simplifyAll: false,
    },
    {
        id: 'pctower',
        modelPath: 'models/Props/pc_tower.glb',
        lengthMeters: 0.528,
        simplifyAll: false,
    },
    {
        id: 'officechair',
        modelPath: 'models/Props/office_chair.glb',
        lengthMeters: 1.02,
        simplifyAll: false,
    },
    {
        id: 'quest3',
        modelPath: 'models/Props/quest3.glb',
        lengthMeters: 0.26,
        simplifyAll: false,
    },
];

const args = process.argv.slice(2);
const readFlag = (flag, fallback) => {
    const index = args.indexOf(flag);
    if (index < 0) return fallback;
    const value = args[index + 1];
    args.splice(index, 2);
    return value;
};
// smaller cars for weak gpus. lite is only seen from the chase camera: a few
// mm of error and small textures, about a fifth of the triangles. close is
// for the garage and the driver's seat, where a mm shows, and only for the
// cars too heavy to show in full there (carOptions closeModel)
const TIERS = {
    lite: { ending: '.lite.glb', errorMeters: 0.01, textureSize: 512 },
    close: { ending: '.close.glb', errorMeters: 0.0008, textureSize: TEXTURE_MAX_SIZE },
};
const readTier = () => {
    const name = Object.keys(TIERS).find((key) => args.includes(`--${key}`));
    if (!name) return null;
    args.splice(args.indexOf(`--${name}`), 1);
    return TIERS[name];
};
const tier = readTier();
const srcRoot = readFlag('--src', tier ? 'static' : 'models-src');
const outRoot = readFlag('--out', 'static');

const models = [
    ...carOptions
        .filter((car) => tier !== TIERS.close || car.closeModel)
        .map((car) => ({
            id: car.id,
            modelPath: car.modelPath,
            lengthMeters: car.lengthMeters,
            simplifyMaterials: simplifyMaterialsByModel[car.id] || [],
            simplifyAll: Boolean(tier),
        })),
    ...(tier ? [] : extraModels),
];
const selected = args.length
    ? models.filter((model) => args.includes(model.id))
    : models;

const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
        'draco3d.encoder': await draco3d.createEncoderModule(),
    });

const TRIANGLES = 4;

const countTriangles = (document) => {
    let triangles = 0;
    for (const mesh of document.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
            if (prim.getMode() !== TRIANGLES) continue;
            const indices = prim.getIndices();
            const count = indices
                ? indices.getCount()
                : prim.getAttribute('POSITION').getCount();
            triangles += count / 3;
        }
    }
    return triangles;
};

const maxScale = (matrix) =>
    Math.max(
        Math.hypot(matrix[0], matrix[1], matrix[2]),
        Math.hypot(matrix[4], matrix[5], matrix[6]),
        Math.hypot(matrix[8], matrix[9], matrix[10])
    );

// the largest world scale among nodes sharing a mesh wins, so the error bound
// holds for every instance
const collectMeshScales = (document) => {
    const meshScales = new Map();
    for (const node of document.getRoot().listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        const scale = maxScale(node.getWorldMatrix());
        meshScales.set(mesh, Math.max(meshScales.get(mesh) || 0, scale));
    }
    return meshScales;
};

const primitiveExtent = (prim) => {
    const position = prim.getAttribute('POSITION');
    if (!position) return 0;
    const min = position.getMin([]);
    const max = position.getMax([]);
    return Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
};

// meshoptimizer's error is relative to each primitive's own extent, so convert
// one absolute budget into a per primitive relative error
const simplifyByAbsoluteError = (
    document,
    errorModelUnits,
    shouldSimplify,
    lockBorder = true
) => {
    for (const [mesh, scale] of collectMeshScales(document)) {
        const prims = mesh
            .listPrimitives()
            .filter(
                (prim) => prim.getMode() === TRIANGLES && shouldSimplify(prim)
            );
        for (const prim of prims) {
            const extent = primitiveExtent(prim);
            if (!scale || !extent) continue;
            simplifyPrimitive(prim, {
                simplifier: MeshoptSimplifier,
                ratio: 0,
                error: errorModelUnits / scale / extent,
                lockBorder,
            });
        }
    }
};

const modelLength = (document) => {
    const scene =
        document.getRoot().getDefaultScene() ||
        document.getRoot().listScenes()[0];
    const { min, max } = getBounds(scene);
    return Math.max(max[0] - min[0], max[1] - min[1], max[2] - min[2]);
};

const formatMb = (bytes) => `${(bytes / 1e6).toFixed(1)} MB`;

// some game rips keep dirt and damage masks in COLOR_0 (alpha 0 throughout);
// three.js would multiply the paint by them. returns how many were dropped
const dropMaskColors = (document) => {
    let dropped = 0;
    for (const mesh of document.getRoot().listMeshes()) {
        for (const prim of mesh.listPrimitives()) {
            const color = prim.getAttribute('COLOR_0');
            if (!color || color.getElementSize() !== 4) continue;
            let opaque = false;
            for (let i = 0; i < color.getCount() && !opaque; i++) {
                opaque = color.getElement(i, [])[3] > 0;
            }
            if (opaque) continue;
            prim.setAttribute('COLOR_0', null);
            dropped += 1;
        }
    }
    return dropped;
};

await MeshoptSimplifier.ready;

for (const model of selected) {
    const input = path.join(srcRoot, model.modelPath);
    const output = path.join(
        outRoot,
        tier ? model.modelPath.replace(/\.glb$/, tier.ending) : model.modelPath
    );
    const textureSize = tier ? tier.textureSize : TEXTURE_MAX_SIZE;
    const normalSize = Math.min(textureSize, normalMaxSizeByModel[model.id] || textureSize);
    const inputBytes = (await fs.stat(input)).size;
    const started = Date.now();

    const document = await io.read(input);
    const trianglesBefore = countTriangles(document);
    // the smaller tiers read the web glb, already grouped
    if (!tier) {
        const masks = dropMaskColors(document);
        if (masks) console.log(`${model.id}: dropped ${masks} vertex colour masks`);
        if (dropTangentsByModel.has(model.id)) {
            for (const mesh of document.getRoot().listMeshes()) {
                for (const prim of mesh.listPrimitives()) prim.setAttribute('TANGENT', null);
            }
        }
        for (const line of groupWheels(document, model.id, model.lengthMeters)) {
            console.log(`${model.id}: ${line}`);
        }
    }
    const unitsPerMeter = modelLength(document) / model.lengthMeters;

    // only textures are deduped. merging meshes would make the four wheels
    // share one geometry, and race mode animates them per corner
    await document.transform(
        dedup({ propertyTypes: [PropertyType.TEXTURE] }),
        prune({ keepLeaves: true, keepExtras: true }),
        weld()
    );
    const simplifyMaterials = new Set(model.simplifyMaterials || []);
    if (model.simplifyAll || simplifyMaterials.size) {
        simplifyByAbsoluteError(
            document,
            (tier ? tier.errorMeters : SIMPLIFY_ERROR_METERS) * unitsPerMeter,
            (prim) =>
                model.simplifyAll ||
                simplifyMaterials.has(prim.getMaterial()?.getName()),
            // car panels are open shells, locked borders keep most of them
            // untouched. the smaller cars accept small seams instead
            !tier
        );
    }
    await document.transform(
        prune({ keepLeaves: true, keepExtras: true }),
        textureCompress({
            encoder: sharp,
            targetFormat: 'webp',
            resize: [textureSize, textureSize],
            slots: /^(?!normalTexture$).*/,
            quality: 85,
        }),
        textureCompress({
            encoder: sharp,
            targetFormat: 'webp',
            resize: [normalSize, normalSize],
            slots: /^normalTexture$/,
            quality: 95,
        }),
        draco({
            method: 'edgebreaker',
            quantizePosition: 16,
            quantizeNormal: 12,
            quantizeTexcoord: 14,
            quantizeColor: 8,
            quantizeGeneric: 12,
        })
    );

    const trianglesAfter = countTriangles(document);
    await fs.mkdir(path.dirname(output), { recursive: true });
    await io.write(output, document);
    const outputBytes = (await fs.stat(output)).size;

    console.log(
        `${model.id}: ${formatMb(inputBytes)} -> ${formatMb(outputBytes)}, ` +
            `${Math.round(trianglesBefore).toLocaleString()} -> ` +
            `${Math.round(trianglesAfter).toLocaleString()} triangles ` +
            `(${((Date.now() - started) / 1000).toFixed(1)}s)`
    );
}
