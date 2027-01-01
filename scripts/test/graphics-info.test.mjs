// what the race hud's graphics panel and the terminal's neofetch both say:
// the shared graphics lines, the live block and the visitor specs
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './dom-shim.mjs';
import './ts-hooks.mjs';

globalThis.document.addEventListener ??= () => undefined;

const kit = await import('../../src/Application/World/screens/displayKit.ts');
const { default: GraphicsInfo } = await import('../../src/Application/UI/components/GraphicsInfo.tsx');
const { createElement } = await import('react');
const { renderToStaticMarkup } = await import('react-dom/server.js');

// a full context like the engine reports it
const info = {
    renderer: 'ANGLE (Apple, ANGLE Metal Renderer: Apple M3 Max, Unspecified Version)',
    vendor: 'Google Inc. (Apple)',
    kind: 'apple',
    detectedTier: 'high',
    reason: 'apple gpu',
    homeP50: 12.5,
    race: null,
    mode: 'auto',
    renderScale: 1.25,
    buffer: '2268x1350',
    viewport: '1512x900',
    devicePixelRatio: 2,
    cores: 14,
    memoryGb: 12,
    frameP50: 6.2,
    frameP95: 9.9,
    frameP99: 14.4,
    cpuP50: 1.8,
    gpuP50: 4.1,
    gpuTimer: true,
    bound: 'cpu',
    drawCalls: 31,
    userAgent: 'chrome',
};

test('the live block names the gpu, the tier, the scale and the frame times', () => {
    assert.deepEqual(kit.liveStats(info), [
        ['gpu', 'Apple M3 Max'],
        ['tier', 'high, apple gpu'],
        ['scale', '1.25x, auto'],
        ['frame', 'p50 6.2 ms, p95 9.9 ms'],
        ['draws', '31'],
    ]);
});

test('a measured race shows its tier, preset, forced flag and auto step', () => {
    const lines = kit.graphicsLines({
        ...info,
        race: { tier: 'ultra', preset: 'high', autoStep: 0, forced: false },
    });
    assert.match(lines[3], /Race: ultra tier, high preset$/);
    const stepped = kit.graphicsLines({
        ...info,
        race: { tier: 'medium', preset: 'medium', autoStep: 3, forced: true },
    });
    assert.match(stepped[3], /Race: medium tier, medium preset, auto step 3 \(forced\)/);
});

test('the panel without a race stays the same 10 lines as the terminal', () => {
    const lines = kit.graphicsLines(info);
    assert.equal(lines.length, 10);
    assert.match(lines[6], /GPU 4\.1 ms, bound: cpu, 31 draws/);
    assert.match(lines[8], /CPU cores: 14, memory: 12 GB/);
    // the gpu timer off means the gpu line says so, not a stale number
    assert.match(kit.graphicsLines({ ...info, gpuTimer: false })[6], /GPU no timer/);
});

test('the neofetch side hides nothing but reports what the browser shared', () => {
    assert.deepEqual(kit.visitorSpecs(info), {
        gpu: 'Apple M3 Max',
        cpu: '14 cores',
        memory: 'at least 12 GB',
        display: '1512x900 at 2x',
    });
    assert.deepEqual(kit.visitorSpecs({}), {
        gpu: 'hidden by the browser',
        cpu: 'not shared',
        memory: 'not shared',
        display: '?',
    });
});

test('the panel renders the same lines it copies and a copy button', () => {
    const html = renderToStaticMarkup(createElement(GraphicsInfo, {}));
    assert.match(html, /Graphics info/);
    assert.match(html, /Copied|Copy/);
    assert.match(html, /Measuring\.\.\./);
});

test('an empty context degrades to question marks, never a crash', () => {
    const lines = kit.graphicsLines({});
    assert.equal(lines.length, 10);
    for (const line of lines) assert.ok(line.length > 0);
});
