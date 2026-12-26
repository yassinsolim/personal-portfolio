// the shipped car models in node: the real glb files read into three objects
// and prepared by the game's own RaceVehicle, for tests that measure geometry
import './dom-shim.mjs';
import './ts-hooks.mjs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

export const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
});

// positions, indices, and the materials' names, metalness and transparency:
// what the game's geometry code looks at
export const docToThree = (doc) => {
    const gltfScene =
        doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
    const materials = new Map();
    const materialFor = (source) => {
        if (!source) return new THREE.MeshStandardMaterial({ name: '' });
        if (materials.has(source)) return materials.get(source);
        const color = source.getBaseColorFactor();
        const material = new THREE.MeshStandardMaterial({
            name: source.getName() || '',
            color: new THREE.Color(color[0], color[1], color[2]),
            metalness: source.getMetallicFactor(),
            roughness: source.getRoughnessFactor(),
            transparent: source.getAlphaMode() === 'BLEND',
            opacity: color[3],
        });
        if (source.getBaseColorTexture()) material.map = new THREE.Texture();
        materials.set(source, material);
        return material;
    };
    const buildMesh = (primitive) => {
        const geometry = new THREE.BufferGeometry();
        const attribute = (name, size) => {
            const source = primitive.getAttribute(name);
            if (!source) return;
            const values = new Float32Array(source.getCount() * size);
            const element = [];
            for (let i = 0; i < source.getCount(); i++) {
                source.getElement(i, element);
                for (let k = 0; k < size; k++) values[i * size + k] = element[k];
            }
            return new THREE.BufferAttribute(values, size);
        };
        geometry.setAttribute('position', attribute('POSITION', 3));
        const normal = attribute('NORMAL', 3);
        if (normal) geometry.setAttribute('normal', normal);
        const uv = attribute('TEXCOORD_0', 2);
        if (uv) geometry.setAttribute('uv', uv);
        const index = primitive.getIndices();
        if (index) {
            geometry.setIndex(
                new THREE.BufferAttribute(new Uint32Array(index.getArray()), 1)
            );
        }
        geometry.computeBoundingBox();
        geometry.computeBoundingSphere();
        return new THREE.Mesh(geometry, materialFor(primitive.getMaterial()));
    };
    const buildNode = (node) => {
        const primitives = node.getMesh()?.listPrimitives() ?? [];
        let object;
        if (primitives.length === 1) {
            object = buildMesh(primitives[0]);
        } else {
            object = new THREE.Group();
            primitives.forEach((primitive, index) => {
                const mesh = buildMesh(primitive);
                mesh.name = `${node.getName()}_${index}`;
                object.add(mesh);
            });
        }
        object.name = THREE.PropertyBinding.sanitizeNodeName(node.getName() || '');
        object.position.fromArray(node.getTranslation());
        object.quaternion.fromArray(node.getRotation());
        object.scale.fromArray(node.getScale());
        for (const child of node.listChildren()) object.add(buildNode(child));
        return object;
    };
    const scene = new THREE.Group();
    scene.name = gltfScene.getName() || 'Scene';
    for (const child of gltfScene.listChildren()) scene.add(buildNode(child));
    return scene;
};

export const { carOptions } = await import('../../src/Application/carOptions.ts');
const { default: RaceVehicle } = await import(
    '../../src/Application/Racing/Vehicle/RaceVehicle.ts'
);
const { default: ClusterReadout } = await import(
    '../../src/Application/Racing/Vehicle/clusterReadout.ts'
);
const { STOCK_LOOK } = await import('../../src/Application/Racing/Garage/garage.ts');

export const readCarModel = async (option) =>
    docToThree(await io.read(path.join(root, 'static', option.modelPath)));

// draws nothing, the contact shadow only needs somewhere to draw to
const renderer = new Proxy(
    {
        extensions: { has: () => false },
        getRenderTarget: () => null,
        getClearAlpha: () => 1,
        readRenderTargetPixelsAsync: () => Promise.resolve(),
    },
    {
        get: (target, key) => (key in target ? target[key] : () => undefined),
        set: () => true,
    }
);

const scratch = () => {
    const out = {};
    for (const letter of 'ABCDEFGHI') out[`tmpVector${letter}`] = new THREE.Vector3();
    for (const letter of 'ABCDEG') out[`tmpQuat${letter}`] = new THREE.Quaternion();
    return out;
};

// a vehicle with one car's real model on its pivot, prepared the way the game
// does it, without the track, the physics or a gpu
export const buildCar = async (option) => {
    const vehicle = Object.create(RaceVehicle.prototype);
    const root = new THREE.Group();
    const carPivot = new THREE.Group();
    root.add(carPivot);
    const spec = { wheelRadius: option.race.wheelRadiusMeters, maxSteer: 0.6 };
    Object.assign(vehicle, scratch(), {
        application: { renderer: { instance: renderer }, world: null },
        root,
        carPivot,
        currentCarId: option.id,
        currentTuning: option.race,
        cheapMaterials: false,
        cachedModels: new Map(),
        wheelWarningCarIds: new Set(),
        cluster: new ClusterReadout(),
        clusterContext: {},
        cockpitView: false,
        look: { ...STOCK_LOOK },
        modelHolder: null,
        closeCar: null,
        gear: 1,
        rpm: option.race.idleRpm,
        steerAngle: 0,
        steerVisualAngle: 0,
        frontSpinAngle: 0,
        rearSpinAngle: 0,
        wheelSpinAngle: 0,
        input: { getState: () => ({ throttle: 0, brake: 0, steer: 0 }) },
        physics: {
            spec,
            vx: 0,
            vy: 0,
            wheelOmega: [0, 0, 0, 0],
            assists: { abs: true, tractionControl: true, drift: false },
            setSpec() {},
        },
        bodySize: new THREE.Vector3(),
        buildSpec: () => spec,
        updateCarShadow() {},
    });
    const model = vehicle.prepareModel(await readCarModel(option), option.id, null);
    vehicle.cachedModels.set(option.id, model);
    vehicle.swapModel(model);
    root.updateMatrixWorld(true);
    return { vehicle, model };
};
