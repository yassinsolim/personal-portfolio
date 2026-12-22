// the browser and lighthouse scripts on a machine without what they look for:
// no playwright cache leaves the browser to playwright, and a lighthouse run
// that fails is an exit code, not just a line in the log
//
//   npm test
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const scripts = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

const inEmptyHome = (args, env = {}) => {
    const home = fs.mkdtempSync(path.join(os.tmpdir(), 'home-'));
    const vars = { ...process.env, HOME: home, USERPROFILE: home, ...env };
    if (!env.CHROME_PATH) delete vars.CHROME_PATH;
    try {
        return spawnSync(process.execPath, args, { env: vars, encoding: 'utf8' });
    } finally {
        fs.rmSync(home, { recursive: true, force: true });
    }
};

const finder = pathToFileURL(path.join(scripts, 'find-chromium.mjs')).href;
const printFound = ['--input-type=module', '-e', `import { findChromium } from '${finder}'; console.log(findChromium());`];

test('without a playwright cache the browser is left to playwright', () => {
    const { status, stdout } = inEmptyHome(printFound);
    assert.equal(status, 0);
    assert.equal(stdout.trim(), 'undefined');
});

test('CHROME_PATH wins', () => {
    assert.equal(inEmptyHome(printFound, { CHROME_PATH: '/x/chrome' }).stdout.trim(), '/x/chrome');
});

test('lighthouse runs that fail fail the script', () => {
    const { status, stdout } = inEmptyHome([path.join(scripts, 'perf/lighthouse.mjs'), '--runs', '1'], {
        LIGHTHOUSE: 'no-such-lighthouse',
    });
    assert.match(stdout, /failed: /);
    assert.equal(status, 1);
});
