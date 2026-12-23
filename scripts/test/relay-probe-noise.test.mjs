// the relay heartbeat's probe when something other than the answer comes first,
// and when the runner has no route to send on: neither may end the run or
// count as the relay's word
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { probeRelay } from '../relay-heartbeat.mjs';

test('a stray packet before the Challenge does not make the relay look down', async () => {
    const challenge = Buffer.alloc(32);
    challenge.write('MW2R', 0, 'latin1');
    challenge[4] = 10;
    const relay = dgram.createSocket('udp4');
    relay.on('message', (packet, from) => {
        relay.send(Buffer.from('noise'), from.port, from.address, () => relay.send(challenge, from.port, from.address));
    });
    await new Promise((resolve) => relay.bind(0, '127.0.0.1', resolve));
    try {
        assert.equal(await probeRelay('127.0.0.1', relay.address().port, { tries: 1, wait: 2000 }), true);
    } finally {
        relay.close();
    }
});

test('a send that fails is no answer, not a crash', async (t) => {
    let sends = 0;
    // node's own contract: the callback gets the error, and without one the
    // socket emits it
    t.mock.method(dgram.Socket.prototype, 'send', function send(...args) {
        sends += 1;
        const error = Object.assign(new Error('send ENETUNREACH'), { code: 'ENETUNREACH' });
        const callback = args.find((arg) => typeof arg === 'function');
        if (callback) process.nextTick(callback, error);
        else this.emit('error', error);
    });
    assert.equal(await probeRelay('127.0.0.1', 9, { tries: 2, wait: 200 }), false);
    assert.equal(sends, 2);
});
