// the race transition waits longer for the compile, and skips building the race
// on a hover, where shaders compile on the cpu. it has to spot the same
// renderers the starting tier does, or a pc without a gpu driver gets the
// light race but the fast gpu's transition
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { isSoftwareGl } = await import(
    '../../src/Application/Racing/Visuals/qualityPresets.ts'
);

const context = (renderer, vendor = '', unmasked = true) => ({
    RENDERER: 1,
    VENDOR: 2,
    getExtension: () =>
        unmasked
            ? { UNMASKED_RENDERER_WEBGL: 3, UNMASKED_VENDOR_WEBGL: 4 }
            : null,
    getParameter: (name) => (name % 2 ? renderer : vendor),
});

const software = [
    'ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero) (0x0000C0DE)), SwiftShader driver)',
    'llvmpipe (LLVM 15.0.7, 256 bits)',
    'ANGLE (Microsoft, Microsoft Basic Render Driver Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Mesa, Vulkan 1.3.255 (lavapipe (LLVM 16.0.6, 256 bits) (0x00000000)), lavapipe)',
    'ANGLE (VMware, Inc., VMware SVGA 3D Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'virgl (Mesa Intel(R) UHD Graphics 620)',
];
const hardware = [
    'ANGLE (NVIDIA, NVIDIA GeForce RTX 3060 Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Intel, Intel(R) UHD Graphics 620 (0x00005917) Direct3D11 vs_5_0 ps_5_0, D3D11)',
    'ANGLE (Apple, ANGLE Metal Renderer: Apple M1, Unspecified Version)',
    'Adreno (TM) 740',
];

for (const renderer of software)
    test(`compiles on the cpu: ${renderer}`, () => {
        assert.equal(isSoftwareGl(context(renderer)), true);
        assert.equal(isSoftwareGl(context(renderer, '', false)), true);
    });

for (const renderer of hardware)
    test(`has a gpu: ${renderer}`, () => {
        assert.equal(isSoftwareGl(context(renderer)), false);
    });

test('a lost or blocked context counts as a gpu', () => {
    const blocked = {
        getExtension: () => {
            throw new Error('blocked');
        },
    };
    assert.equal(isSoftwareGl(blocked), false);
});
