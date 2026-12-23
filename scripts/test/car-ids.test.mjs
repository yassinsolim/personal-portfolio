// the scripts that run over every car take them from the garage's own list
import './ts-hooks.mjs';
import test from 'node:test';
import assert from 'node:assert/strict';

const { carOptions } = await import('../../src/Application/carOptions.ts');
const { allCarIds, pickCars } = await import('../lib/car-ids.mjs');

test('no ids means every car in the garage', () => {
    assert.deepEqual(pickCars([]), carOptions.map((car) => car.id));
    assert.ok(allCarIds.includes('ferrari-sf90-stradale'));
});

test('the cars asked for, and an unknown one is named', () => {
    assert.deepEqual(pickCars(['bmw-f82-m4']), ['bmw-f82-m4']);
    assert.throws(() => pickCars(['bmw-f82-m4', 'bmw-m44']), /unknown car: bmw-m44/);
});
