// the room's sim rig: it stands clear of everything, its seat looks over the
// wheel, and a race started from it opens in the cockpit view, that race only
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import * as THREE from 'three';
import draco3d from 'draco3dgltf';
import { NodeIO, getBounds } from '@gltf-transform/core';
import { ALL_EXTENSIONS } from '@gltf-transform/extensions';
import './dom-shim.mjs';
import './ts-hooks.mjs';

const roomCamera = new THREE.PerspectiveCamera(35, 16 / 9, 200, 900000);
const started = [];
const world = { car: {}, simRig: {} };
const canvas = {
    getBoundingClientRect: () => ({ left: 0, top: 0, width: 1000, height: 1000 }),
};
globalThis.__testApplication = {
    camera: { instance: roomCamera, externalControl: null },
    renderer: { instance: { domElement: canvas } },
    scene: new THREE.Scene(),
    sizes: { width: 1600, height: 900, on: () => {} },
    time: { on: () => {} },
    world,
};

const app = '../../src/Application';
const {
    RIG_POSITION,
    RIG_EYE,
    RIG_LOOK,
    QUEST3_REST_LOCAL,
    QUEST3_REST_YAW,
} = await import(`${app}/World/simRigLayout.ts`);
const { FLOOR_Y, UNITS_PER_METRE } = await import(`${app}/World/screens/layout.ts`);
const { default: RaceChaseCamera } = await import(`${app}/Racing/Camera/RaceChaseCamera.ts`);
const { default: RaceTransition } = await import(`${app}/World/RaceTransition.ts`);
const { default: SimRig } = await import(`${app}/World/SimRig.ts`);
const { default: VrVisorOverlay } = await import(`${app}/World/VrVisorOverlay.ts`);
const { default: VrScanDome, vrScanRadiusAt } = await import(`${app}/Racing/Visuals/VrScanDome.ts`);
const { default: RaceReveal, VR_REVEAL_SECONDS } = await import(`${app}/Racing/Visuals/RaceReveal.ts`);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
});
const file = new URL('../../static/models/SimRig/sim_rig.glb', import.meta.url);
const rigBytes = await fs.readFile(file);
const document_ = await io.readBinary(new Uint8Array(rigBytes));
const root = document_.getRoot();
const bounds = getBounds(root.listScenes()[0]);
const questFile = new URL('../../static/models/Props/quest3.glb', import.meta.url);
const questBytes = await fs.readFile(questFile);
const questDoc = await io.readBinary(new Uint8Array(questBytes));
const questRoot = questDoc.getRoot();
const questBounds = getBounds(questRoot.listScenes()[0]);
// the model's box in room metres, the way World/SimRig.ts places it
const place = (axis, value) =>
    RIG_POSITION.getComponent(axis) / UNITS_PER_METRE + value;

test('the rig stands on the floor, clear of the desk, the pc and the car, with no right-side shifter', () => {
    assert.ok(rigBytes.length < 750 * 1024, `sim_rig.glb size ${rigBytes.length}`);
    assert.equal(RIG_POSITION.y, FLOOR_Y);
    assert.ok(Math.abs(bounds.min[1]) < 0.003, `lowest point ${bounds.min[1]}`);
    // the desk ends at x 0.90 (the pc on it at 0.745), the car's near side is
    // at z -1.70
    assert.ok(place(0, bounds.min[0]) > 0.95);
    assert.ok(place(2, bounds.min[2]) > -1.6);
    const size = bounds.max.map((value, i) => value - bounds.min[i]);
    assert.ok(size[0] > 1.2 && size[0] < 1.7, `length ${size[0]}`);
    assert.ok(size[1] > 1 && size[1] < 1.4, `height ${size[1]}`);
    assert.ok(size[2] > 0.5 && size[2] < 0.68, `symmetric width without shifter ${size[2]}`);
    // symmetric in Z (no side shifter sticking out on driver's right)
    assert.ok(Math.abs(bounds.max[2] + bounds.min[2]) < 0.02, `asymmetric z bounds ${bounds.min[2]}..${bounds.max[2]}`);
});

test('the model stays light and keeps its wheel', () => {
    let triangles = 0;
    root.listMeshes().forEach((mesh) =>
        mesh.listPrimitives().forEach((primitive) => {
            triangles += primitive.getIndices().getCount() / 3;
            // the baked shading
            assert.ok(primitive.getAttribute('COLOR_0'));
        })
    );
    assert.ok(triangles < 120000, `${triangles} triangles`);
    // the carbon weave and its normal map, and the plain materials' palettes
    assert.equal(root.listTextures().length, 4);
    assert.ok(root.listNodes().some((node) => node.getName() === 'SimWheelRim'));
});

test('the seat is behind the wheel, over its rim, looking forward', () => {
    const wheel = root.listNodes().find((node) => node.getName() === 'SimWheelRim');
    const [x, y, z] = wheel.getWorldTranslation();
    const eye = RIG_EYE.clone().sub(RIG_POSITION).divideScalar(UNITS_PER_METRE);
    assert.ok(eye.x < x - 0.3 && eye.x > bounds.min[0]);
    assert.ok(Math.abs(eye.z - z) < 0.01);
    const look = RIG_LOOK.clone().sub(RIG_EYE).normalize();
    assert.ok(look.x > 0.9 && Math.abs(look.z) < 1e-6 && look.y < 0);
    // the wheel's rim is below the line of sight, but in the frame
    const camera = new THREE.PerspectiveCamera(60, 16 / 9, 0.05, 100);
    camera.position.copy(eye);
    camera.lookAt(eye.clone().add(look));
    camera.updateMatrixWorld();
    const hub = new THREE.Vector3(x, y, z).project(camera);
    assert.ok(hub.y < 0 && hub.y > -1, `hub at ${hub.y}`);
});

const chaseCamera = () => {
    const camera = Object.create(RaceChaseCamera.prototype);
    camera.application = globalThis.__testApplication;
    camera.viewIndex = 0;
    camera.entryView = null;
    camera.defaultFov = roomCamera.fov;
    camera.defaultNear = roomCamera.near;
    camera.defaultFar = roomCamera.far;
    return camera;
};

test('the cockpit entry lasts one race and is never saved', () => {
    const camera = chaseCamera();
    const saved = [];
    window.localStorage = { setItem: (...entry) => saved.push(entry), getItem: () => null };
    assert.equal(camera.getView().name, 'chase');
    camera.setEntryView('cockpit');
    assert.equal(camera.getView().name, 'cockpit');
    assert.deepEqual(saved, []);
    camera.setActive(false);
    assert.equal(camera.getView().name, 'chase');

    // the view key goes on from what's on screen, and then it's the player's
    camera.setEntryView('cockpit');
    camera.cycleView();
    assert.equal(camera.getView().name, 'chase');
    assert.equal(saved.length, 1);
});

test('the rig starts in the cockpit, the car in the saved view', () => {
    const transition = Object.create(RaceTransition.prototype);
    transition.application = globalThis.__testApplication;
    transition.start = (options) => started.push(options);
    const seat = { position: RIG_EYE, look: RIG_LOOK, fov: 60 };
    world.simRig.seat = () => seat;
    transition.startFromRig();
    assert.deepEqual(started, [{ ask: false, view: 'cockpit', seat }]);
});

test('a click takes the first of the car and the rig under it', () => {
    const { scene } = globalThis.__testApplication;
    const box = () => {
        const group = new THREE.Group();
        group.add(new THREE.Mesh(new THREE.BoxGeometry(100, 100, 100)));
        scene.add(group);
        return group;
    };
    const car = (world.car.model = box());
    const rig = (world.simRig.model = box());
    const desk = box();
    car.position.set(0, 0, -2000);
    rig.position.set(150, 0, -1000);
    desk.position.set(-150, 0, -1000);
    scene.updateMatrixWorld(true);
    roomCamera.position.set(0, 0, 0);
    roomCamera.updateMatrixWorld();
    roomCamera.updateProjectionMatrix();
    const transition = Object.create(RaceTransition.prototype);
    Object.assign(transition, {
        application: globalThis.__testApplication,
        raycaster: new THREE.Raycaster(),
        pointer: new THREE.Vector2(),
        pickBox: new THREE.Box3(),
        boxHit: new THREE.Vector3(),
        boxSize: new THREE.Vector3(),
    });
    const at = (object) => {
        const point = object.position.clone().project(roomCamera);
        return transition.clickableAt((point.x + 1) * 500, (1 - point.y) * 500);
    };
    assert.equal(at(car), 'car');
    assert.equal(at(rig), 'rig');
    assert.equal(at(desk), null);
    // the rig in front of the car gets the click
    rig.position.x = 0;
    scene.updateMatrixWorld(true);
    assert.equal(at(car), 'rig');
});

test('quest3.glb stays under 180 KB with iconic materials, baked AO, and flat resting base', () => {
    assert.ok(questBytes.length < 180 * 1024, `quest3.glb size ${questBytes.length}`);
    assert.ok(VR_REVEAL_SECONDS >= 2.0, `VR reveal should be readable (${VR_REVEAL_SECONDS}s)`);
    assert.ok(Math.abs(questBounds.min[1]) < 0.002, `lowest point ${questBounds.min[1]}`);
    const size = questBounds.max.map((value, i) => value - questBounds.min[i]);
    assert.ok(size[0] > 0.17 && size[0] < 0.24, `width ${size[0]}`);
    assert.ok(size[1] > 0.09 && size[1] < 0.15, `height ${size[1]}`);
    assert.ok(size[2] > 0.20 && size[2] < 0.30, `depth ${size[2]}`);

    const mats = new Set();
    let hasAo = false;
    questRoot.listMeshes().forEach((mesh) =>
        mesh.listPrimitives().forEach((prim) => {
            const material = prim.getMaterial();
            if (material) mats.add(material.getName());
            // the plain ones are one material now (optimize-props.mjs)
            for (const part of material?.getExtras().parts ?? []) mats.add(part);
            if (prim.getAttribute('COLOR_0')) hasAo = true;
        })
    );
    assert.ok(hasAo, 'quest3 must keep baked Cycles AO vertex colors');
    for (const expected of ['q3-white', 'q3-pod-glass', 'q3-fabric', 'q3-lens-glass', 'q3-strap']) {
        assert.ok(mats.has(expected), `missing material ${expected}`);
    }
});

test('SimRig Quest 3 lift animates toward the seated camera and cleanly resets to rest', () => {
    const simRig = Object.create(SimRig.prototype);
    simRig.model = new THREE.Group();
    simRig.model.position.copy(RIG_POSITION);
    simRig.model.scale.setScalar(UNITS_PER_METRE);
    simRig.quest3 = new THREE.Group();
    simRig.questRestPos = QUEST3_REST_LOCAL.clone();
    simRig.questRestQuat = new THREE.Quaternion().setFromAxisAngle(
        new THREE.Vector3(0, 1, 0),
        QUEST3_REST_YAW
    );
    simRig.scratchModelQuat = new THREE.Quaternion();
    simRig.scratchCamQuat = new THREE.Quaternion();
    simRig.scratchWearQuat = new THREE.Quaternion();
    simRig.scratchMidQuat = new THREE.Quaternion();
    simRig.scratchCamLocal = new THREE.Vector3();
    simRig.scratchForwardLocal = new THREE.Vector3();
    simRig.scratchUpLocal = new THREE.Vector3();
    simRig.scratchTargetPos = new THREE.Vector3();
    simRig.scratchEyeOffset = new THREE.Vector3();
    simRig.scratchTilt = new THREE.Quaternion();
    simRig.model.add(simRig.quest3);
    simRig.resetQuest3();

    const eyeCam = new THREE.PerspectiveCamera(60, 16 / 9, 25, 900000);
    eyeCam.position.copy(RIG_EYE);
    eyeCam.lookAt(RIG_LOOK);
    eyeCam.updateMatrixWorld(true);

    const startWorld = simRig.quest3.getWorldPosition(new THREE.Vector3());
    const startDist = startWorld.distanceTo(RIG_EYE);

    simRig.setQuest3Lift(0.5, eyeCam);
    simRig.model.updateMatrixWorld(true);
    const midWorld = simRig.quest3.getWorldPosition(new THREE.Vector3());
    assert.ok(midWorld.distanceTo(RIG_EYE) < startDist, 'mid-lift must move closer to eyes');

    simRig.setQuest3Lift(1.0, eyeCam);
    simRig.model.updateMatrixWorld(true);
    const endWorld = simRig.quest3.getWorldPosition(new THREE.Vector3());
    assert.ok(endWorld.distanceTo(RIG_EYE) < 0.12 * UNITS_PER_METRE, 'full lift must land right on camera eye-box');

    simRig.resetQuest3();
    assert.ok(simRig.quest3.position.distanceTo(QUEST3_REST_LOCAL) < 1e-6);
    assert.equal(simRig.quest3.visible, true);
});

test('VR visor overlay, holographic scan dome, RaceReveal VR mode, and resetVrEffects clean up cleanly', () => {
    const visor = new VrVisorOverlay();
    visor.setState({ active: true, seal: 0.9, bootPulse: 0.8, hudOpacity: 0.85, widen: 0.2, progress: 0.5 });
    assert.equal(visor.state.active, true);
    assert.equal(visor.state.seal, 0.9);
    visor.hide();
    assert.equal(visor.state.active, false);
    assert.equal(visor.state.seal, 0);
    assert.equal(visor.state.bootPulse, 0);

    const parent = new THREE.Group();
    const dome = new VrScanDome(parent);
    assert.equal(dome.root.visible, false);
    assert.equal(dome.root.userData.revealSkip, true);
    dome.start(new THREE.Vector3(10, 0, 20), 0, new THREE.Vector3(10, 1.1, 20), new THREE.Vector3(20, 1.0, 20));
    assert.equal(dome.active, true);
    assert.equal(dome.root.visible, true);
    dome.update(0.5);
    assert.ok(vrScanRadiusAt(0.5) > 35, 'scan radius expands well past cockpit by mid-transition');
    dome.update(1.0);
    assert.equal(dome.active, false);
    assert.equal(dome.root.visible, false);

    const reveal = new RaceReveal(new THREE.Color(0x9ab0c4), 0.95);
    reveal.armVr(new THREE.Vector3(0, 0, 0), 0, null);
    assert.equal(reveal.vrMode, true);
    assert.equal(reveal.duration, VR_REVEAL_SECONDS);
    assert.equal(reveal.uniforms.uRevealVr.value, 1);
    reveal.finish();
    assert.equal(reveal.vrMode, false);
    assert.equal(reveal.uniforms.uRevealVr.value, 0);

    let questResetCount = 0;
    const transition = Object.create(RaceTransition.prototype);
    transition.application = {
        camera: { instance: roomCamera },
        world: {
            simRig: { resetQuest3: () => { questResetCount++; } },
            raceManager: { visuals: { vrScanDome: dome } },
        },
    };
    transition.vrVisor = visor;
    transition.vrPhase = 'materialize';
    transition.vrMode = true;
    transition.savedNear = 200;
    roomCamera.near = 25;
    dome.start(new THREE.Vector3(), 0);
    visor.setState({ active: true, seal: 1 });

    transition.resetVrEffects();
    assert.equal(transition.vrPhase, 'idle');
    assert.equal(transition.vrMode, false);
    assert.equal(roomCamera.near, 200);
    assert.equal(visor.state.active, false);
    assert.equal(dome.active, false);
    assert.equal(questResetCount, 1);
});
