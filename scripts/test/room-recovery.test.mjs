// the room when something goes wrong or gets interrupted: a race that doesn't
// load, a click in the middle of a camera move, a frame that throws, a
// graphics context that was lost and came back
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import TWEEN from '@tweenjs/tween.js';
import './ts-hooks.mjs';
import './dom-shim.mjs';

const frames = [];
window.requestAnimationFrame = (callback) => frames.push(callback);
window.addEventListener ||= () => {};
window.removeEventListener ||= () => {};
window.focus ||= () => {};
document.body.style ||= {};
const { default: UIEventBus } = await import('../../src/Application/UI/EventBus.ts');
const { default: RaceTransition } = await import('../../src/Application/World/RaceTransition.ts');
const { default: M3Dock } = await import('../../src/Application/World/intro/M3Dock.ts');
const { default: Time } = await import('../../src/Application/Utils/Time.ts');

const listen = (t) => {
    const events = [];
    t.mock.method(UIEventBus, 'dispatch', (event, data) => events.push({ event, data }));
    return events;
};

// a transition in an idle room, with a world that can't bring the race
const room = (t, ensureRaceManager) => {
    t.mock.method(console, 'warn', () => {});
    const camera = {
        currentKeyframe: 'idle',
        targetKeyframe: undefined,
        externalControl: null,
        transition(key) {
            this.currentKeyframe = undefined;
            this.targetKeyframe = key;
        },
    };
    const car = { position: { y: 2 } };
    const transition = Object.create(RaceTransition.prototype);
    Object.assign(transition, {
        application: {
            camera,
            renderer: { matchScenePixelRatio() {}, sceneMaxPixelRatio: Infinity },
            world: { car: { model: car }, raceManager: null, ensureRaceManager },
        },
        busy: false,
        toGarage: false,
        tickActions: [],
        plate: null,
        respray: null,
        flight: null,
        skipHandler() {},
        holdResolution() {},
        letResolutionGo() {},
        returnFocus() {},
        applyRespray() {},
        keepRoomGrain() {},
        flyStep() {},
    });
    return { transition, camera, car };
};

test('the garage button brings the page back when the race does not load', async (t) => {
    const events = listen(t);
    const { transition } = room(t, () => Promise.reject(new Error('offline')));
    await transition.startGarage();
    assert.deepEqual(
        events.filter(({ event }) => event === 'race:garageFromHome').map(({ data }) => data),
        [{ failed: true }]
    );
    assert.ok(transition.canStart());
});

test('a skipped launch that fails puts the camera back on a view it was leaving', async (t) => {
    listen(t);
    const { transition, camera } = room(t, () => Promise.reject(new Error('offline')));
    camera.currentKeyframe = undefined;
    camera.targetKeyframe = 'desk';
    const started = transition.start();
    // stops every tween, the camera's too
    transition.skip();
    const moved = t.mock.method(camera, 'transition');
    await started;
    assert.deepEqual(moved.mock.calls.map((call) => call.arguments[0]), ['desk']);
});

test('a launch that throws after the race loaded lets go of the room', async (t) => {
    const events = listen(t);
    const manager = {
        active: false,
        visuals: { software: true, reveal: { finish() {} } },
        vehicle: { currentCarId: 'm4' },
        multiplayer: { setSoloMode: () => Promise.reject(new Error('leave failed')) },
    };
    const { transition, camera } = room(t, async () => manager);
    transition.playerName = () => 'test';
    transition.application.world.raceManager = manager;
    const started = transition.start();
    // nextFrame waits on a frame
    while (!frames.length) await new Promise((resolve) => setImmediate(resolve));
    frames.splice(0).forEach((frame) => frame(0));
    await started;
    assert.equal(camera.externalControl, null);
    assert.ok(transition.canStart());
    assert.deepEqual(events.filter(({ event }) => event === 'race:transitionLock').at(-1).data, { locked: false });
});

test('a skip while the car rocks leaves it on its wheels', (t) => {
    listen(t);
    const { transition, car } = room(t, () => new Promise(() => {}));
    void transition.start();
    TWEEN.update(TWEEN.now() + 70);
    assert.notEqual(car.position.y, 2);
    transition.skip();
    assert.equal(car.position.y, 2);
});

test('the hint and the car tag still come when a click cuts the first pull-back short', (t) => {
    t.mock.timers.enable({ apis: ['setTimeout'] });
    const events = listen(t);
    const dock = Object.create(M3Dock.prototype);
    // a click's own transition drops the callback of the one before
    dock.application = { camera: { transition() {} } };
    dock.state = 'boot';
    dock.pullBack();
    const shown = () => events.filter(({ event }) => event === 'loader:showHint').length;
    assert.equal(shown(), 0);
    t.mock.timers.tick(1000);
    assert.equal(shown(), 1);
});

test('a frame that throws does not stop the ones after it', () => {
    const time = Object.create(Time.prototype);
    let ticks = 0;
    time.trigger = () => {
        ticks++;
        if (ticks === 1) throw new Error('one bad frame');
    };
    frames.length = 0;
    assert.throws(() => time.tick(), /one bad frame/);
    assert.equal(frames.length, 1);
    frames.pop()();
    assert.equal(ticks, 2);
});

test('gpu times are measured again after the graphics context comes back', async (t) => {
    let context = 1;
    class WebGL2RenderingContext {
        QUERY_RESULT_AVAILABLE = 1;
        QUERY_RESULT = 2;
        getExtension() {
            return { TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4, context };
        }
        createQuery() {
            return { context };
        }
        beginQuery() {}
        endQuery() {}
        deleteQuery() {}
        getParameter() {
            return false;
        }
        // a query of a lost context never has a result
        getQueryParameter(query, name) {
            if (query.context !== context) return null;
            return name === 1 ? this.ready : 4e6;
        }
        ready = false;
    }
    globalThis.WebGL2RenderingContext = WebGL2RenderingContext;
    t.after(() => delete globalThis.WebGL2RenderingContext);
    const { default: FrameStats } = await import('../../src/Application/Utils/FrameStats.ts');
    const { default: Renderer } = await import('../../src/Application/Renderer.ts');
    listen(t);

    const gl = new WebGL2RenderingContext();
    const canvas = new EventTarget();
    const renderer = Object.create(Renderer.prototype);
    Object.assign(renderer, {
        frameStats: new FrameStats(gl),
        showContextLostOverlay() {},
        hideContextLostOverlay() {},
        resize() {},
    });
    renderer.setupContextLossHandlers(canvas);
    const frame = () => {
        renderer.frameStats.beginGpu();
        renderer.frameStats.endGpu();
    };
    // results are still on their way when the context goes
    for (let i = 0; i < 6; i++) frame();
    canvas.dispatchEvent(new Event('webglcontextlost'));
    context = 2;
    canvas.dispatchEvent(new Event('webglcontextrestored'));
    gl.ready = true;
    frame();
    assert.equal(renderer.frameStats.gpu.count, 1);
    assert.equal(renderer.frameStats.timer.context, 2);
});
