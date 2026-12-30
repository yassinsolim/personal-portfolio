// changing or removing this device's player (Racing/Profile/ProfileService):
// the key outlives a reset the board never heard, no save lands after the
// delete, and a failed save is kept for its retry unless the player is gone
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import './ts-hooks.mjs';

const store = new Map();
const timers = new Map();
let lastTimer = 0;
globalThis.window = {
    localStorage: {
        getItem: (key) => (store.has(key) ? store.get(key) : null),
        setItem: (key, value) => store.set(key, String(value)),
        removeItem: (key) => store.delete(key),
    },
    location: { search: '' },
    setTimeout: (callback) => {
        timers.set(++lastTimer, callback);
        return lastTimer;
    },
    clearTimeout: (id) => timers.delete(id),
};

const profile = await import('../../src/Application/Racing/Profile/profile.ts');
const { default: ProfileService } = await import('../../src/Application/Racing/Profile/ProfileService.ts');

const PAYLOAD = { name: 'QA Phone', avatar: 'bolt', color: '#3e63dd', number: null, bio: '', car: null, garage: {} };
const FAILED = { data: null, error: { code: '08006', message: 'gone' } };
const DONE = { data: null, error: null };

const settled = () => new Promise((resolve) => setImmediate(resolve));

const serviceAnswering = (answer) => {
    const calls = [];
    const client = {
        rpc: async (fn, args) => {
            calls.push(fn);
            return answer(fn, args);
        },
    };
    return { calls, service: new ProfileService(async () => client, () => undefined) };
};

const fresh = () => {
    store.clear();
    timers.clear();
    return profile.ensureIdentity();
};

test('a reset with the board offline keeps the key', async () => {
    const before = fresh();
    const service = new ProfileService(async () => null, () => undefined);
    assert.equal(await service.remove(), 'local');
    assert.deepEqual(profile.readIdentity(), before);
});

test('a save made during a reset does not go out before or after the delete', async () => {
    fresh();
    let release;
    const { service, calls } = serviceAnswering((fn) =>
        fn === 'racing_delete_player'
            ? new Promise((resolve) => {
                  release = () => resolve(DONE);
              })
            : DONE
    );
    const removing = service.remove();
    await settled();
    service.save(PAYLOAD);
    await settled();
    release();
    assert.equal(await removing, 'removed');
    await settled();
    assert.deepEqual(calls, ['racing_delete_player']);
});

test('a save failing while the player signs out leaves no retry behind', async () => {
    fresh();
    let fail;
    const { service } = serviceAnswering((fn) =>
        fn === 'racing_save_player'
            ? new Promise((resolve) => {
                  fail = () => resolve(FAILED);
              })
            : DONE
    );
    service.save(PAYLOAD);
    await settled();
    const leaving = service.signOut();
    await settled();
    fail();
    assert.equal(await leaving, 'out');
    await settled();
    assert.equal(timers.size, 0);
    assert.equal(profile.readIdentity(), null);
});

test('a failed save still goes out after a wrong password', async () => {
    fresh();
    let saves = 0;
    const { service, calls } = serviceAnswering((fn) => {
        if (fn === 'racing_sign_in') return { data: { signed_in: false }, error: null };
        return ++saves === 1 ? FAILED : DONE;
    });
    service.save(PAYLOAD);
    await settled();
    assert.deepEqual(await service.signIn('yass', 'nope', false), { status: 'wrong' });
    await settled();
    assert.deepEqual(calls, ['racing_save_player', 'racing_sign_in', 'racing_save_player']);
});
