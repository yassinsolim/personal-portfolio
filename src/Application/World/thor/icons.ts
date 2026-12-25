import { PORTS } from './catalog';
import type { Port, Tile } from './catalog';
import {
    Ctx,
    FONT,
    Look,
    fillBox,
    linear,
    sprite,
    squircle,
    strokeBox,
    text,
} from './draw';

// every picture in the shell, drawn in a 100 x 100 box

const path = (
    ctx: Ctx,
    d: string,
    fill?: string | CanvasGradient,
    stroke?: string | CanvasGradient,
    width = 6,
) => {
    const shape = new Path2D(d);
    if (fill) {
        ctx.fillStyle = fill;
        ctx.fill(shape);
    }
    if (stroke) {
        ctx.strokeStyle = stroke;
        ctx.lineWidth = width;
        ctx.lineCap = 'round';
        ctx.lineJoin = 'round';
        ctx.stroke(shape);
    }
};

const pixels = (
    ctx: Ctx,
    rows: string[],
    x: number,
    y: number,
    size: number,
    colors: Record<string, string>,
) => {
    rows.forEach((row, j) =>
        [...row].forEach((cell, i) => {
            if (!colors[cell]) return;
            ctx.fillStyle = colors[cell];
            ctx.fillRect(x + i * size, y + j * size, size + 0.3, size + 0.3);
        }),
    );
};

const circle = (
    ctx: Ctx,
    x: number,
    y: number,
    r: number,
    fill: string | CanvasGradient,
) => {
    ctx.beginPath();
    ctx.arc(x, y, r, 0, Math.PI * 2);
    ctx.fillStyle = fill;
    ctx.fill();
};

const BOX = { x: 0, y: 0, w: 100, h: 100 };

// the ports' launcher icons: a crosshair in the game's color
const crosshair = (ctx: Ctx, color: string) => {
    ctx.beginPath();
    ctx.arc(50, 50, 37.4, 0, Math.PI * 2);
    ctx.strokeStyle = color;
    ctx.lineWidth = 4.8;
    ctx.stroke();
    ctx.fillStyle = color;
    for (let i = 0; i < 4; i++) {
        ctx.save();
        ctx.translate(50, 50);
        ctx.rotate((i * Math.PI) / 2);
        ctx.fillRect(-2.4, -44.6, 4.8, 12.6);
        ctx.restore();
    }
};

const APP_ICONS: Record<string, (ctx: Ctx, colors: [string, string]) => void> =
    {
        bo3: (ctx) => {
            crosshair(ctx, '#f0934c');
            path(ctx, 'M50 30.6 65.3 50 50 69.4 34.7 50Z', '#eeeff1');
        },
        ports: (ctx) => {
            PORTS.forEach((port, i) => {
                const x = 23 + (i % 3) * 27;
                const y = 23 + Math.floor(i / 3) * 27;
                ctx.beginPath();
                ctx.arc(x, y, 8.5, 0, Math.PI * 2);
                ctx.strokeStyle = port.color;
                ctx.lineWidth = 2.6;
                ctx.stroke();
                path(
                    ctx,
                    `M${x} ${y - 11.5}v5M${x} ${y + 11.5}v-5M${x - 11.5} ${y}h5M${x + 11.5} ${y}h-5`,
                    undefined,
                    port.color,
                    2.4,
                );
                circle(ctx, x, y, 2.2, '#fff');
            });
        },
        snake: (ctx) => {
            path(
                ctx,
                'M22 74h30a11 11 0 0 0 0-22H38a11 11 0 0 1 0-22h22',
                undefined,
                '#39e58c',
                12,
            );
            path(ctx, 'M30 74h22M44 52h8M44 30h10', undefined, '#1fa968', 3);
            circle(ctx, 62, 30, 9, '#39e58c');
            circle(ctx, 65, 27, 2.6, '#06210f');
            circle(ctx, 76, 64, 7.5, '#ff5c6c');
            path(ctx, 'M76 57q1-6 6-7', undefined, '#8ee6a8', 3);
        },
        invaders: (ctx) => {
            const rows = [
                '..x.....x..',
                '...x...x...',
                '..xxxxxxx..',
                '.xx.xxx.xx.',
                'xxxxxxxxxxx',
                'x.xxxxxxx.x',
                'x.x.....x.x',
                '...xx.xx...',
            ];
            pixels(ctx, rows, 20, 20, 5.5, { x: '#4ae3a4' });
            pixels(ctx, ['..x..', '.xxx.', 'xxxxx'], 39, 74, 4.4, {
                x: '#ffffff',
            });
        },
        breakout: (ctx) => {
            const colors = ['#ffd166', '#ff9f5a', '#38b6ff', '#5b6bff'];
            colors.forEach((color, row) => {
                for (let i = 0; i < 4; i++) {
                    if (row === 3 && i === 2) continue;
                    fillBox(
                        ctx,
                        { x: 17 + i * 17, y: 22 + row * 9, w: 15, h: 7 },
                        2,
                        color,
                    );
                }
            });
            circle(ctx, 60, 62, 4.2, '#fff');
            fillBox(ctx, { x: 33, y: 74, w: 32, h: 6.5 }, 3, '#ffd166');
        },
        '2048': (ctx) => {
            const cells: [string, string, string][] = [
                ['#ffe7c4', '2', '#6b4a2b'],
                ['#ffc27a', '4', '#6b3d17'],
                ['#ff8a5c', '8', '#fff'],
                ['#ff5c7a', '2K', '#fff'],
            ];
            cells.forEach(([color, label, ink], i) => {
                const x = 20 + (i % 2) * 31.5;
                const y = 20 + Math.floor(i / 2) * 31.5;
                fillBox(ctx, { x, y, w: 28.5, h: 28.5 }, 7, color);
                text(ctx, label, x + 14.2, y + 14.6, {
                    size: 16,
                    color: ink,
                    align: 'center',
                });
            });
        },
        soundalike: (ctx, colors) => {
            const fill = linear(ctx, BOX, colors, 90);
            [18, 34, 56, 40, 66, 46, 28, 14].forEach((height, i) =>
                fillBox(
                    ctx,
                    {
                        x: 17.5 + i * 8.4,
                        y: 50 - height / 2,
                        w: 5.6,
                        h: height,
                    },
                    2.8,
                    fill,
                ),
            );
        },
        webstrafe: (ctx, colors) => {
            path(ctx, 'M14 70 46 40 58 70Z', linear(ctx, BOX, colors));
            path(
                ctx,
                'M42 74 82 34 88 74Z',
                linear(ctx, BOX, [...colors].reverse()),
            );
            path(
                ctx,
                'M22 34h22M14 44h16M50 24h14',
                undefined,
                'rgba(255,255,255,0.75)',
                3.4,
            );
            circle(ctx, 70, 30, 5.5, '#fff');
        },
        navoss: (ctx, colors) => {
            path(
                ctx,
                'M20 84C34 62 26 48 44 42S66 30 64 16',
                undefined,
                'rgba(255,255,255,0.22)',
                9,
            );
            path(
                ctx,
                'M56 26 80 78 56 67 32 78Z',
                linear(ctx, BOX, colors, 90),
            );
            path(ctx, 'M56 26 80 78 56 67Z', 'rgba(255,255,255,0.28)');
        },
        aethervsr: (ctx, colors) => {
            const blocks = ['aabb', 'abba', 'baab', 'bbaa'];
            pixels(ctx, blocks, 18, 34, 8, { a: colors[1], b: colors[0] });
            path(ctx, 'M54 50h8m-3.6-4 4 4-4 4', undefined, '#fff', 2.8);
            fillBox(
                ctx,
                { x: 66, y: 34, w: 20, h: 32 },
                5,
                linear(
                    ctx,
                    { x: 66, y: 34, w: 20, h: 32 },
                    [colors[0], '#ff8bd6', colors[1]],
                    60,
                ),
            );
            path(ctx, 'M76 20l2 5 5 2-5 2-2 5-2-5-5-2 5-2Z', '#fff');
        },
        yassinos: (ctx, colors) => {
            fillBox(
                ctx,
                { x: 18, y: 22, w: 64, h: 44 },
                6,
                linear(ctx, BOX, colors),
            );
            fillBox(ctx, { x: 23, y: 32, w: 54, h: 29 }, 3, '#0d1120');
            ['#ff6b6b', '#ffd166', '#5fe39a'].forEach((color, i) =>
                circle(ctx, 26 + i * 6, 27, 1.9, color),
            );
            path(ctx, 'm30 40 6 5.5-6 5.5M41 52h11', undefined, '#fff', 3);
            path(ctx, 'M42 66h16l3 11H39Z', '#9fb0d8');
            path(ctx, 'M34 78h32', undefined, '#9fb0d8', 4);
        },
        flipper: (ctx) => {
            path(
                ctx,
                'M16 37q0-9 9-9h47q14 0 14 14v14q0 15-15 15H29q-13 0-13-12Z',
                '#f4f4f2',
            );
            path(ctx, 'M20 40q0-7 7-7h26l5 5v17l-5 5H29q-9 0-9-8Z', '#ff8c1a');
            fillBox(ctx, { x: 25, y: 38, w: 27, h: 17 }, 2, '#2b1600');
            path(ctx, 'M29 50q5-9 10-3t9-2', undefined, '#ff9b38', 2.4);
            circle(ctx, 71, 47, 10, '#e2e2de');
            circle(ctx, 71, 47, 4.4, '#ff8c1a');
        },
        calculator: (ctx, colors) => {
            fillBox(ctx, { x: 25, y: 16, w: 50, h: 68 }, 9, '#f4f5f8');
            fillBox(ctx, { x: 31, y: 22, w: 38, h: 15 }, 4, '#27303f');
            for (let i = 0; i < 9; i++) {
                const last = i % 3 === 2;
                fillBox(
                    ctx,
                    {
                        x: 31 + (i % 3) * 13.4,
                        y: 43 + Math.floor(i / 3) * 12.4,
                        w: 11,
                        h: 9.6,
                    },
                    3,
                    last ? colors[i === 8 ? 1 : 0] : '#c3c9d6',
                );
            }
        },
        notes: (ctx, colors) => {
            fillBox(ctx, { x: 24, y: 18, w: 50, h: 64 }, 7, '#fffdf4');
            fillBox(
                ctx,
                { x: 24, y: 18, w: 50, h: 13 },
                6,
                linear(ctx, BOX, colors),
            );
            path(ctx, 'M32 43h34M32 53h34M32 63h18', undefined, '#c9c2ab', 3);
            path(ctx, 'm56 74 3-9 19-20 7 6-20 20Z', '#ff8c5a');
            path(ctx, 'm56 74 3-9 6 6Z', '#4a3b2a');
        },
        terminal: (ctx, colors) => {
            fillBox(ctx, { x: 16, y: 22, w: 68, h: 56 }, 9, '#0a1210');
            strokeBox(ctx, { x: 16, y: 22, w: 68, h: 56 }, 9, colors[0], 3);
            path(ctx, 'm29 39 12 11-12 11M48 62h20', undefined, colors[0], 5.5);
        },
        activity: (ctx, colors) => {
            [24, 42, 32, 56].forEach((height, i) =>
                fillBox(
                    ctx,
                    { x: 21 + i * 15.5, y: 78 - height, w: 11, h: height },
                    4,
                    linear(
                        ctx,
                        BOX,
                        i === 3 ? ['#fff', colors[0]] : colors,
                        90,
                    ),
                ),
            );
        },
        settings: (ctx) => {
            ctx.save();
            ctx.translate(50, 50);
            for (let i = 0; i < 8; i++) {
                ctx.rotate(Math.PI / 4);
                fillBox(ctx, { x: -6.5, y: -35, w: 13, h: 16 }, 4, '#dfe5f1');
            }
            circle(ctx, 0, 0, 25, '#dfe5f1');
            circle(ctx, 0, 0, 10.5, '#39435a');
            ctx.restore();
        },
    };

// one app's icon: a glossy slate squircle with its picture
export const drawAppIcon = (
    ctx: Ctx,
    tile: Tile,
    x: number,
    y: number,
    size: number,
    scale: number,
) => {
    const image = sprite(`app-${tile.id}`, size, size, scale, (to) => {
        to.scale(size / 100, size / 100);
        squircle(to, 0, 0, 100, 100, 21);
        to.save();
        to.clip();
        to.fillStyle = linear(to, BOX, ['#242c36', '#1b2129', '#14181f'], 80);
        to.fillRect(0, 0, 100, 100);
        // a little of its own color behind it, none on the game's own icon
        if (tile.id !== 'bo3') {
            const glow = to.createRadialGradient(50, 58, 4, 50, 58, 62);
            glow.addColorStop(0, `${tile.colors[0]}4d`);
            glow.addColorStop(1, `${tile.colors[1]}00`);
            to.fillStyle = glow;
            to.fillRect(0, 0, 100, 100);
        }
        APP_ICONS[tile.id]?.(to, tile.colors);
        const shine = to.createLinearGradient(0, 0, 0, 46);
        shine.addColorStop(0, 'rgba(255,255,255,0.1)');
        shine.addColorStop(1, 'rgba(255,255,255,0)');
        to.fillStyle = shine;
        to.fillRect(0, 0, 100, 46);
        to.restore();
        strokeBox(
            to,
            { x: 0.5, y: 0.5, w: 99, h: 99 },
            20.6,
            'rgba(255,255,255,0.09)',
            0.8,
        );
    });
    ctx.drawImage(image, x, y, size, size);
};

export const drawPortIcon = (
    ctx: Ctx,
    port: Port,
    x: number,
    y: number,
    size: number,
    scale: number,
) => {
    const image = sprite(`port-${port.id}`, size, size, scale, (to) => {
        to.scale(size / 100, size / 100);
        squircle(to, 0, 0, 100, 100, 21);
        to.save();
        to.clip();
        to.fillStyle = linear(to, BOX, ['#29313c', '#14181f'], 80);
        to.fillRect(0, 0, 100, 100);
        crosshair(to, port.color);
        to.fillStyle = 'rgba(12,15,20,0.92)';
        to.fillRect(0, 36, 100, 28);
        to.fillStyle = port.color;
        to.fillRect(0, 36, 100, 1.6);
        to.fillRect(0, 62.4, 100, 1.6);
        text(to, port.badge, 50, 50.4, {
            size: 23,
            color: '#fff',
            align: 'center',
            max: 88,
        });
        to.restore();
    });
    ctx.drawImage(image, x, y, size, size);
};

// line icons for the bars, toggles and buttons
const GLYPHS: Record<string, (ctx: Ctx, color: string) => void> = {
    home: (ctx, color) =>
        path(
            ctx,
            'M16 48 50 18 84 48V80q0 5-5 5H60V62H40v23H21q-5 0-5-5Z',
            color,
        ),
    apps: (ctx, color) => {
        for (let i = 0; i < 9; i++)
            circle(
                ctx,
                23 + (i % 3) * 27,
                23 + Math.floor(i / 3) * 27,
                9,
                color,
            );
    },
    games: (ctx, color) => {
        path(
            ctx,
            'M30 28h40q18 0 21 26t-7 26q-8 0-17-16H33q-9 16-17 16-10 0-7-26t21-26Z',
            color,
        );
        ctx.globalCompositeOperation = 'destination-out';
        path(ctx, 'M31 38v18M22 47h18', undefined, '#000', 6);
        circle(ctx, 66, 52, 5, '#000');
        circle(ctx, 76, 42, 5, '#000');
        ctx.globalCompositeOperation = 'source-over';
    },
    activity: (ctx, color) =>
        path(ctx, 'M20 84V56M40 84V34M60 84V46M80 84V18', undefined, color, 13),
    settings: (ctx, color) => {
        path(ctx, 'M16 28h68M16 50h68M16 72h68', undefined, color, 7);
        circle(ctx, 64, 28, 11, color);
        circle(ctx, 34, 50, 11, color);
        circle(ctx, 58, 72, 11, color);
    },
    wifi: (ctx, color) => {
        path(
            ctx,
            'M12 42a54 54 0 0 1 76 0M26 57a34 34 0 0 1 48 0',
            undefined,
            color,
            9,
        );
        circle(ctx, 50, 76, 9, color);
    },
    bluetooth: (ctx, color) =>
        path(ctx, 'm28 32 44 36-22 18V14l22 18-44 36', undefined, color, 7),
    theme: (ctx, color) =>
        path(ctx, 'M78 62A34 34 0 1 1 46 16a27 27 0 0 0 32 46Z', color),
    sun: (ctx, color) => {
        circle(ctx, 50, 50, 18, color);
        path(
            ctx,
            'M50 12v10M50 78v10M12 50h10M78 50h10M23 23l7 7M70 70l7 7M77 23l-7 7M30 70l-7 7',
            undefined,
            color,
            7,
        );
    },
    single: (ctx, color) => {
        path(ctx, 'M18 16h64v32H18Z', undefined, color, 8);
        path(ctx, 'M30 60h40v26H30Z', undefined, color, 8);
    },
    muted: (ctx, color) => {
        path(ctx, 'M16 38h16l22-18v60L32 62H16Z', color);
        path(ctx, 'm68 40 20 20M88 40 68 60', undefined, color, 7);
    },
    sound: (ctx, color) => {
        path(ctx, 'M16 38h16l22-18v60L32 62H16Z', color);
        path(ctx, 'M66 38q9 12 0 24M77 28q17 22 0 44', undefined, color, 7);
    },
    rows: (ctx, color) => {
        for (let i = 0; i < 4; i++)
            fillBox(
                ctx,
                {
                    x: 16 + (i % 2) * 38,
                    y: 16 + Math.floor(i / 2) * 38,
                    w: 30,
                    h: 30,
                },
                8,
                color,
            );
    },
    back: (ctx, color) => path(ctx, 'M60 20 30 50l30 30', undefined, color, 11),
    pause: (ctx, color) =>
        path(ctx, 'M34 22v56M66 22v56', undefined, color, 15),
    play: (ctx, color) => path(ctx, 'M32 20 78 50 32 80Z', color, color, 6),
    restart: (ctx, color) => {
        path(ctx, 'M76 36A31 31 0 1 0 81 54', undefined, color, 9);
        path(ctx, 'M80 16v24H56Z', color);
    },
    exit: (ctx, color) =>
        path(ctx, 'm26 26 48 48M74 26 26 74', undefined, color, 11),
    open: (ctx, color) =>
        path(
            ctx,
            'M54 18h28v28M80 20 46 54M70 58v18q0 5-5 5H24q-5 0-5-5V35q0-5 5-5h18',
            undefined,
            color,
            8,
        ),
    source: (ctx, color) =>
        path(
            ctx,
            'M32 28 12 50l20 22M68 28l20 22-20 22M57 18 43 82',
            undefined,
            color,
            8,
        ),
    brightness: (ctx, color) => GLYPHS.sun(ctx, color),
    forget: (ctx, color) =>
        path(
            ctx,
            'M20 28h60M40 28V16h20v12M28 28l4 54h36l4-54M44 42v26M56 42v26',
            undefined,
            color,
            7,
        ),
    backspace: (ctx, color) =>
        path(
            ctx,
            'M34 24h48v52H34L12 50ZM48 40l20 20M68 40 48 60',
            undefined,
            color,
            7,
        ),
    shift: (ctx, color) =>
        path(ctx, 'M50 18 82 52H64v28H36V52H18Z', undefined, color, 7),
    enter: (ctx, color) =>
        path(ctx, 'M80 24v30H22M40 34 20 54l20 20', undefined, color, 9),
};

export const drawGlyph = (
    ctx: Ctx,
    name: string,
    cx: number,
    cy: number,
    size: number,
    color: string,
    scale: number,
) => {
    const image = sprite(`glyph-${name}-${color}`, size, size, scale, (to) => {
        to.scale(size / 100, size / 100);
        GLYPHS[name]?.(to, color);
    });
    ctx.drawImage(image, cx - size / 2, cy - size / 2, size, size);
};

// a face button or a shoulder button in the hints
export const drawKey = (
    ctx: Ctx,
    name: string,
    cx: number,
    cy: number,
    size: number,
    look: Look,
) => {
    const w = name.length > 1 ? size * 1.35 : size;
    const fill = look.dark ? '#5c5f68' : '#b9b2d3';
    fillBox(
        ctx,
        { x: cx - w / 2, y: cy - size / 2, w, h: size },
        name.length > 1 ? size * 0.34 : size / 2,
        fill,
    );
    text(ctx, name, cx, cy + size * 0.02, {
        size: size * 0.56,
        color: look.dark ? '#16171b' : '#fff',
        align: 'center',
    });
    return w;
};

// the consoles drifting behind the home screen
export type ConsoleTile = {
    name: string;
    // its middle and size on the 960 x 540 screen, and how far away it is
    x: number;
    y: number;
    size: number;
    dim: number;
    colors: [string, string];
};

const word = (
    ctx: Ctx,
    label: string,
    size: number,
    fill: CanvasGradient,
    italic = false,
    y = 51,
) => {
    ctx.save();
    ctx.font = `${italic ? 'italic ' : ''}900 ${size}px ${FONT}`;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'alphabetic';
    ctx.fillStyle = fill;
    ctx.fillText(label, 50, y + size * 0.36, 82);
    ctx.restore();
};

const CONSOLES: Record<string, (ctx: Ctx, fill: CanvasGradient) => void> = {
    ds: (ctx, fill) => {
        path(ctx, 'M18 39h13v10H18ZM18 53h13v10H18Z', undefined, fill, 2.6);
        ctx.save();
        ctx.translate(9, 0);
        word(ctx, 'DS', 36, fill, true);
        ctx.restore();
    },
    arcade: (ctx, fill) => {
        circle(ctx, 50, 32, 8.6, fill);
        path(ctx, 'M50 40v20', undefined, fill, 4);
        path(ctx, 'M37 49h26q3 0 4 3l3 14H30l3-14q1-3 4-3Z', fill);
        path(ctx, 'M31 73h38', undefined, fill, 5);
        circle(ctx, 61, 60, 2.6, '#1d1730');
    },
    megadrive: (ctx, fill) => {
        path(
            ctx,
            'M18 62 34 36h7v26h-8V50l-7 12ZM47 36h14q17 0 17 13t-17 13H47Zm8 7v12q12 1 12-6t-12-6Z',
            fill,
        );
        word(ctx, 'MEGA DRIVE', 10.5, fill, true, 71);
    },
    m: (ctx, fill) =>
        path(
            ctx,
            'M22 70 48 34l6 16 24-22-8 42H58l3-18-12 12-6-13-10 19Z',
            fill,
        ),
    switch: (ctx, fill) => {
        path(
            ctx,
            'M46 24v52H36q-14 0-14-14V38q0-14 14-14Z',
            undefined,
            fill,
            5,
        );
        path(ctx, 'M54 22h12q15 0 15 15v26q0 15-15 15H54Z', fill);
        circle(ctx, 35, 40, 5, fill);
        circle(ctx, 67, 54, 5, '#170d16');
    },
    saturn: (ctx, fill) => {
        path(ctx, 'M50 28a22 22 0 1 0 .1 0Z', undefined, fill, 4);
        path(ctx, 'M24 60Q10 66 18 68t36-10 26-19-9-5', undefined, fill, 5);
    },
    gba: (ctx, fill) => word(ctx, 'GBA', 36, fill, true),
    c64: (ctx, fill) => {
        path(ctx, 'M54 30v12a13 13 0 1 0 0 18v13a24 24 0 1 1 0-43Z', fill);
        path(ctx, 'M58 42h20l-9 7.5H58ZM58 52h11l9 7.5H58Z', fill);
    },
    ps2: (ctx, fill) =>
        path(
            ctx,
            'M16 60V50h14V41H16M36 60h12V41h13M67 41h16v9.500H67V60h16',
            undefined,
            fill,
            3.6,
        ),
    snes: (ctx, fill) => word(ctx, 'SNES', 33, fill, true),
    pcengine: (ctx, fill) => {
        word(ctx, 'PC', 22, fill, true, 38);
        word(ctx, 'Engine', 24, fill, true, 56);
        ctx.beginPath();
        ctx.ellipse(50, 53, 37, 14, -0.08, 0, Math.PI * 2);
        ctx.strokeStyle = fill;
        ctx.lineWidth = 2;
        ctx.stroke();
    },
    neogeo: (ctx, fill) => {
        word(ctx, 'NEO', 27, fill, false, 39);
        word(ctx, 'GEO', 27, fill, false, 62);
    },
    gamecube: (ctx, fill) =>
        path(
            ctx,
            'M50 24 72 36v26L50 75 28 62V36Zm0 24 22-12M50 48v27M50 48 28 36M50 36l11 6',
            undefined,
            fill,
            5.5,
        ),
    psp: (ctx, fill) => {
        path(
            ctx,
            'M22 38h56q8 0 8 12t-8 12H22q-8 0-8-12t8-12ZM32 42h36v16H32Z',
            undefined,
            fill,
            3.6,
        );
    },
};

export const drawConsole = (
    ctx: Ctx,
    tile: ConsoleTile,
    look: Look,
    scale: number,
) => {
    const image = sprite(
        `console-${tile.name}-${tile.dim}-${look.dark}`,
        tile.size,
        tile.size,
        scale,
        (to) => {
            to.scale(tile.size / 100, tile.size / 100);
            const area = { x: 1.6, y: 1.6, w: 96.8, h: 96.8 };
            const colors = linear(to, area, tile.colors);
            to.globalAlpha = look.dark ? 1 : 0.94;
            squircle(to, area.x, area.y, area.w, area.h, 5);
            to.save();
            to.clip();
            to.fillStyle = look.dark ? '#0c0c10' : '#ffffff';
            to.fillRect(0, 0, 100, 100);
            // the art behind the logo, only its light and dark
            to.globalAlpha = look.dark ? 0.2 : 0.1;
            for (let i = 0; i < 9; i++) {
                const turn = Math.sin(i * 12.9 + tile.x) * 43758.5;
                const a = turn - Math.floor(turn);
                to.fillStyle = i % 3 ? '#6e7180' : colors;
                to.beginPath();
                to.moveTo(a * 100, (i * 31) % 100);
                to.lineTo(((i * 47) % 100) + 8, a * 120 - 10);
                to.lineTo(((i * 71) % 100) - 12, 60 + a * 50);
                to.fill();
            }
            to.globalAlpha = 1;
            const shade = to.createLinearGradient(0, 0, 0, 100);
            shade.addColorStop(
                0,
                look.dark ? 'rgba(10,10,14,0.2)' : 'rgba(255,255,255,0.1)',
            );
            shade.addColorStop(
                1,
                look.dark ? 'rgba(10,10,14,0.75)' : 'rgba(255,255,255,0.6)',
            );
            to.fillStyle = shade;
            to.fillRect(0, 0, 100, 100);
            CONSOLES[tile.name]?.(to, colors);
            to.restore();
            strokeBox(to, area, 5, colors, 2.6);
            // further away is darker, not see-through
            if (tile.dim) {
                squircle(to, 0, 0, 100, 100, 5);
                to.fillStyle = look.background;
                to.globalAlpha = tile.dim;
                to.fill();
            }
        },
    );
    ctx.drawImage(
        image,
        tile.x - tile.size / 2,
        tile.y - tile.size / 2,
        tile.size,
        tile.size,
    );
};
