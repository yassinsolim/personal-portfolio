// the ghost to race against: the pick saved for the next visit is scrubbed
// clean (an id of capitals and digits, a name without the marks that would
// print badly, a lap time inside the clock's range) and a broken choice
// falls back to no ghost
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const store = new Map();
globalThis.window = {
    localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    },
    location: { search: '' },
};

const {
    sanitizeGhostPick,
    readGhostPick,
    writeGhostPick,
    readGhostMode,
    writeGhostMode,
    GHOST_MODES,
} = await import('../../src/Application/Racing/Ghost/ghostMode.ts');

test('a pick is cut down to what a ghost needs', () => {
    const clean = sanitizeGhostPick({
        id: 'rival-42',
        name: 'Yassin',
        lapTimeMs: 485_123,
        carId: 'bmw-e92-m3',
    });
    assert.deepEqual(clean, { id: 'rival-42', name: 'Yassin', lapTimeMs: 485_123, carId: 'bmw-e92-m3' });
    const base = { id: 'ok-1', name: 'x', lapTimeMs: 5000, carId: 'bmw-e92-m3' };
    assert.deepEqual(sanitizeGhostPick(base), { id: 'ok-1', name: 'x', lapTimeMs: 5000, carId: 'bmw-e92-m3' }, 'a clean pick passes whole');
    assert.equal(sanitizeGhostPick({ ...base, id: '' }), null, 'no id');
    assert.equal(sanitizeGhostPick({ ...base, lapTimeMs: 999 }), null, 'too quick for a lap');
    assert.equal(sanitizeGhostPick({ ...base, lapTimeMs: 9_000_000 }), null, 'too slow for a lap');
    assert.equal(sanitizeGhostPick({ ...base, carId: 'made-up' }), null, 'no such car');
    assert.equal(sanitizeGhostPick({ ...base, carId: 9 }), null, 'a car id that is not a name is refused');
    assert.equal(sanitizeGhostPick(null), null);
    assert.equal(sanitizeGhostPick('garbage'), null);
    assert.equal(sanitizeGhostPick(undefined), null);
    // the id has to be whole, up to eighty characters, or it is refused
    assert.equal(sanitizeGhostPick({ ...base, id: 'a'.repeat(200) }), null, 'an overlong id is refused, not cut');
    assert.ok(sanitizeGhostPick({ ...base, id: 'a'.repeat(80) }), 'eighty is allowed');
    // a name of blanks alone reads as the stand-in
    assert.equal(sanitizeGhostPick({ ...base, name: ' '.repeat(30) }).name, 'Driver');
    const long = sanitizeGhostPick({ ...base, name: 'Yassin '.repeat(9) });
    assert.equal(long.name, 'Yassin Yassin Ya', 'the name is cut to sixteen');
    assert.ok(long.name.length <= 16);
    const shaped = sanitizeGhostPick({
        id: 'OK',
        name: 'Yassin '.repeat(9),
        lapTimeMs: 1000,
        carId: 'bmw-e92-m3',
    });
    assert.ok(shaped.name.length <= 24, `the name is cut to the line ("${shaped.name}")`);
});

test('the pick and the mode are kept between visits, and a broken one reads as none', () => {
    writeGhostPick({ id: 'rival-7', name: 'Rival', lapTimeMs: 400_000, carId: 'amg-one' });
    assert.equal(readGhostPick().id, 'rival-7');
    writeGhostPick(null);
    assert.equal(readGhostPick(), null, 'an explicit clear sticks');
    for (const broken of ['{"lapTimeMs":0}', '42', 'null', '{"id":"ok-1","name":"n","lapTimeMs":1000,"carId":"no-such-car"}']) {
        store.set('yassinverse:nordschleife:ghostLap@v7', broken);
        assert.equal(readGhostPick(), null, String(broken));
    }
    store.delete('yassinverse:nordschleife:ghostLap@v7');
    assert.equal(readGhostPick(), null, 'nothing saved is no pick');

    writeGhostMode('rival');
    assert.equal(readGhostMode(), 'rival');
    writeGhostMode('off');
    assert.equal(readGhostMode(), 'off');
    store.set('yassinverse:nordschleife:ghostMode:v1', 'best');
    assert.equal(readGhostMode(), 'best');
    for (const broken of ['ghost', 'BEST', '2', null]) {
        store.set('yassinverse:nordschleife:ghostMode:v1', broken);
        assert.equal(readGhostMode(), 'off', String(broken));
    }
    assert.deepEqual([...GHOST_MODES], ['off', 'best', 'rival', 'record']);
    // a stored lap is a JSON pick of the same shape
    store.set('yassinverse:nordschleife:ghostLap@v7', JSON.stringify({ id: 'ok-1', name: 'n', lapTimeMs: 1000, carId: 'bmw-e92-m3' }));
    assert.ok(readGhostPick(), 'a clean stored pick reads back');
});

test('the ghost to watch is asked for on the address bar and nothing else', async () => {
    const { readGhostMode: withSearch } = await import(
        '../../src/Application/Racing/Ghost/ghostMode.ts'
    );
    const before = { ...globalThis.window };
    globalThis.window = { ...before, location: { search: '?ghostReplay=1' } };
    assert.equal(withSearch(), 'record', 'watching a replay turns the ghost on');
    globalThis.window = { ...before, location: { search: '?ghostReplay=0' } };
    assert.equal(withSearch(), 'record', 'the param is there, however it reads: record');
    globalThis.window = { ...before, location: { search: '' } };
    assert.equal(withSearch(), 'off');
    globalThis.window = before;
});