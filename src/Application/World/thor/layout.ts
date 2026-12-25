import {
    APP_TILES,
    DOCK,
    GAME_TILES,
    MESSAGES,
    NOTIFICATIONS,
    PORTS,
    TILES,
} from './catalog';
import type { View } from './catalog';
import { CALCULATOR_KEYS } from './apps/calculator';
import { KEYBOARD, KEY_WIDTH } from './apps/keyboard';

// where everything that can be pressed is, in each screen's own pixels: half
// the thor's real ones. drawing, touch and the d-pad all read these rects

export const TOP = { w: 960, h: 540 };
export const BOTTOM = { w: 620, h: 540 };

export type Rect = { x: number; y: number; w: number; h: number };
export type Target = Rect & { id: string };
export type Direction = 'up' | 'down' | 'left' | 'right';

const rect = (
    id: string,
    x: number,
    y: number,
    w: number,
    h: number,
): Target => ({ id, x, y, w, h });

// the part of the bottom screen that scrolls
export const PAGE: Rect = { x: 0, y: 70, w: BOTTOM.w, h: 370 };
const DOCK_STEP = 78;
export const DOCK_BAR: Rect = {
    x: (BOTTOM.w - DOCK.length * DOCK_STEP) / 2 - 8,
    y: 450,
    w: DOCK.length * DOCK_STEP + 16,
    h: 80,
};

export const SETTINGS_ROWS: [string, string][] = [
    ['theme', 'Theme'],
    ['single', 'Screens'],
    ['rows', 'Home rows'],
    ['brightness', 'Brightness'],
    ['muted', 'Sound'],
    ['wifi', 'Wi-Fi'],
    ['bluetooth', 'Bluetooth'],
    ['forget', 'Clear play log'],
];

export const TERMINAL_CHIPS = [
    'neofetch',
    'uname -a',
    'getprop',
    'ls',
    'pm list packages',
];
export const NOTES_CHIPS = ['New page'];

// the big direction pad and the four buttons of the game view
export const PAD_CENTER = { x: 150, y: 280, r: 112 };
export const BUTTON_CENTER = { x: 470, y: 280, r: 44, reach: 68 };

export const gridTile = (rows: number) =>
    rows === 3 ? { size: 106, gap: 13 } : { size: 164, gap: 18 };

export type LayoutState = {
    view: View;
    rows: number;
    scroll: number;
    // the shell's play log, most played first
    log: string[];
    hasRepo: boolean;
};

const grid = (ids: string[], rows: number, scroll: number) => {
    const { size, gap } = gridTile(rows);
    const top = PAGE.y + (PAGE.h - rows * size - (rows - 1) * gap) / 2;
    return ids.map((id, i) =>
        rect(
            `tile:${id}`,
            24 + Math.floor(i / rows) * (size + gap) - scroll,
            top + (i % rows) * (size + gap),
            size,
            size,
        ),
    );
};

const list = (ids: string[], height: number, scroll: number) =>
    ids.map((id, i) =>
        rect(
            id,
            20,
            PAGE.y + 6 + i * (height + 8) - scroll,
            BOTTOM.w - 40,
            height,
        ),
    );

const keyboard = () => {
    const unit = 57;
    const height = 54;
    return KEYBOARD.flatMap((keys, row) => {
        const total = keys.reduce((sum, key) => sum + (KEY_WIDTH[key] || 1), 0);
        let x = (BOTTOM.w - total * unit) / 2;
        return keys.map((key) => {
            const w = (KEY_WIDTH[key] || 1) * unit;
            const target = rect(
                `key:${key}`,
                x + 3,
                150 + row * (height + 4),
                w - 6,
                height - 2,
            );
            x += w;
            return target;
        });
    });
};

const chips = (names: string[]) => {
    let x = 20;
    return names.map((name) => {
        const w = 26 + name.length * 9.5;
        const target = rect(`chip:${name}`, x, 84, w, 44);
        x += w + 8;
        return target;
    });
};

const page = (state: LayoutState): Target[] => {
    const { view, rows, scroll } = state;
    switch (view) {
        case 'home':
            return grid(
                TILES.map((tile) => tile.id),
                rows,
                scroll,
            );
        case 'games':
            return grid(
                GAME_TILES.map((tile) => tile.id),
                rows,
                scroll,
            );
        case 'apps':
            return APP_TILES.map((tile, i) =>
                rect(
                    `tile:${tile.id}`,
                    22 + (i % 4) * 144,
                    PAGE.y + 6 + Math.floor(i / 4) * 126 - scroll,
                    144,
                    120,
                ),
            );
        case 'activity':
            return list(
                state.log.map((id) => `log:${id}`),
                62,
                scroll,
            );
        case 'settings':
            return list(
                SETTINGS_ROWS.map(([id]) => `set:${id}`),
                58,
                scroll,
            );
        case 'calculator':
            return CALCULATOR_KEYS.flatMap((keys, row) =>
                keys.map((key, column) =>
                    rect(
                        `calc:${key}`,
                        34 + column * 139,
                        78 + row * 72,
                        131,
                        64,
                    ),
                ),
            );
        case 'notes':
            return [...chips(NOTES_CHIPS), ...keyboard()];
        case 'terminal':
            return [...chips(TERMINAL_CHIPS), ...keyboard()];
        case 'project': {
            const buttons = ['act:open'];
            if (state.hasRepo) buttons.push('act:source');
            const w =
                (BOTTOM.w - 40 - (buttons.length - 1) * 14) / buttons.length;
            return buttons.map((id, i) =>
                rect(id, 20 + i * (w + 14), 356, w, 72),
            );
        }
        case 'ports':
            return PORTS.map((port, i) =>
                rect(
                    `port:${port.id}`,
                    82 + (i % 3) * 156,
                    76 + Math.floor(i / 3) * 122,
                    144,
                    114,
                ),
            );
        case 'game': {
            const { x, y, r, reach } = BUTTON_CENTER;
            const button = (id: string, dx: number, dy: number) =>
                rect(
                    `pad:${id}`,
                    x + dx * reach - r,
                    y + dy * reach - r,
                    r * 2,
                    r * 2,
                );
            const { x: px, y: py, r: pr } = PAD_CENTER;
            return [
                rect('pad:direction', px - pr, py - pr, pr * 2, pr * 2),
                button('a', 1, 0),
                button('b', 0, 1),
                button('x', 0, -1),
                button('y', -1, 0),
                rect('game:pause', 20, 456, 184, 66),
                rect('game:restart', 218, 456, 184, 66),
                rect('game:exit', 416, 456, 184, 66),
            ];
        }
    }
};

export const bottomTargets = (state: LayoutState): Target[] => {
    const targets = page(state);
    if (state.view === 'game') return targets;
    if (state.view !== 'home') targets.push(rect('nav:back', 14, 12, 50, 46));
    if (state.view === 'home' || state.view === 'games')
        targets.push(rect('nav:rows', 556, 12, 50, 46));
    if (state.view === 'ports')
        targets.push(rect('act:port', 446, 12, 160, 46));
    DOCK.forEach((item, i) =>
        targets.push(
            rect(
                `dock:${item.view}`,
                DOCK_BAR.x + 8 + i * DOCK_STEP + 5,
                DOCK_BAR.y + 6,
                68,
                68,
            ),
        ),
    );
    return targets;
};

export const inPage = (id: string) => /^(tile|log|set):/.test(id);
export const scrollsSideways = (view: View) =>
    view === 'home' || view === 'games';

// how far a view can scroll
export const scrollLimit = (state: LayoutState) => {
    const targets = page({ ...state, scroll: 0 }).filter((target) =>
        inPage(target.id),
    );
    if (!targets.length) return 0;
    const end = scrollsSideways(state.view)
        ? Math.max(...targets.map((target) => target.x + target.w)) +
          24 -
          PAGE.w
        : Math.max(...targets.map((target) => target.y + target.h)) +
          8 -
          PAGE.y -
          PAGE.h;
    return Math.max(0, end);
};

// the top screen
export const LEFT_PILL: Rect = { x: 20, y: 12, w: 168, h: 54 };
export const RIGHT_PILL: Rect = { x: 702, y: 12, w: 238, h: 54 };
export const HERO: Rect = { x: 330, y: 74, w: 300, h: 300 };

export const QUICK_PANEL: Rect = { x: 60, y: 22, w: 840, h: 496 };
export const NOTIFICATION_LIST: Rect = { x: 500, y: 82, w: 376, h: 416 };
export const FRIENDS_PANEL: Rect = { x: 20, y: 22, w: 420, h: 496 };
export const QUICK_TOGGLES = [
    'wifi',
    'bluetooth',
    'theme',
    'single',
    'muted',
    'rows',
] as const;

export const panelTargets = (
    panel: 'quick' | 'friends',
    cleared: boolean,
    scroll: number,
): Target[] => {
    if (panel === 'friends') {
        return MESSAGES.map((_, i) =>
            rect(`message:${i}`, 36, 82 + i * 66, 388, 60),
        );
    }
    const targets = QUICK_TOGGLES.map((id, i) =>
        rect(
            `set:${id}`,
            84 + (i % 3) * 132,
            82 + Math.floor(i / 3) * 100,
            124,
            92,
        ),
    );
    targets.push(
        rect('slide:brightness', 84, 296, 388, 86),
        rect('slide:volume', 84, 394, 388, 86),
    );
    if (!cleared) {
        targets.push(rect('panel:clear', 776, 34, 100, 38));
        NOTIFICATIONS.forEach((_, i) =>
            targets.push(
                rect(
                    `note:${i}`,
                    NOTIFICATION_LIST.x,
                    NOTIFICATION_LIST.y + i * 60 - scroll,
                    376,
                    54,
                ),
            ),
        );
    }
    return targets;
};

// with one screen in use the top one shows both, side by side
export const SINGLE_TOP: Rect = { x: 14, y: 128, w: 505, h: 284 };
export const SINGLE_BOTTOM: Rect = { x: 532, y: 88, w: 418, h: 364 };

export const contains = (area: Rect, x: number, y: number) =>
    x >= area.x && y >= area.y && x <= area.x + area.w && y <= area.y + area.h;

// the next target in a direction: straight ahead first, then near
export const nextTarget = (
    targets: Target[],
    from: Target,
    direction: Direction,
) => {
    const sideways = direction === 'left' || direction === 'right';
    const sign = direction === 'right' || direction === 'down' ? 1 : -1;
    let best: Target | null = null;
    let bestCost = Infinity;
    for (const target of targets) {
        if (target.id === from.id) continue;
        const dx = target.x + target.w / 2 - from.x - from.w / 2;
        const dy = target.y + target.h / 2 - from.y - from.h / 2;
        const ahead = (sideways ? dx : dy) * sign;
        const aside = Math.abs(sideways ? dy : dx);
        const span = sideways
            ? (from.h + target.h) / 2
            : (from.w + target.w) / 2;
        const lined = aside < span * 0.75;
        // left and right stay in their row, up and down may move across
        if (ahead < 6 || (sideways && !lined)) continue;
        const cost = ahead + aside * (lined ? 0.5 : 2);
        if (cost < bestCost) {
            best = target;
            bestCost = cost;
        }
    }
    return best;
};
