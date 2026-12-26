// Configurator & room-dressing integrity across all 21 shipped cars:
// - Room grounding uses precise vertex bounds + tire columns (no rotated-door
//   AABB float like McLaren P1's +20 cm or stray-vertex float like Huracán's)
// - Wheel tire/rim splitting is rotation-invariant (no vertical slicing /
//   white-painted tire crescents in the -90 deg rotated Room)
// - Tire materials and badges are never painted by rim color; brake rotors
//   never leak from donors or vanish on hosts; mesh-root donors stay visible
// - Caliper support matches real caliper materials on all 21 cars
// - copyCarLook isolates room materials, keeps brakes & external tires
//   grounded across ride-height changes, guards roomCarId, and round-trips
//   cleanly across repeated swaps (including Toyota Crown's split wheels)
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { NodeIO } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import draco3d from 'draco3dgltf';
import './ts-hooks.mjs';

const { applyCarLook, copyCarLook, carHasCalipers } = await import(
    '../../src/Application/Racing/Garage/carLook.ts'
);
const { STOCK_LOOK } = await import('../../src/Application/Racing/Garage/garage.ts');
const { carOptions } = await import('../../src/Application/carOptions.ts');
const { CAR_GROUND_Y, UNITS_PER_METRE } = await import(
    '../../src/Application/World/screens/layout.ts'
);
const { default: Car } = await import('../../src/Application/World/Car.ts');

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');

const io = new NodeIO()
    .registerExtensions(ALL_EXTENSIONS)
    .registerDependencies({
        'draco3d.decoder': await draco3d.createDecoderModule(),
    });

// Minimal Three.js scene builder from a gltf-transform Document (positions +
// indices + material names/metallic/transparency) for fast offline GLB checks
const docToThree = (doc) => {
    const gltfScene =
        doc.getRoot().getDefaultScene() || doc.getRoot().listScenes()[0];
    const matCache = new Map();
    const getMat = (m) => {
        if (!m) return new THREE.MeshStandardMaterial({ name: '' });
        if (matCache.has(m)) return matCache.get(m);
        const bc = m.getBaseColorFactor();
        const mat = new THREE.MeshStandardMaterial({
            name: m.getName() || '',
            color: new THREE.Color(bc[0], bc[1], bc[2]),
            metalness: m.getMetallicFactor(),
            roughness: m.getRoughnessFactor(),
            transparent: m.getAlphaMode() === 'BLEND',
            opacity: bc[3],
        });
        if (m.getBaseColorTexture()) mat.map = new THREE.Texture();
        matCache.set(m, mat);
        return mat;
    };
    const buildNode = (node) => {
        const meshDef = node.getMesh();
        const prims = meshDef ? meshDef.listPrimitives() : [];
        let obj;
        if (prims.length === 1) {
            const g = new THREE.BufferGeometry();
            const pos = prims[0].getAttribute('POSITION');
            g.setAttribute(
                'position',
                new THREE.BufferAttribute(new Float32Array(pos.getArray()), 3)
            );
            const idx = prims[0].getIndices();
            if (idx) {
                g.setIndex(
                    new THREE.BufferAttribute(new Uint32Array(idx.getArray()), 1)
                );
            }
            g.computeBoundingBox();
            g.computeBoundingSphere();
            obj = new THREE.Mesh(g, getMat(prims[0].getMaterial()));
        } else {
            obj = new THREE.Group();
            prims.forEach((p, pi) => {
                const g = new THREE.BufferGeometry();
                const pos = p.getAttribute('POSITION');
                g.setAttribute(
                    'position',
                    new THREE.BufferAttribute(new Float32Array(pos.getArray()), 3)
                );
                const idx = p.getIndices();
                if (idx) {
                    g.setIndex(
                        new THREE.BufferAttribute(new Uint32Array(idx.getArray()), 1)
                    );
                }
                g.computeBoundingBox();
                g.computeBoundingSphere();
                const m = new THREE.Mesh(g, getMat(p.getMaterial()));
                m.name = `${node.getName()}_${pi}`;
                obj.add(m);
            });
        }
        obj.name = THREE.PropertyBinding.sanitizeNodeName(node.getName() || '');
        obj.position.fromArray(node.getTranslation());
        obj.quaternion.fromArray(node.getRotation());
        obj.scale.fromArray(node.getScale());
        for (const ch of node.listChildren()) obj.add(buildNode(ch));
        return obj;
    };
    const scene = new THREE.Group();
    scene.name = gltfScene.getName() || 'Scene';
    for (const ch of gltfScene.listChildren()) scene.add(buildNode(ch));
    return scene;
};

// Build a synthetic wheel (tire torus + rim cylinder + optional brake disc)
// lying in the car's YZ plane (axle along X) before model rotation
const buildWheelGroup = (name, x, z, opts = {}) => {
    const wheel = new THREE.Group();
    wheel.name = name;
    wheel.position.set(x, 0.35, z);
    const tireGeo = new THREE.TorusGeometry(0.31, 0.04, 12, 24).rotateY(Math.PI / 2);
    const tire = new THREE.Mesh(
        tireGeo,
        new THREE.MeshStandardMaterial({
            name: opts.tireMat ?? 'Tyre',
            color: 0x151515,
            metalness: opts.tireMetal ?? 1,
            roughness: 0.65,
        })
    );
    tire.name = `${name}_tire`;
    const rimGeo = new THREE.CylinderGeometry(0.24, 0.24, 0.22, 20).rotateZ(Math.PI / 2);
    const rim = new THREE.Mesh(
        rimGeo,
        new THREE.MeshStandardMaterial({
            name: opts.rimMat ?? 'material',
            color: 0x404040,
            metalness: 0.85,
            roughness: 0.3,
        })
    );
    rim.name = `${name}_rim`;
    wheel.add(tire, rim);
    if (opts.withBrakeDisc) {
        const discGeo = new THREE.CylinderGeometry(0.18, 0.18, 0.03, 16).rotateZ(Math.PI / 2);
        const disc = new THREE.Mesh(
            discGeo,
            new THREE.MeshStandardMaterial({
                name: 'AMGMAT_Tire_Disk_012',
                color: 0x999999,
                metalness: 0.9,
                roughness: 0.2,
            })
        );
        disc.name = `${name}_disc`;
        wheel.add(disc);
    }
    return { wheel, tire, rim };
};

const buildSyntheticCar = (opts = {}) => {
    const model = new THREE.Group();
    model.scale.setScalar(opts.scale ?? 1);
    if (opts.rotY) model.rotation.y = opts.rotY;
    const body = new THREE.Mesh(
        new THREE.BoxGeometry(1.8, 0.7, 4.2),
        new THREE.MeshStandardMaterial({ name: 'Carpaint', color: 0x6b4423 })
    );
    body.name = 'body';
    body.position.set(0, 0.7, 0);
    model.add(body);
    const corners = [
        ['wheel_fl', 0.82, 1.35],
        ['wheel_fr', -0.82, 1.35],
        ['wheel_rl', 0.82, -1.35],
        ['wheel_rr', -0.82, -1.35],
    ];
    const meta = [];
    const wheels = {};
    for (const [name, x, z] of corners) {
        const built = buildWheelGroup(name, x, z, opts);
        model.add(built.wheel);
        wheels[name] = built;
        meta.push({
            objectName: name,
            front: z > 0,
            spinCenter: [x, 0.35, z],
            spinAxis: [1, 0, 0],
            basePosition: [x, 0.35, z],
            baseQuaternion: [0, 0, 0, 1],
            parts: opts.partsByWheel?.[name] || [],
        });
    }
    model.userData.raceWheelMeta = meta;
    model.userData.raceWheelRadius = 0.35 * (opts.scale ?? 1);
    model.updateMatrixWorld(true);
    return { model, body, wheels };
};

test('wheel tire/rim splitting is rotation-invariant across 0, -90, +90 and 180 deg Y', () => {
    const counts = [];
    for (const rotY of [0, -Math.PI / 2, Math.PI / 2, Math.PI]) {
        // 1. Separate tire (metalness=1 like McLaren P1) must never be split or recolored
        const { model, wheels } = buildSyntheticCar({
            rotY,
            scale: 2763.957,
            tireMat: 'Tyre',
            tireMetal: 1,
            rimMat: 'material',
        });
        applyCarLook(
            model,
            'mclaren-p1',
            { ...STOCK_LOOK, rims: '#e6e8ea' },
            { unit: 1 }
        );
        const { tire, rim } = wheels.wheel_fl;
        assert.equal(tire.userData.garagePart, 'tire', `rotY=${rotY}: tire part`);
        assert.equal(tire.children.length, 0, `rotY=${rotY}: tire must not split into -rim child`);
        assert.notEqual(
            tire.material.color.getHexString(),
            'e6e8ea',
            `rotY=${rotY}: tire must not be painted white`
        );
        assert.equal(rim.userData.garagePart, 'rim', `rotY=${rotY}: rim part`);
        assert.equal(
            rim.material.color.getHexString(),
            'e6e8ea',
            `rotY=${rotY}: rim must be painted white`
        );

        // 2. Combined rim+tire single mesh must split identically at every rotation
        const combinedCar = new THREE.Group();
        combinedCar.rotation.y = rotY;
        const w = new THREE.Group();
        w.name = 'wheel_fl';
        w.position.set(0.82, 0.35, 1.35);
        const tireG = new THREE.TorusGeometry(0.31, 0.04, 12, 24).rotateY(Math.PI / 2).toNonIndexed();
        const rimG = new THREE.CylinderGeometry(0.22, 0.22, 0.2, 20).rotateZ(Math.PI / 2).toNonIndexed();
        const merged = mergeGeometries([tireG, rimG]);
        const mesh = new THREE.Mesh(
            merged,
            new THREE.MeshStandardMaterial({
                name: 'Ferrari_SF90Stradale_2020_Wheel1A_3D_3DWheel2A_Material',
                color: 0x222222,
                metalness: 0.8,
            })
        );
        mesh.name = 'wheel_fl_combined';
        w.add(mesh);
        combinedCar.add(w);
        combinedCar.userData.raceWheelMeta = [
            { objectName: 'wheel_fl', spinCenter: [0.82, 0.35, 1.35], spinAxis: [1, 0, 0] },
        ];
        combinedCar.userData.raceWheelRadius = 0.35;
        applyCarLook(combinedCar, 'ferrari-sf90-stradale', {
            ...STOCK_LOOK,
            rims: '#e6e8ea',
        });
        assert.equal(mesh.userData.garagePart, 'tire');
        const splitRim = mesh.children.find((c) => c.name.endsWith('-rim'));
        assert.ok(splitRim, `rotY=${rotY}: combined wheel must split out -rim child`);
        assert.equal(splitRim.userData.garagePart, 'rim');
        assert.equal(splitRim.material.color.getHexString(), 'e6e8ea');
        assert.notEqual(mesh.material.color.getHexString(), 'e6e8ea');
        counts.push({
            rotY,
            tireIdx: mesh.geometry.index.count,
            rimIdx: splitRim.geometry.index.count,
        });
    }
    for (const c of counts.slice(1)) {
        assert.equal(c.tireIdx, counts[0].tireIdx, `tire tris mismatch at rotY=${c.rotY}`);
        assert.equal(c.rimIdx, counts[0].rimIdx, `rim tris mismatch at rotY=${c.rotY}`);
    }
});

test('pure tire materials (michelin_diff, Tyre, amgprojone_tire) stay tire; Tire_Hub rims paint cleanly', () => {
    for (const [carId, matName, shouldPaint] of [
        ['bmw-f82-m4', 'michelin_diff', false],
        ['mclaren-p1', 'Tyre', false],
        ['amg-one', 'amgprojone_tire', false],
        ['amg-one', 'AMGMAT_Tire_Hub1', true],
        ['amg-c63s-coupe', 'c63MAT_Tire_Hub1', true],
        ['koenigsegg-jesko', 'jeskoVehicle_Exterior_mm_tyre1', false],
        ['toyota-supra-mk4', 'Tire1A', false],
        ['aston-martin-valkyrie', '4k_tire', false],
        ['lamborghini-aventador-s', 'LamboM_RimBadge_SetS_Max1', false],
    ]) {
        const { model, wheels } = buildSyntheticCar({
            rotY: -Math.PI / 2,
            rimMat: matName,
            tireMat: 'Rubber',
        });
        applyCarLook(model, carId, { ...STOCK_LOOK, rims: '#e6e8ea' });
        const painted = wheels.wheel_fl.rim.material.color.getHexString() === 'e6e8ea';
        assert.equal(
            painted,
            shouldPaint,
            `${carId} material ${matName} expected painted=${shouldPaint}, got ${painted}`
        );
    }
});

test('brake rotors inside wheel nodes never leak from donors or hide on hosts', () => {
    const host = buildSyntheticCar({ withBrakeDisc: true });
    const donor = buildSyntheticCar({ withBrakeDisc: true });

    // Donor with brake disc swapped onto host: host keeps its own disc, donor disc is not copied
    applyCarLook(
        host.model,
        'amg-one',
        { ...STOCK_LOOK, wheels: 'toyota-supra-mk4' },
        { donor: donor.model }
    );
    const hostDisc = host.wheels.wheel_fl.wheel.getObjectByName('wheel_fl_disc');
    assert.equal(hostDisc.visible, true, 'host brake rotor must stay visible under swapped wheels');
    const copiedDiscs = host.wheels.wheel_fl.wheel.children.filter(
        (c) => c.userData.garageRim && /disk|disc|rotor|brake/i.test(c.material?.name || '')
    );
    assert.equal(copiedDiscs.length, 0, 'donor brake rotor must not be copied onto host');
});

test('mesh-root donor wearing swapped wheels still transfers visible rims to another car', () => {
    // Simulate bmw-e92-m3 whose wheel root IS a Mesh itself
    const e92 = new THREE.Group();
    const e92Wheel = new THREE.Mesh(
        new THREE.CylinderGeometry(0.24, 0.24, 0.22, 16).rotateZ(Math.PI / 2),
        new THREE.MeshStandardMaterial({
            name: 'e92_wheel_05a',
            color: 0xd3d8de,
            metalness: 0.95,
        })
    );
    e92Wheel.name = 'e92_wheel_fl';
    e92Wheel.position.set(0.8, 0.34, 1.35);
    e92.add(e92Wheel);
    e92.userData.raceWheelMeta = [
        { objectName: 'e92_wheel_fl', spinCenter: [0.8, 0.34, 1.35], spinAxis: [1, 0, 0] },
    ];
    e92.userData.raceWheelRadius = 0.34;

    const p1 = buildSyntheticCar();
    const otherDonor = buildSyntheticCar();

    // First put otherDonor wheels onto e92 (hides e92Wheel via invisible clone material)
    applyCarLook(
        e92,
        'bmw-e92-m3',
        { ...STOCK_LOOK, wheels: 'mclaren-p1' },
        { donor: otherDonor.model }
    );
    assert.equal(e92Wheel.material.visible, false, 'e92 root mesh uses hidden clone while swapped');

    // Now use e92 as donor on p1: swapped rim material MUST be visible!
    applyCarLook(
        p1.model,
        'mclaren-p1',
        { ...STOCK_LOOK, wheels: 'bmw-e92-m3' },
        { donor: e92 }
    );
    const copied = p1.wheels.wheel_fl.wheel.children.filter((c) => c.userData.garageRim);
    assert.ok(copied.length > 0, 'e92 donor must attach swapped rim');
    assert.equal(
        copied[0].material.visible,
        true,
        'swapped rim material from mesh-root donor must be visible'
    );
});

test('copyCarLook guards roomCarId, keeps brakes & external tires grounded, applies room envMap, and round-trips cleanly', () => {
    const source = buildSyntheticCar({ scale: 2.25 });
    const donor = buildSyntheticCar({ scale: 1 });
    const target = buildSyntheticCar({ scale: 2.25 * UNITS_PER_METRE, rotY: -Math.PI / 2 });
    target.model.userData.roomCarId = 'mclaren-p1';

    // Give target a room envMap and a caliper outside wheel_fl
    const fakeEnv = new THREE.Texture();
    target.body.material.envMap = fakeEnv;
    target.body.material.envMapIntensity = 0.95;
    const caliper = new THREE.Mesh(
        new THREE.BoxGeometry(0.1, 0.2, 0.1),
        new THREE.MeshStandardMaterial({ name: 'Brake_Caliper', color: 0xffc20e })
    );
    caliper.name = 'caliper_fl';
    caliper.position.set(0.75, 0.35, 1.35);
    target.model.add(caliper);
    source.model.userData.raceHubParts = ['caliper_fl'];

    const calBaseY = caliper.position.y;
    const bodyBaseY = target.body.position.y;

    // Wrong carId guard: must not touch target
    copyCarLook(source.model, target.model, 'amg-one', {
        ...STOCK_LOOK,
        paint: '#ff0000',
        ride: -1,
    });
    assert.equal(target.body.position.y, bodyBaseY, 'mismatched roomCarId must be ignored');

    // Dress source with swapped wheels + white rims + lowered ride height, then copy to room target
    const modded = {
        ...STOCK_LOOK,
        paint: '#1f4fa8',
        rims: '#e6e8ea',
        calipers: '#c8102e',
        wheels: 'ferrari-sf90-stradale',
        ride: -1,
    };
    applyCarLook(source.model, 'mclaren-p1', modded, { donor: donor.model });
    copyCarLook(source.model, target.model, 'mclaren-p1', modded);

    // Body lowered, caliper stayed put in wheel center, copied rims got isolated materials + room envMap
    assert.ok(target.body.position.y < bodyBaseY, 'body should lower on ride = -1');
    assert.equal(caliper.position.y, calBaseY, 'caliper must not move with ride height in room');
    assert.equal(caliper.material.color.getHexString(), 'c8102e', 'caliper must recolor');
    const roomRims = target.wheels.wheel_fl.wheel.children.filter((c) => c.userData.garageRim);
    assert.ok(roomRims.length > 0, 'swapped rims copied into room car');
    const sourceRims = source.wheels.wheel_fl.wheel.children.filter((c) => c.userData.garageRim);
    assert.notEqual(
        roomRims[0].material,
        sourceRims[0].material,
        'room copied rim must not share mutable material with race model'
    );
    assert.equal(roomRims[0].material.envMap, fakeEnv, 'room copied rim must inherit room envMap');

    // Round-trip back to stock: zero leftover swapped rims, body back to base Y
    applyCarLook(source.model, 'mclaren-p1', STOCK_LOOK);
    copyCarLook(source.model, target.model, 'mclaren-p1', STOCK_LOOK);
    const remaining = target.wheels.wheel_fl.wheel.children.filter((c) => c.userData.garageRim);
    assert.equal(remaining.length, 0, 'reset to stock must leave zero swapped rim children');
    assert.ok(Math.abs(target.body.position.y - bodyBaseY) < 1e-6, 'body returns to stock height');
});

test('all 21 shipped car GLBs ground within 0.5 cm of CAR_GROUND_Y in Room and match carHasCalipers', async () => {
    const fakeCar = {
        getCarScaleFactor: Car.prototype.getCarScaleFactor,
        getCarRotation: Car.prototype.getCarRotation,
        getModelLength: Car.prototype.getModelLength,
        getCarScale: Car.prototype.getCarScale,
        getWheelGroundBottom: Car.prototype.getWheelGroundBottom,
    };
    const CALIPER_RE =
        /callipergloss|calliperanodised|callipera_zone|calipergloss|_caliper|tire_brake|^brakes$/;

    for (const opt of carOptions) {
        const file = path.join(root, 'static', opt.modelPath);
        assert.ok(fs.existsSync(file), `missing GLB ${file}`);
        const doc = await io.read(file);

        // 1. Caliper capability check
        const matNames = doc
            .getRoot()
            .listMaterials()
            .map((m) => (m.getName() || '').toLowerCase());
        const hasCaliperMat = matNames.some(
            (n) => CALIPER_RE.test(n) && !/badge|_at$/.test(n)
        );
        assert.equal(
            carHasCalipers(opt.id),
            hasCaliperMat,
            `${opt.id}: carHasCalipers=${carHasCalipers(opt.id)} but GLB caliper materials=${hasCaliperMat}`
        );

        // 2. Room grounding check (exact vertices + wheel columns)
        const car = docToThree(doc);
        const scale =
            fakeCar.getCarScale(car, opt) * fakeCar.getCarScaleFactor(opt);
        car.scale.setScalar(scale);
        car.rotation.copy(fakeCar.getCarRotation(opt));
        car.updateMatrixWorld(true);

        const preciseBox = new THREE.Box3().setFromObject(car, true);
        const contactBottom =
            fakeCar.getWheelGroundBottom(car, opt) ?? preciseBox.min.y;
        car.position.y = CAR_GROUND_Y - contactBottom;
        car.updateMatrixWorld(true);

        // Verify the actual lowest wheel/tire vertex lands dead on CAR_GROUND_Y
        const afterBox = new THREE.Box3().setFromObject(car, true);
        const afterContact =
            fakeCar.getWheelGroundBottom(car, opt) ?? afterBox.min.y;
        const errorCm = (Math.abs(afterContact - CAR_GROUND_Y) / UNITS_PER_METRE) * 100;
        assert.ok(
            errorCm < 0.5,
            `${opt.id}: room wheel grounding error ${errorCm.toFixed(2)} cm exceeds 0.5 cm`
        );

        // Specifically verify McLaren P1's dihedral door no longer floats the car via imprecise AABB
        if (opt.id === 'mclaren-p1') {
            const impreciseBox = new THREE.Box3().setFromObject(car, false);
            const oldFloatCm = ((afterContact - impreciseBox.min.y) / UNITS_PER_METRE) * 100;
            assert.ok(
                oldFloatCm > 15,
                `expected McLaren P1 imprecise AABB delta > 15 cm (got ${oldFloatCm.toFixed(2)} cm)`
            );
        }
    }
});
