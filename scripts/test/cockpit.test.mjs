// the cockpit cam's steering wheel: its frame from a wheel's vertices, and the
// cut that takes a wheel out of the cabin's mesh (the parts wholly inside the
// cylinder round the column go, a part reaching out of it stays whole)
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import './ts-hooks.mjs';

const { CABIN, OUTSIDE, cockpitFov, cutWheel, groupOutside, outsideView, wheelFrame } = await import(
    '../../src/Application/Racing/Vehicle/cockpit.ts'
);
const { CLUSTER, SCREENS, clusterText, clusterTheme, clusterTelemetry, default: ClusterReadout } = await import(
    '../../src/Application/Racing/Vehicle/clusterReadout.ts'
);
const { applyCarFinish } = await import('../../src/Application/Utils/CarFinish.ts');

const CENTER = [0.37, 0.5, 0.3];
const triangles = (geometry) =>
    (geometry.index ? geometry.index.count : geometry.getAttribute('position').count) / 3;

// one cabin mesh: a rim facing the driver (-z), and the column running from
// its middle forward into the dash, in centimetres under a scale like the
// exports
const cabin = () => {
    const rim = new THREE.TorusGeometry(0.18, 0.015, 8, 24).translate(...CENTER);
    const column = new THREE.CylinderGeometry(0.03, 0.03, 0.3, 12, 6, true)
        .rotateX(Math.PI / 2)
        .translate(CENTER[0], CENTER[1], CENTER[2] + 0.15);
    const geometry = mergeGeometries([rim, column]).scale(100, 100, 100);
    const material = new THREE.MeshStandardMaterial({ name: 'InteriorA' });
    const mesh = new THREE.Mesh(geometry, material);
    mesh.scale.setScalar(0.01);
    const model = new THREE.Group();
    model.add(mesh);
    model.updateMatrixWorld(true);
    return { model, mesh, rim: triangles(rim), column: triangles(column) };
};

const cut = {
    center: CENTER,
    axis: [0, 0, -1],
    radius: 0.21,
    along: [-0.05, 0.05],
    material: /InteriorA/,
};

test('the rim leaves the cabin mesh, the column stays', () => {
    const { model, mesh, rim, column } = cabin();
    const before = mesh.geometry;
    const pieces = cutWheel(model, cut);
    assert.equal(pieces.length, 1);
    assert.equal(triangles(pieces[0].geometry), rim);
    assert.equal(triangles(mesh.geometry), column);
    assert.equal(pieces[0].parent, mesh.parent);
    // a clone of the model shares its geometries, so they're never changed
    assert.notEqual(mesh.geometry, before);
    assert.equal(triangles(before), rim + column);
});

test('the cut piece stays where the rim was', () => {
    const { model } = cabin();
    const [piece] = cutWheel(model, cut);
    piece.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(piece);
    const middle = box.getCenter(new THREE.Vector3());
    assert.ok(middle.distanceTo(new THREE.Vector3(...CENTER)) < 1e-3, `middle ${middle.toArray()}`);
    assert.ok(Math.abs(box.max.x - box.min.x - 0.39) < 1e-3, `width ${box.max.x - box.min.x}`);
});

test('nothing is cut from another material or outside the cylinder', () => {
    const { model, mesh, rim, column } = cabin();
    assert.equal(cutWheel(model, { ...cut, material: /Paint/ }).length, 0);
    assert.equal(cutWheel(model, { ...cut, radius: 0.1 }).length, 0);
    assert.equal(triangles(mesh.geometry), rim + column);
});

// a rim raked back 25 degrees with one spoke out to the side, in centimetres
// under a scale, at a car's wheel spot
const RAKE = THREE.MathUtils.degToRad(25);
const raked = (radius = 0.18, turn = new THREE.Euler(RAKE, 0, 0)) => {
    const rim = new THREE.TorusGeometry(radius, 0.015, 8, 32);
    const spoke = new THREE.BoxGeometry(radius, 0.04, 0.02).translate(radius / 2, 0, 0);
    rim.deleteAttribute('uv');
    spoke.deleteAttribute('uv');
    const geometry = mergeGeometries([rim, spoke])
        .applyMatrix4(new THREE.Matrix4().makeRotationFromEuler(turn))
        .translate(...CENTER)
        .scale(100, 100, 100);
    const mesh = new THREE.Mesh(geometry);
    mesh.scale.setScalar(0.01);
    new THREE.Group().add(mesh).updateMatrixWorld(true);
    return mesh;
};

test('a wheel turns about the middle of its rim, its axis up the column', () => {
    const frame = wheelFrame([raked()]);
    assert.ok(frame);
    assert.ok(frame.center.distanceTo(new THREE.Vector3(...CENTER)) < 0.002, `center ${frame.center.toArray()}`);
    // toward the driver (-z) and up, as a raked column runs
    const column = new THREE.Vector3(0, Math.sin(RAKE), -Math.cos(RAKE));
    assert.ok(frame.axis.dot(column) > 0.999, `axis ${frame.axis.toArray()}`);
    assert.ok(Math.abs(frame.radius - 0.195) < 0.005, `radius ${frame.radius}`);
});

test('parts that are no steering wheel give no frame', () => {
    assert.equal(wheelFrame([raked(0.4)]), null);
    assert.equal(wheelFrame([raked(0.05)]), null);
    assert.equal(wheelFrame([raked(0.18, new THREE.Euler(0, Math.PI / 2, 0))]), null);
    assert.equal(wheelFrame([new THREE.Mesh(new THREE.PlaneGeometry(0.3, 0.3))]), null);
});

test("a remote player's clone of the car keeps its tint while the player sits inside", () => {
    const glass = new THREE.MeshStandardMaterial({ transparent: true, opacity: 0.12 });
    glass.userData = { tintZone: 'windshield', tintOpacity: 0.5 };
    const car = new THREE.Group();
    car.add(new THREE.Mesh(new THREE.PlaneGeometry(1, 1), glass));
    const cabin = new THREE.Group();
    cabin.name = CABIN;
    car.add(cabin);
    const clone = car.clone(true);
    outsideView(clone);
    const own = clone.children[0].material;
    assert.notEqual(own, glass);
    assert.equal(own.opacity, 0.5);
    assert.equal(glass.opacity, 0.12);
    assert.equal(clone.getObjectByName(CABIN).visible, false);
});

test('glass with no tint of its own is marked for the cockpit cam to clear', () => {
    const pane = (name, extra = {}) =>
        new THREE.Mesh(
            new THREE.PlaneGeometry(1, 1),
            new THREE.MeshStandardMaterial({ name, transparent: true, opacity: 0.25, ...extra })
        );
    const glass = pane('Car_2018Window_Material1');
    const badge = pane('Car_2018BadgeA_Material1');
    const lamp = pane('Lamp_Glass', { map: new THREE.Texture() });
    const model = new THREE.Group().add(glass, badge, lamp);
    applyCarFinish(model, { race: { visualForwardAxis: 'positiveZ' } });
    assert.equal(glass.material.userData.tintZone, 'windshield');
    // the look from outside, put back when the driver leaves the cockpit cam
    assert.equal(glass.material.userData.tintOpacity, 0.25);
    assert.equal(glass.material.opacity, 0.25);
    assert.equal(badge.material.userData.tintZone, undefined);
    assert.equal(lamp.material.userData.tintZone, undefined);
});

test('the cockpit view keeps the dash in frame on any screen', () => {
    const across = (aspect) => {
        const half = THREE.MathUtils.degToRad(cockpitFov(aspect)) / 2;
        return THREE.MathUtils.radToDeg(Math.atan(Math.tan(half) * aspect)) * 2;
    };
    for (const aspect of [16 / 9, 21 / 9, 844 / 390]) assert.equal(cockpitFov(aspect), 65);
    // a tablet and a squarer window get taller to see as far to the sides
    for (const aspect of [4 / 3, 1, 0.9]) {
        assert.ok(cockpitFov(aspect) >= 65 && cockpitFov(aspect) <= 92, `${aspect}`);
        assert.ok(across(aspect) >= 78 - 1e-6, `${aspect}: ${across(aspect)}`);
    }
    // a phone held upright stops where the edges would stretch
    assert.equal(cockpitFov(390 / 844), 92);
});

test("the live screen shows the car's gear, speed and revs", () => {
    const state = { speedKph: 0, gear: 1, rpm: 0, redlineRpm: 7000, maxRpm: 8000 };
    assert.deepEqual(clusterText(state), { speed: '0', gear: '1', lit: 0, red: 35 });
    assert.equal(clusterText({ ...state, gear: 0 }).gear, 'N');
    assert.equal(clusterText({ ...state, gear: -1 }).gear, 'R');
    assert.equal(clusterText({ ...state, speedKph: 211.6 }).speed, '212');
    assert.equal(clusterText({ ...state, rpm: 4000 }).lit, 20);
    // over the limiter the bar is full, not longer
    assert.equal(clusterText({ ...state, rpm: 9000 }).lit, 40);
    // the amg one's own screen has a P painted on
    assert.ok(SCREENS['amg-one']);
});

test('the OEM digital cluster picks per-brand themes and computes live telemetry pods', () => {
    assert.equal(clusterTheme('amg-one').id, 'amg');
    assert.equal(clusterTheme('ferrari-sf90-stradale').id, 'ferrari');
    assert.equal(clusterTheme('lamborghini-huracan').hexBadge, true);
    assert.equal(clusterTheme('bmw-m8-competition-coupe').stripes?.length, 3);
    assert.equal(clusterTheme('mclaren-senna').id, 'mclaren');
    assert.equal(clusterTheme('porsche-918-spyder').id, 'porsche');
    assert.equal(clusterTheme('toyota-crown-platinum').id, 'toyota');
    assert.equal(clusterTheme('unknown-car').id, 'default');

    // progressive shift lights ramp toward redline and flash near the limiter
    const low = clusterTelemetry({
        carId: 'amg-one',
        speedKph: 145,
        gear: 4,
        rpm: 5000,
        redlineRpm: 11000,
        maxRpm: 12000,
        throttle: 0.72,
        brake: 0,
        track: 'ring',
        lapRunning: true,
        lapTimeMs: 92340,
        bestLapMs: 398120,
        absEnabled: true,
        tcEnabled: true,
    });
    assert.equal(low.shiftLit, 0);
    assert.equal(low.shiftFlash, false);
    assert.equal(low.throttlePct, 72);
    assert.equal(low.modeLabel, 'RACE');
    assert.equal(low.rightTitle, 'LAP TIME');
    assert.equal(low.rightPrimary, '1:32.34');

    const redline = clusterTelemetry({
        carId: 'ferrari-sf90-stradale',
        speedKph: 298,
        gear: 7,
        rpm: 7900,
        redlineRpm: 8000,
        maxRpm: 9000,
        throttle: 1,
        brake: 0,
        limiter: true,
        track: 'drift',
        driftScore: 18450,
        driftChain: 3200,
        driftMultiplier: 2.5,
    });
    assert.equal(redline.shiftLit, 15);
    assert.equal(redline.shiftFlash, true);
    assert.equal(redline.modeLabel, 'DRIFT');
    assert.equal(redline.rightTitle, 'DRIFT PTS');
    assert.equal(redline.rightPrimary, '18,450');
    assert.equal(redline.rightSecondary, '+3200 x2.5');

    // custom cockpit FOV respects user preference while still protecting narrow screens
    assert.equal(cockpitFov(16 / 9, 75), 75);
    assert.equal(cockpitFov(16 / 9, 58), 58);
    assert.equal(cockpitFov(390 / 844, 58), 92);
});

test('the OEM cluster caches its static background per car and renders both arc and strip layouts', async () => {
    await import('./dom-shim.mjs');
    const readout = new ClusterReadout();
    // arc layout (amg-one)
    readout.fit('amg-one', 11000, 12000);
    assert.ok(readout.canvas.width > 600 && readout.canvas.height === 320);
    const amgBg = readout.bgKey;
    readout.update({
        carId: 'amg-one',
        speedKph: 210,
        gear: 5,
        rpm: 9800,
        redlineRpm: 11000,
        maxRpm: 12000,
        throttle: 0.9,
        brake: 0,
    });
    assert.equal(readout.bgKey, amgBg);
    // strip layout (mclaren-senna ultra-wide track screen)
    readout.fit('mclaren-senna', 8250, 9000);
    assert.notEqual(readout.bgKey, amgBg);
    assert.ok(readout.canvas.width / readout.canvas.height > 3.15);
    readout.update({
        carId: 'mclaren-senna',
        speedKph: 265,
        gear: 6,
        rpm: 8100,
        redlineRpm: 8250,
        maxRpm: 9000,
        throttle: 1,
        brake: 0,
    });
    assert.ok(readout.shown.startsWith('mclaren-senna|265|6|'));
});

test("the jesko's wiper is its own part, back for anyone looking from outside", () => {
    const material = new THREE.MeshStandardMaterial({ name: 'jeskoVehicle_Exterior_mm_misc1' });
    const wiper = new THREE.BoxGeometry(0.03, 0.6, 0.03).translate(0.005, 0.57, 1.35);
    const lamp = new THREE.BoxGeometry(0.2, 0.1, 0.1).translate(0.8, 0.4, 1.9);
    const mesh = new THREE.Mesh(mergeGeometries([wiper, lamp]), material);
    const model = new THREE.Group().add(mesh);
    model.updateMatrixWorld(true);
    groupOutside(model, 'koenigsegg-jesko');
    const outside = model.getObjectByName(OUTSIDE);
    assert.equal(triangles(outside.children[0].geometry), triangles(wiper));
    assert.equal(triangles(mesh.geometry), triangles(lamp));

    // from the seat, then a clone for the garage's or another player's view
    outside.visible = false;
    const cluster = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), new THREE.MeshBasicMaterial());
    cluster.name = CLUSTER;
    model.add(cluster);
    outsideView(model);
    assert.equal(outside.visible, true);
    assert.equal(cluster.visible, false);
});
