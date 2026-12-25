// the room's sim rig: it stands clear of everything, its seat looks over the
// wheel, and a race started from it opens in the cockpit view, that race only
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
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
const { RIG_POSITION, RIG_EYE, RIG_LOOK } = await import(`${app}/World/simRigLayout.ts`);
const { FLOOR_Y, UNITS_PER_METRE } = await import(`${app}/World/screens/layout.ts`);
const { default: RaceChaseCamera } = await import(`${app}/Racing/Camera/RaceChaseCamera.ts`);
const { default: RaceTransition } = await import(`${app}/World/RaceTransition.ts`);

const io = new NodeIO().registerExtensions(ALL_EXTENSIONS).registerDependencies({
    'draco3d.decoder': await draco3d.createDecoderModule(),
});
const file = new URL('../../static/models/SimRig/sim_rig.glb', import.meta.url);
const document_ = await io.readBinary(
    new Uint8Array(await (await import('node:fs/promises')).readFile(file))
);
const root = document_.getRoot();
const bounds = getBounds(root.listScenes()[0]);
// the model's box in room metres, the way World/SimRig.ts places it
const place = (axis, value) =>
    RIG_POSITION.getComponent(axis) / UNITS_PER_METRE + value;

test('the rig stands on the floor, clear of the desk, the pc and the car', () => {
    assert.equal(RIG_POSITION.y, FLOOR_Y);
    assert.ok(Math.abs(bounds.min[1]) < 0.003, `lowest point ${bounds.min[1]}`);
    // the desk ends at x 0.90 (the pc on it at 0.745), the car's near side is
    // at z -1.70
    assert.ok(place(0, bounds.min[0]) > 0.95);
    assert.ok(place(2, bounds.min[2]) > -1.6);
    const size = bounds.max.map((value, i) => value - bounds.min[i]);
    assert.ok(size[0] > 1.2 && size[0] < 1.7, `length ${size[0]}`);
    assert.ok(size[1] > 1 && size[1] < 1.4, `height ${size[1]}`);
    assert.ok(size[2] > 0.5 && size[2] < 0.8, `width ${size[2]}`);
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
    // the carbon weave and its normal map, nothing else
    assert.equal(root.listTextures().length, 2);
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
