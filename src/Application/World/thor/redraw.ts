import { TOP } from './size';

// when the two screens are drawn again, and how sharp. drawing a canvas is
// cheap, sending it to the gpu is not, so nothing is sent without a reason

// in use, what moves by itself (the drifting consoles, the selection's glow)
// and what was just pressed show this often. a running cart is not held to it
const FRAME_MS = 1000 / 30;
// a frame that comes this much early still counts, displays aren't exact
const EARLY_MS = 2;

export type ScreenState = {
    // ThorOs.version: anything pressed, opened or changed
    version: number;
    // the clock's minute and the count of battery and storage readings
    minute: number;
    status: number;
    // the running cart's picture and its numbers beside the pad
    picture: number;
    score: number;
    playing: boolean;
    // something moves for as long as somebody looks at it
    alive: boolean;
    // something is on its way somewhere and then stops
    topMoving: boolean;
    bottomMoving: boolean;
    // the top screen has the bottom one's picture in it
    single: boolean;
};

export type Due = { top: boolean; bottom: boolean };

export default class Redraw {
    private drawn: ScreenState | null = null;
    private nextAt = 0;

    // what is on the screens is no good any more: a new size, new fonts
    forget() {
        this.drawn = null;
    }

    // asked every frame that could show it. what it says is due gets drawn.
    // not asking (nobody can see it) loses nothing, it catches up after
    next(now: number, state: ScreenState): Due {
        const { drawn } = this;
        let top = true;
        let bottom = true;
        if (drawn) {
            const changed = state.version !== drawn.version;
            // whatever moved the last time still needs its last frame
            bottom =
                changed ||
                state.alive ||
                state.score !== drawn.score ||
                state.bottomMoving ||
                drawn.bottomMoving;
            top =
                changed ||
                state.alive ||
                state.minute !== drawn.minute ||
                state.status !== drawn.status ||
                state.picture !== drawn.picture ||
                state.topMoving ||
                drawn.topMoving ||
                (state.single && bottom);
            if (!state.playing && now < this.nextAt - EARLY_MS)
                top = bottom = false;
        }
        if (top || bottom) {
            this.drawn = state;
            // keep the beat while it lasts, start a new one after a pause
            const late = now - this.nextAt;
            const onBeat = late >= -EARLY_MS && late < FRAME_MS;
            this.nextAt = (onBeat ? this.nextAt : now) + FRAME_MS;
        }
        return { top, bottom };
    }
}

export const DESK_SCALE = 0.5;
const SCALES = [DESK_SCALE, 1, 1.5, 2];
// this many canvas rows on one row of the display glitter without mipmaps,
// fewer are sharper without. between the two it stays as it is
const NEEDS_MIPMAPS = 2;
const NO_MIPMAPS = 1.8;

// the smallest canvas that is not softer than the display. rows is how many
// of the display's rows the top screen covers, most the sharpest it may get
export const fitScale = (rows: number, most: number, least: number) =>
    Math.min(
        most,
        SCALES.find(
            (item) => item >= least && item * TOP.h >= rows * 0.97,
        ) ?? most,
    );

export const fitMipmaps = (scale: number, rows: number, had: boolean) =>
    scale * TOP.h > rows * (had ? NO_MIPMAPS : NEEDS_MIPMAPS);
