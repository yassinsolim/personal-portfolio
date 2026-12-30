// node --test scripts/test/stock-engine-sound.test.mjs
// a car on its own engine plays its own recording, even when another car has
// the same engine family (the m8 and the m5, the gt63 s and the c63 s)
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import './ts-hooks.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const src = (file) => pathToFileURL(path.join(here, '../../src/Application', file)).href;
const { STOCK_TUNE } = await import(src('Racing/Garage/garage.ts'));
const { engineSound, STOCK_ENGINE } = await import(src('Racing/Garage/engines.ts'));
const { carOptions } = await import(src('carOptions.ts'));

test('every stock car plays its own engine', () => {
    for (const { id } of carOptions) assert.equal(engineSound(id, STOCK_TUNE).sound, id);
});

test('picking the own engine by name keeps the own recording', () => {
    for (const { id } of carOptions) {
        if (!STOCK_ENGINE[id]) continue;
        assert.equal(engineSound(id, { ...STOCK_TUNE, engine: STOCK_ENGINE[id] }).sound, id);
    }
});

test('a swap plays the engine that went in', () => {
    const swap = (id, engine) => engineSound(id, { ...STOCK_TUNE, engine }).sound;
    assert.equal(swap('bmw-e92-m3', 's63'), 'bmw-f90-m5-competition');
    assert.equal(swap('bmw-m8-competition-coupe', 'm177'), 'amg-c63s-coupe');
});
