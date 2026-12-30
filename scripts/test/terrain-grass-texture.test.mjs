// the grass detail texture is painted pixel by pixel, so only the quality that
// draws it should pay for it
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { buildTerrain, loadTrack } from './race-world.mjs';

const countCanvases = async (work) => {
    const create = document.createElement;
    let count = 0;
    document.createElement = (tag) => {
        if (tag === 'canvas') count++;
        return create(tag);
    };
    try {
        return { result: await work(), count };
    } finally {
        document.createElement = create;
    }
};

test('low terrain paints no grass texture, high terrain draws one', async () => {
    await loadTrack();
    const low = await countCanvases(() => buildTerrain('low'));
    assert.equal(low.result.material.map, null);
    assert.equal(low.count, 0);

    const high = await countCanvases(() => buildTerrain('high'));
    assert.ok(high.count > 0);
    assert.equal(high.result.material.map.anisotropy, 8);
});
