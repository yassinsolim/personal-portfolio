// which way the wheels of all 21 cars point and roll, measured on the shipped
// models after the game has prepared them: a left turn (positive steer) points
// the front tyres at the car's left, and driving forward rolls every wheel's
// top forward
import test from 'node:test';
import assert from 'node:assert/strict';
import * as THREE from 'three';
import { buildCar, carOptions } from './race-cars.mjs';

const STEER = 0.4;

// a sample of a node's vertices in the frame of `root`
const pointsOf = (node, root) => {
    root.updateWorldMatrix(true, true);
    const toRoot = root.matrixWorld.clone().invert();
    const points = [];
    node.traverse((mesh) => {
        const position = mesh.geometry?.attributes.position;
        if (!position) return;
        const matrix = toRoot.clone().multiply(mesh.matrixWorld);
        const step = Math.max(1, Math.floor(position.count / 600));
        for (let i = 0; i < position.count; i += step) {
            points.push(
                new THREE.Vector3().fromBufferAttribute(position, i).applyMatrix4(matrix)
            );
        }
    });
    return points;
};

const centre = (points) =>
    points
        .reduce((sum, point) => sum.add(point), new THREE.Vector3())
        .divideScalar(points.length);

// how far one set of points turned to become the other, in the plane of two
// axes, from the first toward the second
const turned = (before, after, from, to) => {
    const a = centre(before);
    const b = centre(after);
    let sin = 0;
    let cos = 0;
    before.forEach((point, i) => {
        const p = point.clone().sub(a);
        const q = after[i].clone().sub(b);
        cos += p[from] * q[from] + p[to] * q[to];
        sin += p[from] * q[to] - p[to] * q[from];
    });
    return Math.atan2(sin, cos);
};

const pose = (vehicle, steer, roll) => {
    vehicle.steerAngle = vehicle.steerVisualAngle = steer;
    vehicle.frontSpinAngle = vehicle.rearSpinAngle = roll;
    vehicle.updateWheelVisuals(0);
};

const near = (actual, expected, message) =>
    assert.ok(
        Math.abs(actual - expected) < 0.02,
        `${message}: ${actual.toFixed(3)} rad, expected ${expected}`
    );

test('all 21 cars point their front wheels into the turn and roll them forward', async () => {
    assert.equal(carOptions.length, 21);
    for (const option of carOptions) {
        const { vehicle } = await buildCar(option);
        const { root, wheelRig } = vehicle;
        assert.equal(wheelRig.length, 4, `${option.id}: four wheels`);

        // on the track, on the garage's turned stand, and as in the room
        for (const yaw of [0, 0.7, -Math.PI / 2]) {
            root.rotation.y = yaw;
            root.updateMatrixWorld(true);
            vehicle.configureWheelSpinAxes(wheelRig, vehicle.carModel);
            for (const wheel of wheelRig) {
                pose(vehicle, 0, 0);
                const straight = pointsOf(wheel.object, root);
                const at = centre(straight);
                const label = `${option.id} ${wheel.front ? 'front' : 'rear'} ${
                    at.x > 0 ? 'left' : 'right'
                } at ${yaw.toFixed(1)}`;
                assert.equal(at.z > 0, wheel.front, `${label}: on its own axle`);

                for (const steer of [STEER, -STEER]) {
                    pose(vehicle, steer, 0);
                    // forward (z) toward the left (x)
                    const steered = pointsOf(wheel.object, root);
                    near(
                        turned(straight, steered, 'z', 'x'),
                        wheel.front ? steer : 0,
                        `${label} steered`
                    );
                    assert.ok(
                        centre(steered).distanceTo(at) < 0.06,
                        `${label}: steers about its own middle`
                    );
                    if (!wheel.hub?.object.children.length) continue;
                    const brakes = pointsOf(wheel.hub.object, root);
                    pose(vehicle, 0, 0);
                    near(
                        turned(pointsOf(wheel.hub.object, root), brakes, 'z', 'x'),
                        steer,
                        `${label} brakes`
                    );
                }

                pose(vehicle, 0, 0.1);
                // up (y) toward the front (z)
                near(
                    turned(straight, pointsOf(wheel.object, root), 'y', 'z'),
                    0.1,
                    `${label} rolling`
                );
            }
        }

        assert.ok(vehicle.steeringSpin, `${option.id}: no driver's wheel to turn`);
        root.rotation.y = 0;
        pose(vehicle, 0, 0);
        vehicle.turnSteeringWheel();
        const centred = pointsOf(vehicle.steeringSpin, root);
        pose(vehicle, 0.02, 0);
        vehicle.turnSteeringWheel();
        // the rim's top goes to the driver's left
        assert.ok(
            turned(centred, pointsOf(vehicle.steeringSpin, root), 'y', 'x') > 0.1,
            `${option.id}: the driver's wheel turns left for a left turn`
        );
    }
});
