// every car's dash: a live screen in its brand's colors, in the driver's view
// and following the revs, both in the garage's interior and in a race
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildCar, carOptions } from './race-cars.mjs';

const { CLUSTER, SCREENS, clusterTheme } = await import(
    '../../src/Application/Racing/Vehicle/clusterReadout.ts'
);

const COLUMNS = 11;
const ROWS = 6;

// the share of the screen the driver sees past the dash, its hood and column.
// the steering wheel turns out of the way, and glass is looked through
const visibleShare = (vehicle, model, screen, eye) => {
    const frame = model.parent;
    const blockers = [];
    model.traverse((child) => {
        if (!child.isMesh || child === screen || !child.visible) return;
        if (child.material.transparent || child.name === CLUSTER) return;
        for (let node = child; node; node = node.parent) if (node === vehicle.steeringSpin) return;
        blockers.push(child);
    });
    const [width, height] = SCREENS[vehicle.currentCarId].size;
    const from = eye.clone().applyMatrix4(frame.matrixWorld);
    const caster = new THREE.Raycaster();
    let seen = 0;
    const map = [];
    for (let row = 0; row < ROWS; row++) {
        let line = '';
        for (let column = 0; column < COLUMNS; column++) {
            // the middle of each cell: the rounded bezel is not reading matter
            const point = new THREE.Vector3(
                ((column + 0.5) / COLUMNS - 0.5) * width,
                (0.5 - (row + 0.5) / ROWS) * height,
                0
            ).applyMatrix4(screen.matrixWorld);
            const way = point.clone().sub(from);
            caster.far = way.length() - 0.0005;
            caster.set(from, way.normalize());
            const clear = !caster.intersectObjects(blockers, false).length;
            if (clear) seen++;
            line += clear ? '.' : '#';
        }
        map.push(line);
    }
    return { share: seen / (COLUMNS * ROWS), map: map.join('\n') };
};

test('every car has a screen with its own brand on it', () => {
    assert.equal(carOptions.length, 21);
    for (const { id } of carOptions) {
        assert.ok(SCREENS[id], `${id} has no screen`);
        assert.notEqual(clusterTheme(id).id, 'default', `${id} has no brand theme`);
    }
});

for (const option of carOptions) {
    test(`${option.id}: the cluster is in view and live in the garage and in a race`, async () => {
        const { vehicle, model } = await buildCar(option);
        const screen = model.getObjectByName(CLUSTER);
        assert.ok(screen, 'no screen in the cabin');
        assert.equal(screen.visible, false, 'the screen is lit outside the cockpit');

        vehicle.setCockpitView(true);
        assert.equal(screen.visible, true);
        vehicle.root.updateMatrixWorld(true);

        const eye = new THREE.Vector3().fromArray(model.userData.raceCockpitEye);
        const { share, map } = visibleShare(vehicle, model, screen, eye);
        assert.ok(share >= 0.9, `only ${Math.round(share * 100)}% of the screen shows:\n${map}`);

        const { idleRpm, redlineRpm } = option.race;
        const readout = vehicle.cluster;
        let now = performance.now();
        const realNow = performance.now;
        performance.now = () => now;
        try {
            for (const mode of ['garage', 'race']) {
                const draw = (share) => {
                    now += 200;
                    const rpm = idleRpm + (redlineRpm - idleRpm) * share;
                    if (mode === 'garage') {
                        // Garage.tsx's rev: RaceManager.updateGarageRev passes this
                        vehicle.updateCluster({ rpm, throttle: share, limiter: false, inGarage: true });
                    } else {
                        vehicle.rpm = rpm;
                        vehicle.updateCluster();
                    }
                    return readout.shown;
                };
                const keys = [0, 0.25, 0.5, 0.75, 1].map(draw);
                assert.equal(new Set(keys).size, 5, `${mode}: stuck at ${keys[0]}`);
                const sweep = keys.map((key) => Number(key.split('|')[3]));
                const leds = keys.map((key) => Number(key.split('|')[4]));
                for (let i = 1; i < sweep.length; i++)
                    assert.ok(sweep[i] > sweep[i - 1], `${mode}: the needle went ${sweep}`);
                assert.equal(leds[0], 0, `${mode}: shift lights on at idle`);
                assert.equal(leds[4], 15, `${mode}: shift lights at the redline`);
            }
        } finally {
            performance.now = realNow;
        }
    });
}
