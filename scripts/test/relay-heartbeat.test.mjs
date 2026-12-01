// the relay heartbeat (scripts/relay-heartbeat.mjs): its Hello, its probe against a stand-in relay, and when it speaks
import test from 'node:test';
import assert from 'node:assert/strict';
import dgram from 'node:dgram';
import { hello, isChallenge, probeRelay, judge } from '../relay-heartbeat.mjs';

test('the Hello is the 100 bytes the relay expects, under a title no game uses', () => {
    const packet = hello();
    assert.equal(packet.length, 100);
    assert.equal(packet.toString('latin1', 0, 4), 'MW2R');
    assert.equal(packet[4], 1);
    assert.equal(packet.readUInt16BE(24), 3);
    assert.equal(packet.readUInt32BE(28), 0xffffffff);
    assert.ok(packet.subarray(32).every((byte) => byte === 0), 'version 0 and no password');
});

test('only a Challenge counts as an answer', () => {
    const challenge = Buffer.alloc(24);
    challenge.write('MW2R', 0, 'latin1');
    challenge[4] = 10;
    assert.ok(isChallenge(challenge));
    assert.ok(!isChallenge(Buffer.from(challenge).fill(8, 4, 5)), 'an Unknown');
    assert.ok(!isChallenge(Buffer.alloc(24)), 'no magic');
    assert.ok(!isChallenge(challenge.subarray(0, 10)), 'too short');
});

async function standIn(answer) {
    const socket = dgram.createSocket('udp4');
    socket.on('message', (packet, from) => {
        const reply = answer(packet);
        if (reply) socket.send(reply, from.port, from.address);
    });
    await new Promise((resolve) => socket.bind(0, '127.0.0.1', resolve));
    return socket;
}

test('the probe gets a Challenge from a relay that answers, and gives up on one that does not', async () => {
    const challenge = Buffer.alloc(32);
    challenge.write('MW2R', 0, 'latin1');
    challenge[4] = 10;
    const relay = await standIn((packet) => (packet.length === 100 && packet[4] === 1 ? challenge : null));
    const silent = await standIn(() => null);
    try {
        assert.equal(await probeRelay('127.0.0.1', relay.address().port, { tries: 2, wait: 500 }), true);
        assert.equal(await probeRelay('127.0.0.1', silent.address().port, { tries: 2, wait: 200 }), false);
    } finally {
        relay.close();
        silent.close();
    }
});

test('down after two failures in a row, said once; back up said once; nothing on the first run', () => {
    const at = new Date('2026-12-01T12:00:00Z');
    let { messages, state } = judge({}, { relay: true, stats: false }, at);
    assert.deepEqual(messages, []);
    ({ messages, state } = judge(state, { relay: false, stats: false }, at));
    assert.deepEqual(messages.map((m) => m.check), ['stats'], 'the stats failed twice; the relay once');
    assert.match(messages[0].text, /^\*\*Down:\*\* the live counts/);
    ({ messages, state } = judge(state, { relay: false, stats: false }, at));
    assert.deepEqual(messages.map((m) => m.check), ['relay']);
    ({ messages, state } = judge(state, { relay: false, stats: false }, at));
    assert.deepEqual(messages, [], 'nothing while it stays down');
    ({ messages, state } = judge(state, { relay: true, stats: false }, new Date('2026-12-01T12:40:00Z')));
    assert.deepEqual(messages.map((m) => m.text), ['**Back up:** the MW3 relay (mw3.yassin.app UDP 3074) answers again (down since 2026-12-01T12:00:00.000Z).']);
    ({ messages } = judge(state, { relay: true, stats: false }, at));
    assert.deepEqual(messages, []);
});

test('one failure between answers says nothing', () => {
    let { state } = judge({}, { relay: true }, new Date());
    let messages;
    ({ messages, state } = judge(state, { relay: false }, new Date()));
    assert.deepEqual(messages, []);
    ({ messages, state } = judge(state, { relay: true }, new Date()));
    assert.deepEqual(messages, []);
    assert.equal(state.relay.fails, 0);
});
