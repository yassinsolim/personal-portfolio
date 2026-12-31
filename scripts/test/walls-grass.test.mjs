// walls and grass are forgiving but never free: a graze or a wheel on the
// grass costs a little, a crash a lot, and staying on the road is quicker
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import './ts-hooks.mjs';

const { default: VehiclePhysics } = await import('../../src/Application/Racing/Vehicle/VehiclePhysics.ts');
const { buildPhysicsSpec } = await import('../../src/Application/Racing/Vehicle/carPhysics.ts');
const { ASSIST_PRESETS } = await import('../../src/Application/Racing/Vehicle/assists.ts');
const { carOptionsById } = await import('../../src/Application/carOptions.ts');
const garage = await import('../../src/Application/Racing/Garage/garage.ts');
const { SURFACE_GRIP, SURFACE_DRAG, grassPatch } = await import(
    '../../src/Application/Racing/Vehicle/surfaceGrip.ts'
);

const geometry = JSON.parse(fs.readFileSync(new URL('../race-car-geometry.json', import.meta.url), 'utf8'));
const DT = 1 / 60;
const ground = (grip, drag) => ({
    grounded: true,
    slopeForward: 0,
    slopeLeft: 0,
    normalScale: 1,
    grip: [grip, grip, grip, grip],
    drag: [drag, drag, drag, drag],
});
const ASPHALT = ground(1, 0);
const GRASS = ground(SURFACE_GRIP.grass, SURFACE_DRAG.grass);

const makeCar = (kph = 0, id = 'bmw-e92-m3') => {
    const g = geometry[id];
    const spec = garage.applyTune(
        buildPhysicsSpec(carOptionsById[id], {
            wheelbase: g.wheelbase,
            trackFront: g.trackFront,
            trackRear: g.trackRear,
            wheelRadius: g.modelWheelRadius,
        }),
        garage.STOCK_TUNE,
        garage.STOCK_LOOK
    );
    const car = new VehiclePhysics(spec);
    Object.assign(car.assists, ASSIST_PRESETS.standard, { autoGears: true });
    car.reset(0, kph / 3.6);
    return car;
};
const kph = (car) => Math.hypot(car.vx, car.vy) * 3.6;
const drive = (car, controls, surface, seconds, each) => {
    for (let t = 0; t < seconds; t += DT) {
        car.step(DT, controls, surface, controls.steer);
        each?.(t);
    }
};

test('a wall hit takes speed by how hard the car went in', () => {
    // the front left corner into a wall on the left at an angle to it
    const lost = (degrees) => {
        const car = makeCar(200);
        const angle = (degrees * Math.PI) / 180;
        car.wallContact(2, 0.9, -Math.sin(angle), -Math.cos(angle));
        return 1 - kph(car) / 200;
    };
    const graze = lost(3);
    const hit = lost(10);
    const crash = lost(30);
    assert.ok(graze > 0.03 && graze < 0.12, `a 3 degree graze lost ${(graze * 100).toFixed(0)}%`);
    assert.ok(hit > 0.15 && hit < 0.35, `a 10 degree hit lost ${(hit * 100).toFixed(0)}%`);
    assert.ok(crash > 0.5, `a 30 degree crash lost ${(crash * 100).toFixed(0)}%`);
    assert.ok(lost(90) > 0.9, 'head on still stops the car');

    const leaving = makeCar(200);
    assert.equal(leaving.wallContact(2, 0.9, Math.sin(0.1), -Math.cos(0.1)), 0);
    assert.equal(Math.round(kph(leaving)), 200);
});

test('riding along a wall bleeds speed, whatever the step rate', () => {
    // pressed into a wall on the left at 1 g, as steering into it does
    const ride = (dt) => {
        const car = makeCar(200);
        for (let t = 0; t < 1; t += dt) {
            car.vy += 9.81 * dt;
            car.wallContact(0, 0.9, 0, -1);
        }
        return kph(car);
    };
    const after = ride(1 / 60);
    assert.ok(after > 130 && after < 170, `a second on the wall left ${after.toFixed(0)} km/h of 200`);
    assert.ok(Math.abs(ride(1 / 240) - after) < 6, 'the step rate barely matters');

    // brushing it costs a little
    const brush = makeCar(200);
    for (let t = 0; t < 1; t += DT) {
        brush.vy += 0.5 * DT;
        brush.wallContact(0, 0.9, 0, -1);
    }
    assert.ok(kph(brush) > 190, `a light brush left ${kph(brush).toFixed(0)} km/h`);
});

test('a driver who hits a wall at 15 degrees steers off it and drives on', () => {
    for (const id of ['bmw-e92-m3', 'toyota-crown-platinum', 'mclaren-senna']) {
        const car = makeCar(150, id);
        car.yaw = (15 * Math.PI) / 180;
        // meters left of the wall's face, for the car's center
        let x = -2;
        let turned = 0;
        let lastTouch = 0;
        let early = 0;
        for (let t = 0; t < 4; t += DT) {
            // steers for 6 degrees away from the wall until it's 3 m off it
            const goal = x > -3 ? -0.1 : 0;
            const steer = Math.max(-1, Math.min(1, (goal - car.yaw) * 4));
            car.step(DT, { throttle: 1, brake: 0, handbrake: 0, steer }, ASPHALT, steer);
            x += car.displacementX;
            const sin = Math.sin(car.yaw);
            const cos = Math.cos(car.yaw);
            const corners = [2.2, -2.2].flatMap((cx) => [0.9, -0.9].map((cy) => [cx, cy]));
            const reach = ([cx, cy]) => x + cx * sin + cy * cos;
            const [cx, cy] = corners.reduce((a, b) => (reach(b) > reach(a) ? b : a));
            const deep = reach([cx, cy]);
            if (deep > 0) {
                x -= deep;
                car.wallContact(cx, cy, -sin, -cos);
                lastTouch = t;
            }
            turned = Math.max(turned, Math.abs(car.yaw));
            if (t < 1) early = kph(car);
        }
        assert.ok(lastTouch > 0, `${id} never reached the wall`);
        assert.ok(early > 75, `${id} was down to ${early.toFixed(0)} km/h a second in`);
        assert.ok(lastTouch < 2, `${id} was still on the wall after ${lastTouch.toFixed(1)} s`);
        assert.ok(turned < 0.8, `${id} swung ${((turned * 180) / Math.PI).toFixed(0)} degrees round`);
        assert.ok(car.vx * 3.6 > 110, `${id} was doing ${(car.vx * 3.6).toFixed(0)} km/h after 4 s`);
    }
});

test('grass grip is patchy, always well under the road, and changes smoothly', () => {
    let min = Infinity;
    let max = -Infinity;
    let jump = 0;
    let last = grassPatch(0, -120);
    for (let i = 1; i <= 4000; i++) {
        const x = i * 0.05;
        const value = grassPatch(x, x * 0.37 - 120);
        min = Math.min(min, value);
        max = Math.max(max, value);
        jump = Math.max(jump, Math.abs(value - last));
        last = value;
    }
    assert.ok(min >= 0.85 && max <= 1.1, `patches ran ${min.toFixed(2)} to ${max.toFixed(2)}`);
    assert.ok(max - min > 0.15, 'patches differ');
    assert.ok(jump < 0.05, `grip jumped ${jump.toFixed(3)} in 5 cm`);
    assert.ok(SURFACE_GRIP.grass * 1.1 < 0.75, 'its best patch is well under the road');
});

test('grass slows a car a little, and stops and corners worse than the road', () => {
    const coast = (surface) => {
        const car = makeCar(150);
        drive(car, { throttle: 0, brake: 0, handbrake: 0, steer: 0 }, surface, 3);
        return kph(car);
    };
    const drag = coast(ASPHALT) - coast(GRASS);
    assert.ok(drag > 4 && drag < 15, `grass took ${drag.toFixed(0)} km/h more in 3 s`);

    const stop = (surface) => {
        const car = makeCar(100);
        let meters = 0;
        drive(car, { throttle: 0, brake: 1, handbrake: 0, steer: 0 }, surface, 8, () => {
            meters += Math.max(0, car.vx) * DT;
        });
        return meters;
    };
    assert.ok(stop(GRASS) > stop(ASPHALT) * 1.2, `stopping took ${stop(GRASS).toFixed(0)} m against ${stop(ASPHALT).toFixed(0)} m`);

    const corner = (surface) => {
        const car = makeCar(90);
        let lateral = 0;
        drive(car, { throttle: 0.4, brake: 0, handbrake: 0, steer: 1 }, surface, 2.5, (t) => {
            if (t > 1.5) lateral = Math.max(lateral, Math.abs(car.vx * car.yawRate) / 9.81);
        });
        return lateral;
    };
    assert.ok(corner(GRASS) < corner(ASPHALT) * 0.8, `grass cornered at ${corner(GRASS).toFixed(2)} g against ${corner(ASPHALT).toFixed(2)} g`);
});

test('two wheels on the grass at full throttle do not drag the car into the wall', () => {
    const { grass } = SURFACE_GRIP;
    const leftOnGrass = {
        ...ASPHALT,
        grip: [grass, 1, grass, 1],
        drag: [SURFACE_DRAG.grass, 0, SURFACE_DRAG.grass, 0],
    };
    // it was 7 m and more. a mild car, all wheel drive, and the wildest
    for (const id of ['bmw-e92-m3', 'toyota-crown-platinum', 'mclaren-senna']) {
        const car = makeCar(120, id);
        let sideways = 0;
        drive(car, { throttle: 1, brake: 0, handbrake: 0, steer: 0 }, leftOnGrass, 2, () => {
            sideways += car.displacementX;
        });
        assert.ok(Math.abs(sideways) < 3.5, `${id} went ${sideways.toFixed(1)} m sideways in 2 s`);
    }
});
