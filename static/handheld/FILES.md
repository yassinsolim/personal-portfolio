# Files

Built from [flipper-wasm](https://github.com/yassinsolim/flipper-wasm) (branch `feat/room-interactive-apps`,
GPL-3.0, see `LICENSE` and `NOTICE.md`). Three are renamed so the trademark stays out of public
URLs; they run inside a dedicated Web Worker and talk to the portfolio strictly via `postMessage`.

| here | build artifact | sha256 |
| --- | --- | --- |
| `worker.js` | `flipper-worker.js` | `ca88c0414ea58c9cbc5ebf7fcbb4da0e7ed941267aeb104b45da5bc1a3eccbe4` |
| `firmware.mjs` | `flipper.mjs` | `39302a1bb9b3f60ebc0e0897d387cb482439e04c2f0e3f29bfe88e863a9b5c39` |
| `firmware.wasm` | `flipper.wasm` | `1accdfb031e1f74c9c788ad73c1b859ce2199a6098d830a66da2b4eed972b6a6` |
| `sd.img` | `sd-web.img` | `860c77f41a16d68845a6db525ee9b38448b2ba0efe3ace533d07c9f84fe5c1e9` |
