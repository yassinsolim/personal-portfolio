import type { Tile } from './catalog';
import type ThorOs from './ThorOs';
import {
    HERO,
    LEFT_PILL,
    RIGHT_PILL,
    SINGLE_BOTTOM,
    SINGLE_TOP,
} from './layout';
import { TOP } from './size';
import {
    Ctx,
    LOOKS,
    Look,
    clockTime,
    createCanvas,
    duration,
    dropShadow,
    fillBox,
    glass,
    linear,
    setShadowScale,
    squircle,
    strokeBox,
    text,
} from './draw';
import {
    ConsoleTile,
    drawAppIcon,
    drawConsole,
    drawGlyph,
    drawKey,
} from './icons';
import { drawFriends, drawQuick } from './panels';
import { PAGES, drawGame } from './pages';

// the thor's big screen: the drifting consoles, the selected app and its
// bars, or the page of the app that is open. 960 x 540, drawn at any scale

// what the page can find out about the machine it runs on
export type DeviceStatus = {
    battery: number | null;
    charging: boolean;
    storage: string;
};

// where they are on the real thor's home screen (Cocoon Shell)
const CONSOLES: ConsoleTile[] = [
    {
        name: 'gamecube',
        x: 401,
        y: 398,
        size: 47,
        dim: 0.72,
        colors: ['#5fd38a', '#c05a5a'],
    },
    {
        name: 'snes',
        x: 240,
        y: 224,
        size: 28,
        dim: 0.82,
        colors: ['#ff5a4a', '#8a2b20'],
    },
    {
        name: 'pcengine',
        x: 33,
        y: 139,
        size: 28,
        dim: 0.8,
        colors: ['#ff5a4a', '#8a2b20'],
    },
    {
        name: 'psp',
        x: 820,
        y: 67,
        size: 47,
        dim: 0.6,
        colors: ['#e8e8ee', '#8a8f9d'],
    },
    {
        name: 'arcade',
        x: 663,
        y: 388,
        size: 28,
        dim: 0.8,
        colors: ['#8fd34a', '#c0392b'],
    },
    {
        name: 'm',
        x: 873,
        y: 474,
        size: 28,
        dim: 0.78,
        colors: ['#ff7a3a', '#7a2a12'],
    },
    {
        name: 'ps2',
        x: 190,
        y: 304,
        size: 47,
        dim: 0.5,
        colors: ['#4a4fd0', '#6a3fb0'],
    },
    {
        name: 'gamecube',
        x: 610,
        y: 471,
        size: 47,
        dim: 0.42,
        colors: ['#8a7bff', '#5a4fd0'],
    },
    {
        name: 'megadrive',
        x: 558,
        y: 58,
        size: 70,
        dim: 0.24,
        colors: ['#2f9bff', '#ff4f6a'],
    },
    {
        name: 'm',
        x: 768,
        y: 137,
        size: 70,
        dim: 0.14,
        colors: ['#37b4ff', '#2b7fe0'],
    },
    {
        name: 'snes',
        x: 138,
        y: 396,
        size: 70,
        dim: 0.1,
        colors: ['#ff3f5a', '#a08cff'],
    },
    {
        name: 'neogeo',
        x: 348,
        y: 473,
        size: 70,
        dim: 0.08,
        colors: ['#ffc23a', '#4fb8ff'],
    },
    {
        name: 'ds',
        x: 295,
        y: 59,
        size: 92,
        dim: 0.02,
        colors: ['#ff7f9d', '#f4f6fb'],
    },
    {
        name: 'switch',
        x: 715,
        y: 223,
        size: 92,
        dim: 0.02,
        colors: ['#37d6e6', '#ff4658'],
    },
    {
        name: 'gba',
        x: 925,
        y: 307,
        size: 92,
        dim: 0,
        colors: ['#6b5bff', '#e6e9ff'],
    },
    {
        name: 'pcengine',
        x: 85,
        y: 467,
        size: 92,
        dim: 0,
        colors: ['#ff8a2a', '#ffe14a'],
    },
    {
        name: 'psp',
        x: 39,
        y: 58,
        size: 114,
        dim: 0.1,
        colors: ['#2f6bff', '#1f3bff'],
    },
    {
        name: 'saturn',
        x: 662,
        y: 309,
        size: 116,
        dim: 0,
        colors: ['#8a6bff', '#ff8f9d'],
    },
    {
        name: 'arcade',
        x: 243,
        y: 147,
        size: 115,
        dim: 0,
        colors: ['#ff3fe0', '#5af0ff'],
    },
    {
        name: 'c64',
        x: 873,
        y: 387,
        size: 115,
        dim: 0,
        colors: ['#5a6bff', '#ff4f6d'],
    },
];

const POP_MS = 520;

export default class TopScreen {
    private ctx: Ctx;
    private background: HTMLCanvasElement | null = null;
    private backgroundLook: Look | null = null;
    private shownHero = '';
    private lastHero: Tile | null = null;
    private heroAt = -Infinity;
    private panelOpen = 0;
    private shownPanel: 'quick' | 'friends' = 'quick';
    private lastAt = 0;
    // an icon or a panel still has a way to go
    moving = false;
    // the whole page, for the small picture of it with one screen in use
    private small: HTMLCanvasElement | null = null;

    // most is the sharpest this display gets, what the shadows and a cart's
    // picture are made for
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
        this.canvas.width = TOP.w * scale;
        this.canvas.height = TOP.h * scale;
        this.background = null;
        this.small = null;
    }

    draw(
        os: ThorOs,
        now: number,
        status: DeviceStatus,
        bottom: HTMLCanvasElement,
    ) {
        const { ctx, scale } = this;
        const look = LOOKS[os.settings.theme];
        // it may have stood still for long, a move starts with one frame
        const ms = Math.min(this.moving ? 100 : 33, now - this.lastAt);
        this.lastAt = now;
        this.moving = false;
        ctx.setTransform(scale, 0, 0, scale, 0, 0);
        setShadowScale(scale / this.most);
        if (os.view === 'game') {
            drawGame(ctx, os, look, scale, this.most);
        } else {
            this.drawBackground(look, now, os.showsHero ? 1 : 0.4);
            if (os.settings.single)
                this.drawBoth(os, look, now, status, bottom);
            else this.drawView(ctx, os, look, now, status);
        }
        this.drawBars(os, look, now, status);

        const target = os.panel ? 1 : 0;
        this.panelOpen += (target - this.panelOpen) * (1 - Math.exp(-ms / 75));
        if (Math.abs(target - this.panelOpen) < 0.004) this.panelOpen = target;
        else this.moving = true;
        if (os.panel) this.shownPanel = os.panel;
        if (this.panelOpen > 0) {
            ctx.fillStyle = look.dark ? '#000' : '#3a2f66';
            ctx.globalAlpha = this.panelOpen * (look.dark ? 0.55 : 0.25);
            ctx.fillRect(0, 0, TOP.w, TOP.h);
            ctx.globalAlpha = 1;
            ctx.save();
            if (this.shownPanel === 'quick') {
                ctx.translate(0, (this.panelOpen - 1) * TOP.h);
                drawQuick(ctx, os, look, scale);
            } else {
                ctx.translate((this.panelOpen - 1) * 470, 0);
                drawFriends(ctx, os, look, scale);
            }
            ctx.restore();
        }
        if (os.toast) this.drawToast(os.toast, look);
    }

    private drawView(
        ctx: Ctx,
        os: ThorOs,
        look: Look,
        now: number,
        status: DeviceStatus,
    ) {
        if (os.showsHero) this.drawHero(ctx, os, look, now);
        else PAGES[os.view]?.(ctx, os, look, this.scale, now, status);
    }

    // one screen in use: the page on the left, the bottom screen on the right
    private drawBoth(
        os: ThorOs,
        look: Look,
        now: number,
        status: DeviceStatus,
        bottom: HTMLCanvasElement,
    ) {
        const { ctx, scale } = this;
        this.small ||= createCanvas(this.canvas.width, this.canvas.height);
        const small = this.small.getContext('2d') as Ctx;
        small.setTransform(1, 0, 0, 1, 0, 0);
        small.clearRect(0, 0, this.small.width, this.small.height);
        small.setTransform(scale, 0, 0, scale, 0, 0);
        this.drawView(small, os, look, now, status);
        if (os.showsHero) {
            // the hero alone is taller than wide, so it gets the full height
            const h = 396;
            const w = (h * 380) / 415;
            ctx.drawImage(
                this.small,
                290 * scale,
                70 * scale,
                380 * scale,
                415 * scale,
                SINGLE_TOP.x + (SINGLE_TOP.w - w) / 2,
                76,
                w,
                h,
            );
        } else {
            ctx.drawImage(
                this.small,
                SINGLE_TOP.x,
                SINGLE_TOP.y,
                SINGLE_TOP.w,
                SINGLE_TOP.h,
            );
        }
        ctx.save();
        squircle(
            ctx,
            SINGLE_BOTTOM.x,
            SINGLE_BOTTOM.y,
            SINGLE_BOTTOM.w,
            SINGLE_BOTTOM.h,
            20,
        );
        ctx.clip();
        ctx.drawImage(
            bottom,
            SINGLE_BOTTOM.x,
            SINGLE_BOTTOM.y,
            SINGLE_BOTTOM.w,
            SINGLE_BOTTOM.h,
        );
        ctx.restore();
        strokeBox(
            ctx,
            SINGLE_BOTTOM,
            20,
            look.dark ? 'rgba(255,255,255,0.16)' : 'rgba(116,71,245,0.3)',
            1.5,
        );
    }

    private drawBackground(look: Look, now: number, strength: number) {
        const { ctx, scale } = this;
        if (!this.background || this.backgroundLook !== look) {
            this.backgroundLook = look;
            this.background = createCanvas(
                this.canvas.width,
                this.canvas.height,
            );
            const to = this.background.getContext('2d') as Ctx;
            to.scale(scale, scale);
            to.fillStyle = look.background;
            to.fillRect(0, 0, TOP.w, TOP.h);
            if (!look.dark) {
                to.fillStyle = linear(
                    to,
                    { x: 0, y: 0, w: TOP.w, h: TOP.h },
                    ['#ffffff', '#f1ecff', '#e2d8ff'],
                    60,
                );
                to.fillRect(0, 0, TOP.w, TOP.h);
            }
            to.fillStyle = look.dot;
            for (let y = 8; y < TOP.h; y += 12.25) {
                for (let x = 6; x < TOP.w; x += 12.25) {
                    to.beginPath();
                    to.arc(x, y, 1, 0, Math.PI * 2);
                    to.fill();
                }
            }
        }
        ctx.drawImage(this.background, 0, 0, TOP.w, TOP.h);
        const t = now / 1000;
        ctx.globalAlpha = strength;
        CONSOLES.forEach((tile, i) => {
            // the nearer it is the further it drifts
            const reach = (tile.size / 115) ** 1.5 * 9;
            ctx.save();
            ctx.translate(
                Math.sin(t * 0.21 + i * 1.7) * reach,
                Math.cos(t * 0.27 + i * 2.3) * reach,
            );
            drawConsole(ctx, tile, look, scale);
            ctx.restore();
        });
        ctx.globalAlpha = 1;
    }

    private drawHero(ctx: Ctx, os: ThorOs, look: Look, now: number) {
        const { hero } = os;
        if (hero.id !== this.shownHero) {
            this.lastHero = this.shownHero ? this.heroTile : null;
            this.shownHero = hero.id;
            this.heroTile = hero;
            this.heroAt = this.lastHero ? now : -Infinity;
        }
        const t = Math.min(1, (now - this.heroAt) / POP_MS);
        if (t < 1) this.moving = true;
        // a damped spring, one small overshoot
        const spring = 1 - Math.exp(-6.5 * t) * Math.cos(9 * t);
        const cx = HERO.x + HERO.w / 2;
        const cy = HERO.y + HERO.h / 2;
        const icon = (tile: Tile, size: number, alpha: number) => {
            ctx.globalAlpha = alpha;
            const w = HERO.w * size;
            drawAppIcon(
                ctx,
                tile,
                cx - w / 2,
                cy - w / 2,
                w,
                this.scale * (HERO.w / w),
            );
            ctx.globalAlpha = 1;
        };
        ctx.save();
        dropShadow(ctx, look, 26, 8);
        if (this.lastHero && t < 0.35)
            icon(this.lastHero, 1 - t * 0.5, 1 - t / 0.35);
        icon(hero, 0.72 + 0.28 * (t < 1 ? spring : 1), Math.min(1, t * 5));
        ctx.restore();
        const pill = { x: HERO.x, y: 395, w: HERO.w, h: 78 };
        glass(ctx, look, pill, 17);
        text(ctx, hero.title, cx, 423, {
            size: 20.5,
            color: look.text,
            align: 'center',
            max: HERO.w - 28,
        });
        text(ctx, hero.kind, cx, 448, {
            size: 12,
            color: look.muted,
            align: 'center',
        });
    }

    private heroTile: Tile | null = null;

    private drawBars(
        os: ThorOs,
        look: Look,
        now: number,
        status: DeviceStatus,
    ) {
        const { ctx, scale } = this;
        // beside a game's picture there is less room for them
        const small = os.view === 'game' ? 0.82 : 1;
        const shrink = (x: number) => {
            ctx.save();
            ctx.translate(x, LEFT_PILL.y);
            ctx.scale(small, small);
            ctx.translate(-x, -LEFT_PILL.y);
        };
        shrink(LEFT_PILL.x);
        glass(ctx, look, LEFT_PILL, 18);
        drawKey(ctx, 'L1', 46, 39, 18, look);
        // the owner's picture, a moon like on the real one
        fillBox(ctx, { x: 69, y: 21, w: 37, h: 37 }, 18.5, '#fff');
        fillBox(ctx, { x: 71.6, y: 23.6, w: 31.8, h: 31.8 }, 15.9, '#0a0a0c');
        ctx.save();
        ctx.beginPath();
        ctx.arc(87.5, 39.5, 11, 0, Math.PI * 2);
        ctx.clip();
        ctx.fillStyle = linear(
            ctx,
            { x: 76, y: 28, w: 23, h: 23 },
            ['#d6d6d4', '#8d8d8b', '#3c3c3c'],
            150,
        );
        ctx.fillRect(76, 28, 23, 23);
        ctx.fillStyle = 'rgba(60,60,60,0.45)';
        for (const [x, y, r] of [
            [92, 34, 3.4],
            [89, 42, 2.6],
            [95, 41, 2],
        ]) {
            ctx.beginPath();
            ctx.arc(x, y, r, 0, Math.PI * 2);
            ctx.fill();
        }
        ctx.beginPath();
        ctx.arc(77, 38, 11.5, 0, Math.PI * 2);
        ctx.fillStyle = 'rgba(8,8,10,0.86)';
        ctx.fill();
        ctx.restore();
        const violet = linear(
            ctx,
            { x: 118, y: 26, w: 22, h: 26 },
            ['#6a54ff', '#a58bff'],
            90,
        );
        ctx.fillStyle = violet;
        ctx.beginPath();
        ctx.arc(129, 34, 6.8, 0, Math.PI * 2);
        ctx.fill();
        ctx.strokeStyle = look.dark ? '#d9d2ff' : '#6a54ff';
        ctx.lineWidth = 1.4;
        ctx.stroke();
        fillBox(ctx, { x: 117.5, y: 43, w: 23, h: 9 }, 4.5, violet);
        // messages
        fillBox(ctx, { x: 148, y: 29, w: 23, h: 19 }, 5, '#ffb27d');
        ctx.fillStyle = '#fff';
        ctx.fillRect(152, 34.5, 15, 2.2);
        ctx.fillRect(152, 39.5, 9, 2.2);
        if (!os.readMessages) this.badge('4', 166, 46);

        ctx.restore();
        shrink(RIGHT_PILL.x + RIGHT_PILL.w);
        glass(ctx, look, RIGHT_PILL, 18);
        drawKey(ctx, 'R1', 729, 39, 18, look);
        ctx.fillStyle = linear(
            ctx,
            { x: 754, y: 26, w: 24, h: 26 },
            ['#ffd27a', '#ffae5c'],
            90,
        );
        ctx.beginPath();
        ctx.moveTo(754, 47);
        ctx.quadraticCurveTo(757.5, 43, 757.5, 38);
        ctx.bezierCurveTo(757.5, 24, 774.5, 24, 774.5, 38);
        ctx.quadraticCurveTo(774.5, 43, 778, 47);
        ctx.closePath();
        ctx.fill();
        if (os.unread) this.badge(String(os.unread), 771, 45);
        const online = os.settings.wifi;
        drawGlyph(
            ctx,
            'wifi',
            802,
            39,
            25,
            online ? '#7fb2ff' : '#5a5e6a',
            scale,
        );
        const level = status.battery ?? 1;
        const green = level < 0.2 && !status.charging ? '#ff6b6b' : '#5fc98f';
        fillBox(
            ctx,
            { x: 826, y: 30, w: 26, h: 18 },
            5,
            'rgba(120,200,160,0.35)',
        );
        fillBox(
            ctx,
            { x: 826, y: 30, w: Math.max(6, 26 * level), h: 18 },
            5,
            green,
        );
        ctx.fillStyle = green;
        ctx.fillRect(853, 35.5, 2.2, 7);
        if (status.charging) {
            ctx.fillStyle = '#fff';
            ctx.beginPath();
            ctx.arc(845, 45, 7.6, 0, Math.PI * 2);
            ctx.fill();
            ctx.fillStyle = '#2fa36b';
            ctx.beginPath();
            ctx.moveTo(846.5, 39.5);
            ctx.lineTo(841.5, 46);
            ctx.lineTo(845, 46);
            ctx.lineTo(843.8, 50.5);
            ctx.lineTo(848.6, 44);
            ctx.lineTo(845.2, 44);
            ctx.closePath();
            ctx.fill();
        }
        text(ctx, clockTime(), 927, 39.5, {
            size: 16,
            color: look.text,
            align: 'right',
            max: 66,
        });
        ctx.restore();
        if (os.view === 'game') return;

        // play time
        const pill = { x: 14, y: 481, w: 87, h: 45 };
        fillBox(ctx, pill, 20, linear(ctx, pill, ['#8fbcff', '#6a9cf5'], 90));
        ctx.strokeStyle = '#fff';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.arc(36.5, 503.5, 11.5, 0, Math.PI * 2);
        ctx.stroke();
        ctx.lineCap = 'round';
        ctx.beginPath();
        ctx.moveTo(36.5, 496.5);
        ctx.lineTo(36.5, 504);
        ctx.lineTo(40.5, 507.5);
        ctx.stroke();
        text(ctx, duration(os.playSeconds), 73, 504, {
            size: 10.5,
            color: '#fff',
            align: 'center',
            max: 44,
        });

        // what the buttons do here
        const hints = this.hints(os);
        ctx.font = '';
        const widths = hints.map(
            ([key, label]) =>
                (label ? 30 : 18) +
                (key.length > 1 ? 12 : 0) +
                label.length * 6.4,
        );
        const total = widths.reduce((sum, width) => sum + width, 0) + 18;
        const bar = { x: TOP.w - 14 - total, y: 481, w: total, h: 45 };
        glass(ctx, look, bar, 20);
        let x = bar.x + 12;
        hints.forEach(([key, label], i) => {
            const w = drawKey(
                ctx,
                key,
                x + (key.length > 1 ? 13 : 9),
                503.5,
                17,
                look,
            );
            text(ctx, label, x + w + 6, 504, {
                size: 11,
                color: look.muted,
                max: widths[i] - w - 6,
            });
            x += widths[i];
        });
    }

    private hints(os: ThorOs): [string, string][] {
        if (os.panel)
            return [
                ['A', 'Select'],
                ['B', 'Close'],
            ];
        if (os.showsHero)
            return [
                ['A', 'Launch'],
                ['B', 'Back'],
                ['X', 'Info'],
                ['L1', ''],
                ['R1', 'Panels'],
            ];
        if (os.view === 'ports') {
            return [
                ['A', 'Open'],
                ['X', os.portPage === 'speed' ? 'How it works' : 'Speed'],
                ['B', 'Back'],
            ];
        }
        if (os.typing)
            return [
                ['A', 'Type'],
                ['B', 'Back'],
                ['L1', ''],
                ['R1', 'Panels'],
            ];
        return [
            ['A', 'Select'],
            ['B', 'Back'],
            ['L1', ''],
            ['R1', 'Panels'],
        ];
    }

    private badge(count: string, x: number, y: number) {
        const { ctx } = this;
        const w = count.length > 1 ? 18 : 14;
        fillBox(ctx, { x: x - w / 2, y: y - 7, w, h: 14 }, 7, '#fff');
        text(ctx, count, x, y + 0.3, {
            size: 10.5,
            color: '#f08a3c',
            align: 'center',
        });
    }

    private drawToast(line: string, look: Look) {
        const { ctx } = this;
        ctx.font = '';
        const w = 48 + line.length * 8.2;
        const area = { x: (TOP.w - w) / 2, y: 478, w, h: 44 };
        glass(ctx, look, area, 22);
        text(ctx, line, TOP.w / 2, 500, {
            size: 14.5,
            color: look.text,
            align: 'center',
            max: w - 24,
        });
    }
}
