import { DOCK, PORTS, fps, tileById } from './catalog';
import type ThorOs from './ThorOs';
import {
    BUTTON_CENTER,
    DOCK_BAR,
    PAD_CENTER,
    PAGE,
    Rect,
    SETTINGS_ROWS,
    Target,
    inPage,
    scrollsSideways,
} from './layout';
import { BOTTOM } from './size';
import {
    Ctx,
    LOOKS,
    Look,
    createCanvas,
    duration,
    fillBox,
    glass,
    linear,
    paragraph,
    setShadowScale,
    strokeBox,
    text,
} from './draw';
import { drawAppIcon, drawGlyph, drawPortIcon } from './icons';

// the thor's small screen: the tiles and the dock, an app's keys, or the
// game pad. 620 x 540, every rect comes from layout.ts

const TITLES: Record<string, string> = {
    home: 'Home',
    apps: 'All apps',
    games: 'Games',
    activity: 'Activity Log',
    settings: 'Settings',
    calculator: 'Calculator',
    notes: 'Notes',
    terminal: 'Terminal',
    ports: 'CoD Android Ports',
};
const GLYPH_KEYS: Record<string, string> = {
    backspace: 'backspace',
    shift: 'shift',
    enter: 'enter',
};

export default class BottomScreen {
    private ctx: Ctx;
    private background: HTMLCanvasElement | null = null;
    private backgroundLook: Look | null = null;
    // the selection frame glides between tiles
    private frame: (Rect & { radius: number }) | null = null;
    private frameView = '';
    private lastAt = 0;
    // it still has a way to go
    moving = false;

    // most is the sharpest this display gets, what the shadows are made for
    constructor(
        public canvas: HTMLCanvasElement,
        public scale: number,
        private most: number,
    ) {
        this.ctx = canvas.getContext('2d') as Ctx;
    }

    // the canvas is empty after this, until the next draw
    setScale(scale: number) {
        this.scale = scale;
        this.canvas.width = BOTTOM.w * scale;
        this.canvas.height = BOTTOM.h * scale;
        this.background = null;
    }

    private drawBackground(look: Look) {
        const { ctx, scale } = this;
        if (!this.background || this.backgroundLook !== look) {
            this.backgroundLook = look;
            this.background = createCanvas(
                this.canvas.width,
                this.canvas.height,
            );
            const to = this.background.getContext('2d') as Ctx;
            to.scale(scale, scale);
            to.fillStyle = look.dark
                ? linear(
                      to,
                      { x: 0, y: 0, w: BOTTOM.w, h: BOTTOM.h },
                      ['#05060a', '#040508', '#080710'],
                      60,
                  )
                : linear(
                      to,
                      { x: 0, y: 0, w: BOTTOM.w, h: BOTTOM.h },
                      ['#ffffff', '#f0eaff'],
                      90,
                  );
            to.fillRect(0, 0, BOTTOM.w, BOTTOM.h);
            to.fillStyle = look.dot;
            for (let y = 8; y < BOTTOM.h; y += 12.25) {
                for (let x = 6; x < BOTTOM.w; x += 12.25) {
                    to.beginPath();
                    to.arc(x, y, 0.9, 0, Math.PI * 2);
                    to.fill();
                }
            }
        }
        ctx.drawImage(this.background, 0, 0, BOTTOM.w, BOTTOM.h);
    }

    // asleep: the top screen is showing this picture instead
    draw(os: ThorOs, now: number) {
        const { ctx, scale } = this;
        const look = LOOKS[os.settings.theme];
        const ms = Math.min(100, now - this.lastAt);
        this.lastAt = now;
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        setShadowScale(scale / this.most);
        this.drawBackground(look);
        const targets = os.targets();
        if (os.view === 'game') {
            this.drawPads(os, look, targets);
            this.moving = false;
            return;
        }
        ctx.save();
        ctx.beginPath();
        ctx.rect(PAGE.x, PAGE.y, PAGE.w, PAGE.h);
        ctx.clip();
        for (const target of targets) {
            if (inPage(target.id) && this.visible(target))
                this.drawTarget(os, look, target);
        }
        this.drawFrame(os, look, targets, ms, now, true);
        ctx.restore();
        this.drawEdges(os, look, targets);
        if (os.view === 'project') this.drawProject(os, look);
        for (const target of targets)
            if (!inPage(target.id)) this.drawTarget(os, look, target);
        this.drawTitle(os, look);
        this.drawDock(os, look, targets);
        this.drawFrame(os, look, targets, 0, now, false);
    }

    drawAsleep() {
        const { ctx, scale } = this;
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        ctx.fillStyle = '#000';
        ctx.fillRect(0, 0, BOTTOM.w, BOTTOM.h);
        text(ctx, 'Tap to use both screens', BOTTOM.w / 2, BOTTOM.h / 2, {
            size: 17,
            color: '#4a4e5c',
            align: 'center',
        });
    }

    private visible({ x, y, w, h }: Rect) {
        return (
            x < BOTTOM.w && x + w > 0 && y < PAGE.y + PAGE.h && y + h > PAGE.y
        );
    }

    // more tiles past an edge fade out there
    private drawEdges(os: ThorOs, look: Look, targets: Target[]) {
        const { ctx } = this;
        const items = targets.filter((target) => inPage(target.id));
        if (!items.length) return;
        const clear = look.dark ? 'rgba(6,7,12,0)' : 'rgba(248,245,255,0)';
        const solid = look.dark ? 'rgba(6,7,12,0.9)' : 'rgba(248,245,255,0.95)';
        const last = items[items.length - 1];
        const shade = (
            area: Rect,
            from: [number, number],
            to: [number, number],
        ) => {
            const gradient = ctx.createLinearGradient(...from, ...to);
            gradient.addColorStop(0, solid);
            gradient.addColorStop(1, clear);
            ctx.fillStyle = gradient;
            ctx.fillRect(area.x, area.y, area.w, area.h);
        };
        if (scrollsSideways(os.view)) {
            if (os.scroll > 4) shade({ ...PAGE, w: 26 }, [0, 0], [26, 0]);
            if (last.x + last.w > BOTTOM.w)
                shade(
                    { ...PAGE, x: BOTTOM.w - 26, w: 26 },
                    [BOTTOM.w, 0],
                    [BOTTOM.w - 26, 0],
                );
        } else {
            const end = PAGE.y + PAGE.h;
            if (os.scroll > 4)
                shade({ ...PAGE, h: 18 }, [0, PAGE.y], [0, PAGE.y + 18]);
            if (last.y + last.h > end)
                shade({ ...PAGE, y: end - 24, h: 24 }, [0, end], [0, end - 24]);
        }
    }

    private drawTitle(os: ThorOs, look: Look) {
        const { ctx } = this;
        const home = os.view === 'home';
        const title =
            home || os.view === 'games'
                ? os.focusId.startsWith('tile:')
                    ? os.hero.title
                    : TITLES[os.view]
                : os.view === 'project'
                  ? os.project.title
                  : TITLES[os.view];
        text(ctx, title, home ? 26 : 78, 35, {
            size: 21,
            color: look.text,
            max: os.view === 'ports' ? 350 : 460,
        });
        if (os.view === 'notes') {
            text(ctx, `${os.notes.text.length} characters`, 596, 35, {
                size: 13,
                color: look.muted,
                align: 'right',
            });
        }
    }

    private drawTarget(os: ThorOs, look: Look, target: Target) {
        const { ctx, scale } = this;
        const at = target.id.indexOf(':');
        const kind = target.id.slice(0, at);
        const name = target.id.slice(at + 1);
        const focused = os.focusId === target.id;
        const down = os.pressed.has(target.id);
        const { x, y, w, h } = target;
        const cx = x + w / 2;
        const cy = y + h / 2;
        if (kind === 'tile') {
            const tile = tileById(name);
            if (!tile) return;
            if (os.view === 'apps') {
                drawAppIcon(ctx, tile, cx - 37, y + 8, 74, scale);
                text(ctx, tile.title.replace(' (9 Titles)', ''), cx, y + 98, {
                    size: 13,
                    color: look.text,
                    align: 'center',
                    max: w - 12,
                });
                return;
            }
            const inset = down ? 5 : 2;
            const box = {
                x: x + inset,
                y: y + inset,
                w: w - inset * 2,
                h: h - inset * 2,
            };
            drawAppIcon(ctx, tile, box.x, box.y, box.w, scale * (w / box.w));
            strokeBox(
                ctx,
                box,
                w * 0.21,
                linear(ctx, box, tile.colors),
                w > 120 ? 3 : 2.4,
            );
        } else if (kind === 'port') {
            const port = PORTS.find((item) => item.id === name);
            if (!port) return;
            fillBox(ctx, target, 20, focused ? `${port.color}33` : look.card);
            drawPortIcon(ctx, port, cx - 33, y + 9, 66, scale);
            text(ctx, `${fps(port.thor)} FPS`, cx, y + 94, {
                size: 12,
                color: look.text,
                align: 'center',
                max: w - 10,
            });
        } else if (kind === 'log') {
            const tile = tileById(name);
            const usage = os.usage[name];
            if (!tile || !usage) return;
            fillBox(ctx, target, 18, look.card);
            drawAppIcon(ctx, tile, x + 10, y + 9, 44, scale);
            text(ctx, tile.title, x + 68, y + 23, {
                size: 15.5,
                color: look.text,
                max: 330,
            });
            text(
                ctx,
                `${usage.count} ${usage.count === 1 ? 'launch' : 'launches'}`,
                x + 68,
                y + 43,
                { size: 12, color: look.muted },
            );
            text(ctx, duration(usage.seconds), x + w - 20, cy, {
                size: 16,
                color: look.accent,
                align: 'right',
            });
        } else if (kind === 'set') {
            this.drawSetting(os, look, target, name);
        } else if (kind === 'calc') {
            const operator = /[÷×+-]/.test(name);
            const fill =
                name === '='
                    ? look.cardOn
                    : operator
                      ? look.dark
                          ? '#2a3350'
                          : '#ddd2ff'
                      : look.card;
            fillBox(ctx, target, 20, fill);
            if (down) fillBox(ctx, target, 20, 'rgba(255,255,255,0.18)');
            if (name === '⌫')
                drawGlyph(ctx, 'backspace', cx, cy, 30, look.text, scale);
            else
                text(ctx, name, cx, cy + 1, {
                    size: 27,
                    color: name === '=' ? '#fff' : look.text,
                    align: 'center',
                });
        } else if (kind === 'key') {
            const on = name === 'shift' && os.shift;
            fillBox(
                ctx,
                target,
                11,
                on
                    ? look.cardOn
                    : name.length > 1 && name !== 'space'
                      ? look.dark
                          ? '#262a38'
                          : '#ddd4fb'
                      : look.dark
                        ? '#1a1d28'
                        : '#ffffff',
            );
            if (!look.dark) strokeBox(ctx, target, 11, look.glassEdge, 1);
            if (down)
                fillBox(
                    ctx,
                    target,
                    11,
                    look.dark
                        ? 'rgba(255,255,255,0.25)'
                        : 'rgba(116,71,245,0.25)',
                );
            if (GLYPH_KEYS[name])
                drawGlyph(
                    ctx,
                    name,
                    cx,
                    cy,
                    24,
                    on ? '#fff' : look.text,
                    scale,
                );
            else if (name !== 'space')
                text(ctx, os.shift ? name.toUpperCase() : name, cx, cy, {
                    size: 20,
                    color: look.text,
                    align: 'center',
                });
        } else if (kind === 'chip') {
            fillBox(ctx, target, 20, look.card);
            text(ctx, name, cx, cy, {
                size: 14,
                color: look.text,
                align: 'center',
                max: w - 14,
            });
        } else if (kind === 'nav') {
            fillBox(ctx, target, 17, look.card);
            drawGlyph(ctx, name, cx, cy, 24, look.text, scale);
        } else if (kind === 'act') {
            const main = name !== 'source';
            fillBox(
                ctx,
                target,
                name === 'port' ? 17 : 24,
                main ? look.cardOn : look.card,
            );
            const { room, cart } = os.project;
            const label =
                name === 'port'
                    ? 'Get the app'
                    : name === 'source'
                      ? 'Source code'
                      : room === 'flipper'
                        ? 'Pick it up'
                        : cart
                          ? 'Play'
                          : 'Open';
            const ink = main ? '#fff' : look.text;
            const size = name === 'port' ? 14.5 : 18;
            drawGlyph(
                ctx,
                main ? (cart && name !== 'port' ? 'play' : 'open') : 'source',
                cx - (name === 'port' ? 54 : 66),
                cy,
                size + 6,
                ink,
                scale,
            );
            text(ctx, label, cx + 14, cy, {
                size,
                color: ink,
                align: 'center',
            });
        }
    }

    private drawSetting(os: ThorOs, look: Look, target: Target, name: string) {
        const { ctx, scale } = this;
        const { settings } = os;
        const { x, y, w, h } = target;
        fillBox(ctx, target, 17, look.card);
        const glyph = name === 'muted' && !settings.muted ? 'sound' : name;
        drawGlyph(ctx, glyph, x + 30, y + h / 2, 25, look.text, scale);
        text(
            ctx,
            SETTINGS_ROWS.find(([id]) => id === name)?.[1] || name,
            x + 58,
            y + h / 2,
            { size: 16.5, color: look.text },
        );
        const values: Record<string, string> = {
            theme:
                settings.theme === 'cocoon' ? 'Cocoon OLED Dark' : 'iiSU Light',
            single: settings.single ? 'Top only' : 'Dual screen',
            rows: String(settings.rows),
            brightness: `${Math.round(settings.brightness * 100)}%`,
            forget: '',
        };
        if (name in values) {
            text(ctx, values[name], x + w - 22, y + h / 2, {
                size: 15,
                color: look.accent,
                align: 'right',
            });
            return;
        }
        const on =
            name === 'muted'
                ? !settings.muted
                : Boolean(settings[name as 'wifi' | 'bluetooth']);
        const pill = { x: x + w - 72, y: y + h / 2 - 14, w: 50, h: 28 };
        fillBox(
            ctx,
            pill,
            14,
            on ? look.cardOn : look.dark ? '#343846' : '#c9c1e4',
        );
        fillBox(
            ctx,
            { x: pill.x + (on ? 25 : 3), y: pill.y + 3, w: 22, h: 22 },
            11,
            '#fff',
        );
    }

    private drawProject(os: ThorOs, look: Look) {
        const { ctx, scale } = this;
        const tile = os.project;
        const card = { x: 20, y: 78, w: 580, h: 262 };
        fillBox(ctx, card, 26, look.card);
        drawAppIcon(ctx, tile, 42, 100, 116, scale);
        text(ctx, tile.title, 180, 122, {
            size: 24,
            color: look.text,
            max: 400,
        });
        text(ctx, tile.kind, 180, 150, { size: 14, color: look.accent });
        const usage = os.usage[tile.id];
        const opened = usage
            ? `Opened ${usage.count} ${usage.count === 1 ? 'time' : 'times'} here`
            : 'Not opened yet';
        text(ctx, opened, 180, 176, { size: 13.5, color: look.muted });
        const link = tile.url || tile.repo;
        const words =
            tile.room === 'flipper'
                ? 'It is on the desk, next to the keyboard'
                : link
                  ? link.replace(/^https?:\/\//, '')
                  : tile.facts[2]?.[1] || '';
        paragraph(ctx, words, 180, 202, 400, {
            size: 13.5,
            color: look.muted,
            lines: 1,
        });
        paragraph(ctx, tile.summary, 44, 248, 532, {
            size: 15.5,
            color: look.text,
            lines: 4,
        });
    }

    private drawDock(os: ThorOs, look: Look, targets: Target[]) {
        const { ctx, scale } = this;
        glass(ctx, look, DOCK_BAR, 28);
        for (const target of targets) {
            const item = DOCK.find(
                (entry) => `dock:${entry.view}` === target.id,
            );
            if (!item) continue;
            const open = os.view === item.view;
            const cx = target.x + target.w / 2;
            if (open)
                fillBox(
                    ctx,
                    { x: target.x + 4, y: target.y + 4, w: 60, h: 60 },
                    19,
                    look.cardOn,
                );
            drawGlyph(
                ctx,
                item.view,
                cx,
                target.y + 27,
                29,
                open ? '#fff' : look.muted,
                scale,
            );
            text(ctx, item.title.replace(' Log', ''), cx, target.y + 54, {
                size: 10.5,
                color: open ? '#fff' : look.muted,
                align: 'center',
            });
        }
    }

    // the glowing frame around what is selected
    private drawFrame(
        os: ThorOs,
        look: Look,
        targets: Target[],
        ms: number,
        now: number,
        paged: boolean,
    ) {
        const target = targets.find((item) => item.id === os.focusId);
        if (!target) return;
        const kind = target.id.split(':')[0];
        const radius =
            kind === 'tile' && os.view !== 'apps'
                ? target.w * 0.21 + 3
                : kind === 'dock'
                  ? 21
                  : kind === 'key'
                    ? 12
                    : kind === 'chip'
                      ? 21
                      : 20;
        if (paged || !this.frame) {
            if (!this.frame || this.frameView !== os.view) {
                this.frame = { ...target, radius };
                this.frameView = os.view;
            }
            const ease = 1 - Math.exp(-ms / 45);
            this.moving = false;
            for (const key of ['x', 'y', 'w', 'h'] as const) {
                const gap = target[key] - this.frame[key];
                this.frame[key] =
                    Math.abs(gap) < 0.4
                        ? target[key]
                        : this.frame[key] + gap * ease;
                if (Math.abs(gap) >= 0.4) this.moving = true;
            }
            this.frame.radius += (radius - this.frame.radius) * ease;
        }
        if (paged !== inPage(target.id)) return;
        const { ctx } = this;
        const { x, y, w, h } = this.frame;
        const turn = (now / 12) % 360;
        const pulse = 0.5 + 0.5 * Math.sin(now / 380);
        const area = { x: x - 3, y: y - 3, w: w + 6, h: h + 6 };
        const colors = look.dark
            ? ['#5af0ff', '#8a5bff', '#ff5ac8', '#5af0ff']
            : ['#7447f5', '#c04bff', '#4f8dff', '#7447f5'];
        const paint = linear(ctx, area, colors, turn);
        ctx.globalAlpha = 0.16 + 0.12 * pulse;
        strokeBox(ctx, area, this.frame.radius + 1, paint, 12);
        ctx.globalAlpha = 0.3;
        strokeBox(ctx, area, this.frame.radius + 1, paint, 7);
        ctx.globalAlpha = 1;
        strokeBox(ctx, area, this.frame.radius, paint, 3.2);
    }

    private drawPads(os: ThorOs, look: Look, targets: Target[]) {
        const { ctx, scale } = this;
        const { game } = os;
        if (!game) return;
        // now playing
        const card = { x: 20, y: 16, w: 580, h: 116 };
        glass(ctx, look, card, 26);
        drawAppIcon(ctx, game.tile, 36, 32, 84, scale);
        const states = {
            loading: 'Loading',
            playing: 'Now playing',
            paused: 'Paused',
            failed: 'Did not start',
        };
        text(ctx, states[game.status], 138, 45, {
            size: 13,
            color: look.accent,
        });
        text(ctx, game.tile.title, 138, 72, {
            size: 24,
            color: look.text,
            max: 260,
        });
        text(ctx, `Best ${game.best}`, 138, 101, {
            size: 14,
            color: look.muted,
        });
        text(ctx, String(game.run?.score ?? 0), 578, 66, {
            size: 40,
            color: look.text,
            align: 'right',
            max: 170,
        });
        text(ctx, 'Score', 578, 104, {
            size: 13,
            color: look.muted,
            align: 'right',
        });

        const lit = (name: string) =>
            os.pressed.has(`pad:${name}`) || os.held.has(name as 'a');
        const base = look.dark ? '#1a1d28' : '#ffffff';
        const edge = look.dark ? '#343a4e' : '#cfc3f5';
        // the direction pad, a cross on a disc
        const { x, y, r } = PAD_CENTER;
        fillBox(
            ctx,
            { x: x - r, y: y - r, w: r * 2, h: r * 2 },
            r,
            look.dark ? '#0e1018' : '#ece5ff',
        );
        const arm = 62;
        const reach = 98;
        fillBox(
            ctx,
            { x: x - arm / 2, y: y - reach, w: arm, h: reach * 2 },
            16,
            base,
        );
        fillBox(
            ctx,
            { x: x - reach, y: y - arm / 2, w: reach * 2, h: arm },
            16,
            base,
        );
        const arrows: [string, number, number][] = [
            ['up', 0, -1],
            ['right', 1, 0],
            ['down', 0, 1],
            ['left', -1, 0],
        ];
        arrows.forEach(([name, dx, dy], i) => {
            const part = {
                x: x + dx * 64 - (dx ? 34 : arm / 2),
                y: y + dy * 64 - (dy ? 34 : arm / 2),
                w: dx ? 68 : arm,
                h: dy ? 68 : arm,
            };
            if (lit(name)) fillBox(ctx, part, 16, look.cardOn);
            ctx.save();
            ctx.translate(x + dx * 70, y + dy * 70);
            ctx.rotate((i * Math.PI) / 2);
            ctx.beginPath();
            ctx.moveTo(0, -11);
            ctx.lineTo(12, 8);
            ctx.lineTo(-12, 8);
            ctx.closePath();
            ctx.fillStyle = lit(name) ? '#fff' : look.muted;
            ctx.fill();
            ctx.restore();
        });
        const colors: Record<string, string> = {
            a: '#ff5c6c',
            b: '#ffb53a',
            x: '#4f8dff',
            y: '#3fd08a',
        };
        for (const target of targets) {
            const [kind, name] = target.id.split(':');
            const cx = target.x + target.w / 2;
            const cy = target.y + target.h / 2;
            if (kind === 'pad' && colors[name]) {
                const down = lit(name);
                fillBox(
                    ctx,
                    target,
                    BUTTON_CENTER.r,
                    down ? colors[name] : base,
                );
                strokeBox(
                    ctx,
                    target,
                    BUTTON_CENTER.r,
                    down ? colors[name] : edge,
                    2.5,
                );
                text(ctx, name.toUpperCase(), cx, cy, {
                    size: 30,
                    color: down ? '#fff' : colors[name],
                    align: 'center',
                });
            } else if (kind === 'game') {
                const paused = game.status === 'paused';
                const label =
                    name === 'pause'
                        ? paused
                            ? 'Resume'
                            : 'Pause'
                        : name === 'exit'
                          ? 'Exit'
                          : 'Restart';
                const main = name === 'pause' && paused;
                fillBox(ctx, target, 22, main ? look.cardOn : look.card);
                const ink = main ? '#fff' : look.text;
                drawGlyph(
                    ctx,
                    name === 'pause' && paused ? 'play' : name,
                    target.x + 42,
                    cy,
                    22,
                    ink,
                    scale,
                );
                text(ctx, label, target.x + 62, cy, { size: 16.5, color: ink });
                if (paused && os.focusId === target.id)
                    strokeBox(
                        ctx,
                        target,
                        22,
                        look.dark ? '#5af0ff' : look.accent,
                        3,
                    );
            }
        }
    }
}
