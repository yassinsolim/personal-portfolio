import { DEVICE, TILES } from '../catalog';

// the terminal: an adb shell in name, the answers are the thor's spec sheet
// and the tiles of this shell

const PROMPT = 'thor:/ $ ';
const MAX_LINES = 200;
const PACKAGES: Record<string, string> = Object.fromEntries(
    TILES.map((tile) => [
        `app.yassin.${tile.id === '2048' ? 'g2048' : tile.id}`,
        tile.id,
    ]),
);

const PROPS: Record<string, string> = {
    'ro.product.brand': 'AYN',
    'ro.product.model': DEVICE.name,
    'ro.board.platform': 'kalama',
    'ro.soc.model': 'SM8550',
    'ro.product.cpu.abi': 'arm64-v8a',
    'ro.build.version.release': '13',
    'ro.build.version.sdk': '33',
    'ro.hardware.vulkan': 'adreno',
};

// sm8550: three small cores, two and two big ones, one prime
const CORES = [
    ['0xd46', 3],
    ['0xd4d', 2],
    ['0xd47', 2],
    ['0xd4e', 1],
] as const;

const cpuinfo = () => {
    const parts = CORES.flatMap(([part, count]) =>
        Array<string>(count).fill(part),
    );
    return [
        ...parts.map(
            (part, i) => `processor ${i} : implementer 0x41 part ${part}`,
        ),
        'Features  : fp asimd aes sha2 crc32 atomics i8mm bf16',
        `Hardware  : Qualcomm ${DEVICE.chip}`,
    ];
};

const FILES: Record<string, () => string[]> = {
    '/proc/cpuinfo': cpuinfo,
    '/proc/version': () => ['Linux version 5.15 (android13) aarch64'],
    '/sdcard/readme.txt': () => [
        'The games here are real WebAssembly carts.',
        'Their Rust source is scripts/thor-games in',
        'github.com/yassinsolim/personal-portfolio',
    ],
};

const FOLDERS: Record<string, string[]> = {
    '/': ['data', 'dev', 'proc', 'sdcard', 'system', 'vendor'],
    '/sdcard': ['Android', 'Carts', 'Documents', 'readme.txt'],
    '/sdcard/carts': [
        'snake.wasm',
        'breakout.wasm',
        'invaders.wasm',
        '2048.wasm',
    ],
    '/proc': ['cpuinfo', 'version'],
};

export type TerminalHost = {
    // how long the page has been open, in seconds
    uptime: () => number;
    theme: () => string;
    launch: (tile: string) => void;
    exit: () => void;
};

const neofetch = (host: TerminalHost) => {
    const art = [
        '   \\       /   ',
        '    .-"""-.    ',
        '   /  o o  \\   ',
        '  |_________|  ',
        '  |         |  ',
        '  |         |  ',
        '  |_________|  ',
        '     || ||     ',
    ];
    const info = [
        'shell@thor',
        '----------',
        `OS: ${DEVICE.system} aarch64`,
        `Host: ${DEVICE.name}`,
        `Uptime: ${Math.floor(host.uptime() / 60)} min`,
        `Shell: ${DEVICE.shell}, ${host.theme()}`,
        `CPU: ${DEVICE.chip}`,
        `GPU: ${DEVICE.gpu}`,
    ];
    return art.map((line, i) => `${line}${info[i]}`);
};

export default class Terminal {
    lines: string[] = [`${DEVICE.name}, ${DEVICE.system}. Type help.`];
    input = '';
    private history: string[] = [];
    private historyAt = 0;

    constructor(private host: TerminalHost) {}

    get prompt() {
        return PROMPT + this.input;
    }

    type(text: string) {
        this.input = (this.input + text.replace(/\n/g, '')).slice(0, 80);
    }

    backspace() {
        this.input = this.input.slice(0, -1);
    }

    recall(step: number) {
        this.historyAt = Math.max(
            0,
            Math.min(this.history.length, this.historyAt + step),
        );
        this.input = this.history[this.historyAt] ?? '';
    }

    enter() {
        const line = this.input.trim();
        this.lines.push(PROMPT + this.input);
        this.input = '';
        if (line) {
            this.history.push(line);
            this.historyAt = this.history.length;
            this.lines.push(...this.run(line));
        }
        this.lines = this.lines.slice(-MAX_LINES);
    }

    run(line: string): string[] {
        // pasted from a desktop, the adb part is this window
        const [command, ...args] = line
            .replace(/^adb shell\s+/, '')
            .split(/\s+/);
        switch (command) {
            case 'help':
                return [
                    'neofetch  uname -a  getprop [name]  ls [folder]',
                    'cat <file>  pm list packages  am start <package>',
                    'uptime  date  whoami  echo  clear  exit',
                ];
            case 'neofetch':
                return neofetch(this.host);
            case 'uname':
                return [
                    args.includes('-a')
                        ? 'Linux thor 5.15-android13 #1 SMP PREEMPT aarch64 Toybox'
                        : 'Linux',
                ];
            case 'getprop':
                return args[0]
                    ? [PROPS[args[0]] ?? '']
                    : Object.entries(PROPS).map(
                          ([key, value]) => `[${key}]: [${value}]`,
                      );
            case 'ls': {
                const name = args.find((arg) => !arg.startsWith('-')) ?? '/';
                const folder = FOLDERS[this.path(name)];
                return folder
                    ? [folder.join('  ')]
                    : [`ls: ${name}: No such file or directory`];
            }
            case 'cat': {
                if (!args[0]) return ['cat: needs a file'];
                const file = FILES[this.path(args[0])];
                return file
                    ? file()
                    : [`cat: ${args[0]}: No such file or directory`];
            }
            case 'pm':
                if (args[0] !== 'list' || args[1] !== 'packages')
                    return ['usage: pm list packages'];
                return Object.keys(PACKAGES).map((name) => `package:${name}`);
            case 'am': {
                const name = args[args.length - 1];
                const tile = args[0] === 'start' && PACKAGES[name];
                if (!tile)
                    return ['usage: am start <package>, see pm list packages'];
                this.host.launch(tile);
                return [`Starting: ${name}`];
            }
            case 'uptime':
                return [
                    `up ${Math.floor(this.host.uptime() / 60)} min, 1 user`,
                ];
            case 'date':
                return [new Date().toString().replace(/ \(.*/, '')];
            case 'whoami':
                return ['shell'];
            case 'echo':
                return [args.join(' ')];
            case 'clear':
                this.lines = [];
                return [];
            case 'exit':
                this.host.exit();
                return [];
            case 'su':
                return ['su: not rooted'];
            default:
                return [`${command}: inaccessible or not found`];
        }
    }

    private path(name: string) {
        const full = name.startsWith('/') ? name : `/${name}`;
        return full.toLowerCase().replace(/(.)\/+$/, '$1');
    }
}
