// more renderer strings: amd's igpus carry a (tm) in chrome's names, and
// intel's b570 and b580 are cards
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { classifyGpu } = await import('../../src/Application/Utils/gpuClass.ts');

const angle = (vendor, name) => ({
    vendor: `Google Inc. (${vendor})`,
    renderer: `ANGLE (${vendor}, ${name} (0x00001234) Direct3D11 vs_5_0 ps_5_0, D3D11)`,
    cores: 8,
    memoryGb: 8,
});

for (const [vendor, name, kind, tier] of [
    ['AMD', 'AMD Radeon(TM) R5 Graphics', 'integrated', 'low'],
    ['AMD', 'AMD Radeon(TM) R7 Graphics', 'integrated', 'low'],
    ['AMD', 'AMD Radeon(TM) 780M', 'integrated', 'low'],
    ['AMD', 'AMD Radeon(TM) 890M Graphics', 'integrated', 'low'],
    ['AMD', 'AMD Radeon RX 7600', 'discrete', 'high'],
    ['AMD', 'AMD Radeon(TM) RX 6600M', 'discrete', 'high'],
    ['Intel', 'Intel(R) Arc(TM) B580 Graphics', 'discrete', 'high'],
    ['Intel', 'Intel(R) Arc(TM) B390 Graphics', 'integrated', 'low'],
]) {
    test(name, () => {
        const result = classifyGpu(angle(vendor, name));
        assert.deepEqual([result.kind, result.tier], [kind, tier]);
    });
}
