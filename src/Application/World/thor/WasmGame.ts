// runs one of the thor's games: a real wasm module with the WASM-4 memory map
// (https://wasm4.org/docs/reference/memory), so a cart is a few kilobytes,
// starts in a few milliseconds and needs no threads or special headers.
// the carts are scripts/thor-games/*.rs, built to static/thor/

export const GAME_SIZE = 160;
const PALETTE = 0x04;
const GAMEPAD = 0x16;
const FRAMEBUFFER = 0xa0;
const FRAMEBUFFER_BYTES = (GAME_SIZE * GAME_SIZE) / 4;
const STEP_MS = 1000 / 60;
// a slow frame catches up by this many updates, a longer pause is dropped
const MAX_STEPS = 4;
const DISK_BYTES = 1024;

export const PAD = {
    a: 1,
    b: 2,
    left: 16,
    right: 32,
    up: 64,
    down: 128,
} as const;
export type PadButton = keyof typeof PAD;

export type Tone = {
    from: number;
    to: number;
    // seconds
    sustain: number;
    release: number;
    volume: number;
    channel: number;
};

export type GameHost = {
    tone?: (tone: Tone) => void;
    load?: () => Uint8Array | null;
    save?: (data: Uint8Array) => void;
};

type GameExports = {
    start?: () => void;
    update: () => void;
    score?: () => number;
};

export default class WasmGame {
    memory = new WebAssembly.Memory({ initial: 1, maximum: 1 });
    bytes = new Uint8Array(this.memory.buffer);
    // four rgba colors a framebuffer byte could hold, filled from the palette
    pixels = new Uint32Array(GAME_SIZE * GAME_SIZE);
    frames = 0;
    private palette = new Uint32Array(4);
    private exports: GameExports;
    private late = 0;

    private constructor(private host: GameHost) {}

    static async create(source: BufferSource, host: GameHost = {}) {
        const game = new WasmGame(host);
        const { instance } = await WebAssembly.instantiate(source, {
            env: game.imports(),
        });
        game.exports = instance.exports as unknown as GameExports;
        game.exports.start?.();
        game.update();
        return game;
    }

    private imports() {
        return {
            memory: this.memory,
            tone: (
                frequency: number,
                duration: number,
                volume: number,
                flags: number,
            ) => {
                const from = frequency & 0xffff;
                this.host.tone?.({
                    from,
                    to: frequency >>> 16 || from,
                    sustain: (duration & 0xff) / 60,
                    release: ((duration >>> 8) & 0xff) / 60,
                    volume: Math.min(volume & 0xff, 100) / 100,
                    channel: flags & 3,
                });
            },
            diskr: (at: number, size: number) => {
                const saved = this.host.load?.();
                if (!saved) return 0;
                const data = saved.subarray(0, Math.min(size, DISK_BYTES));
                this.bytes.set(data, at);
                return data.length;
            },
            diskw: (at: number, size: number) => {
                const length = Math.min(size, DISK_BYTES);
                this.host.save?.(this.bytes.slice(at, at + length));
                return length;
            },
        };
    }

    setButton(button: PadButton, held: boolean) {
        if (held) this.bytes[GAMEPAD] |= PAD[button];
        else this.bytes[GAMEPAD] &= ~PAD[button];
    }

    releaseAll() {
        this.bytes[GAMEPAD] = 0;
    }

    get score() {
        return this.exports.score?.() ?? 0;
    }

    // whole 60 hz steps for the time that went by, so a 120 hz screen doesn't
    // play twice as fast. true when there is a new picture
    advance(ms: number) {
        this.late += ms;
        let steps = Math.floor(this.late / STEP_MS + 0.02);
        this.late -= steps * STEP_MS;
        if (steps <= 0) return false;
        if (steps > MAX_STEPS) {
            steps = MAX_STEPS;
            this.late = 0;
        }
        while (steps-- > 0) this.update();
        return true;
    }

    update() {
        this.bytes.fill(0, FRAMEBUFFER, FRAMEBUFFER + FRAMEBUFFER_BYTES);
        this.exports.update();
        this.frames++;
    }

    // the picture as rgba words, for an ImageData of GAME_SIZE square
    render() {
        const { bytes, palette, pixels } = this;
        for (let i = 0; i < 4; i++) {
            const at = PALETTE + i * 4;
            // 0x00rrggbb to little endian rgba
            palette[i] =
                0xff000000 |
                (bytes[at] << 16) |
                (bytes[at + 1] << 8) |
                bytes[at + 2];
        }
        for (let i = 0; i < FRAMEBUFFER_BYTES; i++) {
            const byte = bytes[FRAMEBUFFER + i];
            const at = i * 4;
            pixels[at] = palette[byte & 3];
            pixels[at + 1] = palette[(byte >> 2) & 3];
            pixels[at + 2] = palette[(byte >> 4) & 3];
            pixels[at + 3] = palette[byte >> 6];
        }
        return pixels;
    }

    paletteColors() {
        return [0, 1, 2, 3].map((i) => {
            const at = PALETTE + i * 4;
            const [blue, green, red] = this.bytes.subarray(at, at + 3);
            return `rgb(${red},${green},${blue})`;
        });
    }
}
