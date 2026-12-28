import React, { useEffect, useState } from 'react';
import RaceHudGauges from './RaceHudGauges';
import DriftHud from './DriftHud';
import Minimap from './Minimap';
import LobbyRaceHud, { RaceStandings } from './LobbyRaceHud';
import { useHud } from '../hudState';
import { clockText } from '../../Racing/Visuals/timeMode';

type Outline = React.ComponentProps<typeof Minimap>['outline'];

const NO_BOUNDS: number[] = [];

const FpsBadge = () => {
    const [stats, setStats] = useState<{ fps: number; ms: number }>({ fps: 60, ms: 16.7 });
    useEffect(() => {
        let raf = 0;
        let last = performance.now();
        let ema = 16.67;
        let shownAt = last;
        const tick = (now: number) => {
            const dt = now - last;
            last = now;
            if (dt > 0 && dt < 250) {
                ema = ema * 0.88 + dt * 0.12;
            }
            if (now - shownAt >= 250) {
                shownAt = now;
                setStats({
                    fps: Math.round(1000 / Math.max(1, ema)),
                    ms: Math.round(ema * 10) / 10,
                });
            }
            raf = window.requestAnimationFrame(tick);
        };
        raf = window.requestAnimationFrame(tick);
        return () => window.cancelAnimationFrame(raf);
    }, []);
    return (
        <div className="race-fps-badge" aria-label="Frames per second" data-prevent-click>
            <strong>{stats.fps}</strong>
            <span>FPS</span>
            <em>{stats.ms.toFixed(1)} ms</em>
        </div>
    );
};

// the time in the race, the sun or the moon, and a lamp while yours are on
const ClockBadge = () => {
    const minutes = useHud((state) => state.clock?.minutes);
    const day = useHud((state) => state.clock?.day);
    const lamps = useHud((state) => state.clock?.lamps);
    if (minutes === undefined) return null;
    return (
        <div
            className={`race-clock-badge ${day ? 'day' : 'night'}`}
            aria-label={`Time of day ${clockText(minutes)}`}
            data-prevent-click
        >
            <strong>{clockText(minutes)}</strong>
            {/* the text forms, not the emoji */}
            <i aria-hidden="true">{day ? '\u2600\uFE0E' : '\u263E\uFE0E'}</i>
            {lamps && (
                <svg viewBox="0 0 24 24" aria-label="Headlights on">
                    <path d="M13 5c5.5 0 8.5 3 8.5 7s-3 7-8.5 7c-1.7-4.3-1.7-9.7 0-14z" />
                    <path d="M9.5 6.5 3 8M9 10.2 2.5 11.7M9 13.8 2.5 15.3M9.5 17.5 3 19" />
                </svg>
            )}
        </div>
    );
};

const LiveGauges = () => {
    const hud = useHud((state) => state);
    return (
        <RaceHudGauges
            speedKph={hud.speedKph}
            gear={hud.gear < 0 ? 'R' : String(hud.gear)}
            rpm={hud.rpm}
            redlineRpm={hud.redlineRpm || 7000}
            tachMaxRpm={hud.tachMaxRpm}
            lapTimeMs={hud.lapTimeMs}
            lapRunning={hud.lapRunning}
            lapArmed={hud.lapArmed}
            lastLapMs={hud.lastLapMs || 0}
            bestLapMs={hud.bestLapMs || 0}
            delta={hud.lapDelta ?? null}
            dirty={Boolean(hud.lapDirty)}
            lastDirty={Boolean(hud.lastLapDirty)}
            ghost={hud.ghost || null}
            sectors={hud.sectors || null}
        />
    );
};

const LiveRace = () => {
    const race = useHud((state) => state.race || null);
    return race && <LobbyRaceHud race={race} />;
};

const LiveMinimap = ({ outline }: { outline: Outline }) => {
    const map = useHud((state) => state.map);
    const bounds = useHud((state) => state.sectors?.bounds);
    return map ? (
        <Minimap
            outline={outline}
            bounds={bounds || NO_BOUNDS}
            x={map.x}
            z={map.z}
            heading={map.heading}
            remotes={map.remotes}
        />
    ) : null;
};

const LiveDrift = ({ best }: { best: number }) => {
    const drift = useHud((state) => (state.track === 'drift' && state.drift) || null);
    return drift && <DriftHud drift={drift} best={best} />;
};

const Rewind = () => {
    const rewind = useHud((state) => state.rewind);
    if (typeof rewind !== 'number') return null;
    return (
        <div className="race-rewind" data-prevent-click>
            <svg viewBox="0 0 24 24" aria-hidden="true">
                <path d="M11 6v12l-8.5-6zM21 6v12l-8.5-6z" />
            </svg>
            <span>Rewind</span>
            <i>
                <b style={{ width: `${Math.round(rewind * 100)}%` }} />
            </i>
        </div>
    );
};

// everything over the view that follows the car, each part on its own so it
// only renders when what it shows changes, and the rest of the ui never does
const LiveHud = ({
    garageOpen,
    showFps,
    outline,
    bestDrift,
}: {
    garageOpen: boolean;
    showFps: boolean;
    outline: Outline;
    bestDrift: number;
}) => (
    <>
        {!garageOpen && (
            <div className="race-badges">
                <ClockBadge />
                {showFps && <FpsBadge />}
            </div>
        )}
        {!garageOpen && <LiveGauges />}
        {!garageOpen && <LiveRace />}
        <Rewind />
        {!garageOpen && <LiveMinimap outline={outline} />}
        {!garageOpen && <LiveDrift best={bestDrift} />}
    </>
);

// the places of a lobby race that isn't over for you
export const LiveStandings = () => {
    const race = useHud((state) => state.race || null);
    if (!race || (race.entered && race.phase === 'finished')) return null;
    return <RaceStandings race={race} />;
};

export default LiveHud;
