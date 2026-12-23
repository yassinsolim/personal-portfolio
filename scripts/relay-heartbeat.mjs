// relay heartbeat, run from GitHub Actions (.github/workflows/relay-heartbeat.yml), off the relay's own VM so a VM
// that is down is told too. Two checks of mw3.yassin.app, the ports' online relay:
//   relay: a Hello on UDP 3074 gets a Challenge (the relay keeps nothing for it and logs nothing)
//   stats: https://mw3.yassin.app/stats answers the live counts
// A check that fails twice in a row is down; Discord (DISCORD_RELAY_WEBHOOK, a repository secret) is told when
// a check goes down or comes back, never in between. The state between runs is a small JSON file the workflow
// keeps in the Actions cache. Without the secret it only logs.
//   node scripts/relay-heartbeat.mjs [state.json]
import dgram from 'node:dgram';
import dns from 'node:dns/promises';
import fs from 'node:fs';
import { pathToFileURL } from 'node:url';

export const HOST = 'mw3.yassin.app';
export const PORT = 3074;
export const STATS = `https://${HOST}/stats`;
const MAGIC = 0x4d573252; // "MW2R"
const HELLO = 1;
const CHALLENGE = 10;
const PROTOCOL = 3;
const NO_GAME = 0xffffffff; // a title id no game uses
const DOWN_AFTER = 2;
const WEBHOOKS = ['https://discord.com/api/webhooks/', 'https://discordapp.com/api/webhooks/'];

// the 24-byte header (magic, kind, pad, peer, token) and a Hello's 76 bytes (protocol, pad, title, version, password)
export function hello() {
    const packet = Buffer.alloc(24 + 76);
    packet.writeUInt32BE(MAGIC, 0);
    packet.writeUInt8(HELLO, 4);
    packet.writeUInt16BE(PROTOCOL, 24);
    packet.writeUInt32BE(NO_GAME, 28);
    return packet;
}

export function isChallenge(packet) {
    return packet.length >= 24 && packet.readUInt32BE(0) === MAGIC && packet.readUInt8(4) === CHALLENGE;
}

// true when a Hello to host:port gets a Challenge within `wait` ms, asked up to `tries` times
export async function probeRelay(host = HOST, port = PORT, { tries = 3, wait = 3000 } = {}) {
    const { address } = await dns.lookup(host, { family: 4 });
    const socket = dgram.createSocket('udp4');
    try {
        for (let attempt = 0; attempt < tries; attempt++) {
            const answered = new Promise((resolve) => {
                const timer = setTimeout(() => resolve(false), wait);
                const done = (ok) => { clearTimeout(timer); resolve(ok); };
                // anything else that reaches the port isn't the answer: keep listening
                socket.on('message', (packet) => { if (isChallenge(packet)) done(true); });
                // a send that fails (no route) is a try without an answer, not a crash
                socket.send(hello(), port, address, (error) => { if (error) done(false); });
            });
            if (await answered) return true;
            socket.removeAllListeners('message');
        }
        return false;
    } finally {
        socket.close();
    }
}

export async function probeStats(url = STATS) {
    try {
        const answer = await fetch(url, { headers: { Origin: 'https://yassin.app' }, signal: AbortSignal.timeout(10000) });
        if (!answer.ok) return false;
        const stats = await answer.json();
        return stats?.v === 1 && Array.isArray(stats.games);
    } catch {
        return false;
    }
}

const LABEL = {
    relay: ['the MW3 relay (mw3.yassin.app UDP 3074)', 'online play'],
    stats: ['the live counts (https://mw3.yassin.app/stats)', 'yassin.app/ports\' Live players'],
};

// [messages] for this run's results, and the state updated: a check is down after DOWN_AFTER failures in a row
export function judge(state, results, now = new Date()) {
    const messages = [];
    const next = {};
    for (const [check, ok] of Object.entries(results)) {
        const was = state?.[check] ?? { up: null, fails: 0 };
        const fails = ok ? 0 : was.fails + 1;
        let { up, since } = was;
        if (ok && up !== true) {
            if (up === false) messages.push({ check, text: `**Back up:** ${LABEL[check][0]} answers again (down since ${since}).` });
            up = true;
            since = now.toISOString();
        } else if (!ok && fails >= DOWN_AFTER && up !== false) {
            messages.push({ check, text: `**Down:** ${LABEL[check][0]} has not answered ${fails} checks in a row; ${LABEL[check][1]} is affected.` });
            up = false;
            since = now.toISOString();
        }
        next[check] = { up, fails, since };
    }
    return { messages, state: next };
}

async function post(webhook, content) {
    const answer = await fetch(webhook, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content, username: 'MW3 relay', allowed_mentions: { parse: [] } }),
        signal: AbortSignal.timeout(10000),
    });
    return answer.ok;
}

async function main(path = 'relay-heartbeat.json') {
    let state = {};
    try { state = JSON.parse(fs.readFileSync(path, 'utf8')); } catch { /* the first run, or a cache that expired */ }
    const results = { relay: await probeRelay().catch(() => false), stats: await probeStats() };
    console.log(`relay ${results.relay ? 'answers' : 'does not answer'}; stats ${results.stats ? 'answer' : 'do not answer'}`);
    const judged = judge(state, results);
    const webhook = (process.env.DISCORD_RELAY_WEBHOOK || '').trim();
    for (const { check, text } of judged.messages) {
        console.log(text);
        if (!WEBHOOKS.some((prefix) => webhook.startsWith(prefix))) continue;
        // a message Discord does not take is not marked as said: the next run says it again
        if (!(await post(webhook, text).catch(() => false))) {
            console.log('Discord did not take it; the next run tries again');
            judged.state[check].up = state?.[check]?.up ?? null;
            judged.state[check].since = state?.[check]?.since;
        }
    }
    fs.writeFileSync(path, JSON.stringify(judged.state));
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) await main(process.argv[2]);
