// compiles the ayn thor's games (scripts/thor-games/*.rs) to static/thor/*.wasm.
// the wasm files are committed, so only a change to a game needs rust:
//
//   rustup target add wasm32-unknown-unknown
//   node scripts/build-thor-games.mjs
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';

const GAMES = ['snake', 'breakout', 'invaders', '2048'];
// WASM-4's own layout: one page, the registers and the screen up to 6560,
// 8 KB of stack above them, then the game's data
const LINK = [
    '--import-memory',
    '--initial-memory=65536',
    '--max-memory=65536',
    '--stack-first',
    '-zstack-size=14752',
    '--no-entry',
    '--strip-all',
];

fs.mkdirSync('static/thor', { recursive: true });
for (const game of GAMES) {
    const out = `static/thor/${game}.wasm`;
    execFileSync(
        'rustc',
        [
            `scripts/thor-games/${game}.rs`,
            '--crate-name',
            `thor_${game}`,
            '--edition=2021',
            '--crate-type=cdylib',
            '--target=wasm32-unknown-unknown',
            '-Copt-level=s',
            '-Clto=yes',
            '-Cpanic=abort',
            '-Ccodegen-units=1',
            '-Adead_code',
            ...LINK.map((argument) => `-Clink-arg=${argument}`),
            '-o',
            out,
        ],
        { stdio: 'inherit' }
    );
    console.log(`${out}: ${fs.statSync(out).size} bytes`);
}
