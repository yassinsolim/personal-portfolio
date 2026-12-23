// the dev server's config (bundler/webpack.dev.js) when port 8080 is taken: the
// live reload socket has to pass the page's own CSP, the addresses it prints
// have to be ones it listens on, and an export that's too big gets told so
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import net from 'node:net';
import { createRequire } from 'node:module';

const MB = 1024 * 1024;

// 8080 is busy while the config picks its port (or already was)
const holder = net.createServer();
await new Promise((resolve) => holder.once('error', resolve).listen(8080, '0.0.0.0', resolve));
process.env.EXPORT_SCENE = '1';
const { devServer } = createRequire(import.meta.url)('../../bundler/webpack.dev.js');
delete process.env.EXPORT_SCENE;
if (holder.listening) await new Promise((resolve) => holder.close(resolve));

test('the live reload socket passes the CSP on the port that was free', () => {
    assert.notEqual(devServer.port, 8080);
    const csp = devServer.headers({ url: '/' })['Content-Security-Policy'];
    const connect = csp.split('; ').find((part) => part.startsWith('connect-src ')).split(' ');
    // the client always connects to the host option, whichever name the page
    // was opened by
    assert.ok(connect.includes(`ws://${devServer.host}:${devServer.port}`), connect.join(' '));
});

test('it only prints addresses that reach it', (t) => {
    const lines = [];
    t.mock.method(console, 'log', (line) => lines.push(line));
    devServer.onListening({ server: { address: () => ({ port: 8081 }) }, options: {} });
    const hosts = [...lines.join('\n').matchAll(/http:\/\/([^:]+):8081/g)].map((match) => match[1]);
    assert.ok(hosts.includes(devServer.host));
    for (const host of hosts) assert.ok(devServer.allowedHosts.includes(host), host);
});

const upload = (port, megabytes) =>
    new Promise((resolve) => {
        const request = http.request(
            {
                host: '127.0.0.1',
                port,
                method: 'POST',
                headers: { 'Content-Type': 'application/octet-stream', 'Content-Length': megabytes * MB },
            },
            (response) => {
                response.resume();
                response.on('end', () => resolve(response.statusCode));
            }
        );
        request.on('error', (error) => resolve(error.code));
        const chunk = Buffer.alloc(MB);
        let sent = 0;
        const write = () => {
            while (sent < megabytes) {
                sent += 1;
                if (!request.write(chunk)) {
                    request.once('drain', write);
                    return;
                }
            }
            request.end();
        };
        write();
    });

test('an export over the limit is answered with 413, not a dropped connection', async () => {
    let save;
    devServer.setupMiddlewares([], { app: { post: (path, handler) => { save = handler; } } });
    const server = http.createServer(save);
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    try {
        for (let i = 0; i < 4; i++) assert.equal(await upload(server.address().port, 160), 413);
    } finally {
        server.closeAllConnections();
        server.close();
    }
});
