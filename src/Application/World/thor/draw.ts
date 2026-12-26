import type { Theme } from './ThorOs';
import type { Rect } from './layout';

// what both screens draw with: the two themes, squircles, pills and text

export type Ctx = CanvasRenderingContext2D;

export type Look = {
    dark: boolean;
    background: string;
    dot: string;
    glass: string;
    glassEdge: string;
    card: string;
    cardOn: string;
    text: string;
    muted: string;
    accent: string;
    shadow: string;
};

export const LOOKS: Record<Theme, Look> = {
    cocoon: {
        dark: true,
        background: '#05060a',
        dot: 'rgba(255,255,255,0.11)',
        glass: 'rgba(19,19,22,0.95)',
        glassEdge: 'rgba(255,255,255,0.06)',
        card: 'rgba(255,255,255,0.07)',
        cardOn: '#4f8dff',
        text: '#ffffff',
        muted: '#a4a8b5',
        accent: '#6aa3ff',
        shadow: 'rgba(0,0,0,0.6)',
    },
    iisu: {
        dark: false,
        background: '#f5f3fd',
        dot: 'rgba(104,72,214,0.16)',
        glass: 'rgba(255,255,255,0.95)',
        glassEdge: 'rgba(110,80,220,0.14)',
        card: 'rgba(112,80,224,0.09)',
        cardOn: '#7447f5',
        text: '#1c1631',
        muted: '#6d6588',
        accent: '#7447f5',
        shadow: 'rgba(74,48,160,0.26)',
    },
};

export const FONT = '"Thor Nunito", "Nunito", system-ui, sans-serif';
export const MONO =
    'ui-monospace, "SF Mono", Menlo, Consolas, "Roboto Mono", monospace';

export const createCanvas = (w: number, h: number) => {
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(w));
    canvas.height = Math.max(1, Math.round(h));
    return canvas;
};

// a rounded rect whose corners start early and ease in, the launcher's shape
export const squircle = (
    ctx: Ctx,
    x: number,
    y: number,
    w: number,
    h: number,
    radius: number,
) => {
    // asked for a full round end: a circle or a plain pill
    if (radius >= Math.min(w, h) / 2 - 0.01) {
        const half = Math.min(w, h) / 2;
        ctx.beginPath();
        ctx.moveTo(x + half, y);
        ctx.arcTo(x + w, y, x + w, y + h, half);
        ctx.arcTo(x + w, y + h, x, y + h, half);
        ctx.arcTo(x, y + h, x, y, half);
        ctx.arcTo(x, y, x + w, y, half);
        ctx.closePath();
        return;
    }
    const r = Math.min(radius * 1.25, w / 2, h / 2);
    const c = r * 0.26;
    ctx.beginPath();
    ctx.moveTo(x + r, y);
    ctx.lineTo(x + w - r, y);
    ctx.bezierCurveTo(x + w - c, y, x + w, y + c, x + w, y + r);
    ctx.lineTo(x + w, y + h - r);
    ctx.bezierCurveTo(x + w, y + h - c, x + w - c, y + h, x + w - r, y + h);
    ctx.lineTo(x + r, y + h);
    ctx.bezierCurveTo(x + c, y + h, x, y + h - c, x, y + h - r);
    ctx.lineTo(x, y + r);
    ctx.bezierCurveTo(x, y + c, x + c, y, x + r, y);
    ctx.closePath();
};

export const fillBox = (
    ctx: Ctx,
    { x, y, w, h }: Rect,
    radius: number,
    fill: string | CanvasGradient,
) => {
    squircle(ctx, x, y, w, h, radius);
    ctx.fillStyle = fill;
    ctx.fill();
};

export const strokeBox = (
    ctx: Ctx,
    { x, y, w, h }: Rect,
    radius: number,
    stroke: string | CanvasGradient,
    width: number,
) => {
    squircle(ctx, x, y, w, h, radius);
    ctx.strokeStyle = stroke;
    ctx.lineWidth = width;
    ctx.stroke();
};

// a canvas blurs its shadows in its own pixels, whatever it is scaled to. so
// they keep one size on the glass, each screen says how far it is from full
let shadowScale = 1;
export const setShadowScale = (scale: number) => (shadowScale = scale);

export const dropShadow = (
    ctx: Ctx,
    look: Look,
    blur: number,
    down: number,
) => {
    ctx.shadowColor = look.shadow;
    ctx.shadowBlur = blur * shadowScale;
    ctx.shadowOffsetY = down * shadowScale;
};

// the dark (or white) panel everything floats on
export const glass = (ctx: Ctx, look: Look, area: Rect, radius: number) => {
    ctx.save();
    dropShadow(ctx, look, 18, 4);
    fillBox(ctx, area, radius, look.glass);
    ctx.restore();
    strokeBox(ctx, area, radius, look.glassEdge, 1);
};

export const linear = (
    ctx: Ctx,
    area: Rect,
    colors: readonly string[],
    angle = 45,
) => {
    const turn = (angle * Math.PI) / 180;
    const cx = area.x + area.w / 2;
    const cy = area.y + area.h / 2;
    const dx = (Math.cos(turn) * area.w) / 2;
    const dy = (Math.sin(turn) * area.h) / 2;
    const gradient = ctx.createLinearGradient(
        cx - dx,
        cy - dy,
        cx + dx,
        cy + dy,
    );
    colors.forEach((color, i) =>
        gradient.addColorStop(i / Math.max(1, colors.length - 1), color),
    );
    return gradient;
};

export type TextStyle = {
    size: number;
    color: string | CanvasGradient;
    align?: CanvasTextAlign;
    // shrink to this width
    max?: number;
    weight?: number;
    font?: string;
};

// one line, y is its middle. shrinks a little to fit, then cuts it off
export const text = (
    ctx: Ctx,
    line: string,
    x: number,
    y: number,
    style: TextStyle,
) => {
    const {
        color,
        align = 'left',
        max = Infinity,
        weight = 800,
        font = FONT,
    } = style;
    let { size } = style;
    const set = () => {
        ctx.font = `${weight} ${size}px ${font}`;
    };
    set();
    let shown = line;
    let width = ctx.measureText(shown).width;
    if (width > max) {
        size *= Math.max(0.8, max / width);
        set();
        while (
            (width = ctx.measureText(shown).width) > max &&
            shown.length > 1
        ) {
            shown = `${shown.replace(/…$/, '').slice(0, -1)}…`;
        }
    }
    ctx.fillStyle = color;
    ctx.textAlign = align;
    ctx.textBaseline = 'alphabetic';
    ctx.fillText(shown, x, y + size * 0.35);
    return width;
};

export const wrap = (
    ctx: Ctx,
    line: string,
    max: number,
    size: number,
    weight = 700,
    font = FONT,
) => {
    ctx.font = `${weight} ${size}px ${font}`;
    const lines: string[] = [];
    let current = '';
    for (const word of line.split(' ')) {
        const next = current ? `${current} ${word}` : word;
        if (ctx.measureText(next).width > max && current) {
            lines.push(current);
            current = word;
        } else current = next;
    }
    lines.push(current);
    return lines;
};

export const paragraph = (
    ctx: Ctx,
    line: string,
    x: number,
    y: number,
    max: number,
    style: {
        size: number;
        color: string;
        lines?: number;
        weight?: number;
        leading?: number;
    },
) => {
    const { size, color, lines = 9, weight = 700, leading = 1.4 } = style;
    const wrapped = wrap(ctx, line, max, size, weight);
    const shown = wrapped.slice(0, lines);
    if (wrapped.length > lines) shown[lines - 1] += '…';
    shown.forEach((row, i) =>
        text(ctx, row, x, y + i * size * leading, { size, color, weight, max }),
    );
    return y + shown.length * size * leading;
};

// pictures that don't change are drawn once
const sprites = new Map<string, HTMLCanvasElement>();

export const sprite = (
    key: string,
    w: number,
    h: number,
    scale: number,
    paint: (ctx: Ctx) => void,
) => {
    const name = `${key}@${Math.round(w)}x${Math.round(h)}@${scale}`;
    let canvas = sprites.get(name);
    if (!canvas) {
        canvas = createCanvas(w * scale, h * scale);
        const ctx = canvas.getContext('2d') as Ctx;
        ctx.scale(canvas.width / w, canvas.height / h);
        paint(ctx);
        sprites.set(name, canvas);
    }
    return canvas;
};

// the font came in after something was drawn
export const forgetSprites = () => sprites.clear();

export const duration = (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    if (minutes < 1) return `${Math.floor(seconds)}s`;
    return minutes < 60
        ? `${minutes}m`
        : `${Math.floor(minutes / 60)}h ${minutes % 60}m`;
};

export const clockTime = (date = new Date()) =>
    date.toLocaleTimeString('en-US', { hour: 'numeric', minute: '2-digit' });
