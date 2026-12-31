import {
    BASE_PLAY_SECONDS,
    DOCK,
    MESSAGES,
    NOTIFICATIONS,
    PORTS,
    TILES,
    tileById,
} from './catalog';
import type { GameId, Tile, View } from './catalog';
import {
    Direction,
    FRIENDS_PANEL,
    HERO,
    LEFT_PILL,
    NOTIFICATION_LIST,
    PAD_CENTER,
    PAGE,
    QUICK_PANEL,
    RIGHT_PILL,
    SINGLE_BOTTOM,
    Target,
    bottomTargets,
    contains,
    inPage,
    nextTarget,
    panelTargets,
    scrollLimit,
    scrollsSideways,
} from './layout';
import { BOTTOM } from './size';
import Calculator from './apps/calculator';
import Notes from './apps/notes';
import Terminal from './apps/terminal';
import { typed } from './apps/keyboard';
import WasmGame, { PadButton, Tone } from './WasmGame';

// the thor's shell: what is open, what is selected and what a button or a
// finger does about it. no dom and no drawing in here, TopScreen and
// BottomScreen read this state, Thor.ts passes the presses on

export const THOR_BUTTONS = [
    'up',
    'down',
    'left',
    'right',
    'a',
    'b',
    'x',
    'y',
    'l1',
    'r1',
    'start',
    'select',
    'home',
] as const;
export type ThorButton = (typeof THOR_BUTTONS)[number];
export type Panel = 'quick' | 'friends';
export type Theme = 'cocoon' | 'iisu';
export type ScreenName = 'top' | 'bottom';
export type Sound = 'tick' | 'launch' | 'swoosh' | 'back' | 'toggle' | 'denied';

export type Store = {
    get: (key: string) => string | null;
    set: (key: string, value: string) => void;
};

export type ThorHost = {
    store: Store;
    sound: (name: Sound) => void;
    tone: (tone: Tone) => void;
    loadCart: (id: GameId) => Promise<BufferSource>;
    // false when the browser wouldn't open it
    open: (url: string) => boolean;
    room: (what: 'flipper' | 'desktop') => void;
    changed?: () => void;
};

export type Settings = {
    theme: Theme;
    single: boolean;
    rows: number;
    brightness: number;
    volume: number;
    muted: boolean;
    wifi: boolean;
    bluetooth: boolean;
};

const DEFAULTS: Settings = {
    theme: 'cocoon',
    single: false,
    rows: 2,
    brightness: 1,
    volume: 0.7,
    muted: false,
    wifi: true,
    bluetooth: true,
};

export type GameState = {
    cart: GameId;
    tile: Tile;
    status: 'loading' | 'playing' | 'paused' | 'failed';
    run: WasmGame | null;
    best: number;
    seconds: number;
};

type Usage = Record<string, { count: number; seconds: number }>;

type Finger = {
    screen: ScreenName;
    x: number;
    y: number;
    startX: number;
    startY: number;
    scroll: number;
    moved: boolean;
    target: Target | null;
    mouse: boolean;
};

const SETTINGS_KEY = 'thor:settings';
const USAGE_KEY = 'thor:usage';
const DIRECTIONS: Direction[] = ['up', 'down', 'left', 'right'];
const REPEAT_AFTER = 350;
const REPEAT_EVERY = 90;
const TOAST_MS = 2600;
const SAVE_EVERY = 5;
const DRAG_START = 12;
const SWIPE_DOWN = 70;
const MIN_BRIGHTNESS = 0.15;

const parse = <T>(text: string | null, fallback: T): T => {
    try {
        const value = JSON.parse(text || 'null');
        return value && typeof value === 'object'
            ? { ...fallback, ...value }
            : fallback;
    } catch {
        return fallback;
    }
};

const clamp = (value: number, low: number, high: number) =>
    Math.min(high, Math.max(low, value));

export default class ThorOs {
    view: View = 'home';
    panel: Panel | null = null;
    settings: Settings;
    usage: Usage;
    notes: Notes;
    calculator = new Calculator();
    terminal: Terminal;
    game: GameState | null = null;
    // the tile the project page is about, and the port the ports page is
    projectId = 'soundalike';
    portId = PORTS[0].id;
    portPage: 'speed' | 'how' = 'speed';
    shift = false;
    cleared = false;
    readMessages = false;
    // seconds the thor was in use since the page opened
    session = 0;
    toast = '';
    // what is held, for drawing the buttons down
    held = new Set<ThorButton>();
    pressed = new Set<string>();
    // goes up with every change, the screens redraw then
    version = 0;
    scroll = 0;
    panelScroll = 0;
    focusId = 'tile:bo3';
    panelFocus = 'set:wifi';
    // the tile on the top screen: the last one selected
    heroId = 'bo3';

    private stack: {
        view: View;
        focusId: string;
        scroll: number;
        projectId: string;
    }[] = [];
    private scrollTo = 0;
    private panelScrollTo = 0;
    private repeatIn = Infinity;
    private repeating: Direction | null = null;
    private toastLeft = 0;
    private unsaved = 0;
    private loads = 0;
    private fingers = new Map<number, Finger>();

    constructor(private host: ThorHost) {
        this.settings = parse(host.store.get(SETTINGS_KEY), DEFAULTS);
        this.usage = parse<Usage>(host.store.get(USAGE_KEY), {});
        this.notes = new Notes(host.store);
        this.terminal = new Terminal({
            uptime: () => this.session,
            theme: () =>
                this.settings.theme === 'cocoon' ? 'OLED Dark' : 'iiSU Light',
            launch: (id) => this.launch(id),
            exit: () => this.back(),
        });
    }

    // what the screens show

    get hero() {
        return tileById(this.heroId) || TILES[0];
    }

    get project() {
        return tileById(this.projectId) || TILES[0];
    }

    get port() {
        return PORTS.find((port) => port.id === this.portId) || PORTS[0];
    }

    get unread() {
        return this.cleared ? 0 : NOTIFICATIONS.length;
    }

    get playSeconds() {
        return BASE_PLAY_SECONDS + this.session;
    }

    // tiles used here, the most time first
    get log() {
        return Object.keys(this.usage)
            .filter((id) => tileById(id))
            .sort((a, b) => this.usage[b].seconds - this.usage[a].seconds);
    }

    layoutState() {
        const tile = this.project;
        return {
            view: this.view,
            rows: this.settings.rows,
            scroll: this.scroll,
            log: this.log,
            hasRepo: Boolean(tile.repo && tile.repo !== tile.url),
        };
    }

    targets() {
        return bottomTargets(this.layoutState());
    }

    panelTargets() {
        return this.panel
            ? panelTargets(this.panel, this.cleared, this.panelScroll)
            : [];
    }

    get playing() {
        return (
            this.view === 'game' &&
            this.game?.status === 'playing' &&
            !this.panel
        );
    }

    get animating() {
        return (
            Math.abs(this.scrollTo - this.scroll) > 0.3 ||
            Math.abs(this.panelScrollTo - this.panelScroll) > 0.3
        );
    }

    private change() {
        this.version++;
        this.host.changed?.();
    }

    private saveSettings() {
        this.host.store.set(SETTINGS_KEY, JSON.stringify(this.settings));
    }

    private saveUsage() {
        this.unsaved = 0;
        this.host.store.set(USAGE_KEY, JSON.stringify(this.usage));
    }

    say(text: string) {
        this.toast = text;
        this.toastLeft = TOAST_MS;
        this.change();
    }

    // time

    // active: someone is looking at it, so play time counts and games run
    update(ms: number, active = true) {
        const ease = 1 - Math.exp(-ms / 70);
        this.scroll += (this.scrollTo - this.scroll) * ease;
        this.panelScroll += (this.panelScrollTo - this.panelScroll) * ease;
        if (this.toast && (this.toastLeft -= ms) <= 0) {
            this.toast = '';
            this.change();
        }
        if (!active) return;
        if (this.repeating && !this.playing && (this.repeatIn -= ms) <= 0) {
            this.repeatIn = REPEAT_EVERY;
            this.move(this.repeating);
        }
        const seconds = Math.min(ms, 1000) / 1000;
        const minute = Math.floor(this.playSeconds / 60);
        this.session += seconds;
        if (Math.floor(this.playSeconds / 60) !== minute) this.change();
        const used = this.inUse();
        if (used && this.usage[used]) {
            this.usage[used].seconds += seconds;
            this.unsaved += seconds;
            if (this.unsaved > SAVE_EVERY) this.saveUsage();
        }
        const game = this.game;
        if (game?.run && this.playing) {
            game.seconds += seconds;
            if (game.run.advance(ms)) {
                const { score } = game.run;
                if (score > game.best) game.best = score;
            }
        }
    }

    private inUse() {
        if (this.view === 'game') return this.playing ? this.game?.cart : null;
        if (this.view === 'project')
            return this.project.url || this.project.room
                ? this.projectId
                : null;
        if (this.view === 'ports')
            return this.heroId === 'bo3' ? 'bo3' : 'ports';
        return tileById(this.view) ? this.view : null;
    }

    // someone stopped looking: let go of everything and pause
    rest() {
        this.releaseAll();
        this.fingers.clear();
        this.pressed.clear();
        if (this.game?.status === 'playing') this.pauseGame();
        this.saveUsage();
        this.change();
    }

    // views

    private go(view: View, focusId?: string) {
        this.stack.push({
            view: this.view,
            focusId: this.focusId,
            scroll: this.scrollTo,
            projectId: this.projectId,
        });
        this.show(view, focusId);
    }

    private show(view: View, focusId?: string) {
        this.view = view;
        this.scroll = this.scrollTo = 0;
        this.focusId = focusId || '';
        const targets = this.targets();
        if (!targets.some((target) => target.id === this.focusId))
            this.focusId = targets[0].id;
        this.follow();
        this.reveal(true);
        this.change();
    }

    // the dock: from home, straight there
    openRoot(view: View) {
        this.leaveGame();
        this.stack = [];
        if (this.view === view) return this.change();
        this.view = 'home';
        this.focusId = `dock:${view}`;
        if (view === 'home') this.show('home', `tile:${this.heroId}`);
        else this.go(view);
    }

    // one level out, false when this was already home
    back(): boolean {
        if (this.panel) {
            this.closePanel();
            return true;
        }
        const last = this.stack.pop();
        if (!last) {
            if (this.view === 'home') return false;
            this.show('home');
        } else {
            this.leaveGame();
            this.projectId = last.projectId;
            this.show(last.view, last.focusId);
            this.scroll = this.scrollTo = last.scroll;
        }
        this.host.sound('back');
        return true;
    }

    launch(id: string) {
        const tile = tileById(id);
        if (!tile) return;
        this.panel = null;
        const usage = (this.usage[id] ||= { count: 0, seconds: 0 });
        usage.count++;
        this.saveUsage();
        this.host.sound('launch');
        this.heroId = id;
        if (tile.cart) this.startGame(tile, tile.cart);
        else if (tile.view === 'ports') {
            this.portPage = 'speed';
            this.go('ports', `port:${id === 'bo3' ? 'bo3' : this.portId}`);
        } else if (tile.view) this.go(tile.view);
        else this.openProject(id);
    }

    openProject(id: string) {
        this.projectId = id;
        this.go('project');
    }

    private openUrl(url: string) {
        if (!this.settings.wifi) {
            this.host.sound('denied');
            this.say('Wi-Fi is off');
            return;
        }
        this.host.sound('launch');
        if (!this.host.open(url))
            this.say(`Tap the screen to open ${new URL(url).hostname}`);
    }

    // games

    private startGame(tile: Tile, cart: GameId) {
        if (this.view !== 'game') this.go('game', 'game:pause');
        this.game = {
            cart,
            tile,
            status: 'loading',
            run: null,
            best: 0,
            seconds: 0,
        };
        void this.loadGame(this.game);
    }

    private async loadGame(game: GameState) {
        const load = ++this.loads;
        const key = `thor:save:${game.cart}`;
        const { store } = this.host;
        try {
            const run = await WasmGame.create(
                await this.host.loadCart(game.cart),
                {
                    tone: this.host.tone,
                    load: () => {
                        const saved = store.get(key);
                        return saved
                            ? new Uint8Array(saved.split(',').map(Number))
                            : null;
                    },
                    save: (data) => store.set(key, data.join(',')),
                },
            );
            if (load !== this.loads) return;
            game.run = run;
            const saved = store.get(key);
            // every cart keeps its best score first, as a little endian u32
            if (saved) {
                game.best = saved
                    .split(',')
                    .slice(0, 4)
                    .reduce((sum, byte, i) => sum + Number(byte) * 256 ** i, 0);
            }
            game.status = this.panel ? 'paused' : 'playing';
        } catch (error) {
            console.error(`the ${game.cart} cart did not start`, error);
            if (load !== this.loads) return;
            game.status = 'failed';
        }
        this.change();
    }

    private leaveGame() {
        if (!this.game) return;
        this.loads++;
        this.game = null;
    }

    pauseGame(paused = true) {
        const { game } = this;
        if (!game?.run) return;
        game.run.releaseAll();
        game.status = paused ? 'paused' : 'playing';
        if (paused) this.focusId = 'game:pause';
        this.change();
    }

    private gameButton(button: PadButton, held: boolean) {
        if (held && !this.playing) return;
        this.game?.run?.setButton(button, held);
        this.change();
    }

    // buttons

    press(button: ThorButton) {
        if (this.held.has(button)) return;
        this.held.add(button);
        this.change();
        if (this.playing) {
            const pad = this.padButton(button);
            if (pad) return this.gameButton(pad, true);
        }
        const direction = DIRECTIONS.find((name) => name === button);
        if (direction) {
            this.repeating = direction;
            this.repeatIn = REPEAT_AFTER;
            this.move(direction);
            return;
        }
        switch (button) {
            case 'a':
                return this.activate(
                    this.panel ? this.panelFocus : this.focusId,
                );
            case 'b':
                this.back();
                return;
            case 'l1':
                return this.togglePanel('friends');
            case 'r1':
                return this.togglePanel('quick');
            case 'home':
                this.panel = null;
                this.host.sound('back');
                return this.openRoot('home');
            case 'start':
                if (this.view === 'game') return this.activate('game:pause');
                return this.activate(
                    this.panel ? this.panelFocus : this.focusId,
                );
            case 'select':
                return this.toggle('single');
            case 'x':
                return this.info();
            case 'y':
                if (this.view === 'notes' || this.view === 'terminal')
                    return this.activate('key:shift');
                return this.toggle('rows');
        }
    }

    release(button: ThorButton) {
        if (!this.held.delete(button)) return;
        if (this.repeating === button) this.repeating = null;
        const pad = this.padButton(button);
        if (pad) this.gameButton(pad, false);
        this.change();
    }

    releaseAll() {
        for (const button of [...this.held]) this.release(button);
        this.game?.run?.releaseAll();
        this.repeating = null;
    }

    // x and y are the carts' two buttons as well, whichever thumb is closer
    private padButton(button: ThorButton): PadButton | null {
        if (button === 'x') return 'b';
        if (button === 'y') return 'a';
        return button === 'a' ||
            button === 'b' ||
            (DIRECTIONS as string[]).includes(button)
            ? (button as PadButton)
            : null;
    }

    // the x button: more about what is selected, or the other screen mode
    private info() {
        if (this.panel === 'quick') return this.activate('panel:clear');
        if (this.view === 'ports') {
            this.portPage = this.portPage === 'speed' ? 'how' : 'speed';
            this.host.sound('swoosh');
            return this.change();
        }
        const id = /^(?:tile|log):(.+)/.exec(this.focusId)?.[1];
        if (!id || this.panel) return this.toggle('single');
        if (tileById(id)?.view === 'ports') {
            this.launch(id);
            this.portPage = 'how';
            return;
        }
        this.host.sound('swoosh');
        this.openProject(id);
    }

    private move(direction: Direction) {
        if (this.panel) {
            const slider = /^slide:(.+)/.exec(this.panelFocus)?.[1];
            if (slider && (direction === 'left' || direction === 'right')) {
                const name = slider as 'brightness' | 'volume';
                return this.slide(
                    name,
                    this.settings[name] + (direction === 'right' ? 0.1 : -0.1),
                );
            }
            const targets = this.panelTargets();
            const from =
                targets.find((target) => target.id === this.panelFocus) ||
                targets[0];
            const next = nextTarget(targets, from, direction);
            if (!next) return;
            this.panelFocus = next.id;
            this.revealNote();
        } else {
            let targets = this.targets();
            // the pads are for fingers, a paused game's menu is its row
            if (this.view === 'game')
                targets = targets.filter((target) =>
                    target.id.startsWith('game:'),
                );
            const from =
                targets.find((target) => target.id === this.focusId) ||
                targets[0];
            const next = nextTarget(targets, from, direction);
            if (!next) return;
            this.focus(next.id);
            this.reveal();
        }
        this.host.sound('tick');
        this.change();
    }

    private focus(id: string) {
        this.focusId = id;
        this.follow();
    }

    // the top screen follows the selection
    private follow() {
        const [kind, id] = this.focusId.split(':');
        if (kind === 'tile' || kind === 'log') this.heroId = id;
        if (kind === 'port') this.portId = id;
    }

    // scroll the selection into view
    private reveal(now = false) {
        if (inPage(this.focusId)) {
            const state = { ...this.layoutState(), scroll: 0 };
            const target = bottomTargets(state).find(
                (item) => item.id === this.focusId,
            );
            if (target) {
                const sideways = scrollsSideways(this.view);
                const start = sideways ? target.x - PAGE.x : target.y - PAGE.y;
                const size = sideways ? target.w : target.h;
                const view = sideways ? PAGE.w : PAGE.h;
                // the next tile over shows a little
                const margin = sideways ? 60 : 12;
                this.scrollTo = clamp(
                    this.scrollTo,
                    start + size + margin - view,
                    start - margin,
                );
                this.scrollTo = clamp(this.scrollTo, 0, scrollLimit(state));
            }
        }
        if (now) this.scroll = this.scrollTo;
    }

    private revealNote() {
        const index = /^note:(\d+)/.exec(this.panelFocus)?.[1];
        if (index === undefined) return;
        const start = Number(index) * 60;
        this.panelScrollTo = clamp(
            this.panelScrollTo,
            start + 60 - NOTIFICATION_LIST.h,
            start,
        );
    }

    activate(id: string) {
        const at = id.indexOf(':');
        const kind = id.slice(0, at);
        const name = id.slice(at + 1);
        switch (kind) {
            case 'tile':
            case 'log':
                this.heroId = name;
                return this.launch(name);
            case 'dock': {
                const item = DOCK.find((entry) => entry.view === name);
                if (!item) return;
                this.host.sound('swoosh');
                return this.openRoot(item.view);
            }
            case 'nav':
                if (name === 'rows') return this.toggle('rows');
                this.back();
                return;
            case 'act':
                return this.act(name);
            case 'port':
                this.portId = name;
                return this.openUrl(this.port.repo);
            case 'set':
                return this.toggle(name);
            case 'calc':
                this.calculator.press(name);
                this.host.sound(this.calculator.failed ? 'denied' : 'tick');
                return this.change();
            case 'key':
                return this.typeKey(name);
            case 'chip':
                return this.chip(name);
            case 'game':
                return this.gameMenu(name);
            case 'panel':
                this.cleared = true;
                this.panelFocus = 'set:wifi';
                this.panelScroll = this.panelScrollTo = 0;
                this.host.sound('toggle');
                return this.change();
            case 'note':
                return this.openFeed(NOTIFICATIONS[Number(name)]);
            case 'message':
                return this.openFeed(MESSAGES[Number(name)]);
        }
    }

    private act(name: string) {
        if (name === 'port') return this.openUrl(this.port.repo);
        const tile = this.project;
        if (name === 'source') {
            if (tile.repo) this.openUrl(tile.repo);
        } else if (tile.room) {
            this.host.sound('launch');
            this.host.room(tile.room);
        } else if (tile.cart || tile.view) this.launch(tile.id);
        else if (tile.url) this.openUrl(tile.url);
    }

    private gameMenu(name: string) {
        const { game } = this;
        if (!game) return;
        if (name === 'exit') {
            this.back();
        } else if (name === 'restart' || game.status === 'failed') {
            this.host.sound('launch');
            this.game = { ...game, status: 'loading', run: null, seconds: 0 };
            void this.loadGame(this.game);
            this.change();
        } else {
            this.host.sound('toggle');
            this.pauseGame(game.status === 'playing');
        }
    }

    private openFeed(item?: (typeof NOTIFICATIONS)[number]) {
        if (!item) return;
        this.closePanel();
        if (item.port) this.portId = item.port;
        if (item.tile === 'settings') this.openRoot('settings');
        else {
            this.openRoot('home');
            this.launch(item.tile);
        }
    }

    // settings

    toggle(name: string) {
        const { settings } = this;
        switch (name) {
            case 'theme':
                settings.theme =
                    settings.theme === 'cocoon' ? 'iisu' : 'cocoon';
                break;
            case 'rows':
                settings.rows = settings.rows === 2 ? 3 : 2;
                this.reveal();
                break;
            case 'brightness':
                settings.brightness =
                    settings.brightness > 0.9
                        ? 0.4
                        : settings.brightness > 0.6
                          ? 1
                          : 0.7;
                break;
            case 'single':
            case 'muted':
            case 'wifi':
            case 'bluetooth':
                settings[name] = !settings[name];
                break;
            case 'forget':
                this.usage = {};
                this.saveUsage();
                this.say('Play log cleared');
                break;
        }
        this.host.sound('toggle');
        this.saveSettings();
        this.change();
    }

    slide(name: 'brightness' | 'volume', value: number) {
        this.settings[name] = clamp(
            Math.round(value * 100) / 100,
            name === 'brightness' ? MIN_BRIGHTNESS : 0,
            1,
        );
        this.saveSettings();
        this.change();
    }

    togglePanel(panel: Panel) {
        if (this.panel === panel) return this.closePanel();
        if (this.game?.status === 'playing') this.pauseGame();
        this.panel = panel;
        this.panelFocus = panel === 'quick' ? 'set:wifi' : 'message:0';
        this.panelScroll = this.panelScrollTo = 0;
        if (panel === 'friends') this.readMessages = true;
        this.host.sound('swoosh');
        this.change();
    }

    closePanel() {
        if (!this.panel) return;
        this.panel = null;
        this.host.sound('swoosh');
        this.change();
    }

    // typing

    get typing() {
        return (
            !this.panel &&
            (this.view === 'notes' ||
                this.view === 'terminal' ||
                this.view === 'calculator')
        );
    }

    private typeKey(key: string) {
        this.host.sound('tick');
        if (key === 'shift') {
            this.shift = !this.shift;
            return this.change();
        }
        if (key === 'enter') return this.typeText('\n');
        if (key === 'backspace') {
            if (this.view === 'terminal') this.terminal.backspace();
            else this.notes.backspace();
            return this.change();
        }
        const text = typed(key, this.shift);
        if (!text) return;
        if (key !== 'space') this.shift = false;
        this.typeText(text);
    }

    private typeText(text: string) {
        if (this.view === 'notes') this.notes.type(text);
        else if (this.view === 'terminal') {
            if (text === '\n') this.terminal.enter();
            else this.terminal.type(text);
        }
        this.change();
    }

    // a real keyboard's key while an app takes text. false when it isn't text,
    // so it works the shell instead
    typeFromKeyboard(key: string) {
        if (!this.typing) return false;
        if (this.view === 'calculator') {
            const name = Calculator.key(key);
            if (name) this.activate(`calc:${name}`);
            return Boolean(name);
        }
        if (
            this.view === 'terminal' &&
            (key === 'ArrowUp' || key === 'ArrowDown')
        ) {
            this.terminal.recall(key === 'ArrowUp' ? -1 : 1);
            this.change();
            return true;
        }
        if (key === 'Enter') this.typeKey('enter');
        else if (key === 'Backspace') this.typeKey('backspace');
        else if ([...key].length === 1) this.typeText(key);
        else return false;
        return true;
    }

    private chip(name: string) {
        this.host.sound('tick');
        if (this.view === 'terminal') {
            this.terminal.input = name;
            this.terminal.enter();
        } else {
            this.notes.text = '';
            this.notes.type('');
        }
        this.change();
    }

    // fingers and the mouse, in a screen's own pixels

    // with one screen the bottom's picture is on the top one
    private place(screen: ScreenName, x: number, y: number) {
        if (
            screen === 'top' &&
            this.settings.single &&
            !this.panel &&
            this.view !== 'game'
        ) {
            if (contains(SINGLE_BOTTOM, x, y)) {
                return {
                    screen: 'bottom' as const,
                    x: ((x - SINGLE_BOTTOM.x) / SINGLE_BOTTOM.w) * BOTTOM.w,
                    y: ((y - SINGLE_BOTTOM.y) / SINGLE_BOTTOM.h) * BOTTOM.h,
                };
            }
        }
        return { screen, x, y };
    }

    private targetAt(screen: ScreenName, x: number, y: number) {
        if (screen === 'top') {
            if (!this.panel) return null;
            const inList = contains(NOTIFICATION_LIST, x, y);
            return (
                this.panelTargets().find(
                    (target) =>
                        contains(target, x, y) &&
                        (inList || !target.id.startsWith('note:')),
                ) || null
            );
        }
        const inside = contains(PAGE, x, y);
        return (
            this.targets().find(
                (target) =>
                    contains(target, x, y) && (inside || !inPage(target.id)),
            ) || null
        );
    }

    pointerDown(
        onScreen: ScreenName,
        atX: number,
        atY: number,
        id = 0,
        mouse = false,
    ) {
        if (onScreen === 'bottom' && this.settings.single) {
            // the dark screen wakes up
            this.toggle('single');
            return;
        }
        const { screen, x, y } = this.place(onScreen, atX, atY);
        const target = this.targetAt(screen, x, y);
        this.fingers.set(id, {
            screen,
            x,
            y,
            startX: x,
            startY: y,
            scroll: screen === 'top' ? this.panelScrollTo : this.scrollTo,
            moved: false,
            target,
            mouse,
        });
        this.pressed.clear();
        if (target?.id.startsWith('slide:')) this.dragSlider(target, x);
        this.updatePads();
        this.listPressed();
        this.change();
    }

    pointerMove(onScreen: ScreenName, atX: number, atY: number, id = 0) {
        const finger = this.fingers.get(id);
        if (!finger) return;
        const { screen, x, y } = this.place(onScreen, atX, atY);
        if (screen !== finger.screen) return;
        finger.x = x;
        finger.y = y;
        const dx = x - finger.startX;
        const dy = y - finger.startY;
        if (finger.target?.id.startsWith('slide:'))
            return this.dragSlider(finger.target, x);
        if (this.view === 'game' && screen === 'bottom') {
            this.updatePads();
            return this.listPressed();
        }
        if (!finger.moved && Math.hypot(dx, dy) > DRAG_START) {
            finger.moved = true;
            this.pressed.clear();
            this.change();
        }
        if (!finger.moved) return;
        if (screen === 'top') {
            if (this.panel === 'quick' && !this.cleared) {
                const limit = NOTIFICATIONS.length * 60 - NOTIFICATION_LIST.h;
                this.panelScroll = this.panelScrollTo = clamp(
                    finger.scroll - dy,
                    0,
                    limit,
                );
                this.change();
            }
            return;
        }
        const drag = scrollsSideways(this.view) ? dx : dy;
        this.scroll = this.scrollTo = clamp(
            finger.scroll - drag,
            0,
            scrollLimit(this.layoutState()),
        );
        this.change();
    }

    pointerUp(id = 0, cancelled = false) {
        const finger = this.fingers.get(id);
        if (!finger) return;
        this.fingers.delete(id);
        this.updatePads();
        this.listPressed();
        this.change();
        if (cancelled) return;
        const { screen, target } = finger;
        const down = finger.y - finger.startY;
        const across = Math.abs(finger.x - finger.startX);
        if (finger.moved) {
            // a swipe down from the top edge, or anywhere nothing scrolls that way
            const swipe = down > SWIPE_DOWN && down > across * 1.5;
            const vertical =
                !scrollsSideways(this.view) &&
                scrollLimit(this.layoutState()) > 0;
            const free =
                screen === 'top' || finger.startY < PAGE.y || !vertical;
            if (swipe && free && !this.panel && this.view !== 'game')
                this.togglePanel('quick');
            else if (
                this.panel &&
                down < -SWIPE_DOWN &&
                !target?.id.startsWith('note:')
            )
                this.closePanel();
            return;
        }
        if (screen === 'top') return this.tapTop(finger, target);
        if (this.panel) return this.closePanel();
        if (!target || target.id.startsWith('pad:')) return;
        // a tap picks a tile first, the mouse has pointed at it already
        const pick = /^(tile|port):/.test(target.id);
        const chosen = this.focusId === target.id;
        this.focus(target.id);
        if (pick && !chosen && !finger.mouse) {
            this.reveal();
            this.host.sound('tick');
        } else this.activate(target.id);
    }

    private tapTop({ x, y }: Finger, target: Target | null) {
        if (this.panel) {
            if (target) {
                this.panelFocus = target.id;
                if (!target.id.startsWith('slide:')) this.activate(target.id);
            } else if (
                !contains(
                    this.panel === 'quick' ? QUICK_PANEL : FRIENDS_PANEL,
                    x,
                    y,
                )
            ) {
                this.closePanel();
            }
            return;
        }
        if (contains(LEFT_PILL, x, y)) this.togglePanel('friends');
        else if (contains(RIGHT_PILL, x, y)) this.togglePanel('quick');
        else if (this.view === 'game') this.activate('game:pause');
        else if (
            this.showsHero &&
            contains(HERO, x, y) &&
            !this.settings.single
        )
            this.launch(this.heroId);
    }

    get showsHero() {
        return (
            this.view === 'home' ||
            this.view === 'games' ||
            this.view === 'apps'
        );
    }

    hover(onScreen: ScreenName, atX: number, atY: number) {
        if (
            this.fingers.size ||
            (this.settings.single && onScreen === 'bottom')
        )
            return false;
        const { screen, x, y } = this.place(onScreen, atX, atY);
        const target = this.targetAt(screen, x, y);
        if (!target) {
            const pill =
                contains(LEFT_PILL, x, y) || contains(RIGHT_PILL, x, y);
            return (
                screen === 'top' &&
                !this.panel &&
                (pill || (this.showsHero && contains(HERO, x, y)))
            );
        }
        if (target.id.startsWith('pad:')) return true;
        if (screen === 'top') {
            if (this.panelFocus !== target.id) {
                this.panelFocus = target.id;
                this.change();
            }
        } else if (!this.panel && this.focusId !== target.id) {
            this.focus(target.id);
            this.host.sound('tick');
            this.change();
        }
        return true;
    }

    private dragSlider(target: Target, x: number) {
        this.panelFocus = target.id;
        const name = target.id.slice(6) as 'brightness' | 'volume';
        this.slide(name, (x - target.x - 24) / (target.w - 48));
    }

    // every finger on the game's pads together, so a thumb can slide around
    // the direction pad while the other one fires
    private updatePads() {
        const run = this.game?.run;
        if (this.view !== 'game' || !run) return;
        const down = new Set<PadButton>();
        for (const finger of this.fingers.values()) {
            if (
                finger.screen !== 'bottom' ||
                !finger.target?.id.startsWith('pad:')
            )
                continue;
            if (finger.target.id === 'pad:direction') {
                const dx = finger.x - PAD_CENTER.x;
                const dy = finger.y - PAD_CENTER.y;
                if (Math.hypot(dx, dy) < PAD_CENTER.r * 0.16) continue;
                // the stronger side only, a snake can't turn two ways
                if (Math.abs(dx) > Math.abs(dy))
                    down.add(dx > 0 ? 'right' : 'left');
                else down.add(dy > 0 ? 'down' : 'up');
            } else {
                const button = this.padButton(
                    finger.target.id.slice(4) as ThorButton,
                );
                if (button) down.add(button);
            }
        }
        for (const button of this.held) {
            const pad = this.padButton(button);
            if (pad) down.add(pad);
        }
        for (const button of [
            'a',
            'b',
            'up',
            'down',
            'left',
            'right',
        ] as PadButton[]) {
            run.setButton(button, this.playing && down.has(button));
        }
    }

    private listPressed() {
        const before = [...this.pressed].join();
        this.pressed.clear();
        for (const finger of this.fingers.values()) {
            const { target } = finger;
            if (!target || finger.moved) continue;
            if (target.id !== 'pad:direction') this.pressed.add(target.id);
            else {
                const dx = finger.x - PAD_CENTER.x;
                const dy = finger.y - PAD_CENTER.y;
                if (Math.abs(dx) > Math.abs(dy))
                    this.pressed.add(dx > 0 ? 'pad:right' : 'pad:left');
                else this.pressed.add(dy > 0 ? 'pad:down' : 'pad:up');
            }
        }
        if ([...this.pressed].join() !== before) this.change();
    }
}
