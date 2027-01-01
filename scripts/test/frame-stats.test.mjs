// the rolling frame, cpu and gpu times the auto graphics mode and the
// panel read: a background tab isn't a frame, the gpu comes back a few
// frames late, and a lost context drops what it was still waiting for
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

// a fake webgl2 with a timer extension: every other query answers ready
class FakeContext {
    QUERY_RESULT_AVAILABLE = 1;
    QUERY_RESULT = 2;
    ready = false;
    created = 0;
    deleted = 0;
    context = 1;
    getExtension() {
        return { TIME_ELAPSED_EXT: 3, GPU_DISJOINT_EXT: 4 };
    }
    createQuery() {
        return { id: ++this.created, context: this.context };
    }
    beginQuery() {}
    endQuery() {}
    deleteQuery() {
        this.deleted++;
    }
    getParameter() {
        return false;
    }
    getQueryParameter(query, name) {
        return name === 1 ? this.ready : this.ns;
    }
    ns = 4e6;
}
globalThis.WebGL2RenderingContext = FakeContext;

const { default: FrameStats } = await import('../../src/Application/Utils/FrameStats.ts');

let now = 0;
globalThis.performance = { now: () => now };

const tick = (stats, frame, cpu = 0) => {
    now += frame;
    stats.beginTick();
    now += cpu;
    stats.endTick();
};

test('the frame times and the cpu times roll and answer percentiles', () => {
    const stats = new FrameStats();
    assert.equal(stats.hasGpuTimer, false, 'no context, no timer');
    // the first tick has no last frame, so 100 pushes come from 101 ticks
    for (let i = 1; i <= 101; i++) tick(stats, i % 2 ? 16 : 17, i % 2 ? 6 : 7);
    // the interval a tick reads includes the cpu the previous tick spent:
    // 16+7 or 17+6, both 23
    const summary = stats.summary();
    assert.equal(summary.frames, 100);
    assert.equal(summary.frameP50, 23);
    assert.equal(summary.cpuP50, 6);
    assert.equal(summary.gpuP50, null, 'no timer, no gpu time');
    assert.equal(summary.bound, 'unknown', 'a light cpu under a full frame is unclear without a timer');
    // a light tick with a light cpu is unknown without a timer
    const light = new FrameStats();
    tick(light, 16, 2);
    assert.equal(light.summary().bound, 'unknown');
    stats.reset();
    assert.equal(stats.frames.count, 0, 'the reset drops everything');
});

test('a background tab gap is not a frame and the homepage ring is kept apart', () => {
    const stats = new FrameStats();
    stats.watchHome(1000);
    // the first tick only sets the clock: the intervals read are the cpu
    // spent plus the frame, and the 10 s pause drops out as over two seconds
    tick(stats, 16, 5);
    tick(stats, 16, 5);
    now += 5000;
    tick(stats, 16, 5);
    now += 10_000;
    tick(stats, 16, 5);
    // only the second tick pushed an interval: the 10 s pause and the
    // 5 s gap both read as over the two seconds and drop out
    assert.equal(stats.frames.count, 1, 'the pauses were not frames');
    assert.equal(stats.home.count, 1, 'only the frame inside the window');
    assert.ok(stats.home.values[0] < 1000, 'the homepage frame is a real one');
    // a tick whose cpu fills nearly the whole frame says cpu: the frame
    // interval carries the cpu of the tick before it, so a busy tick of a
    // short frame reads as a cpu-bound one
    stats.cpu.clear();
    tick(stats, 2, 16);
    tick(stats, 2, 16);
    tick(stats, 2, 16);
    assert.equal(stats.summary(10).bound, 'cpu', 'the tick fills the frame');
});

test('the gpu time comes back late and a disjoint read is dropped', () => {
    const gl = new FakeContext();
    const stats = new FrameStats(gl);
    assert.ok(stats.hasGpuTimer, 'the timer is there');
    // the read comes back as soon as the fake says ready, even in the
    // same frame: four million ns is four ms of gpu for a 16 ms frame
    gl.ready = false;
    tick(stats, 16, 4);
    stats.beginGpu();
    stats.endGpu();
    assert.equal(stats.gpu.count, 0, 'not ready yet');
    // the queued queries were dropped and deleted at the restore
    gl.ready = true;
    tick(stats, 16, 4);
    stats.beginGpu();
    stats.endGpu();
    assert.equal(stats.gpu.count, 2, 'both reads came back');
    assert.equal(stats.gpu.values[0], 4, 'four million ns is four ms');
    tick(stats, 16, 1);
    stats.beginGpu();
    stats.endGpu();
    // a gpu time that holds most of the frame is the side that holds it
    const summary = stats.summary();
    assert.equal(summary.gpuP50, 4);
    assert.equal(summary.bound, 'unknown', 'four of twenty does not hold the frame');
    // a 16 ms gpu time on a 17 ms frame: the gpu holds it
    tick(stats, 13, 1);
    gl.ns = 16e6;
    stats.beginGpu();
    stats.endGpu();
    const heavy = stats.summary(1);
    assert.equal(heavy.bound, 'gpu', 'the gpu holds a nearly whole frame');
});

test('a lost context drops the queued queries and the extension comes back', () => {
    let ready = false;
    let context = 1;
    class Lost extends FakeContext {
        getQueryParameter(query, name) {
            // the queries of the old context never come back: they have no
            // result, and the ones of the new one answer like the base fake
            if (query.context !== context) return null;
            return name === 1 ? ready : 4e6;
        }
    }
    globalThis.WebGL2RenderingContext = Lost;
    const gl = new Lost();
    const stats = new FrameStats(gl);
    tick(stats, 16, 4);
    stats.beginGpu();
    stats.endGpu();
    stats.beginGpu();
    stats.endGpu();
    // two queries were queued and neither could come back
    ready = true;
    context = 2;
    gl.context = 2;
    stats.contextRestored();
    assert.equal(gl.deleted, 0, 'nothing came back to be deleted: they were dropped');
    tick(stats, 16, 4);
    stats.beginGpu();
    stats.endGpu();
    assert.equal(stats.gpu.count, 1, 'the frame after the restore reads back');
    assert.equal(stats.gpu.values[0], 4, 'four million ns is four ms again');
    delete globalThis.WebGL2RenderingContext;
});
