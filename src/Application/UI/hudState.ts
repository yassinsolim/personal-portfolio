import { useEffect, useReducer, useRef } from 'react';
import eventBus from './EventBus';
import type { GhostHud, SectorHud } from './components/RaceHudGauges';
import type { DriftHudState } from './components/DriftHud';
import type { RaceHud } from './components/LobbyRaceHud';
import type { ClockState } from '../Racing/Visuals/timeMode';

export type HudState = {
    speedKph: number;
    gear: number;
    rpm: number;
    lapTimeMs: number;
    lapRunning: boolean;
    lapArmed?: boolean;
    lapProgress: number;
    // your best clean lap with this car and setup
    bestLapMs?: number;
    lapDelta?: number | null;
    // the lap used rewind, so it won't count
    lapDirty?: boolean;
    // how much rewind is left while it plays back (0..1), null when it isn't
    rewind?: number | null;
    lastLapDirty?: boolean;
    ghost?: GhostHud | null;
    redlineRpm?: number;
    tachMaxRpm?: number;
    lastLapMs?: number;
    sectors?: SectorHud & { bounds: number[] };
    map?: { x: number; z: number; heading: number; remotes: Array<{ x: number; z: number }> };
    track?: 'ring' | 'drift';
    clock?: ClockState;
    drift?: DriftHudState | null;
    race?: RaceHud | null;
};

// the race sends this 13 times a second. it's kept out of App's state, so
// only what shows a changed value renders, not the whole ui
let hud: HudState = {
    speedKph: 0,
    gear: 1,
    rpm: 900,
    lapTimeMs: 0,
    lapRunning: false,
    lapProgress: 0,
    bestLapMs: 0,
};
const listeners = new Set<() => void>();

eventBus.on('race:hudUpdate', (next: HudState) => {
    hud = { ...hud, ...next };
    listeners.forEach((listener) => listener());
});

// renders the component when what it picks from the hud changes
export const useHud = <T>(pick: (hud: HudState) => T): T => {
    const [, render] = useReducer((count: number) => count + 1, 0);
    const picked = pick(hud);
    const latest = useRef({ pick, picked });
    latest.current = { pick, picked };
    useEffect(() => {
        const check = () => {
            const { pick: read, picked: shown } = latest.current;
            if (!Object.is(read(hud), shown)) render();
        };
        listeners.add(check);
        // an update may have come between the render and this
        check();
        return () => {
            listeners.delete(check);
        };
    }, []);
    return picked;
};
