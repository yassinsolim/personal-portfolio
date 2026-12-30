// the console harness freezes the race while it drives the cars itself. if it
// throws halfway, the race has to be the player's again
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';

const source = fs.readFileSync(new URL('../race-physics-check.js', import.meta.url), 'utf8');

test('a harness that throws gives the race back', async () => {
    const update = () => {};
    const input = { getState: () => ({}), update: () => {} };
    const { getState, update: updateInput } = input;
    const restore = () => {};
    const manager = {
        active: true,
        update,
        vehicle: {
            position: {},
            input,
            restoreFromSafeCheckpoint: restore,
            track: {
                getCurve() {
                    throw new Error('no track');
                },
            },
        },
    };
    const window = { Application: { world: { ensureRaceManager: async () => manager } } };
    vm.runInNewContext(source, { window, document: {}, setTimeout });

    await assert.rejects(window.__race(['bmw-f82-m4'], 1), /no track/);
    assert.equal(manager.update, update);
    assert.equal(input.getState, getState);
    assert.equal(input.update, updateInput);
    assert.equal(manager.vehicle.restoreFromSafeCheckpoint, restore);
});
