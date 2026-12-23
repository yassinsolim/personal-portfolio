// the python that downloads the engine recordings. skipped where python isn't
// installed
import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';

const audio = fileURLToPath(new URL('../audio', import.meta.url));
const python = ['python3', 'python'].find((name) => spawnSync(name, ['-c', 'pass']).status === 0);
const env = { ...process.env, PYTHONDONTWRITEBYTECODE: '1' };
const run = (code, ...args) =>
    promisify(execFile)(python, ['-c', `import sys\nsys.path.insert(0, sys.argv[1])\n${code}`, audio, ...args], { env });

test('a recording cut off halfway is not kept', { skip: !python && 'no python' }, async (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'fetch-sources-'));
    const server = http.createServer((request, response) => {
        response.writeHead(200, { 'Content-Length': 1000 });
        if (request.url === '/whole') return response.end(Buffer.alloc(1000));
        response.write(Buffer.alloc(400), () => response.socket.end());
    });
    await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
    t.after(() => {
        server.close();
        fs.rmSync(dir, { recursive: true, force: true });
    });
    // the script's own run, over a list of one file
    const fetch = (name) => {
        const list = { files: { [name]: { url: `http://127.0.0.1:${server.address().port}/${name}` } } };
        fs.writeFileSync(path.join(dir, 'sources.json'), JSON.stringify(list));
        return run(
            'import fetch_sources as f\nf.HERE = f.DEST = sys.argv[2]\nf.main()',
            dir
        );
    };
    await assert.rejects(fetch('cut'), /400 of 1000 bytes/);
    assert.deepEqual(fs.readdirSync(dir), ['sources.json']);
    await fetch('whole');
    assert.equal(fs.statSync(path.join(dir, 'whole')).size, 1000);
});
