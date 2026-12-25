// pure action metadata, rgb presets and car-cycling helpers for the desk
// flipper's interactive room reactions. kept free of three.js and dom so
// unit tests can exercise every mapping directly.

export type FlipperActionKind = 'subghz' | 'infrared' | 'badusb' | 'nfc' | 'gpio';

export type GlanceTarget = 'car' | 'room' | 'terminal';

export type FlipperActionEvent = {
    kind: FlipperActionKind;
    action: string;
};

export type ActionSpec = {
    badge: string;
    color: number;
    glance: GlanceTarget;
    glanceMs: number;
    summary: string;
};

export type RgbPreset = {
    name: string;
    hex: number;
    party?: boolean;
};

export const RGB_PRESETS: readonly RgbPreset[] = [
    { name: 'Ice Blue', hex: 0xbcd4ec },
    { name: 'Flipper Orange', hex: 0xff8a16 },
    { name: 'Cyber Purple', hex: 0xb05cff },
    { name: 'Matrix Green', hex: 0x39ff88 },
    { name: 'Racing Red', hex: 0xff2b3a },
    { name: 'Arctic Cyan', hex: 0x38e8ff },
    { name: 'Party Rainbow', hex: 0xff8a16, party: true },
];

export const ACTION_SPECS: Record<string, ActionSpec> = {
    'subghz:car_unlock': {
        badge: '433.92 MHz',
        color: 0xff8a16,
        glance: 'car',
        glanceMs: 3000,
        summary: 'Car unlocked',
    },
    'subghz:car_lock': {
        badge: '433.92 MHz',
        color: 0x4ca3ff,
        glance: 'car',
        glanceMs: 2400,
        summary: 'Car locked',
    },
    'subghz:car_start': {
        badge: '433.92 MHz',
        color: 0x39ff88,
        glance: 'car',
        glanceMs: 3800,
        summary: 'Remote engine start',
    },
    'subghz:car_panic': {
        badge: '433.92 MHz',
        color: 0xff3b30,
        glance: 'car',
        glanceMs: 4200,
        summary: 'Car alarm triggered',
    },
    'subghz:car_lights': {
        badge: '433.92 MHz',
        color: 0xeaf4ff,
        glance: 'car',
        glanceMs: 2400,
        summary: 'Headlights toggled',
    },
    'subghz:car_next': {
        badge: '433.92 MHz',
        color: 0x38e8ff,
        glance: 'car',
        glanceMs: 3000,
        summary: 'Swapped parked car',
    },
    'infrared:room_dim': {
        badge: 'IR 38 kHz',
        color: 0xffc65c,
        glance: 'room',
        glanceMs: 2600,
        summary: 'Toggled garage lights',
    },
    'infrared:led_cycle': {
        badge: 'IR 38 kHz',
        color: 0xd966ff,
        glance: 'room',
        glanceMs: 2400,
        summary: 'Cycled PC RGB strip',
    },
    'infrared:led_party': {
        badge: 'IR 38 kHz',
        color: 0x38e8ff,
        glance: 'room',
        glanceMs: 3000,
        summary: 'Toggled RGB party mode',
    },
    'infrared:screens_toggle': {
        badge: 'TV-B-Gone',
        color: 0xff2e7a,
        glance: 'room',
        glanceMs: 3200,
        summary: 'Blasted monitors power',
    },
    'badusb:garage': {
        badge: 'Bad USB',
        color: 0x39ff88,
        glance: 'terminal',
        glanceMs: 4200,
        summary: 'Injected garage_hack.txt',
    },
    'badusb:dolphin': {
        badge: 'Bad USB',
        color: 0x38e8ff,
        glance: 'terminal',
        glanceMs: 3600,
        summary: 'Injected dolphin.txt',
    },
    'badusb:disco': {
        badge: 'Bad USB',
        color: 0xff4fd8,
        glance: 'room',
        glanceMs: 4200,
        summary: 'Injected disco_mode.txt',
    },
    'nfc:vip_welcome': {
        badge: 'NFC 13.56 MHz',
        color: 0x38e8ff,
        glance: 'car',
        glanceMs: 3200,
        summary: 'VIP garage keycard accepted',
    },
    'nfc:vip_start': {
        badge: 'NFC 13.56 MHz',
        color: 0x39ff88,
        glance: 'car',
        glanceMs: 3800,
        summary: 'NFC keyless ignition',
    },
    'gpio:horn': {
        badge: 'GPIO 5V',
        color: 0xffd036,
        glance: 'car',
        glanceMs: 2400,
        summary: 'Pulsed car horn relay',
    },
    'gpio:wave': {
        badge: 'GPIO 5V',
        color: 0xff8a16,
        glance: 'car',
        glanceMs: 2600,
        summary: 'Fired 5V antenna burst',
    },
};

export function lookupActionSpec(kind: string, action: string): ActionSpec | null {
    return ACTION_SPECS[`${kind}:${action}`] || null;
}

export function pickNextCarId(ids: readonly string[], currentId: string): string | null {
    if (!ids.length) return null;
    const index = ids.indexOf(currentId);
    return ids[(index + 1 + ids.length) % ids.length];
}

export function nextRgbPresetIndex(currentIndex: number): number {
    return (currentIndex + 1) % RGB_PRESETS.length;
}

export const BADUSB_SCRIPTS: Record<string, readonly { text: string; kind?: 'info' | 'ok' | 'warn' | 'dim' }[]> = {
    garage: [
        { text: 'REM Flipper Zero BadUSB -> garage_hack.txt', kind: 'dim' },
        { text: '$ subghz-tx --freq 433.92M --code 0xA17F2B9E --unlock', kind: 'info' },
        { text: '[ok] rolling code accepted -> doors unlocked, ignition primed', kind: 'ok' },
    ],
    dolphin: [
        { text: 'REM Flipper Zero BadUSB -> dolphin.txt', kind: 'dim' },
        { text: '        .--.   ', kind: 'ok' },
        { text: '   ___ /  o \\__   FLIPPER WAS HERE', kind: 'ok' },
        { text: '  /   \\\\____  /   (hi from the desk)', kind: 'ok' },
        { text: '  \\___/    \\_/    try Sub-GHz -> Remote Start', kind: 'dim' },
    ],
    disco: [
        { text: 'REM Flipper Zero BadUSB -> disco_mode.txt', kind: 'dim' },
        { text: '$ roomctl --lights dim --rgb party --car hazards', kind: 'info' },
        { text: '[ok] garage party mode engaged', kind: 'ok' },
    ],
};
