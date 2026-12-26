// the garage's one click setups, on every car: they survive saving and
// sharing, the badge knows them, the track one laps the ring quickest and the
// drift one slides around the drift park. and every rim has its picture
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { loadTrack } from './race-world.mjs';

const { buildDriftParkData } = await import('../../src/Application/Racing/Track/driftPark.ts');
const { buildRacingLine } = await import('../../src/Application/Racing/Track/racingLine.ts');
const { drain } = await import('../../src/Application/Racing/slicing.ts');
const { buildPhysicsSpec } = await import('../../src/Application/Racing/Vehicle/carPhysics.ts');
const { default: VehiclePhysics } = await import(
    '../../src/Application/Racing/Vehicle/VehiclePhysics.ts'
);
const { ASSIST_PRESETS } = await import('../../src/Application/Racing/Vehicle/assists.ts');
const { measureEnvelope, simulateLap } = await import(
    '../../src/Application/Racing/Vehicle/performance.ts'
);
const { carOptions } = await import('../../src/Application/carOptions.ts');
const garage = await import('../../src/Application/Racing/Garage/garage.ts');
const { presetsFor, presetOf } = await import('../../src/Application/Racing/Garage/presets.ts');

const geometry = JSON.parse(
    fs.readFileSync(new URL('../race-car-geometry.json', import.meta.url), 'utf8')
);
const lookOf = (preset) => ({ ...garage.STOCK_LOOK, paint: '#123456', ...preset.look });
const specOf = (option, preset) => {
    const g = geometry[option.id];
    return garage.applyTune(
        buildPhysicsSpec(option, {
            wheelbase: g.wheelbase,
            trackFront: g.trackFront,
            trackRear: g.trackRear,
            wheelRadius: g.modelWheelRadius,
        }),
        preset.tune,
        lookOf(preset),
        option.id
    );
};

test('every car has the four presets, and each survives a save and a share', () => {
    assert.equal(carOptions.length, 21);
    for (const { id } of carOptions) {
        const presets = presetsFor(id);
        assert.deepEqual(presets.map((preset) => preset.id), ['stock', 'track', 'drift', 'street']);
        for (const preset of presets) {
            const label = `${id} ${preset.id}`;
            const look = lookOf(preset);
            assert.deepEqual(garage.sanitizeTune(preset.tune), preset.tune, label);
            assert.deepEqual(garage.sanitizeLook(look), look, label);
            assert.equal(presetOf(id, preset.tune, look), preset.id, label);
            assert.equal(garage.isStockSetup(preset.tune, look), preset.id === 'stock', label);
            if (preset.id === 'stock') continue;
            const shared = garage.decodeTune(garage.tuneCode(preset.tune, look));
            assert.deepEqual(shared.tune, preset.tune, label);
            assert.equal(presetOf(id, shared.tune, shared), preset.id, label);
        }
    }
});

test('changing any setting makes a preset custom, paint and wheels do not', () => {
    const changes = {
        power: 0.9, tires: 'street', springsFront: -1, springsRear: -1, damping: -1, diff: -1,
        gearing: -1, brakeBias: 0.7, brakes: 'street', brakePressure: 1.2, engine: 'v10',
        induction: 'super', drivetrain: 'awd',
    };
    const look = (preset) => ({ ...lookOf(preset), wheels: 'mclaren-p1', rims: '#ffffff' });
    for (const preset of presetsFor('bmw-e92-m3')) {
        assert.equal(presetOf('bmw-e92-m3', preset.tune, look(preset)), preset.id);
        for (const [key, value] of Object.entries(changes))
            assert.equal(
                presetOf('bmw-e92-m3', { ...preset.tune, [key]: value }, look(preset)),
                null,
                `${preset.id}: ${key}`
            );
        for (const key of ['angleKit', 'speedLimiter'])
            assert.equal(
                presetOf('bmw-e92-m3', { ...preset.tune, [key]: !preset.tune[key] }, look(preset)),
                null,
                `${preset.id}: ${key}`
            );
        assert.equal(presetOf('bmw-e92-m3', preset.tune, { ...look(preset), ride: 1 }), null);
        assert.equal(presetOf('bmw-e92-m3', preset.tune, { ...look(preset), spoiler: 'oem' }), null);
    }
});

test('track laps the ring quickest, then street, then stock', async () => {
    const line = drain(buildRacingLine(await loadTrack()));
    for (const option of carOptions) {
        const [stock, track, , street] = presetsFor(option.id).map(
            (preset) => simulateLap(measureEnvelope(specOf(option, preset)), line).time
        );
        const label = `${option.id}: stock ${stock.toFixed(1)}, street ${street.toFixed(1)}, track ${track.toFixed(1)}`;
        assert.ok(street < stock - 5, label);
        assert.ok(track < stock * 0.92, label);
        assert.ok(track < street - 5, label);
    }
});

// a lap of the drift park the way someone on the keyboard drifts it: a pull of
// the handbrake into each corner, then the throttle on and off to hold it.
// how long the car went sideways, and whether it hit the wall
const park = buildDriftParkData();
const DT = 1 / 60;
const FLAT = {
    grounded: true,
    slopeForward: 0,
    slopeLeft: 0,
    normalScale: 1,
    grip: [1, 1, 1, 1],
    drag: [0, 0, 0, 0],
};
const count = park.points.length;
// the physics' plane: x forward, y left
const at = (i) => {
    const point = park.points[((i % count) + count) % count];
    return [point[2], point[0]];
};
const turn = (a) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp1 = (value) => Math.max(-1, Math.min(1, value));
const bearing = (i) => {
    const a = at(i);
    const b = at(i + 1);
    return Math.atan2(b[1] - a[1], b[0] - a[0]);
};
const driftLap = (spec, limitKph) => {
    const car = new VehiclePhysics(spec);
    Object.assign(car.assists, ASSIST_PRESETS.standard, { autoGears: true });
    car.reset(0, 8);
    const heading = bearing(0) - car.yaw;
    const c = { throttle: 0, brake: 0, handbrake: 0, steer: 0 };
    let [x, y] = at(0);
    let sideways = 0;
    let pull = 0;
    let sincePull = 9;
    let i = 0;
    for (let time = 0; i < count && time < 240; time += DT) {
        const v = car.getSpeed();
        const yaw = car.yaw + heading;
        const go = yaw + Math.atan2(car.vy, car.vx);
        x += v * Math.cos(go) * DT;
        y += v * Math.sin(go) * DT;
        for (;;) {
            const a = at(i);
            const b = at(i + 1);
            if ((x - b[0]) * (b[0] - a[0]) + (y - b[1]) * (b[1] - a[1]) < 0) break;
            i++;
        }
        const [ax, ay] = at(i);
        const h = bearing(i);
        const lateral = -(x - ax) * Math.sin(h) + (y - ay) * Math.cos(h);
        if (Math.abs(lateral) > 21) return { sideways, wall: true };
        const aim = at(i + Math.max(2, Math.round((v * 0.7) / park.spacing)));
        const want = turn(Math.atan2(aim[1] - y, aim[0] - x) - go);
        const ahead = i + Math.round((v * 0.45) / park.spacing);
        const bend = turn(bearing(ahead + 3) - bearing(ahead - 3)) / (6 * park.spacing);
        const slip = turn(yaw - go);
        const corner = Math.abs(bend) > 1 / 90;
        const drifting = Math.abs(slip) > 0.15;
        const toofar = Math.abs(slip) > 0.75;
        sincePull += DT;
        if (corner && Math.sign(bend) * slip < 0.1 && sincePull > 1.4 && v > 9) {
            pull = 0.3;
            sincePull = 0;
        }
        pull -= DT;
        const target = Math.min(limitKph / 3.6, Math.sqrt(9 / Math.max(0.004, Math.abs(bend))));
        const steer = clamp1(want * 3 - (toofar ? Math.sign(slip) * 0.8 : 0));
        c.steer += Math.max(-DT * 6, Math.min(DT * 6, steer - c.steer));
        c.handbrake = pull > 0 ? 1 : 0;
        const wide = Math.abs(lateral) > 8 && Math.sign(lateral) === Math.sign(turn(go - h));
        if (c.handbrake) c.throttle = 0;
        else if (drifting)
            c.throttle = corner && !wide && !toofar && (v < target || time % 0.5 < 0.25) ? 1 : 0;
        else c.throttle = v < target ? 1 : 0;
        c.brake = (wide && v > 8) || (v > target * 1.15 && !drifting) ? 0.6 : 0;
        car.step(DT, c, FLAT, c.steer);
        if (Math.abs(slip) > 0.21 && v > 7) sideways += DT;
    }
    return { sideways, wall: false };
};

test('the drift preset slides around the drift park, and longer than stock', () => {
    const speeds = [40, 48, 56, 64];
    let stockTotal = 0;
    let driftTotal = 0;
    for (const option of carOptions) {
        const [stock, , drift] = presetsFor(option.id).map((preset) => {
            const spec = specOf(option, preset);
            const laps = speeds.map((speed) => driftLap(spec, speed));
            return {
                sideways: laps.reduce((sum, lap) => sum + lap.sideways, 0) / laps.length,
                walls: laps.filter((lap) => lap.wall).length,
            };
        });
        const label = `${option.id}: ${stock.sideways.toFixed(0)} s stock, ${drift.sideways.toFixed(0)} s drift, ${drift.walls} walls`;
        assert.ok(drift.sideways > 25, label);
        assert.ok(drift.sideways > stock.sideways * 0.8, label);
        assert.ok(drift.walls <= 1, label);
        stockTotal += stock.sideways;
        driftTotal += drift.sideways;
    }
    assert.ok(
        driftTotal > stockTotal * 1.6,
        `${driftTotal.toFixed(0)} s against ${stockTotal.toFixed(0)} s over all cars`
    );
});

test('every rim in the garage has a small square picture', () => {
    for (const { id } of carOptions) {
        const file = fs.readFileSync(
            new URL(`../../static/images/wheels/${id}.webp`, import.meta.url)
        );
        assert.equal(file.toString('latin1', 0, 4) + file.toString('latin1', 8, 12), 'RIFFWEBP', id);
        assert.ok(file.length > 1000 && file.length < 12000, `${id}: ${file.length} bytes`);
    }
});
