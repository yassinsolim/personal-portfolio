import React from 'react';
import RaceHudGauges from './RaceHudGauges';
import DriftHud from './DriftHud';
import Minimap from './Minimap';
import LobbyRaceHud, { RaceStandings } from './LobbyRaceHud';
import { useHud } from '../hudState';

// everything over the view that follows the car, on its own so the rest of
// the ui doesn't render with it
const LiveHud = ({
    garageOpen,
    outline,
    bestDrift,
}: {
    garageOpen: boolean;
    outline: React.ComponentProps<typeof Minimap>['outline'];
    bestDrift: number;
}) => {
    const hud = useHud((state) => state);
    return (
        <>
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
