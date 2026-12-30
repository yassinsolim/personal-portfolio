// usage: node scripts/optimize-models.mjs [--src models-src] [--out static] [--lite|--close] [carId|flipper ...]
// reads the original sketchfab exports from --src and writes web-ready glbs to
// --out at the same relative path, so carOptions model paths stay unchanged.
// cars with many small parts get them joined (lib/join-meshes.mjs), and the
// two heaviest lose the triangles nobody can see (simplifyByModel below).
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
import { joinMeshes } from './lib/join-meshes.mjs';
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

const TEXTURE_MAX_SIZE = 1024;

// only the cars listed here are simplified in full. a part may move by
// errorMeters and its shading lean by leanRadians: reflections show a lean of
// a few thousandths long before the shape does. the first of parts to match
// 'node|material' overrides that, and keep leaves a part as it is.
// the web files went from 2.02M to 0.27M (crown) and 1.17M to 0.5M (gt63s)
const simplifyByModel = {
    'toyota-crown-platinum': {
        errorMeters: 0.0006,
        leanRadians: 0.0025,
        parts: [
            // inside the wheels, under the floor and behind the trim
            {
                match: /^(21|214|316|340|348|356|507|515|612|624|630|660|668|676|684)_/,
                errorMeters: 0.0015,
                leanRadians: 0.03,
            },
            // cladding on the doors, flat enough for a leaning corner to show
            { match: /^(163|208|499)_/, errorMeters: 0.0004, leanRadians: 0.001 },
            // tyres
            { match: /^(220|228|260|276)_/, errorMeters: 0.001, leanRadians: 0.01 },
            // the rear underside, calipers and discs
            { match: /^(196|236|244)_|\|Material__2125707778$/, errorMeters: 0.0008, leanRadians: 0.01 },
        ],
    },
    'mercedes-gt63s-edition-one': {
        errorMeters: 0.0006,
        leanRadians: 0.003,
        parts: [
            // the stripes and decals float under 1 mm above the paint: move
            // either layer and the paint pokes through
            { match: /\|(Carpaint|Gray line|Hex 1|Black gloss|Stitch|Decals|AMG Decal|Affalterbach)/, keep: true },
            // inside the wheels and lamps
            {
                match: /^Mesh\.(00[125-7]|01[2357]|02[678]|03[01]|118|17[123]|181|190|215|222)\|/,
                errorMeters: 0.0015,
                leanRadians: 0.03,
            },
            // drilled discs, seen past the spokes
            { match: /\|Brake Disc$/, errorMeters: 0.001, leanRadians: 0.02 },
            // tyres, calipers with their brackets, the grille mesh
            {
                match: /^Mesh\.(003|009|01[019]|02[0-4]|038|043|268)\|/,
                errorMeters: 0.0008,
                leanRadians: 0.008,
            },
        ],
    },
};
// how far a texture may slide, in uv
const SIMPLIFY_UV_ERROR = 0.004;

// the amg one loads with the homepage, so it's kept lean: no vertex tangents
// (three works them out per pixel) and small normal maps (they only show on
// grilles, lamps and discs)
const dropTangentsByModel = new Set(['amg-one']);
const normalMaxSizeByModel = { 'amg-one': 256 };

// self-made (scripts/blender/build-*.py), already low poly and baked. the
// other props go through optimize-props.mjs
const extraModels = [
    {
        id: 'flipper',
        modelPath: 'models/Props/handheld.glb',
        lengthMeters: 0.1003,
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
            simplify: simplifyByModel[car.id],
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

// every triangle of a smaller tier: only the shape counts, open borders may
// move. meshoptimizer's error is relative to each primitive's own extent, so
// convert one absolute budget into a per primitive relative error
const simplifyByAbsoluteError = (document, errorModelUnits) => {
    for (const [mesh, scale] of collectMeshScales(document)) {
        for (const prim of mesh.listPrimitives()) {
            const extent = primitiveExtent(prim);
            if (prim.getMode() !== TRIANGLES || !scale || !extent) continue;
            simplifyPrimitive(prim, {
                simplifier: MeshoptSimplifier,
                ratio: 0,
                error: errorModelUnits / scale / extent,
                lockBorder: false,
            });
        }
    }
};

// the full cars: the normals and uvs count as much as the shape, and what is
// left of them moves to the best fit
const simplifyKeepingShading = (document, unitsPerMeter, { parts, ...base }) => {
    const scales = collectMeshScales(document);
    for (const node of document.getRoot().listNodes()) {
        for (const prim of node.getMesh()?.listPrimitives() || []) {
            const name = `${node.getName()}|${prim.getMaterial()?.getName()}`;
            const budget = parts.find((part) => part.match.test(name)) || base;
            const extent = primitiveExtent(prim) * scales.get(node.getMesh());
            if (budget.keep || prim.getMode() !== TRIANGLES || !extent) continue;

            const accessors = ['POSITION', 'NORMAL', 'TEXCOORD_0'].map((name) => prim.getAttribute(name));
            const [position, normal, uv] = accessors;
            const count = position.getCount();
            const stride = uv ? 5 : 3;
            const positions = new Float32Array(count * 3);
            const attributes = new Float32Array(count * stride);
            for (let i = 0; i < count; i++) {
                positions.set(position.getElement(i, []), i * 3);
                attributes.set(normal.getElement(i, []), i * stride);
                if (uv) attributes.set(uv.getElement(i, []), i * stride + 3);
            }
            const error = (budget.errorMeters * unitsPerMeter) / extent;
            const lean = error / budget.leanRadians;
            const slide = error / SIMPLIFY_UV_ERROR;
            const indices = new Uint32Array(prim.getIndices().getArray());
            const [length] = MeshoptSimplifier.simplifyWithUpdate(
                indices,
                positions,
                3,
                attributes,
                stride,
                uv ? [lean, lean, lean, slide, slide] : [lean, lean, lean],
                null,
                0,
                error,
                ['Permissive']
            );
            prim.getIndices().setArray(indices.slice(0, length));
            for (let i = 0; i < count; i++) {
                const at = i * stride;
                const [x, y, z] = attributes.subarray(at, at + 3);
                const size = Math.hypot(x, y, z) || 1;
                position.setElement(i, positions.subarray(i * 3, i * 3 + 3));
                normal.setElement(i, [x / size, y / size, z / size]);
                if (uv) uv.setElement(i, attributes.subarray(at + 3, at + 5));
            }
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
    // after the weld, which would sew touching parts of a joined mesh together:
    // the upholstery is cut by what is connected
    if (!tier) {
        for (const line of joinMeshes(document, model.id)) {
            console.log(`${model.id}: ${line}`);
        }
    }
    if (tier) {
        simplifyByAbsoluteError(document, tier.errorMeters * unitsPerMeter);
    } else if (model.simplify) {
        simplifyKeepingShading(document, unitsPerMeter, model.simplify);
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
