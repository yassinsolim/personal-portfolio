// the race's day and night: the clock and what holds it, every car's lamps
// sitting on the car and answering the pedal, and the lamps along both tracks
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildCar, carOptions } from './race-cars.mjs';
import { loadTrack, THREE } from './race-world.mjs';

const {
    default: TimeOfDay,
    DAY_SECONDS,
    START_HOUR,
    lampsWanted,
    sunElevationAt,
} = await import('../../src/Application/Racing/Visuals/TimeOfDay.ts');
const { clockText, readTimeMode, writeTimeMode } = await import(
    '../../src/Application/Racing/Visuals/timeMode.ts'
);
const { default: CarLights } = await import('../../src/Application/Racing/Vehicle/CarLights.ts');
const {
    default: TrackLamps,
    LampPool,
    POOL_AHEAD,
} = await import('../../src/Application/Racing/Track/TrackLamps.ts');

const FRAME = 1 / 60;
const run = (time, seconds, running = true) => {
    for (let t = 0; t < seconds; t += FRAME) time.update(FRAME, running);
};

test('the clock starts in daylight and a day takes 10 to 12 minutes', () => {
    const time = new TimeOfDay('auto');
    time.restart();
    assert.equal(time.hours, START_HOUR);
    assert.ok(time.sunElevation > 15, `the sun at ${time.sunElevation}`);
    assert.ok(DAY_SECONDS >= 600 && DAY_SECONDS <= 720);
    run(time, 30);
    assert.ok(Math.abs(time.hours - START_HOUR - 1) < 0.02, `${time.hours}`);
    // a paused race's clock stands
    const held = time.hours;
    run(time, 5, false);
    assert.equal(time.hours, held);
});

test('midnight wraps, with no jump in the light', () => {
    const time = new TimeOfDay('auto');
    time.hours = 23.9;
    time.update(0, true);
    const before = time.exposure;
    run(time, 6);
    assert.ok(time.hours > 0.05 && time.hours < 0.15, `${time.hours}`);
    assert.ok(Math.abs(time.exposure - before) < 0.02);
    assert.equal(clockText(time.clock({}).minutes).slice(0, 3), '00:');
});

test('nothing the hour sets jumps from one frame to the next, all day long', () => {
    const time = new TimeOfDay('auto');
    time.update(0, true);
    const look = () => [
        time.exposure,
        time.environment,
        time.lightIntensity / 5,
        time.fill,
        time.night,
        time.dusk,
        // the sun hands over to the moon while neither gives any
        (time.lightColor.r * time.lightIntensity) / 5,
        (time.lightColor.g * time.lightIntensity) / 5,
        (time.lightColor.b * time.lightIntensity) / 5,
        time.haze,
    ];
    let last = look();
    let lowest = time.lightDirection.y;
    for (let i = 0; i < DAY_SECONDS * 30; i++) {
        time.update(1 / 30, true);
        const now = look();
        now.forEach((value, k) => {
            assert.ok(Number.isFinite(value), `${k} at ${time.hours}`);
            assert.ok(Math.abs(value - last[k]) < 0.05, `${k} jumps at ${time.hours}: ${last[k]} to ${value}`);
        });
        lowest = Math.min(lowest, time.lightDirection.y);
        last = now;
    }
    // the shadow's light never comes from under the ground
    assert.ok(lowest > 0, `light from ${lowest}`);
});

test('day, sunset and night hold their hour, auto goes on from there', () => {
    const time = new TimeOfDay('auto');
    time.restart();
    for (const [mode, sun, lamps] of [
        ['night', (e) => e < -10, true],
        ['sunset', (e) => e > 0 && e < 10, true],
        ['day', (e) => e > 20, false],
    ]) {
        time.setMode(mode);
        run(time, 4);
        const held = time.hours;
        assert.ok(sun(time.sunElevation), `${mode}: the sun at ${time.sunElevation}`);
        assert.equal(time.lampsOn, lamps, mode);
        assert.equal(time.lamps, lamps ? 1 : 0, mode);
        run(time, 10);
        assert.equal(time.hours, held, mode);
    }
    const from = time.hours;
    time.setMode('auto');
    run(time, 3);
    assert.ok(time.hours > from && time.hours < from + 0.2);
});

test('the choice is kept, and a broken one is auto', () => {
    const store = new Map();
    const { localStorage } = window;
    window.localStorage = {
        getItem: (key) => store.get(key) ?? null,
        setItem: (key, value) => store.set(key, value),
    };
    try {
        assert.equal(readTimeMode(), 'auto');
        writeTimeMode('sunset');
        assert.equal(readTimeMode(), 'sunset');
        store.set([...store.keys()][0], 'noon');
        assert.equal(readTimeMode(), 'auto');
    } finally {
        window.localStorage = localStorage;
    }
});

test('lamps are on from 18:30 to 6:30, by hand until the hour says the same', () => {
    assert.deepEqual([18.4, 18.6, 23.9, 0.1, 6.4, 6.6, 12].map(lampsWanted), [
        false, true, true, true, true, false, false,
    ]);
    assert.ok(sunElevationAt(12) > 35 && sunElevationAt(0.5) < -10);
    const time = new TimeOfDay('auto');
    time.restart();
    assert.equal(time.toggleLamps(), true);
    run(time, 1);
    assert.equal(time.lamps, 1);
    assert.equal(time.toggleLamps(), false);
    run(time, 1);
    assert.equal(time.lamps, 0);
    // off by hand at night, the next evening's lamps come on by themselves
    time.hours = 23;
    run(time, 1);
    time.toggleLamps();
    run(time, 1);
    assert.equal(time.lamps, 0);
    time.hours = 12;
    run(time, 1);
    time.hours = 18.6;
    run(time, 1);
    assert.equal(time.lamps, 1);
});

test('every car has its lamps at both ends, on its own body', async (t) => {
    assert.equal(carOptions.length, 22);
    for (const option of carOptions) {
        await t.test(option.id, async () => {
            const { model } = await buildCar(option);
            model.updateMatrixWorld(true);
            const anchors = model.userData.raceLamps;
            assert.ok(anchors, 'no lamps');
            const { head, tail, third, front, rear, ground } = anchors;
            [...head, ...tail, ...(third || []), front, rear, ground].forEach((value) =>
                assert.ok(Number.isFinite(value))
            );
            // a pair, each side of the middle, at the car's corners
            assert.ok(head[0] > 0.4 && head[0] < 1.1, `headlight ${head}`);
            assert.ok(tail[0] > 0.3 && tail[0] < 1.1, `taillight ${tail}`);
            assert.ok(head[2] < front && head[2] > front - 1, `headlight ${head}, front ${front}`);
            assert.ok(tail[2] > rear && tail[2] < rear + 0.7, `taillight ${tail}, rear ${rear}`);
            assert.ok(head[1] > ground + 0.2 && tail[1] > ground + 0.2);
            if (third) assert.ok(third[2] < 0 && third[1] > ground + 0.6, `third ${third}`);

            // what glows is the car's own surface, not something hung on it
            const lamps = [];
            const body = new THREE.Box3();
            model.traverse((child) => {
                if (child.name === 'race-lamps') lamps.push(child);
                else if (child.isMesh && !child.name.startsWith('race-')) body.expandByObject(child);
            });
            body.expandByScalar(0.02);
            let lit = 0;
            const at = new THREE.Vector3();
            lamps.forEach((lamp) => {
                const { position } = lamp.geometry.attributes;
                for (let i = 0; i < position.count; i++) {
                    at.fromBufferAttribute(position, i).applyMatrix4(lamp.matrixWorld);
                    assert.ok(body.containsPoint(at), `a lamp at ${at.toArray()}`);
                }
                lit += position.count;
            });
            assert.ok(lit > 100 && lamps.length <= 3, `${lit} vertices in ${lamps.length} draws`);

            // running at night, brighter on the brakes, and those by day too
            const lights = new CarLights(new THREE.Group());
            lights.fit(model);
            const after = (on, brake, night, inside = false) => {
                for (let i = 0; i < 30; i++) lights.update(FRAME, on, brake, night, inside);
                return lamps[0].levels.toArray();
            };
            assert.deepEqual(after(0, 0, 0), [0, 0, 0]);
            const [headlight, running, thirdOff] = after(1, 0, 1);
            assert.ok(headlight === 1 && running > 0.1 && thirdOff === 0);
            // a foot resting on the pedal isn't braking
            assert.deepEqual(after(1, 0.04, 1), [headlight, running, 0]);
            const braking = after(1, 0.06, 1);
            assert.ok(braking[1] > running * 2.5 && braking[2] === 1, `${braking}`);
            assert.deepEqual(after(0, 1, 0), [0, 1, 1]);
            // the beams are gone from the driver's seat
            after(1, 0, 1, true);
            assert.equal(lights.glow.levels.x, 0);
        });
    }
});

const checkTrack = (track, lamps, { least, draws }) => {
    const meshes = [];
    lamps.root.traverse((child) => child.isMesh && meshes.push(child));
    assert.ok(meshes.length <= draws, `${meshes.length} draws`);
    const poles = meshes.find((mesh) => mesh.name === 'race-lamp-poles');
    assert.ok(poles.isInstancedMesh);
    assert.equal(poles.count, lamps.count);
    assert.ok(lamps.count >= least, `${lamps.count} lamps`);
    meshes.forEach((mesh) =>
        mesh.geometry.attributes.position.array.forEach((value) => assert.ok(Number.isFinite(value)))
    );

    // off the road, behind the armco, with the light over it
    const frame = track.createFrame();
    const matrix = new THREE.Matrix4();
    const foot = new THREE.Vector3();
    for (let i = 0; i < poles.count; i++) {
        poles.getMatrixAt(i, matrix);
        foot.setFromMatrixPosition(matrix);
        track.frameHint = -1;
        track.queryFrame(foot.x, foot.z, frame);
        const wall = frame.lateral > 0 ? frame.barrierLeft : frame.barrierRight;
        assert.ok(Math.abs(frame.lateral) > wall, `pole ${i} ${frame.lateral.toFixed(1)} m out, armco ${wall}`);
        const up = lamps.heads[i * 3 + 1] - foot.y;
        assert.ok(up > 5 && up < 12, `lamp ${i} ${up.toFixed(1)} m up`);
        const reach = Math.hypot(lamps.heads[i * 3] - foot.x, lamps.heads[i * 3 + 2] - foot.z);
        assert.ok(reach > 0.5 && reach < 7, `lamp ${i} reaches ${reach.toFixed(1)} m`);
    }
};

// the light pool against a plain sort, along the whole lap
const checkPool = (track, lamps) => {
    const parent = new THREE.Group();
    const pool = new LampPool(parent);
    assert.ok(pool.lights.length >= 3 && pool.lights.length <= 4);
    const curve = track.getCurve();
    const lights = [...parent.children];
    for (let i = 0; i < 60; i++) {
        const car = curve.getPointAt(i / 60);
        const ahead = curve.getTangentAt(i / 60);
        pool.update(lamps, car, ahead, 1);
        const picked = [...pool.nearest];
        const away = (lamp) =>
            Math.hypot(
                lamps.heads[lamp * 3] - car.x - ahead.x * POOL_AHEAD,
                lamps.heads[lamp * 3 + 2] - car.z - ahead.z * POOL_AHEAD
            );
        assert.equal(new Set(picked).size, picked.length);
        const sorted = Array.from({ length: lamps.count }, (_, k) => away(k)).sort((a, b) => a - b);
        picked.forEach((lamp, k) => assert.ok(Math.abs(away(lamp) - sorted[k]) < 1e-6, `${i}: ${picked}`));
        pool.lights.forEach((light, k) => {
            assert.ok(Number.isFinite(light.intensity) && light.intensity >= 0);
            assert.equal(light.position.x, lamps.heads[picked[k] * 3]);
        });
    }
    // the same lights throughout, dark but there by day: another number of
    // lights would link every program again
    pool.update(lamps, curve.getPointAt(0), curve.getTangentAt(0), 0);
    assert.deepEqual(parent.children, lights);
    pool.lights.forEach((light) => assert.ok(light.visible && light.intensity === 0));

    // nothing left for the garbage collector
    const car = curve.getPointAt(0.1);
    const ahead = curve.getTangentAt(0.1);
    const frames = 20000;
    for (let i = 0; i < frames; i++) pool.update(lamps, car, ahead, 1);
    const before = process.memoryUsage().heapUsed;
    for (let i = 0; i < frames; i++) pool.update(lamps, car, ahead, 1);
    const each = (process.memoryUsage().heapUsed - before) / frames;
    assert.ok(each < 16, `${each.toFixed(1)} bytes a frame`);
};

test('the ring: lamps in three draws, lit by a handful of lights', async () => {
    const track = await loadTrack();
    const lamps = new TrackLamps(new THREE.Group(), track);
    checkTrack(track, lamps, { least: 60, draws: 3 });
    checkPool(track, lamps);
});

test('the drift park: lamps and floodlight towers round the lap', async () => {
    const { buildDriftParkData } = await import('../../src/Application/Racing/Track/driftPark.ts');
    const { default: Track } = await import('../../src/Application/Racing/Track/NordschleifeTrack.ts');
    const track = new Track(new THREE.Scene(), false, buildDriftParkData());
    const lamps = new TrackLamps(new THREE.Group(), track);
    checkTrack(track, lamps, { least: 20, draws: 3 });
    checkPool(track, lamps);
    assert.equal(lamps.flood, 1);
    assert.ok(lamps.root.getObjectByName('race-lamp-towers').count >= 4);
});
