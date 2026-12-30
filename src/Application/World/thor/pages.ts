import {
    BASE_PLAY_SECONDS,
    DEVICE,
    PORT_STEPS,
    PORTS,
    fps,
    tileById,
} from './catalog';
import type { View } from './catalog';
import type ThorOs from './ThorOs';
import type { DeviceStatus } from './TopScreen';
import { TOP } from './size';
import {
    Ctx,
    Look,
    MONO,
    createCanvas,
    duration,
    fillBox,
    glass,
    linear,
    paragraph,
    strokeBox,
    text,
} from './draw';
import { drawAppIcon, drawPortIcon } from './icons';
import { GAME_SIZE } from './WasmGame';

// what an open app shows on the top screen. its keys and lists are on the
// bottom one

type Page = (
    ctx: Ctx,
    os: ThorOs,
    look: Look,
    scale: number,
    now: number,
    status: DeviceStatus,
) => void;

const SHEET = { x: 90, y: 82, w: 780, h: 384 };

const activity: Page = (ctx, os, look, scale) => {
    glass(ctx, look, SHEET, 28);
    text(ctx, 'Activity Log', 122, 116, { size: 22, color: look.text });
    const sessions = Object.values(os.usage).reduce(
        (sum, item) => sum + item.count,
        0,
    );
    text(
        ctx,
        `${sessions} ${sessions === 1 ? 'session' : 'sessions'} in this browser`,
        838,
        116,
        {
            size: 14,
            color: look.muted,
            align: 'right',
        },
    );
    const bars = os.log.slice(0, 6).map((id) => ({ id, ...os.usage[id] }));
    if (!bars.length) {
        text(ctx, 'Nothing played here yet', 480, 262, {
            size: 19,
            color: look.text,
            align: 'center',
        });
        text(ctx, 'Launch a game and it shows up as a bar', 480, 290, {
            size: 14,
            color: look.muted,
            align: 'center',
        });
    }
    const most = Math.max(60, ...bars.map((bar) => bar.seconds));
    const base = 368;
    for (let i = 0; i < 4; i++) {
        ctx.fillStyle = look.card;
        ctx.fillRect(122, base - i * 66, 716, 1);
    }
    bars.forEach((bar, i) => {
        const tile = tileById(bar.id);
        if (!tile) return;
        const x = 146 + i * 118;
        const h = Math.max(8, (bar.seconds / most) * 190);
        const area = { x, y: base - h, w: 84, h };
        fillBox(
            ctx,
            area,
            Math.min(14, h / 2),
            linear(ctx, area, tile.colors, 90),
        );
        text(ctx, duration(bar.seconds), x + 42, base - h - 14, {
            size: 14,
            color: look.text,
            align: 'center',
        });
        drawAppIcon(ctx, tile, x + 24, base + 10, 36, scale);
        text(ctx, `${bar.count}x`, x + 42, base + 60, {
            size: 12,
            color: look.muted,
            align: 'center',
        });
    });
    text(
        ctx,
        `Play time ${duration(os.playSeconds)}: ${duration(BASE_PLAY_SECONDS)} from the real Thor, the rest is this visit`,
        480,
        449,
        {
            size: 12,
            color: look.muted,
            align: 'center',
        },
    );
};

const settings: Page = (ctx, os, look, _scale, _now, status) => {
    glass(ctx, look, SHEET, 28);
    // the handheld itself, open
    const line = look.dark ? '#dfe5f1' : '#5a4aa8';
    const lid = { x: 142, y: 134, w: 210, h: 124 };
    const deck = { x: 142, y: 270, w: 210, h: 124 };
    for (const part of [lid, deck]) {
        fillBox(ctx, part, 18, look.dark ? '#f1f2f5' : '#ffffff');
        strokeBox(ctx, part, 18, line, 1.5);
    }
    fillBox(ctx, { x: 156, y: 146, w: 182, h: 100 }, 5, '#05060a');
    fillBox(ctx, { x: 202, y: 282, w: 90, h: 78 }, 5, '#05060a');
    fillBox(
        ctx,
        { x: 226, y: 172, w: 42, h: 42 },
        10,
        linear(ctx, { x: 226, y: 172, w: 42, h: 42 }, ['#ff9a4a', '#ff5c7a']),
    );
    for (let i = 0; i < 6; i++) {
        fillBox(
            ctx,
            {
                x: 209 + (i % 3) * 26,
                y: 292 + Math.floor(i / 3) * 27,
                w: 23,
                h: 23,
            },
            6,
            PORTS[i].color,
        );
    }
    for (const [x, y] of [
        [172, 300],
        [322, 344],
    ]) {
        ctx.beginPath();
        ctx.arc(x, y, 13, 0, Math.PI * 2);
        ctx.fillStyle = '#c9ccd3';
        ctx.fill();
        ctx.strokeStyle = '#35d6f0';
        ctx.lineWidth = 3;
        ctx.stroke();
    }
    text(ctx, `${DEVICE.name} · ${DEVICE.chip}`, 392, 126, {
        size: 21,
        color: look.text,
        max: 446,
    });
    text(ctx, `${DEVICE.system} · ${DEVICE.shell}`, 392, 154, {
        size: 15,
        color: look.muted,
    });
    const battery =
        status.battery === null
            ? 'Plugged in'
            : `${Math.round(status.battery * 100)}%${status.charging ? ', charging' : ''}`;
    const rows: [string, string][] = [
        ['Top screen', DEVICE.top],
        ['Bottom screen', DEVICE.bottom],
        ['Graphics', DEVICE.gpu],
        ['Battery', battery],
        ['Storage', status.storage],
        [
            'Display mode',
            `${os.settings.single ? 'Top only' : 'Dual screen'}, ${os.settings.theme === 'cocoon' ? 'OLED Dark' : 'iiSU Light'}`,
        ],
        ['Brightness', `${Math.round(os.settings.brightness * 100)}%`],
    ];
    rows.forEach(([name, value], i) => {
        const y = 192 + i * 36;
        ctx.fillStyle = look.card;
        ctx.fillRect(392, y - 18, 446, 1);
        text(ctx, name, 392, y, { size: 14, color: look.muted });
        text(ctx, value, 838, y, {
            size: 14,
            color: look.text,
            align: 'right',
            max: 320,
        });
    });
};

const calculator: Page = (ctx, os, look) => {
    glass(ctx, look, SHEET, 28);
    const { tape, line, failed } = os.calculator;
    tape.slice(-4).forEach((sum, i, shown) => {
        const y = 250 - (shown.length - 1 - i) * 42;
        ctx.globalAlpha = 0.45 + (0.55 * (i + 1)) / shown.length;
        text(ctx, `${sum.line} = ${sum.result}`, 834, y, {
            size: 19,
            color: look.muted,
            align: 'right',
            max: 700,
        });
        ctx.globalAlpha = 1;
    });
    text(ctx, line || '0', 834, 336, {
        size: 58,
        color: failed ? '#ff6b6b' : look.text,
        align: 'right',
        max: 700,
    });
    text(
        ctx,
        failed ? "That isn't a sum yet" : os.calculator.preview(),
        834,
        406,
        {
            size: 26,
            color: failed ? '#ff6b6b' : look.accent,
            align: 'right',
            max: 700,
        },
    );
};

const notes: Page = (ctx, os, look, _scale, now) => {
    const sheet = { x: 170, y: 82, w: 620, h: 384 };
    fillBox(ctx, sheet, 22, look.dark ? '#191a20' : '#fffef9');
    strokeBox(ctx, sheet, 22, look.glassEdge, 1);
    fillBox(ctx, { ...sheet, h: 46 }, 22, '#ffc94d');
    ctx.fillStyle = '#ffc94d';
    ctx.fillRect(sheet.x, sheet.y + 24, sheet.w, 22);
    text(ctx, 'Notes', sheet.x + 24, sheet.y + 24, {
        size: 17,
        color: '#4a3200',
    });
    text(ctx, 'saved in this browser', sheet.x + sheet.w - 24, sheet.y + 24, {
        size: 12,
        color: '#7a5710',
        align: 'right',
    });
    ctx.fillStyle = look.dark
        ? 'rgba(255,255,255,0.07)'
        : 'rgba(80,60,20,0.12)';
    for (let i = 0; i < 9; i++)
        ctx.fillRect(sheet.x + 22, 162 + i * 34, sheet.w - 44, 1);
    const size = 19;
    ctx.font = `700 ${size}px "Thor Nunito", sans-serif`;
    // by character, a long word breaks too
    const rows = [''];
    for (const char of os.notes.text) {
        if (char === '\n') rows.push('');
        else if (
            ctx.measureText(rows[rows.length - 1] + char).width >
            sheet.w - 52
        )
            rows.push(char);
        else rows[rows.length - 1] += char;
    }
    const shown = rows.slice(-9);
    shown.forEach((row, i) =>
        text(ctx, row, sheet.x + 26, 149 + i * 34, {
            size,
            color: look.text,
            weight: 700,
        }),
    );
    if (now % 1000 < 550) {
        const last = shown.length - 1;
        ctx.font = `700 ${size}px "Thor Nunito", sans-serif`;
        ctx.fillStyle = '#ffae1a';
        ctx.fillRect(
            sheet.x + 28 + ctx.measureText(shown[last]).width,
            138 + last * 34,
            2.5,
            22,
        );
    }
};

const terminal: Page = (ctx, os, look, _scale, now) => {
    fillBox(ctx, SHEET, 20, look.dark ? 'rgba(6,10,9,0.96)' : '#17132b');
    strokeBox(ctx, SHEET, 20, 'rgba(61,220,132,0.4)', 1.5);
    text(ctx, 'adb shell', SHEET.x + 22, SHEET.y + 21, {
        size: 12.5,
        color: '#7ce8ae',
    });
    const size = 14.5;
    const step = 20.5;
    ctx.font = `600 ${size}px ${MONO}`;
    const fits = Math.floor((SHEET.w - 44) / ctx.measureText('M').width);
    const rows: string[] = [];
    for (const line of [...os.terminal.lines, os.terminal.prompt]) {
        for (let at = 0; at === 0 || at < line.length; at += fits)
            rows.push(line.slice(at, at + fits));
    }
    const room = 16;
    const shown = rows.slice(-room);
    ctx.textAlign = 'left';
    ctx.textBaseline = 'alphabetic';
    shown.forEach((row, i) => {
        ctx.fillStyle = row.startsWith('thor:/') ? '#ffffff' : '#a9efca';
        ctx.fillText(row, SHEET.x + 22, SHEET.y + 54 + i * step);
    });
    if (now % 1000 < 550) {
        const last = shown.length - 1;
        ctx.fillStyle = '#3ddc84';
        ctx.fillRect(
            SHEET.x + 24 + ctx.measureText(shown[last]).width,
            SHEET.y + 42 + last * step,
            8,
            16,
        );
    }
};

const project: Page = (ctx, os, look, scale) => {
    const tile = os.project;
    glass(ctx, look, SHEET, 28);
    const art = { x: SHEET.x + 22, y: SHEET.y + 22, w: 300, h: SHEET.h - 44 };
    fillBox(
        ctx,
        art,
        22,
        linear(ctx, art, [tile.colors[0], tile.colors[1]], 60),
    );
    fillBox(ctx, art, 22, 'rgba(8,8,16,0.35)');
    drawAppIcon(ctx, tile, art.x + 45, art.y + 65, 210, scale);
    const x = art.x + art.w + 32;
    const max = SHEET.x + SHEET.w - x - 28;
    text(ctx, tile.title, x, 128, { size: 32, color: look.text, max });
    text(ctx, tile.kind, x, 160, { size: 14, color: look.accent });
    paragraph(ctx, tile.summary, x, 196, max, {
        size: 17,
        color: look.text,
        lines: 5,
    });
    tile.facts.forEach(([name, value], i) => {
        const y = 344 + i * 34;
        ctx.fillStyle = look.card;
        ctx.fillRect(x, y - 17, max, 1);
        text(ctx, name, x, y, { size: 13, color: look.muted });
        text(ctx, value, x + max, y, {
            size: 13,
            color: look.text,
            align: 'right',
            max: max - 90,
        });
    });
};

// 0 to 120, the range each port was measured in and the display's limit
const speedBar = (
    ctx: Ctx,
    look: Look,
    name: string,
    range: [number, number],
    limit: number,
    x: number,
    y: number,
    w: number,
    color: string,
) => {
    text(ctx, name, x, y, { size: 14, color: look.muted });
    text(ctx, `${fps(range)} FPS`, x + w, y, {
        size: 20,
        color: look.text,
        align: 'right',
    });
    const track = { x, y: y + 18, w, h: 16 };
    fillBox(
        ctx,
        track,
        8,
        look.dark ? 'rgba(255,255,255,0.1)' : 'rgba(80,50,190,0.12)',
    );
    const at = (value: number) => (value / 120) * w;
    fillBox(ctx, { ...track, w: at(range[0]) }, 8, color);
    ctx.globalAlpha = 0.55;
    fillBox(ctx, { ...track, w: at(range[1]) }, 8, color);
    ctx.globalAlpha = 1;
    if (limit < 120) {
        ctx.fillStyle = look.text;
        ctx.fillRect(x + at(limit) - 1, y + 14, 2, 24);
        text(ctx, `${limit} Hz screen`, x + at(limit) + 8, y + 26, {
            size: 11,
            color: look.muted,
        });
    }
};

const ports: Page = (ctx, os, look, scale, now) => {
    const { port } = os;
    glass(ctx, look, SHEET, 28);
    drawPortIcon(ctx, port, SHEET.x + 24, SHEET.y + 24, 116, scale);
    const x = SHEET.x + 162;
    text(ctx, 'Call of Duty', x, 124, { size: 14, color: look.muted });
    text(
        ctx,
        port.title.replace('Call of Duty 4', '4: Modern Warfare'),
        x,
        154,
        { size: 32, color: look.text, max: 580 },
    );
    text(ctx, 'Native ARM64 port, Vulkan, from the Xbox 360 disc', x, 188, {
        size: 14.5,
        color: look.accent,
        max: 580,
    });
    const left = SHEET.x + 30;
    const w = SHEET.w - 60;
    if (os.portPage === 'speed') {
        speedBar(
            ctx,
            look,
            'AYN Thor, 120 Hz',
            port.thor,
            120,
            left,
            252,
            w,
            port.color,
        );
        speedBar(
            ctx,
            look,
            'Retroid Pocket Flip 2',
            port.flip,
            60,
            left,
            326,
            w,
            port.color,
        );
        text(
            ctx,
            'Lowest to highest measured in play. An unofficial fan project, no game files included.',
            left,
            398,
            {
                size: 13,
                color: look.muted,
                max: w,
            },
        );
        text(ctx, port.repo.replace('https://', ''), left, 428, {
            size: 14,
            color: look.text,
        });
        return;
    }
    const step = (w + 34) / PORT_STEPS.length;
    PORT_STEPS.forEach(([name, detail], i) => {
        const box = { x: left + i * step, y: 232, w: step - 34, h: 92 };
        const on = Math.floor((now / 700) % PORT_STEPS.length) === i;
        fillBox(ctx, box, 18, on ? port.color : look.card);
        text(ctx, name, box.x + box.w / 2, 268, {
            size: 19,
            color: on ? '#fff' : look.text,
            align: 'center',
            max: box.w - 12,
        });
        text(ctx, detail, box.x + box.w / 2, 293, {
            size: 13,
            color: on ? '#fff' : look.muted,
            align: 'center',
        });
        if (i < PORT_STEPS.length - 1) {
            const t = (now / 700) % PORT_STEPS.length;
            ctx.beginPath();
            ctx.arc(
                box.x + box.w + 17,
                278,
                4 + (Math.floor(t) === i ? (t % 1) * 3 : 0),
                0,
                Math.PI * 2,
            );
            ctx.fillStyle = port.color;
            ctx.fill();
        }
    });
    paragraph(
        ctx,
        "The app reads your own disc on the phone, translates the console's code ahead of time into native code, and Android installs the result. Nothing is emulated while you play.",
        left,
        358,
        w,
        { size: 16, color: look.text, lines: 4 },
    );
};

export const PAGES: Partial<Record<View, Page>> = {
    activity,
    settings,
    calculator,
    notes,
    terminal,
    project,
    ports,
};

let picture: { canvas: HTMLCanvasElement; ctx: Ctx; image: ImageData } | null =
    null;
let enlarged: HTMLCanvasElement | null = null;

// every cart pixel as big as the next one. where they don't come out whole on
// this canvas, the picture is drawn a little too big and then made to fit
const drawPicture = (
    ctx: Ctx,
    from: HTMLCanvasElement,
    x: number,
    y: number,
    size: number,
    scale: number,
) => {
    const times = (size * scale) / GAME_SIZE;
    const whole = Math.ceil(times - 0.01);
    if (whole - times < 0.01) {
        ctx.imageSmoothingEnabled = false;
        ctx.drawImage(from, x, y, size, size);
        ctx.imageSmoothingEnabled = true;
        return;
    }
    const side = whole * GAME_SIZE;
    if (enlarged?.width !== side) enlarged = createCanvas(side, side);
    const to = enlarged.getContext('2d') as Ctx;
    to.imageSmoothingEnabled = false;
    to.drawImage(from, 0, 0, side, side);
    ctx.drawImage(enlarged, x, y, size, size);
};

export const drawGame = (
    ctx: Ctx,
    os: ThorOs,
    look: Look,
    scale: number,
    most: number,
) => {
    const { game } = os;
    if (!game) return;
    const [, dark, mid, light] = game.run
        ? game.run.paletteColors()
        : ['', '#1a1c26', '#4a4f66', '#fff'];
    ctx.fillStyle = look.dark ? '#05060a' : '#efeaff';
    ctx.fillRect(0, 0, TOP.w, TOP.h);
    // a glow in the cart's own colors
    const glow = ctx.createRadialGradient(480, 270, 200, 480, 270, 560);
    glow.addColorStop(0, game.tile.colors[0]);
    glow.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.globalAlpha = look.dark ? 0.32 : 0.4;
    ctx.fillStyle = glow;
    ctx.fillRect(0, 0, TOP.w, TOP.h);
    ctx.globalAlpha = 1;
    // whole screen pixels for every cart pixel at full sharpness, and the
    // same size on the glass at any other
    const size =
        (Math.max(1, Math.floor((TOP.h * most) / GAME_SIZE)) * GAME_SIZE) /
        most;
    const x = (TOP.w - size) / 2;
    const y = (TOP.h - size) / 2;
    if (game.run) {
        if (!picture) {
            const canvas = createCanvas(GAME_SIZE, GAME_SIZE);
            const to = canvas.getContext('2d') as Ctx;
            picture = {
                canvas,
                ctx: to,
                image: to.createImageData(GAME_SIZE, GAME_SIZE),
            };
        }
        new Uint32Array(picture.image.data.buffer).set(game.run.render());
        picture.ctx.putImageData(picture.image, 0, 0);
        drawPicture(ctx, picture.canvas, x, y, size, scale);
    } else {
        ctx.fillStyle = '#0b0c12';
        ctx.fillRect(x, y, size, size);
        const failed = game.status === 'failed';
        text(ctx, failed ? 'This cart did not start' : 'Loading', 480, 262, {
            size: 22,
            color: '#fff',
            align: 'center',
        });
        if (failed)
            text(ctx, 'Restart tries again', 480, 292, {
                size: 14,
                color: '#a4a8b5',
                align: 'center',
            });
    }
    if (game.status === 'paused') {
        ctx.fillStyle = 'rgba(4,5,10,0.62)';
        ctx.fillRect(x, y, size, size);
        text(ctx, 'Paused', 480, 256, {
            size: 38,
            color: '#fff',
            align: 'center',
        });
        text(ctx, 'Start or Resume goes on', 480, 294, {
            size: 15,
            color: '#cfd3e0',
            align: 'center',
        });
    }
    const card = (cx: number, top: number, name: string, value: string) => {
        const area = { x: cx - 74, y: top, w: 148, h: 74 };
        glass(ctx, look, area, 18);
        text(ctx, name, cx, top + 24, {
            size: 12,
            color: look.muted,
            align: 'center',
        });
        text(ctx, value, cx, top + 49, {
            size: 24,
            color: look.text,
            align: 'center',
            max: 130,
        });
    };
    const side = x / 2;
    drawAppIcon(ctx, game.tile, side - 52, 150, 104, scale);
    text(ctx, game.tile.title, side, 278, {
        size: 17,
        color: look.text,
        align: 'center',
        max: 190,
    });
    text(ctx, game.tile.kind, side, 301, {
        size: 12,
        color: look.muted,
        align: 'center',
    });
    [dark, mid, light].forEach((color, i) =>
        fillBox(ctx, { x: side - 32 + i * 23, y: 322, w: 18, h: 18 }, 5, color),
    );
    card(TOP.w - side, 160, 'Score', String(game.run?.score ?? 0));
    card(TOP.w - side, 246, 'Best', String(game.best));
    card(TOP.w - side, 332, 'Time', duration(game.seconds));
};
