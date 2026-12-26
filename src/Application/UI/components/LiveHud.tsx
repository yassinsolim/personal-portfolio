import React, { useEffect, useState } from 'react';
import RaceHudGauges from './RaceHudGauges';
import DriftHud from './DriftHud';
import Minimap from './Minimap';
import LobbyRaceHud, { RaceStandings } from './LobbyRaceHud';
import { useHud } from '../hudState';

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

// everything over the view that follows the car, on its own so the rest of
// the ui doesn't render with it
const LiveHud = ({
    garageOpen,
    showFps,
    outline,
    bestDrift,
}: {
    garageOpen: boolean;
    showFps: boolean;
    outline: React.ComponentProps<typeof Minimap>['outline'];
    bestDrift: number;
}) => {
    const hud = useHud((state) => state);
    return (
        <>
            {showFps && !garageOpen && <FpsBadge />}
            {!garageOpen && (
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
            )}
            {hud.race && !garageOpen && <LobbyRaceHud race={hud.race} />}
            {typeof hud.rewind === 'number' && (
                <div className="race-rewind" data-prevent-click>
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M11 6v12l-8.5-6zM21 6v12l-8.5-6z" />
                    </svg>
                    <span>Rewind</span>
                    <i>
                        <b style={{ width: `${Math.round(hud.rewind * 100)}%` }} />
                    </i>
                </div>
            )}
            {hud.map && !garageOpen && (
                <Minimap
                    outline={outline}
                    bounds={hud.sectors?.bounds || []}
                    x={hud.map.x}
                    z={hud.map.z}
                    heading={hud.map.heading}
                    remotes={hud.map.remotes}
                />
            )}
            {!garageOpen && hud.track === 'drift' && hud.drift && (
                <DriftHud drift={hud.drift} best={bestDrift} />
            )}
        </>
    );
};

// the places of a lobby race that isn't over for you
export const LiveStandings = () => {
    const race = useHud((state) => state.race || null);
    if (!race || (race.entered && race.phase === 'finished')) return null;
    return <RaceStandings race={race} />;
};

export default LiveHud;
