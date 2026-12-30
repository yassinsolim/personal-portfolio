import { MESSAGES, NOTIFICATIONS, tileById, PORTS } from './catalog';
import type ThorOs from './ThorOs';
import { FRIENDS_PANEL, NOTIFICATION_LIST, QUICK_PANEL, Rect } from './layout';
import {
    Ctx,
    Look,
    duration,
    fillBox,
    glass,
    linear,
    strokeBox,
    text,
} from './draw';
import { drawAppIcon, drawGlyph, drawPortIcon } from './icons';

// what slides over the top screen: quick settings from the top (R1) and the
// messages from the left (L1)

const ring = (ctx: Ctx, look: Look, area: Rect, radius: number) =>
    strokeBox(ctx, area, radius, look.dark ? '#ffffff' : look.accent, 2.4);

export const drawQuick = (ctx: Ctx, os: ThorOs, look: Look, scale: number) => {
    const { settings } = os;
    glass(ctx, look, QUICK_PANEL, 30);
    text(ctx, 'Quick Settings', 86, 54, { size: 20, color: look.text });
    const toggles: Record<
        string,
        { glyph: string; title: string; state: string; on: boolean }
    > = {
        wifi: {
            glyph: 'wifi',
            title: 'Wi-Fi',
            state: settings.wifi ? 'On' : 'Off',
            on: settings.wifi,
        },
        bluetooth: {
            glyph: 'bluetooth',
            title: 'Bluetooth',
            state: settings.bluetooth ? 'On' : 'Off',
            on: settings.bluetooth,
        },
        theme: {
            glyph: settings.theme === 'cocoon' ? 'theme' : 'sun',
            title: 'Theme',
            state: settings.theme === 'cocoon' ? 'OLED Dark' : 'iiSU Light',
            on: settings.theme === 'iisu',
        },
        single: {
            glyph: 'single',
            title: 'Screens',
            state: settings.single ? 'Top only' : 'Dual',
            on: !settings.single,
        },
        muted: {
            glyph: settings.muted ? 'muted' : 'sound',
            title: 'Sound',
            state: settings.muted ? 'Muted' : 'On',
            on: !settings.muted,
        },
        rows: {
            glyph: 'rows',
            title: 'Home rows',
            state: String(settings.rows),
            on: settings.rows === 3,
        },
    };
    for (const target of os.panelTargets()) {
        const focused = os.panelFocus === target.id;
        const [kind, name] = target.id.split(':');
        if (kind === 'set') {
            const { glyph, title, state, on } = toggles[name];
            fillBox(ctx, target, 20, on ? look.cardOn : look.card);
            const ink = on ? '#fff' : look.text;
            drawGlyph(ctx, glyph, target.x + 25, target.y + 27, 24, ink, scale);
            text(ctx, title, target.x + 14, target.y + 58, {
                size: 13.5,
                color: ink,
                max: 100,
            });
            text(ctx, state, target.x + 14, target.y + 75, {
                size: 11.5,
                color: on ? 'rgba(255,255,255,0.8)' : look.muted,
                max: 100,
            });
            if (focused) ring(ctx, look, target, 20);
        } else if (kind === 'slide') {
            const value = settings[name as 'brightness' | 'volume'];
            fillBox(ctx, target, 20, look.card);
            drawGlyph(
                ctx,
                name === 'volume'
                    ? settings.muted
                        ? 'muted'
                        : 'sound'
                    : 'sun',
                target.x + 30,
                target.y + 26,
                21,
                look.text,
                scale,
            );
            text(
                ctx,
                name === 'volume' ? 'Volume' : 'Brightness',
                target.x + 48,
                target.y + 26,
                { size: 13.5, color: look.text },
            );
            text(
                ctx,
                `${Math.round(value * 100)}%`,
                target.x + target.w - 24,
                target.y + 26,
                { size: 13, color: look.muted, align: 'right' },
            );
            const track = {
                x: target.x + 24,
                y: target.y + 50,
                w: target.w - 48,
                h: 14,
            };
            fillBox(
                ctx,
                track,
                7,
                look.dark ? 'rgba(255,255,255,0.14)' : 'rgba(80,50,190,0.16)',
            );
            fillBox(
                ctx,
                { ...track, w: Math.max(14, track.w * value) },
                7,
                look.cardOn,
            );
            fillBox(
                ctx,
                {
                    x: track.x + track.w * value - 11,
                    y: track.y - 4,
                    w: 22,
                    h: 22,
                },
                11,
                '#fff',
            );
            if (focused) ring(ctx, look, target, 20);
        } else if (kind === 'panel') {
            fillBox(ctx, target, 19, look.card);
            text(ctx, 'Clear all', target.x + 50, target.y + 19.5, {
                size: 12.5,
                color: look.text,
                align: 'center',
            });
            if (focused) ring(ctx, look, target, 19);
        }
    }
    text(
        ctx,
        os.unread ? `Notifications (${os.unread})` : 'Notifications',
        NOTIFICATION_LIST.x + 4,
        54,
        { size: 16, color: look.text },
    );
    if (os.cleared) {
        text(
            ctx,
            'All caught up',
            NOTIFICATION_LIST.x + NOTIFICATION_LIST.w / 2,
            270,
            { size: 15, color: look.muted, align: 'center' },
        );
        return;
    }
    ctx.save();
    ctx.beginPath();
    ctx.rect(
        NOTIFICATION_LIST.x - 4,
        NOTIFICATION_LIST.y - 3,
        NOTIFICATION_LIST.w + 8,
        NOTIFICATION_LIST.h + 6,
    );
    ctx.clip();
    for (const target of os.panelTargets()) {
        const index = /^note:(\d+)/.exec(target.id)?.[1];
        if (
            index === undefined ||
            target.y > NOTIFICATION_LIST.y + NOTIFICATION_LIST.h ||
            target.y + target.h < NOTIFICATION_LIST.y
        )
            continue;
        const item = NOTIFICATIONS[Number(index)];
        fillBox(ctx, target, 15, look.card);
        const port = PORTS.find((entry) => entry.id === item.port);
        const tile = tileById(item.tile);
        if (port)
            drawPortIcon(ctx, port, target.x + 8, target.y + 8, 38, scale);
        else if (tile)
            drawAppIcon(ctx, tile, target.x + 8, target.y + 8, 38, scale);
        text(ctx, item.title, target.x + 57, target.y + 19, {
            size: 13.5,
            color: look.text,
            max: 300,
        });
        text(ctx, item.text, target.x + 57, target.y + 37, {
            size: 11.5,
            color: look.muted,
            max: 306,
            weight: 700,
        });
        if (os.panelFocus === target.id) ring(ctx, look, target, 15);
    }
    ctx.restore();
};

export const drawFriends = (
    ctx: Ctx,
    os: ThorOs,
    look: Look,
    scale: number,
) => {
    glass(ctx, look, FRIENDS_PANEL, 30);
    text(ctx, 'Messages', 46, 54, { size: 20, color: look.text });
    text(ctx, 'from my other projects', 146, 56, {
        size: 12,
        color: look.muted,
        weight: 700,
    });
    for (const target of os.panelTargets()) {
        const item = MESSAGES[Number(target.id.split(':')[1])];
        if (!item) continue;
        fillBox(ctx, target, 17, look.card);
        const tile = tileById(item.tile);
        if (tile) drawAppIcon(ctx, tile, target.x + 9, target.y + 9, 42, scale);
        text(ctx, item.title, target.x + 62, target.y + 21, {
            size: 14,
            color: look.text,
        });
        text(ctx, item.text, target.x + 62, target.y + 41, {
            size: 12,
            color: look.muted,
            max: 312,
            weight: 700,
        });
        if (os.panelFocus === target.id) ring(ctx, look, target, 17);
    }
    text(ctx, 'Activity', 46, 366, { size: 16, color: look.text });
    const recent = os.log.slice(0, 3);
    if (!recent.length)
        text(ctx, 'Nothing opened yet', 46, 394, {
            size: 12.5,
            color: look.muted,
            weight: 700,
        });
    recent.forEach((id, i) => {
        const tile = tileById(id);
        if (!tile) return;
        const y = 382 + i * 40;
        drawAppIcon(ctx, tile, 44, y, 32, scale);
        text(ctx, tile.title, 88, y + 16, {
            size: 13,
            color: look.text,
            max: 220,
        });
        text(ctx, duration(os.usage[id].seconds), 416, y + 16, {
            size: 12,
            color: look.muted,
            align: 'right',
        });
    });
    fillBox(
        ctx,
        { x: 44, y: 503, w: 372, h: 1.5 },
        1,
        linear(
            ctx,
            FRIENDS_PANEL,
            [
                'rgba(120,120,160,0)',
                'rgba(120,120,160,0.4)',
                'rgba(120,120,160,0)',
            ],
            0,
        ),
    );
};
