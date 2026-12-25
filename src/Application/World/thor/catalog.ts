import { PROJECTS } from '../screens/roomFacts';

// everything the thor's shell can show: its tiles, the nine call of duty
// ports and the feed in its panels. drawn by TopScreen and BottomScreen

export type GameId = 'snake' | 'breakout' | 'invaders' | '2048';
export type View =
    | 'home'
    | 'apps'
    | 'games'
    | 'activity'
    | 'settings'
    | 'calculator'
    | 'notes'
    | 'terminal'
    | 'project'
    | 'ports'
    | 'game';

export type Tile = {
    id: string;
    title: string;
    // the line under the title in the hero's pill
    kind: string;
    // its frame and the glow behind it
    colors: [string, string];
    summary: string;
    facts: [string, string][];
    // what A does: a cart, a view of the shell, a page, or something in the room
    cart?: GameId;
    view?: View;
    url?: string;
    room?: 'flipper' | 'desktop';
    repo?: string;
};

// the projects' own words and links, shared with the room's screens
const project = (name: string) => {
    const found = PROJECTS.find((item) => item.name === name);
    if (!found) throw new Error(`no project named ${name}`);
    return {
        summary: found.about,
        repo: found.repo,
        url: found.site,
        tech: found.tech.slice(0, 4).join(', '),
        timeline: found.timeline,
    };
};

const site = (name: string) => {
    const { summary, repo, url, tech, timeline } = project(name);
    const facts: [string, string][] = [
        ['Built with', tech],
        ['When', timeline],
    ];
    return { summary, repo, url: url || repo, facts };
};

const cart = (
    id: GameId,
    title: string,
    colors: [string, string],
    summary: string,
    keys: string,
): Tile => ({
    id,
    title,
    kind: 'WASM-4 cart',
    colors,
    summary,
    cart: id,
    facts: [
        ['Runs as', 'WebAssembly, written in Rust'],
        ['Screen', '160 x 160, 4 colors, 60 Hz'],
        ['Controls', keys],
    ],
});

const app = (
    id: View,
    title: string,
    colors: [string, string],
    summary: string,
): Tile => ({
    id,
    title,
    kind: 'Android app',
    colors,
    summary,
    view: id,
    facts: [],
});

export const PORTS_URL = 'https://yassin.app/ports';

export const TILES: Tile[] = [
    {
        id: 'bo3',
        title: 'CoD: Black Ops III',
        kind: 'Android app',
        colors: ['#ff7a1a', '#ffb347'],
        summary:
            'The Xbox 360 game running natively on Android, with no emulator. The app builds itself from your own disc.',
        view: 'ports',
        facts: [],
    },
    {
        id: 'ports',
        title: 'CoD Android Ports (9 Titles)',
        kind: 'Android app',
        colors: ['#2f6bff', '#37d6ff'],
        summary:
            'Nine Xbox 360 Call of Duty games as native ARM64 Android apps.',
        view: 'ports',
        facts: [],
    },
    cart(
        'snake',
        'Snake',
        ['#39e58c', '#0fb5a6'],
        'Eat the apples, miss the walls and your own tail.',
        'D-pad',
    ),
    cart(
        'invaders',
        'Space Invaders',
        ['#8b5cff', '#3fe0a0'],
        'Four rows, four shields, and they speed up.',
        'D-pad, A to fire',
    ),
    {
        id: 'soundalike',
        title: 'Soundalike',
        kind: 'Web App',
        colors: ['#ff4fa3', '#8a4dff'],
        ...site('soundalike'),
    },
    cart(
        'breakout',
        'Breakout',
        ['#ffd166', '#38b6ff'],
        'Clear the wall, then a faster one.',
        'D-pad, A to serve',
    ),
    {
        id: 'webstrafe',
        title: 'WebStrafe',
        kind: 'Web App',
        colors: ['#27d3ff', '#2563ff'],
        ...site('WebStrafe'),
    },
    cart(
        '2048',
        '2048',
        ['#ff9d5c', '#ff5c7a'],
        'Slide the tiles, join the pairs.',
        'D-pad',
    ),
    {
        id: 'navoss',
        title: 'NavOSS',
        kind: 'Web App',
        colors: ['#34d399', '#3b82f6'],
        ...site('NavOSS'),
    },
    {
        id: 'aethervsr',
        title: 'AetherVSR',
        kind: 'Desktop app',
        colors: ['#c06bff', '#5b6bff'],
        ...site('AetherVSR'),
    },
    {
        id: 'yassinos',
        title: 'yassinOS',
        kind: 'Web App',
        colors: ['#58a6ff', '#a78bfa'],
        ...site('yassinOS'),
        room: 'desktop',
    },
    {
        id: 'flipper',
        title: 'Flipper Zero',
        kind: 'WebAssembly app',
        colors: ['#ff8c1a', '#ffc56b'],
        summary:
            'Its real firmware, compiled to WebAssembly. It is the orange and white one next to the keyboard, A picks it up.',
        facts: [['Runs as', 'WebAssembly, on the desk']],
        room: 'flipper',
        repo: 'https://github.com/yassinsolim/flipper-wasm',
    },
    app(
        'calculator',
        'Calculator',
        ['#ffa94d', '#ff6b35'],
        'Adds up, with brackets and a tape.',
    ),
    app(
        'notes',
        'Notes',
        ['#ffe066', '#ffb703'],
        'One page, kept in this browser.',
    ),
    app(
        'terminal',
        'Terminal',
        ['#3ddc84', '#1aa7a1'],
        'An adb shell. Try neofetch.',
    ),
    app(
        'activity',
        'Activity Log',
        ['#4cc9f0', '#4361ee'],
        'What was played here and for how long.',
    ),
    app(
        'settings',
        'Settings',
        ['#9aa4b8', '#5c6780'],
        'The device, its screens and the theme.',
    ),
];

export const tileById = (id: string) => TILES.find((tile) => tile.id === id);
export const GAME_TILES = TILES.filter(
    (tile) => tile.cart || tile.id === 'bo3' || tile.id === 'ports',
);
export const APP_TILES = [...TILES].sort((a, b) =>
    a.title.localeCompare(b.title, 'en', { sensitivity: 'base' }),
);

export type DockItem = { view: View; title: string };
export const DOCK: DockItem[] = [
    { view: 'home', title: 'Home' },
    { view: 'apps', title: 'Apps' },
    { view: 'games', title: 'Games' },
    { view: 'activity', title: 'Activity Log' },
    { view: 'settings', title: 'Settings' },
];

export type Port = {
    id: string;
    title: string;
    // the band on its launcher icon
    badge: string;
    color: string;
    // measured in play, lowest and highest frames a second, from each port's
    // readme. thor: 120 hz screen, flip: a Retroid Pocket Flip 2, 60 hz
    thor: [number, number];
    flip: [number, number];
    repo: string;
};

const port = (
    id: string,
    title: string,
    badge: string,
    color: string,
    thor: [number, number],
    flip: [number, number],
): Port => ({
    id,
    title,
    badge,
    color,
    thor,
    flip,
    repo: `https://github.com/yassinsolim/${id}-recomp`,
});

export const PORTS: Port[] = [
    port('bo3', 'Black Ops III', 'BO3', '#ff7a1a', [103, 118], [59, 60]),
    port('cod4', 'Call of Duty 4', 'COD4', '#1fb8a6', [117, 119], [59.5, 60]),
    port('mw2', 'Modern Warfare 2', 'MW2', '#3b82f6', [102, 119], [53, 60]),
    port('mw3', 'Modern Warfare 3', 'MW3', '#f5a623', [118, 119], [60, 60]),
    port('aw', 'Advanced Warfare', 'AW', '#8b5cf6', [115, 119], [60, 60]),
    port('waw', 'World at War', 'WAW', '#9aa53b', [103, 118], [57, 60]),
    port('bo1', 'Black Ops', 'BO1', '#ef4444', [107, 118], [57, 60]),
    port('bo2', 'Black Ops II', 'BO2', '#ff5c9d', [96, 111], [56, 59]),
    port('ghosts', 'Ghosts', 'GH', '#8b95a5', [118, 119], [60, 60]),
];

export const PORT_STEPS: [string, string][] = [
    ['Your disc', 'Xbox 360'],
    ['PowerPC', 'its code'],
    ['C++', 'recompiled'],
    ['ARM64', 'native app'],
];

export const fps = ([low, high]: [number, number]) =>
    low === high ? `${high}` : `${low} to ${high}`;

export type FeedItem = {
    title: string;
    text: string;
    // the tile or the port it is about
    tile: string;
    port?: string;
};

export const NOTIFICATIONS: FeedItem[] = [
    ...PORTS.map((item) => ({
        title: item.title,
        text: `${fps(item.thor)} FPS on the AYN Thor`,
        tile: 'ports',
        port: item.id,
    })),
    { title: 'Games', text: 'Four WASM-4 carts installed', tile: 'snake' },
    {
        title: 'Theme',
        text: 'iiSU Light is in Quick Settings',
        tile: 'settings',
    },
    {
        title: 'Terminal',
        text: 'adb shell is ready, try neofetch',
        tile: 'terminal',
    },
];

export const MESSAGES: FeedItem[] = [
    {
        title: 'Soundalike',
        text: 'Finds songs by how they sound',
        tile: 'soundalike',
    },
    {
        title: 'WebStrafe',
        text: 'Surf and bhop in the browser',
        tile: 'webstrafe',
    },
    { title: 'NavOSS', text: 'Navigation without an account', tile: 'navoss' },
    {
        title: 'Flipper Zero',
        text: 'On the desk, running its own firmware',
        tile: 'flipper',
    },
];

export const DEVICE = {
    name: 'AYN Thor',
    chip: 'Snapdragon 8 Gen 2',
    system: 'Android 13',
    shell: 'Cocoon Shell',
    gpu: 'Adreno 740',
    top: '6.0" OLED, 1920 x 1080, 120 Hz',
    bottom: '3.92" OLED, 1240 x 1080, 60 Hz',
};

// the play time on the real thor's home screen the day it was pictured. what
// is played here is added to it
export const BASE_PLAY_SECONDS = 91 * 60;
