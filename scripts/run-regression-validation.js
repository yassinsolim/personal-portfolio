// drives the race in headless chromium against build/ and fails on a page or
// console error, or when steering, the wheels, the lap flow or drifting break.
//
//   npm run build
//   npm run validate:race
//
// it serves build/ itself. RACE_VALIDATION_URL points it at a server that's
// already up instead. it completes a fake lap, so multiplayer and the board
// stay on the in-browser mock and nothing outside the site is reachable.
const { chromium } = require('playwright');
const { spawn } = require('child_process');
const fs = require('fs');
const path = require('path');

const ROOT = path.resolve(__dirname, '..');
const OUT_DIR = path.join(ROOT, '.tmp-validation');
const LAPS_KEY_PREFIX = 'yassinverse:nordschleife:leaderboard:';
const GHOST_KEY_PREFIX = 'yassinverse:nordschleife:ghost:';
// over the shortest lap the timer accepts (3 min)
const FORCED_LAP_MS = 400000;

function ensureOutDir() {
    fs.mkdirSync(OUT_DIR, { recursive: true });
}

function normalizeAngleDelta(from, to) {
    let delta = to - from;
    while (delta > Math.PI) delta -= Math.PI * 2;
    while (delta < -Math.PI) delta += Math.PI * 2;
    return delta;
}

// build/ with site.json's headers, on a free port
function serveBuild() {
    if (!fs.existsSync(path.join(ROOT, 'build', 'index.html'))) {
        throw new Error('build/ is missing, run "npm run build" first.');
    }
    const server = spawn(
        process.execPath,
        [
            path.join(__dirname, 'perf', 'serve-build.mjs'),
            '--http',
            '--host',
            '127.0.0.1',
            '--port',
            '0',
        ],
        { stdio: ['ignore', 'pipe', 'inherit'] }
    );
    return new Promise((resolve, reject) => {
        let output = '';
        server.once('error', reject);
        server.once('exit', (code) =>
            reject(new Error(`The build server exited with code ${code}.`))
        );
        server.stdout.on('data', (chunk) => {
            output += chunk;
            const url = /http:\/\/127\.0\.0\.1:\d+\//.exec(output)?.[0];
            if (url) resolve({ url, stop: () => server.kill() });
        });
    });
}

async function ensureRaceStarted(page, url) {
    await page.addInitScript(() => {
        document.addEventListener('loadingScreenDone', () => {
            window.__raceValidationRoomReady = true;
        });
    });
    await page.goto(url, {
        waitUntil: 'domcontentloaded',
        timeout: 180000,
    });
    await page.waitForFunction(() => window.__raceValidationRoomReady, null, {
        timeout: 180000,
    });

    // the room's top screen has a Play Solo too, which does nothing until
    // that screen is focused, so only the panel's counts
    const panel = page.locator('.look-hint');
    await panel.hover({ timeout: 60000 });
    await panel
        .getByRole('button', { name: 'Play Solo', exact: true })
        .click({ timeout: 60000 });

    await page.waitForFunction(
        () => {
            const manager = window.Application?.world?.raceManager;
            return Boolean(manager?.active && manager.vehicle?.carModel);
        },
        null,
        {
            timeout: 180000,
        }
    );
    await page.waitForTimeout(1200);
    // the first visit asks for a name, over the whole view
    await page
        .getByRole('button', { name: 'Drive', exact: true })
        .click({ timeout: 60000 });
    await page.mouse.click(960, 540);
}

async function ensureCar(page, carId, timeoutMs = 180000) {
    await page.selectOption('#car-switcher', carId);
    await page.waitForFunction(
        (id) => {
            const vehicle = window.Application?.world?.raceManager?.vehicle;
            if (!vehicle) return false;
            if (vehicle.currentCarId !== id) return false;
            if (vehicle.loadingPromises?.has && vehicle.loadingPromises.has(id)) {
                return false;
            }
            return true;
        },
        carId,
        { timeout: timeoutMs }
    );
    await page.waitForTimeout(1000);
}

async function setupRaceEventCapture(page) {
    await page.evaluate(() => {
        if (window.__raceValidationCaptureInstalled) {
            return;
        }

        window.__raceValidationCaptureInstalled = true;
        window.__raceValidationCapture = {
            lapCompleted: [],
            leaderboardUpdates: [],
            lapSubmitted: [],
        };

        document.addEventListener('race:lapCompleted', (event) => {
            const detail = event?.detail || {};
            window.__raceValidationCapture.lapCompleted.push({
                lapTimeMs: Number(detail.lapTimeMs || 0),
                carId: String(detail.carId || 'unknown'),
                timestamp: Date.now(),
            });
        });

        document.addEventListener('race:leaderboardUpdate', (event) => {
            const detail = event?.detail || {};
            const entries = Array.isArray(detail.entries) ? detail.entries : [];
            window.__raceValidationCapture.leaderboardUpdates.push({
                count: entries.length,
                topName: entries[0]?.name || null,
                topLapMs: Number(entries[0]?.lapTimeMs || 0),
                timestamp: Date.now(),
            });
        });

        document.addEventListener('race:lapSubmitted', (event) => {
            const detail = event?.detail || {};
            const entry = detail.entry || {};
            window.__raceValidationCapture.lapSubmitted.push({
                name: String(entry.name || ''),
                lapTimeMs: Number(entry.lapTimeMs || 0),
                carId: String(entry.carId || ''),
                timestamp: Date.now(),
            });
        });
    });
}

async function collectSteeringMetrics(page) {
    await ensureCar(page, 'amg-one');
    const steerA = await page.evaluate(() => {
        const rm = window.Application.world.raceManager;
        const vehicle = rm.vehicle;
        rm.setPaused(false);
        vehicle.resetToStart();
        vehicle.input.reset();
        vehicle.input.keyState.KeyW = true;
        vehicle.input.keyState.KeyA = true;

        const yawStart = vehicle.yaw;
        for (let i = 0; i < 110; i++) {
            vehicle.update(1 / 60);
        }
        const yawAfter = vehicle.yaw;
        vehicle.input.reset();
        return {
            yawStart,
            yawAfter,
        };
    });
    await page.screenshot({
        path: path.join(OUT_DIR, 'steering_A_regression.png'),
    });

    const steerD = await page.evaluate(() => {
        const rm = window.Application.world.raceManager;
        const vehicle = rm.vehicle;
        rm.setPaused(false);
        vehicle.resetToStart();
        vehicle.input.reset();
        vehicle.input.keyState.KeyW = true;
        vehicle.input.keyState.KeyD = true;

        const yawStart = vehicle.yaw;
        for (let i = 0; i < 110; i++) {
            vehicle.update(1 / 60);
        }
        const yawAfter = vehicle.yaw;
        vehicle.input.reset();
        return {
            yawStart,
            yawAfter,
        };
    });
    await page.screenshot({
        path: path.join(OUT_DIR, 'steering_D_regression.png'),
    });

    return {
        yawDeltaA: normalizeAngleDelta(steerA.yawStart, steerA.yawAfter),
        yawDeltaD: normalizeAngleDelta(steerD.yawStart, steerD.yawAfter),
    };
}

async function collectWheelMetrics(page, carId, screenshotName) {
    await ensureCar(page, carId);

    const wheelMetrics = await page.evaluate(() => {
        const rm = window.Application.world.raceManager;
        const vehicle = rm.vehicle;
        const wheels = vehicle.wheelRig || [];
        const brakeRegex = /(brake|disc|disk|rotor|caliper|hub)/i;

        const getMaterialNames = (object) => {
            if (!object?.isMesh || !object.material) return [];
            if (Array.isArray(object.material)) {
                return object.material.map((material) =>
                    String(material?.name || '')
                );
            }
            return [String(object.material?.name || '')];
        };

        const signedAngleAroundAxis = (qFrom, qTo, axis) => {
            const inv = {
                x: -qFrom.x,
                y: -qFrom.y,
                z: -qFrom.z,
                w: qFrom.w,
            };
            const dq = {
                x:
                    inv.w * qTo.x +
                    inv.x * qTo.w +
                    inv.y * qTo.z -
                    inv.z * qTo.y,
                y:
                    inv.w * qTo.y -
                    inv.x * qTo.z +
                    inv.y * qTo.w +
                    inv.z * qTo.x,
                z:
                    inv.w * qTo.z +
                    inv.x * qTo.y -
                    inv.y * qTo.x +
                    inv.z * qTo.w,
                w:
                    inv.w * qTo.w -
                    inv.x * qTo.x -
                    inv.y * qTo.y -
                    inv.z * qTo.z,
            };
            const norm = Math.hypot(dq.x, dq.y, dq.z, dq.w) || 1;
            dq.x /= norm;
            dq.y /= norm;
            dq.z /= norm;
            dq.w /= norm;

            const sinHalf = Math.sqrt(Math.max(0, 1 - dq.w * dq.w));
            if (sinHalf < 1e-6) return 0;
            const axisDelta = {
                x: dq.x / sinHalf,
                y: dq.y / sinHalf,
                z: dq.z / sinHalf,
            };

            let angle = 2 * Math.acos(Math.min(1, Math.max(-1, dq.w)));
            if (angle > Math.PI) angle -= Math.PI * 2;

            const dot =
                axisDelta.x * axis.x +
                axisDelta.y * axis.y +
                axisDelta.z * axis.z;
            const sign = Math.sign(dot) || 1;
            return angle * sign;
        };

        const wheelEntries = wheels.map((wheel) => {
            const name = String(wheel.object?.name || '');
            const parent = String(wheel.object?.parent?.name || '');
            const materialNames = getMaterialNames(wheel.object);
            const combined = [name, parent, ...materialNames].join(' ');
            return {
                name,
                parent,
                materialNames,
                front: Boolean(wheel.front),
                left: Boolean(wheel.left),
                radius: Number(wheel.radius || 0),
                center: {
                    x: Number((wheel.localCenter?.x || 0).toFixed(6)),
                    y: Number((wheel.localCenter?.y || 0).toFixed(6)),
                    z: Number((wheel.localCenter?.z || 0).toFixed(6)),
                },
                brakeLike: brakeRegex.test(combined),
            };
        });

        vehicle.resetWheelVisuals();
        // the wheels turn with the physics' wheel speeds (rad/s), kept under
        // half a turn a step so the direction is readable
        const { wheelOmega } = vehicle.physics;
        vehicle.steerAngle = 0;
        vehicle.steerVisualAngle = 0;

        // a reset keeps the angle driven so far, so start from it at rest
        wheelOmega.fill(0);
        vehicle.updateWheelVisuals(0);
        const qStart = wheels.map((wheel) => wheel.object.quaternion.clone());
        wheelOmega.fill(5);
        vehicle.updateWheelVisuals(0.2);
        const qForward = wheels.map((wheel) => wheel.object.quaternion.clone());
        wheelOmega.fill(-5);
        vehicle.updateWheelVisuals(0.2);
        const qReverse = wheels.map((wheel) => wheel.object.quaternion.clone());

        const spinChecks = wheels.map((wheel, index) => {
            const axis = wheel.spinAxis.clone().normalize();
            const forwardAngle = signedAngleAroundAxis(
                qStart[index],
                qForward[index],
                axis
            );
            const reverseAngle = signedAngleAroundAxis(
                qForward[index],
                qReverse[index],
                axis
            );
            return {
                name: String(wheel.object?.name || ''),
                axis: {
                    x: Number(axis.x.toFixed(6)),
                    y: Number(axis.y.toFixed(6)),
                    z: Number(axis.z.toFixed(6)),
                },
                forwardAngle,
                reverseAngle,
                oppositeDirection: forwardAngle * reverseAngle < 0,
            };
        });

        vehicle.resetWheelVisuals();
        wheelOmega.fill(0);
        vehicle.steerAngle = 0;
        vehicle.steerVisualAngle = 0;
        vehicle.updateWheelVisuals(0.016);

        const frontWheels = wheels.filter((wheel) => wheel.front);
        const frontBefore = frontWheels.map((wheel) =>
            wheel.object.quaternion.clone()
        );
        vehicle.steerAngle = 0.5;
        vehicle.updateWheelVisuals(0.18);
        const frontAfter = frontWheels.map((wheel) =>
            wheel.object.quaternion.clone()
        );
        const frontSteerDelta = frontWheels.map((wheel, index) => ({
            name: String(wheel.object?.name || ''),
            deltaRad: frontBefore[index].angleTo(frontAfter[index]),
        }));

        return {
            wheelRigCount: wheels.length,
            wheelNodeNames: wheelEntries.map((entry) => entry.name),
            wheelEntries,
            nonBrakeNodes: wheelEntries.every((entry) => !entry.brakeLike),
            spinChecks,
            frontSteerDelta,
            frontSteerAllChanged: frontSteerDelta.every(
                (entry) => entry.deltaRad > 0.01
            ),
        };
    });

    await page.evaluate(() => {
        const rm = window.Application.world.raceManager;
        rm.vehicle.resetToStart();
        rm.setPaused(false);
        rm.vehicle.steerAngle = 0.45;
        rm.vehicle.physics.wheelOmega.fill(5);
        rm.vehicle.updateWheelVisuals(0.2);
    });
    await page.waitForTimeout(220);
    await page.screenshot({
        path: path.join(OUT_DIR, screenshotName),
    });

    return wheelMetrics;
}

async function collectToyotaOrientation(page) {
    await ensureCar(page, 'toyota-crown-platinum');

    const orientation = await page.evaluate(() => {
        const rm = window.Application.world.raceManager;
        const vehicle = rm.vehicle;
        vehicle.resetToStart();

        // rear axle to front axle: models differ in which local axis is their nose
        const axleCenter = (front) => {
            const wheels = vehicle.wheelRig.filter((wheel) => wheel.front === front);
            return wheels
                .reduce((sum, { object }) => {
                    object.updateWorldMatrix(true, false);
                    object.geometry.computeBoundingSphere();
                    return sum.add(
                        object.geometry.boundingSphere.center
                            .clone()
                            .applyMatrix4(object.matrixWorld)
                    );
                }, vehicle.forward.clone().set(0, 0, 0))
                .divideScalar(wheels.length);
        };
        const bodyForward = axleCenter(true)
            .sub(axleCenter(false))
            .setY(0)
            .normalize();
        const vehicleForward = vehicle.forward.clone().setY(0).normalize();

        const closestIndex = rm.lapTimer.getClosestSampleIndex(vehicle.position.clone());
        const curveCount = Math.max(1, rm.lapTimer.samplePoints.length - 1);
        const t = closestIndex / curveCount;
        const trackForward = rm.track
            .getCurve()
            .getTangentAt(t)
            .setY(0)
            .normalize();

        return {
            bodyVsTrackDot: bodyForward.dot(trackForward),
            bodyVsVehicleDot: bodyForward.dot(vehicleForward),
            vehicleVsTrackDot: vehicleForward.dot(trackForward),
        };
    });

    await page.screenshot({
        path: path.join(OUT_DIR, 'toyota_orientation_regression.png'),
    });

    return orientation;
}

async function collectLapAndLeaderboardEvidence(page) {
    await page.evaluate(
        ([lapsPrefix, ghostPrefix]) => {
            const rm = window.Application.world.raceManager;
            window.__raceValidationCapture.lapCompleted = [];
            window.__raceValidationCapture.leaderboardUpdates = [];
            window.__raceValidationCapture.lapSubmitted = [];

            Object.keys(window.localStorage)
                .filter(
                    (key) =>
                        key.startsWith(lapsPrefix) ||
                        key.startsWith(ghostPrefix)
                )
                .forEach((key) => window.localStorage.removeItem(key));
            rm.localLeaderboard.entries = [];
            rm.localLeaderboard.write();
            rm.pendingLapTimeMs = 0;
            rm.multiplayer.setLocalPlayerName('RegressionBot');
            rm.setPaused(false);
        },
        [LAPS_KEY_PREFIX, GHOST_KEY_PREFIX]
    );

    await page.waitForTimeout(150);

    const lapCompletion = await page.evaluate((lapMs) => {
        const application = window.Application;
        const rm = application.world.raceManager;
        const vehicle = rm.vehicle;
        const timer = rm.lapTimer;

        vehicle.active = false;
        const now = application.time.elapsed;
        // an unseen reset to the start would restart the timer mid lap
        rm.lastStartResets = vehicle.startResets;
        rm.lapDirty = false;
        timer.armed = false;
        timer.lapRunning = true;
        timer.lapStartMs = now + 16 - lapMs;
        timer.maxProgress = 0.985;
        timer.previousDistance = -8;
        timer.lastCrossTimestampMs = now - 5000;

        const forward = timer.startNormal.clone().setY(0).normalize();
        vehicle.position.copy(timer.startPoint).addScaledVector(forward, 10);
        vehicle.forward.copy(forward);
        vehicle.yaw = Math.atan2(vehicle.forward.x, vehicle.forward.z);
        vehicle.speedMps = 24;
        vehicle.velocity.copy(vehicle.forward).multiplyScalar(vehicle.speedMps);

        application.time.delta = 16;
        application.time.elapsed = now + 16;
        rm.update();
        vehicle.active = true;

        return {
            pendingLapTimeMs: rm.pendingLapTimeMs,
            pausedAfterLap: rm.paused,
        };
    }, FORCED_LAP_MS);

    await page.waitForFunction(
        () => {
            const capture = window.__raceValidationCapture;
            return (
                capture &&
                capture.lapSubmitted &&
                capture.lapSubmitted.length > 0 &&
                capture.leaderboardUpdates &&
                capture.leaderboardUpdates.length > 0 &&
                document.querySelectorAll('.race-hud-board ol li').length > 0
            );
        },
        null,
        { timeout: 30000 }
    );

    await page.screenshot({
        path: path.join(OUT_DIR, 'lap_leaderboard_regression.png'),
    });

    const flowState = await page.evaluate((lapsPrefix) => {
        const rm = window.Application.world.raceManager;
        const capture = window.__raceValidationCapture;

        const lapsKey = Object.keys(window.localStorage).find((key) =>
            key.startsWith(lapsPrefix)
        );
        const localEntries = JSON.parse(
            (lapsKey && window.localStorage.getItem(lapsKey)) || '[]'
        );

        const leaderboardRows = Array.from(
            document.querySelectorAll('.race-hud-board ol li')
        ).map((row) =>
            Array.from(row.querySelectorAll('span'))
                .map((span) => span.textContent?.trim() || '')
                .filter(Boolean)
        );

        return {
            lapCompletionState: {
                pendingLapTimeMs: rm.pendingLapTimeMs,
                paused: rm.paused,
            },
            lapCompletedEvents: capture.lapCompleted,
            lapSubmittedEvents: capture.lapSubmitted,
            leaderboardUpdateEvents: capture.leaderboardUpdates,
            leaderboardRows,
            localLeaderboardCount: localEntries.length,
            localLeaderboardTop: localEntries[0] || null,
        };
    }, LAPS_KEY_PREFIX);

    return {
        forcedLapCompletion: lapCompletion,
        ...flowState,
    };
}

async function collectDriftMetrics(page) {
    await ensureCar(page, 'bmw-e92-m3');
    const drift = await page.evaluate(() => {
        const rm = window.Application.world.raceManager;
        const vehicle = rm.vehicle;

        rm.setPaused(false);
        vehicle.resetToStart();
        vehicle.smoke.clear();
        vehicle.smokeSpawnCooldown = 0;
        // rolling at 20 m/s, then full throttle, full left and the handbrake
        const { physics } = vehicle;
        physics.vx = 20;
        physics.wheelOmega.fill(20 / physics.spec.wheelRadius);
        vehicle.input.reset();
        ['KeyW', 'KeyA', 'Space'].forEach((code) => {
            vehicle.input.keyState[code] = true;
        });

        const dt = 1 / 60;
        let maxSlipDeg = 0;
        let maxVisualDeg = 0;
        let maxDriftIntensity = 0;
        let wrongFacingFrames = 0;

        for (let i = 0; i < 280; i++) {
            vehicle.update(dt);

            const velocityPlanar = vehicle.velocity
                .clone()
                .projectOnPlane(vehicle.surfaceNormal);
            const speedPlanar = velocityPlanar.length();
            if (speedPlanar > 0.4) {
                velocityPlanar.normalize();
                const headingForward = vehicle.forward
                    .clone()
                    .projectOnPlane(vehicle.surfaceNormal)
                    .normalize();
                const modelQuaternion = vehicle.carPivot.quaternion.clone();
                if (vehicle.carModel) {
                    vehicle.carModel.getWorldQuaternion(modelQuaternion);
                }
                const bodyForward = vehicle.forward
                    .clone()
                    .set(0, 0, 1)
                    .applyQuaternion(modelQuaternion)
                    .projectOnPlane(vehicle.surfaceNormal)
                    .normalize();

                const slipDeg =
                    Math.acos(
                        Math.min(1, Math.max(-1, headingForward.dot(velocityPlanar)))
                    ) *
                    (180 / Math.PI);
                const visualDeg =
                    Math.acos(
                        Math.min(1, Math.max(-1, bodyForward.dot(velocityPlanar)))
                    ) *
                    (180 / Math.PI);

                maxSlipDeg = Math.max(maxSlipDeg, slipDeg);
                maxVisualDeg = Math.max(maxVisualDeg, visualDeg);
                if (bodyForward.dot(velocityPlanar) < -0.1) {
                    wrongFacingFrames += 1;
                }
            }

            const telemetry = vehicle.getTelemetry();
            maxDriftIntensity = Math.max(
                maxDriftIntensity,
                telemetry.driftIntensity
            );
        }

        vehicle.input.reset();
        return {
            maxSlipDeg,
            maxVisualDeg,
            maxDriftIntensity,
            wrongFacingFrames,
            smokeParticleCount: vehicle.smoke.alive,
        };
    });

    await page.screenshot({
        path: path.join(OUT_DIR, 'drift_state_regression.png'),
    });
    return drift;
}

// what has to hold, by name. returns the names that don't
function failedChecks({ steering, wheelChecks, toyotaOrientation, lapFlow, drift }) {
    const checks = {
        'steering left and right turns the car opposite ways':
            Math.abs(steering.yawDeltaA) > 0.05 &&
            Math.abs(steering.yawDeltaD) > 0.05 &&
            steering.yawDeltaA * steering.yawDeltaD < 0,
        'the Toyota faces down the track':
            toyotaOrientation.bodyVsTrackDot > 0.95 &&
            toyotaOrientation.bodyVsVehicleDot > 0.95,
        'a completed lap is announced with its time': lapFlow.lapCompletedEvents.some(
            (lap) => Math.abs(lap.lapTimeMs - FORCED_LAP_MS) < 1
        ),
        'the lap is submitted under the player name': lapFlow.lapSubmittedEvents.some(
            (lap) => lap.name === 'RegressionBot'
        ),
        'the lap is on the hud board': lapFlow.leaderboardRows.some((row) =>
            row.join(' ').includes('RegressionBot')
        ),
        'the lap is stored on the device':
            lapFlow.localLeaderboardTop?.name === 'RegressionBot',
        'the handbrake starts a drift': drift.maxSlipDeg > 10 && drift.maxDriftIntensity > 0.1,
        'a drift makes smoke': drift.smokeParticleCount > 0,
    };
    for (const [carId, wheels] of Object.entries(wheelChecks)) {
        checks[`${carId} has four wheels and no brake parts in them`] =
            wheels.wheelRigCount === 4 && wheels.nonBrakeNodes;
        checks[`${carId} wheels spin both ways`] =
            wheels.spinChecks.length > 0 &&
            wheels.spinChecks.every((wheel) => wheel.oppositeDirection);
        checks[`${carId} front wheels steer`] =
            wheels.frontSteerDelta.length > 0 && wheels.frontSteerAllChanged;
    }
    return Object.keys(checks).filter((name) => !checks[name]);
}

(async () => {
    ensureOutDir();

    const server = process.env.RACE_VALIDATION_URL ? null : await serveBuild();
    const url = new URL(process.env.RACE_VALIDATION_URL || server.url);
    url.searchParams.set('raceDebug', '1');
    url.searchParams.set('mpmock', '1');

    const browser = await chromium.launch({
        headless: true,
        args: ['--use-angle=swiftshader', '--disable-gpu'],
    });

    try {
        const context = await browser.newContext({
            viewport: { width: 1920, height: 1080 },
        });
        const blockedUrls = new Set();
        await context.route(
            (requestUrl) => requestUrl.origin !== url.origin,
            (route) => {
                blockedUrls.add(route.request().url());
                return route.abort();
            }
        );
        const page = await context.newPage();

        const logs = {
            pageErrors: [],
            consoleErrors: [],
            consoleWarnings: [],
        };

        page.on('pageerror', (error) => logs.pageErrors.push(String(error)));
        page.on('console', (msg) => {
            const text = msg.text();
            // the browser's own report of a request blocked above
            if (msg.type() === 'error' && !blockedUrls.has(msg.location().url)) {
                logs.consoleErrors.push(text);
            }
            if (msg.type() === 'warning') logs.consoleWarnings.push(text);
        });

        await ensureRaceStarted(page, url.toString());
        await setupRaceEventCapture(page);

        const steering = await collectSteeringMetrics(page);
        const wheelC63s = await collectWheelMetrics(
            page,
            'amg-c63s-coupe',
            'c63s_wheels_regression.png'
        );
        const wheelToyota = await collectWheelMetrics(
            page,
            'toyota-crown-platinum',
            'toyota_wheels_regression.png'
        );
        const toyotaOrientation = await collectToyotaOrientation(page);
        const lapFlow = await collectLapAndLeaderboardEvidence(page);
        const drift = await collectDriftMetrics(page);

        const metrics = {
            steering,
            wheelChecks: {
                'amg-c63s-coupe': wheelC63s,
                'toyota-crown-platinum': wheelToyota,
            },
            toyotaOrientation,
            lapFlow,
            drift,
        };
        const failed = failedChecks(metrics);
        const results = {
            url: url.toString(),
            failedChecks: failed,
            metrics,
            logs: {
                pageErrorCount: logs.pageErrors.length,
                consoleErrorCount: logs.consoleErrors.length,
                consoleWarningCount: logs.consoleWarnings.length,
                pageErrors: logs.pageErrors,
                consoleErrors: logs.consoleErrors,
                consoleWarnings: logs.consoleWarnings,
                blockedUrls: [...blockedUrls],
            },
            screenshots: [
                'steering_A_regression.png',
                'steering_D_regression.png',
                'c63s_wheels_regression.png',
                'toyota_wheels_regression.png',
                'toyota_orientation_regression.png',
                'lap_leaderboard_regression.png',
                'drift_state_regression.png',
            ],
        };

        const resultsPath = path.join(OUT_DIR, 'regression-validation-results.json');
        fs.writeFileSync(resultsPath, JSON.stringify(results, null, 2));

        failed.forEach((name) => console.error(`FAIL: ${name}`));
        if (logs.pageErrors.length > 0 || logs.consoleErrors.length > 0) {
            console.error(
                `Regression validation observed ${logs.pageErrors.length} page error(s) and ${logs.consoleErrors.length} console error(s).`
            );
            [...logs.pageErrors, ...logs.consoleErrors].forEach((text) => console.error(`  ${text}`));
        }
        if (failed.length > 0 || logs.pageErrors.length > 0 || logs.consoleErrors.length > 0) {
            process.exitCode = 1;
        } else {
            console.log(`Race validation passed, metrics in ${path.relative(ROOT, resultsPath)}.`);
        }
    } finally {
        await browser.close();
        server?.stop();
    }
})().catch((error) => {
    console.error(error);
    process.exit(1);
});
