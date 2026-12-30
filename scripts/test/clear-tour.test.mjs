// record-tour.mjs --out can be a folder with other things in it
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { clearTour } from '../lib/clear-tour.mjs';

test('only the last tour is removed from the output folder', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clear-tour-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    fs.mkdirSync(path.join(dir, 'photos'));
    for (const file of ['tour.webm', 'tour.mp4', '00_idle.png', '07_focus_pc.png', 'notes.md', 'cover.png']) {
        fs.writeFileSync(path.join(dir, file), 'x');
    }
    clearTour(dir);
    assert.deepEqual(fs.readdirSync(dir).sort(), ['cover.png', 'notes.md', 'photos']);
});

test('a new output folder is made', (t) => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'clear-tour-'));
    t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
    clearTour(path.join(dir, 'a', 'b'));
    assert.deepEqual(fs.readdirSync(path.join(dir, 'a', 'b')), []);
});
