import { isMobileDevice } from '../../Utils/Device';
import { BOTTOM, TOP } from './layout';
import type { ScreenName } from './ThorOs';

// what sits over the page while the thor is in use: the line with the keys,
// and the two screens drawn big and sharp, straight from their canvases. a
// phone held upright opens those by itself, the device is too small there

const GAP = 10;
// the line at the bottom keeps this much
const CHIP_SPACE = 74;
const EDGE = 12;

export type ScreenPoint = { screen: ScreenName; x: number; y: number };

type HudActions = {
    leave: () => void;
    down: (
        event: PointerEvent,
        at: (event: PointerEvent) => ScreenPoint,
    ) => void;
    hover: (point: ScreenPoint) => boolean;
    // the big view opened or closed
    changed: () => void;
};

const BUTTON_STYLE =
    'margin-left:8px;padding:4px 12px;border:0;border-radius:999px;font:inherit;font-weight:600;cursor:pointer;';

const isUpright = () =>
    Boolean(window.matchMedia?.('(pointer: coarse)').matches) &&
    window.innerHeight > window.innerWidth;

export default class ThorHud {
    open = false;
    private shown = false;
    private single = false;
    private chip: HTMLDivElement;
    private panel: HTMLDivElement;
    private enlarge: HTMLButtonElement;
    private screens: Record<ScreenName, HTMLCanvasElement>;

    constructor(
        top: HTMLCanvasElement,
        bottom: HTMLCanvasElement,
        private actions: HudActions,
    ) {
        this.screens = { top, bottom };
        this.panel = this.createPanel();
        this.enlarge = document.createElement('button');
        this.chip = this.createChip();
        document.body.append(this.panel, this.chip);
        window.addEventListener('resize', () => this.layout());
    }

    show() {
        this.shown = true;
        this.chip.style.opacity = '1';
        this.chip.style.pointerEvents = 'auto';
        this.setOpen(isUpright());
    }

    hide() {
        this.shown = false;
        this.chip.style.opacity = '0';
        this.chip.style.pointerEvents = 'none';
        this.setOpen(false);
    }

    toggle() {
        this.setOpen(!this.open);
    }

    // with one screen in use the bottom one is dark, so it isn't shown
    setSingle(single: boolean) {
        if (single === this.single) return;
        this.single = single;
        this.layout();
    }

    private setOpen(open: boolean) {
        this.enlarge.textContent = open ? 'Show device' : 'Enlarge';
        this.enlarge.setAttribute('aria-pressed', String(open));
        if (open === this.open) return;
        this.open = open;
        this.panel.style.opacity = open ? '1' : '0';
        this.panel.style.pointerEvents = open ? 'auto' : 'none';
        this.panel.style.visibility = open ? 'visible' : 'hidden';
        this.layout();
        this.actions.changed();
    }

    // stacked like the device, or side by side when that comes out bigger
    private layout() {
        if (!this.open) return;
        const width = window.innerWidth - EDGE * 2;
        const height = window.innerHeight - EDGE - CHIP_SPACE;
        const { top, bottom } = this.screens;
        bottom.style.display = this.single ? 'none' : 'block';
        const stacked = this.single
            ? Math.min(width / TOP.w, height / TOP.h)
            : Math.min(width / TOP.w, (height - GAP) / (TOP.h + BOTTOM.h));
        const beside = this.single
            ? 0
            : Math.min((width - GAP) / (TOP.w + BOTTOM.w), height / TOP.h);
        const scale = Math.max(stacked, beside);
        let topScale = scale;
        let bottomScale = scale;
        if (!this.single && stacked >= beside) {
            // a narrow page has height left over: the touch screen fills it
            const left = height - GAP - TOP.h * topScale;
            bottomScale = Math.min(width / BOTTOM.w, left / BOTTOM.h);
        }
        topScale = Math.min(topScale, 1.6);
        bottomScale = Math.min(bottomScale, topScale * 1.5, 1.6);
        this.panel.style.flexDirection = stacked >= beside ? 'column' : 'row';
        top.style.width = `${Math.floor(TOP.w * topScale)}px`;
        top.style.height = `${Math.floor(TOP.h * topScale)}px`;
        bottom.style.width = `${Math.floor(BOTTOM.w * bottomScale)}px`;
        bottom.style.height = `${Math.floor(BOTTOM.h * bottomScale)}px`;
    }

    private createPanel() {
        const panel = document.createElement('div');
        panel.className = 'thor-screens';
        panel.setAttribute('data-prevent-click', '');
        panel.setAttribute('role', 'group');
        panel.setAttribute('aria-label', 'AYN Thor screens');
        panel.style.cssText = [
            'position:fixed',
            'inset:0',
            `padding:${EDGE}px ${EDGE}px ${CHIP_SPACE}px`,
            'box-sizing:border-box',
            'display:flex',
            'align-items:center',
            'justify-content:center',
            `gap:${GAP}px`,
            'background:rgba(5,6,10,0.9)',
            'z-index:19',
            'opacity:0',
            'visibility:hidden',
            'pointer-events:none',
            'touch-action:none',
            'user-select:none',
            '-webkit-user-select:none',
            '-webkit-touch-callout:none',
            'transition:opacity 200ms ease',
        ].join(';');
        (['top', 'bottom'] as ScreenName[]).forEach((screen) => {
            const canvas = this.screens[screen];
            const size = screen === 'top' ? TOP : BOTTOM;
            canvas.style.cssText =
                'display:block;flex:none;border-radius:10px;touch-action:none';
            const at = (event: PointerEvent) => {
                const rect = canvas.getBoundingClientRect();
                return {
                    screen,
                    x: ((event.clientX - rect.left) / rect.width) * size.w,
                    y: ((event.clientY - rect.top) / rect.height) * size.h,
                };
            };
            canvas.addEventListener('pointerdown', (event) =>
                this.actions.down(event, at),
            );
            canvas.addEventListener('pointermove', (event) => {
                if (event.pointerType !== 'mouse') return;
                canvas.style.cursor = this.actions.hover(at(event))
                    ? 'pointer'
                    : '';
            });
            panel.appendChild(canvas);
        });
        return panel;
    }

    private createChip() {
        const touch = isMobileDevice();
        const chip = document.createElement('div');
        chip.setAttribute('data-prevent-click', '');
        chip.style.cssText = [
            'position:fixed',
            'left:50%',
            'bottom:max(16px, env(safe-area-inset-bottom))',
            'transform:translateX(-50%)',
            'width:max-content',
            'max-width:94vw',
            'box-sizing:border-box',
            'padding:7px 8px 7px 14px',
            'border-radius:18px',
            'background:rgba(16,16,19,0.86)',
            'color:#e9e6e1',
            'font:12px/1.4 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif',
            'text-align:center',
            'z-index:20',
            'opacity:0',
            'pointer-events:none',
            'transition:opacity 200ms ease',
        ].join(';');
        const hint = document.createElement('span');
        hint.textContent = touch
            ? 'Tap the screens or the buttons'
            : 'Arrows or WASD · Enter or Z for A · X for B · Q and E for the panels · Esc to go back';
        this.enlarge.type = 'button';
        this.enlarge.style.cssText = `${BUTTON_STYLE}background:#2b2d36;color:#fff`;
        this.enlarge.addEventListener('click', () => {
            this.toggle();
            this.enlarge.blur();
        });
        const done = document.createElement('button');
        done.type = 'button';
        done.textContent = 'Done';
        done.style.cssText = `${BUTTON_STYLE}background:#5b9bff;color:#071226`;
        done.addEventListener('click', () => {
            done.blur();
            if (this.shown) this.actions.leave();
        });
        chip.append(hint, this.enlarge, done);
        return chip;
    }
}
