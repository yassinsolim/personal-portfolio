// the loading screen's gpu line for ANGLE on vulkan, where the gpu sits inside
// the driver version's brackets, and for a vendor with a comma in its name
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const { prettyGpu } = await import('../../src/Application/Utils/hardwareInfo.ts');

const cases = [
    ['ANGLE (Qualcomm, Vulkan 1.3.128 (Adreno (TM) 740 (0x43050A01)), Qualcomm Technologies Inc. Adreno Vulkan Driver-512.744.0)', 'Adreno 740', 'Vulkan'],
    ['ANGLE (NVIDIA, Vulkan 1.3.242 (NVIDIA GeForce RTX 3080 (0x00002206)), NVIDIA-535.54.3.0)', 'NVIDIA GeForce RTX 3080', 'Vulkan'],
    ['ANGLE (Samsung Electronics Co., Ltd., Vulkan 1.3.279 (Samsung Xclipse 940 (0x02600200)), Samsung driver)', 'Samsung Xclipse 940', 'Vulkan'],
    ['ANGLE (Samsung Electronics Co., Ltd., Samsung Xclipse 920, OpenGL ES 3.2)', 'Samsung Xclipse 920', 'OpenGL ES'],
];

for (const [renderer, name, api] of cases) {
    test(`${name} from ${renderer.slice(0, 48)}`, () => {
        assert.deepEqual(prettyGpu(renderer), { name, api, software: false });
    });
}
