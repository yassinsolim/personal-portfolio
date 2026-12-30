// High-level quick graphics presets (Low / Medium / High / Ultra / Auto),
// manual resolution scale override, and FPS HUD counter persistence.
import type { GraphicsOption } from './graphicsOptions';

export type QuickQualityPreset = 'auto' | 'low' | 'medium' | 'high' | 'ultra';
export type RenderMode = 'auto' | 'quality' | 'performance';

export type QuickQualityConfig = {
    renderMode: RenderMode;
    off: GraphicsOption[];
};

export const QUICK_QUALITY_PRESETS: Record<QuickQualityPreset, QuickQualityConfig> = {
    auto: {
        renderMode: 'auto',
        off: [],
    },
    low: {
        renderMode: 'performance',
        off: ['post', 'bloom', 'streaks', 'aberration', 'grain', 'shadows', 'trees', 'sky'],
    },
    medium: {
        renderMode: 'auto',
        off: ['bloom', 'streaks', 'aberration', 'grain'],
    },
    high: {
        renderMode: 'auto',
        off: [],
    },
    ultra: {
        renderMode: 'quality',
        off: [],
    },
};

export const RESOLUTION_SCALE_MIN = 0.5;
export const RESOLUTION_SCALE_MAX = 1.5;

const PRESET_KEY = 'yassinverse:quickQuality:v1';
const SCALE_KEY = 'yassinverse:resolutionScale:v1';
const FPS_KEY = 'yassinverse:showFps:v1';

export const clampResolutionScale = (value: number) =>
    Math.round(
        Math.min(RESOLUTION_SCALE_MAX, Math.max(RESOLUTION_SCALE_MIN, value)) * 20
    ) / 20;

export const inferQuickQuality = (
    renderMode: RenderMode,
    off: readonly GraphicsOption[]
): QuickQualityPreset => {
    if (renderMode === 'performance') return 'low';
    if (renderMode === 'quality' && off.length === 0) return 'ultra';
    if (
        off.includes('bloom') &&
        off.includes('streaks') &&
        !off.includes('shadows') &&
        !off.includes('post')
    ) {
        return 'medium';
    }
    if (renderMode === 'auto' && off.length === 0) return 'auto';
    return renderMode === 'quality' ? 'ultra' : 'high';
};

export const readQuickQuality = (
    fallbackRenderMode: RenderMode,
    fallbackOff: readonly GraphicsOption[]
): QuickQualityPreset => {
    try {
        const stored = window.localStorage.getItem(PRESET_KEY);
        if (
            stored === 'auto' ||
            stored === 'low' ||
            stored === 'medium' ||
            stored === 'high' ||
            stored === 'ultra'
        ) {
            return stored;
        }
    } catch {
        // fall back to inferred preset
    }
    return inferQuickQuality(fallbackRenderMode, fallbackOff);
};

export const writeQuickQuality = (preset: QuickQualityPreset) => {
    try {
        window.localStorage.setItem(PRESET_KEY, preset);
    } catch {
        // non-fatal
    }
};

export const readResolutionScale = (): number | null => {
    try {
        const raw = window.localStorage.getItem(SCALE_KEY);
        if (!raw || raw === 'auto') return null;
        const parsed = Number(raw);
        return Number.isFinite(parsed) ? clampResolutionScale(parsed) : null;
    } catch {
        return null;
    }
};

export const writeResolutionScale = (scale: number | null) => {
    try {
        if (scale === null) window.localStorage.removeItem(SCALE_KEY);
        else window.localStorage.setItem(SCALE_KEY, String(clampResolutionScale(scale)));
    } catch {
        // non-fatal
    }
};

export const readShowFps = (): boolean => {
    try {
        return window.localStorage.getItem(FPS_KEY) === '1';
    } catch {
        return false;
    }
};

export const writeShowFps = (show: boolean) => {
    try {
        window.localStorage.setItem(FPS_KEY, show ? '1' : '0');
    } catch {
        // non-fatal
    }
};
