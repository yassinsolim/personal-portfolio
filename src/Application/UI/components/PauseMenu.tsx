import React, { useEffect, useRef, useState } from 'react';
import eventBus from '../EventBus';
import { carOptions } from '../../carOptions';
import { carThumb } from './CarPicker';
import { formatTime } from './RaceHudGauges';
import GraphicsInfo from './GraphicsInfo';
import RaceHelp from './RaceHelp';
import TrackMap from './TrackMap';
import BoardTab from './BoardTab';
import ProfileTab from './ProfileTab';
import type { RaceHud } from './LobbyRaceHud';
import type { LapEntry } from './LapCard';
import type { MultiplayerState } from '../../Racing/Multiplayer/MultiplayerService';
import { ASSIST_PRESETS, type AssistPreset } from '../../Racing/Vehicle/assists';
import { GHOST_MODES, type GhostMode, type GhostPick } from '../../Racing/Ghost/ghostMode';
import { LINE_MODES, type LineMode } from '../../Racing/Track/lineMode';
import { STEERING_MAX, STEERING_MIN, clampSteering } from '../../Racing/Input/steering';
import type { PlayerProfile, ProfileDraft } from '../../Racing/Profile/profile';
import type { SaveStatus } from '../../Racing/Profile/ProfileService';
import {
    readGraphicsOff,
    writeGraphicsOff,
    type GraphicsOption,
} from '../../Racing/Visuals/graphicsOptions';
import {
    QUICK_QUALITY_PRESETS,
    RESOLUTION_SCALE_MAX,
    RESOLUTION_SCALE_MIN,
    clampResolutionScale,
    readQuickQuality,
    writeQuickQuality,
    type QuickQualityPreset,
} from '../../Racing/Visuals/graphicsPresets';
import { readTimeMode, TIME_MODES, type TimeMode } from '../../Racing/Visuals/timeMode';
import {
    COCKPIT_FOV_MAX,
    COCKPIT_FOV_MIN,
    clampCockpitFov,
} from '../../Racing/Vehicle/cockpit';

export type QualityMode = 'auto' | 'quality' | 'performance';
export type MenuTab = 'quick' | 'board' | 'profile';
export type CameraViewName = 'cockpit' | 'hood' | 'chase' | 'far' | 'bumper';
type Track = 'ring' | 'drift';

const TABS: Array<[MenuTab, string]> = [
    ['quick', 'Quick Menu & Settings'],
    ['board', 'Leaderboard'],
    ['profile', 'Profile'],
];

const QUALITY_PRESETS: Array<[QuickQualityPreset, string]> = [
    ['low', 'Low'],
    ['medium', 'Med'],
    ['high', 'High'],
    ['ultra', 'Ultra'],
    ['auto', 'Auto'],
];

const TIME_LABEL: Record<TimeMode, string> = {
    auto: 'Auto Cycle',
    day: 'Day',
    sunset: 'Sunset',
    night: 'Night',
};

const CAMERA_VIEWS: Array<[CameraViewName, string]> = [
    ['cockpit', 'Cockpit'],
    ['hood', 'Hood'],
    ['chase', 'Chase'],
    ['far', 'Far'],
    ['bumper', 'Bumper'],
];

const ASSISTS: Array<[AssistPreset, string]> = [
    ['standard', 'Standard'],
    ['sport', 'Sport'],
    ['off', 'Off'],
];

const GHOST_LABEL: Record<GhostMode, string> = {
    off: 'Off',
    best: 'Your best',
    rival: 'Rival',
    record: 'Record',
    lap: 'Picked',
};

const LINE_LABEL: Record<LineMode, string> = {
    off: 'Off',
    braking: 'Braking',
    full: 'Full',
};

const TRACKS: Array<[Track, string, string]> = [
    ['ring', 'Nordschleife (20.8 km)', 'Hot laps, ghosts & online lobbies'],
    ['drift', 'Drift Park', 'Wide drift arena · Chain slides for points'],
];

// primary live toggles shown directly on the Quick Settings card (zero extra clicks)
const QUICK_GRAPHICS_TOGGLES: Array<[GraphicsOption, string]> = [
    ['shadows', 'Sun Shadows'],
    ['trees', 'Detailed Trees'],
    ['post', 'Post-Processing & Bloom'],
    ['sky', 'Sky & Reflections'],
];

// granular toggles available in the expandable More Effects drawer
const GRAPHICS: Array<[string, Array<[GraphicsOption, string]>]> = [
    [
        'Image',
        [
            ['bloom', 'Bloom'],
            ['streaks', 'Speed streaks'],
            ['aberration', 'Lens fringe'],
            ['grain', 'Film grain'],
            ['antialias', 'Antialiasing'],
        ],
    ],
    [
        'World',
        [
            ['trackside', 'Fences, landmarks & graffiti'],
            ['distance', 'Full view distance'],
        ],
    ],
    [
        'Effects & Camera',
        [
            ['smoke', 'Tire smoke'],
            ['skids', 'Skid marks'],
            ['sparks', 'Sparks'],
            ['shake', 'Camera shake'],
            ['speedFov', 'Speed FOV boost'],
        ],
    ],
];

type DriftEntry = { id: string; name: string; score: number; lapTimeMs: number; carId: string };

type Props = {
    track: Track;
    building: boolean;
    carId: string;
    bestLapMs: number;
    driftBoard: DriftEntry[];
    multiplayer: MultiplayerState;
    multiplayerBusy: boolean;
    lobbyCodeCopyState: string;
    race: RaceHud | null;
    inLobbyRace: boolean;
    volume: number;
    muted: boolean;
    qualityMode: QualityMode;
    renderScale: number | null;
    resolutionScale: number | null;
    showFps: boolean;
    cameraView: CameraViewName;
    cockpitFov: number;
    assists: { preset: AssistPreset; autoGears: boolean };
    ghostMode: GhostMode;
    // a board lap picked from its card to race
    ghostPick: GhostPick | null;
    // the board kind the hud shows, and the menu's board starts on
    boardKind: 'stock' | 'tuned';
    onBoard: (kind: 'stock' | 'tuned') => void;
    onLap: (entry: LapEntry, rank: number) => void;
    onPlayer: (id: string) => void;
    // a lap's or a driver's card is open over the menu
    dimmed: boolean;
    tab: MenuTab;
    onTab: (tab: MenuTab) => void;
    // this device's player, once it has one
    myId: string | null;
    profileDraft: ProfileDraft;
    onProfileDraft: (draft: ProfileDraft) => void;
    profileStatus: SaveStatus | null;
    onRemoveProfile: () => void;
    onSignedIn: (player: PlayerProfile) => void;
    onSignedOut: () => void;
    lineMode: LineMode;
    steering: number;
    onResume: () => void;
    onExit: () => void;
    onGarage: () => void;
    onPickCar: () => void;
    onDriveWithOthers: () => void;
    onCopyLobbyCode: () => void;
    onLeaveLobby: () => void;
    onVolume: (volume: number) => void;
    onMuteToggle: () => void;
    onQuality: (mode: QualityMode) => void;
    onResolutionScale: (scale: number | null) => void;
    onShowFps: (show: boolean) => void;
    onCameraView: (view: CameraViewName) => void;
    onCockpitFov: (fov: number) => void;
    onGhost: (mode: GhostMode) => void;
    onLine: (mode: LineMode) => void;
    onSteering: (steering: number) => void;
    playerName: string;
    onPlayerName: (name: string) => void;
};

// a row of buttons where one is picked
function Choice<T extends string | number | boolean>({
    value,
    options,
    onPick,
    disabled = false,
}: {
    value: T;
    options: Array<[T, string]>;
    onPick: (value: T) => void;
    disabled?: boolean;
}) {
    // no option matches when they're actions (a lobby race's laps)
    const picks = options.some(([option]) => option === value);
    return (
        <div className="pm-choice">
            {options.map(([option, label]) => (
                <button
                    type="button"
                    key={String(option)}
                    className={value === option ? 'on' : ''}
                    aria-pressed={picks ? value === option : undefined}
                    disabled={disabled}
                    onClick={() => onPick(option)}
                >
                    {label}
                </button>
            ))}
        </div>
    );
}

const Row = ({ label, children }: { label: string; children: React.ReactNode }) => (
    <div className="pm-row">
        <span>{label}</span>
        {children}
    </div>
);

// Forza / GT7 / Assetto Corsa inspired In-Race Quick Menu:
// prominent 1-click Nordschleife <-> Drift Park switcher at the top, followed
// by 3 live side-by-side columns (Session, Graphics, Driving/Camera/Audio)
// visible immediately on Esc with zero menu hunting.
const PauseMenu = (props: Props) => {
    const {
        track,
        multiplayer,
        race,
        inLobbyRace,
    } = props;
    const [help, setHelp] = useState<string | null>(null);
    const [advanced, setAdvanced] = useState(false);
    const [info, setInfo] = useState(false);
    const [graphicsOff, setGraphicsOff] = useState<GraphicsOption[]>(() => readGraphicsOff());
    const [quickQuality, setQuickQuality] = useState<QuickQualityPreset>(() =>
        readQuickQuality(props.qualityMode, readGraphicsOff())
    );
    const [timeMode, setTimeMode] = useState<TimeMode>(() => readTimeMode());
    const advancedRef = useRef<HTMLDivElement>(null);
    const car = carOptions.find((option) => option.id === props.carId);
    const inLobby = multiplayer.mode === 'lobby' && Boolean(multiplayer.lobbyCode);
    const raceOver = Boolean(race?.entered && race.phase === 'finished');
    const assistFlags = ASSIST_PRESETS[props.assists.preset];

    useEffect(() => {
        const onKey = (event: KeyboardEvent) => {
            if (event.key !== 'Escape' || event.defaultPrevented) return;
            if (help || props.dimmed || document.querySelector('.car-picker')) return;
            event.preventDefault();
            props.onResume();
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [help, props.dimmed, props.onResume]);

    useEffect(() => {
        if (advanced) advancedRef.current?.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    }, [advanced]);

    const applyQuickQuality = (preset: QuickQualityPreset) => {
        const cfg = QUICK_QUALITY_PRESETS[preset];
        setQuickQuality(preset);
        writeQuickQuality(preset);
        setGraphicsOff(cfg.off);
        writeGraphicsOff(cfg.off);
        props.onQuality(cfg.renderMode);
        eventBus.dispatch('race:graphicsOff', { off: cfg.off });
    };

    const pickTime = (mode: TimeMode) => {
        setTimeMode(mode);
        eventBus.dispatch('race:timeMode', { mode });
    };

    const toggleGraphics = (option: GraphicsOption) => {
        const next = graphicsOff.includes(option)
            ? graphicsOff.filter((item) => item !== option)
            : [...graphicsOff, option];
        setGraphicsOff(next);
        writeGraphicsOff(next);
        eventBus.dispatch('race:graphicsOff', { off: next });
    };

    // the race picks up again first: restarting and resetting only run then
    const resumeThen = (event: string) => {
        props.onResume();
        eventBus.dispatch(event, { source: 'menu' });
    };

    const pickTrack = (next: Track) => {
        if (next === track) return;
        eventBus.dispatch('race:setTrack', { track: next });
        props.onResume();
    };

    const scaleDisplay =
        props.resolutionScale !== null
            ? `${Math.round(props.resolutionScale * 100)}%`
            : props.renderScale
              ? `Auto (${props.renderScale.toFixed(2)}x)`
              : 'Auto';

    return (
        <div
            className={`race-menu-overlay${help || props.dimmed ? ' helping' : ''}`}
            data-prevent-click
        >
            <div className="race-menu-panel pm" data-prevent-click>
                <header className="pm-head">
                    <div>
                        <h3>Quick Menu</h3>
                        <p>
                            {track === 'drift' ? 'Drift Park' : 'Nordschleife (20.8 km)'}
                            {car ? ` · ${car.label}` : ''}
                        </p>
                    </div>
                    <div className="pm-head-actions">
                        <button type="button" className="pm-help" onClick={() => setHelp('controls')}>
                            Controls & Help
                        </button>
                        <button type="button" className="race-menu-primary" onClick={props.onResume}>
                            Resume <kbd>Esc</kbd>
                        </button>
                    </div>
                </header>

                {/* Prominent Top-Level 1-Click Track Switcher (Nordschleife <-> Drift Park) */}
                <div className="pm-track-banner" role="group" aria-label="Switch track">
                    {TRACKS.map(([id, label, hint]) => {
                        const active = track === id;
                        return (
                            <button
                                type="button"
                                key={id}
                                className={`pm-track pm-track-hero ${active ? 'on' : ''}`}
                                aria-pressed={active}
                                disabled={props.building || inLobbyRace}
                                onClick={() => pickTrack(id)}
                            >
                                <TrackMap track={id} />
                                <div className="pm-track-copy">
                                    <div className="pm-track-title">
                                        <strong>{label}</strong>
                                        <span className={`pm-track-badge ${active ? 'live' : ''}`}>
                                            {active ? 'Current Track' : '1-Click Switch →'}
                                        </span>
                                    </div>
                                    <small>{hint}</small>
                                    <em>
                                        {id === 'ring'
                                            ? props.bestLapMs > 0 && track === 'ring'
                                                ? `Your best ${formatTime(props.bestLapMs)}`
                                                : 'Global leaderboard, ghosts & lobbies'
                                            : props.driftBoard[0]
                                              ? `Top drift run ${Math.round(props.driftBoard[0].score).toLocaleString('en-US')} pts`
                                              : 'Dedicated drift scoreboard · Solo'}
                                    </em>
                                </div>
                            </button>
                        );
                    })}
                </div>

                <div className="pm-tabs" role="tablist" aria-label="Menu">
                    {TABS.map(([id, label]) => (
                        <button
                            type="button"
                            key={id}
                            role="tab"
                            aria-selected={props.tab === id}
                            className={props.tab === id ? 'on' : ''}
                            onClick={() => props.onTab(id)}
                        >
                            {label}
                        </button>
                    ))}
                </div>

                {props.tab === 'quick' && (
                    <>
                        <div className="pm-grid">
                            {/* Column 1: Track & Session */}
                            <section className="pm-card">
                                <h4>Track & Session</h4>
                                <div className="pm-session-btns">
                                    <button
                                        type="button"
                                        disabled={inLobbyRace}
                                        onClick={() => resumeThen('race:restartLap')}
                                    >
                                        Restart {track === 'drift' ? 'run' : 'lap'} <kbd>T</kbd>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => resumeThen('race:resetVehicle')}
                                    >
                                        Back on track <kbd>R</kbd>
                                    </button>
                                    <button
                                        type="button"
                                        disabled={inLobbyRace}
                                        onClick={props.onGarage}
                                    >
                                        Open Garage <kbd>G</kbd>
                                    </button>
                                    <button
                                        type="button"
                                        onClick={() => eventBus.dispatch('race:photoMode', { on: true })}
                                    >
                                        Photo Mode
                                    </button>
                                </div>

                                <h4>Car</h4>
                                <button type="button" className="pm-car" onClick={props.onPickCar}>
                                    <img src={carThumb(props.carId)} alt="" width={72} height={40} />
                                    <span>{car?.label || props.carId}</span>
                                    <em>Swap</em>
                                </button>

                                <h4>Online</h4>
                                <Row label={`Driver: ${props.playerName || 'Driver'}`}>
                                    <button type="button" onClick={() => props.onTab('profile')}>
                                        Profile
                                    </button>
                                </Row>
                                {inLobby ? (
                                    <>
                                        <Row label={`Lobby ${multiplayer.lobbyCode}`}>
                                            <div className="pm-inline">
                                                <button type="button" onClick={props.onCopyLobbyCode}>
                                                    {props.lobbyCodeCopyState || 'Copy invite'}
                                                </button>
                                                <button
                                                    type="button"
                                                    disabled={props.multiplayerBusy}
                                                    onClick={props.onLeaveLobby}
                                                >
                                                    Leave
                                                </button>
                                            </div>
                                        </Row>
                                        {track === 'ring' && multiplayer.connected && (
                                            <Row label="Race">
                                                {multiplayer.isHost && inLobbyRace ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => eventBus.dispatch('race:lobbyRaceEnd', {})}
                                                    >
                                                        End race
                                                    </button>
                                                ) : multiplayer.isHost ? (
                                                    <Choice
                                                        value={0}
                                                        disabled={multiplayer.players.length < 2}
                                                        options={[
                                                            [1, '1 lap'],
                                                            [2, '2 laps'],
                                                            [3, '3 laps'],
                                                        ]}
                                                        onPick={(laps) =>
                                                            eventBus.dispatch('race:lobbyRaceStart', { laps })
                                                        }
                                                    />
                                                ) : raceOver ? (
                                                    <button
                                                        type="button"
                                                        onClick={() => eventBus.dispatch('race:lobbyRaceLeave', {})}
                                                    >
                                                        Back to free drive
                                                    </button>
                                                ) : (
                                                    <em className="pm-note">
                                                        {inLobbyRace ? 'Racing' : 'The host starts races'}
                                                    </em>
                                                )}
                                            </Row>
                                        )}
                                    </>
                                ) : (
                                    <button type="button" className="pm-wide" onClick={props.onDriveWithOthers}>
                                        Drive with others
                                    </button>
                                )}

                                <button type="button" className="pm-wide pm-exit-btn" onClick={props.onExit}>
                                    Exit to Room
                                </button>
                            </section>

                            {/* Column 2: Instant Live Graphics & Display */}
                            <section className="pm-card">
                                <h4>Graphics & Display · Live</h4>
                                <Row label="Quality">
                                    <Choice
                                        value={quickQuality}
                                        options={QUALITY_PRESETS}
                                        onPick={applyQuickQuality}
                                    />
                                </Row>
                                <Row label="Time of Day">
                                    <Choice
                                        value={timeMode}
                                        options={TIME_MODES.map(
                                            (mode) => [mode, TIME_LABEL[mode]] as [TimeMode, string]
                                        )}
                                        onPick={pickTime}
                                    />
                                </Row>
                                <Row label="Resolution">
                                    <div className="pm-slider">
                                        <input
                                            type="range"
                                            aria-label="Resolution scale"
                                            min={RESOLUTION_SCALE_MIN}
                                            max={RESOLUTION_SCALE_MAX}
                                            step="0.05"
                                            value={props.resolutionScale ?? 1}
                                            onChange={(event) =>
                                                props.onResolutionScale(
                                                    clampResolutionScale(Number(event.target.value))
                                                )
                                            }
                                        />
                                        <span>{scaleDisplay}</span>
                                        {props.resolutionScale !== null && (
                                            <button
                                                type="button"
                                                className="pm-mini-btn"
                                                onClick={() => props.onResolutionScale(null)}
                                            >
                                                Auto
                                            </button>
                                        )}
                                    </div>
                                </Row>

                                <div className="pm-quick-switches">
                                    {QUICK_GRAPHICS_TOGGLES.map(([option, label]) => {
                                        const on = !graphicsOff.includes(option);
                                        return (
                                            <button
                                                type="button"
                                                key={option}
                                                role="switch"
                                                aria-checked={on}
                                                className={`pm-switch ${on ? 'on' : ''}`}
                                                onClick={() => toggleGraphics(option)}
                                            >
                                                <span>{label}</span>
                                                <i aria-hidden="true" />
                                            </button>
                                        );
                                    })}
                                    <button
                                        type="button"
                                        role="switch"
                                        aria-checked={props.showFps}
                                        className={`pm-switch ${props.showFps ? 'on' : ''}`}
                                        onClick={() => props.onShowFps(!props.showFps)}
                                    >
                                        <span>FPS Counter</span>
                                        <i aria-hidden="true" />
                                    </button>
                                </div>

                                <div className="pm-inline pm-graphics-links">
                                    <button
                                        type="button"
                                        aria-expanded={advanced}
                                        onClick={() => setAdvanced((open) => !open)}
                                    >
                                        {advanced ? 'Hide more effects' : 'More effects'}
                                    </button>
                                    <button type="button" onClick={() => setInfo((open) => !open)}>
                                        {info ? 'Hide GPU info' : 'GPU info'}
                                    </button>
                                </div>
                                {info && <GraphicsInfo />}
                            </section>

                            {/* Column 3: Driving, Camera & Audio */}
                            <section className="pm-card">
                                <h4>Camera & View</h4>
                                <Row label="Camera">
                                    <Choice
                                        value={props.cameraView}
                                        options={CAMERA_VIEWS}
                                        onPick={props.onCameraView}
                                    />
                                </Row>
                                <Row label="Cockpit FOV">
                                    <div className="pm-slider">
                                        <input
                                            type="range"
                                            aria-label="Cockpit FOV"
                                            min={COCKPIT_FOV_MIN}
                                            max={COCKPIT_FOV_MAX}
                                            step="1"
                                            value={props.cockpitFov}
                                            onChange={(event) =>
                                                props.onCockpitFov(
                                                    clampCockpitFov(Number(event.target.value))
                                                )
                                            }
                                        />
                                        <span>{props.cockpitFov}°</span>
                                    </div>
                                </Row>

                                <h4>Driving & Assists</h4>
                                <Row label="Assists">
                                    <Choice
                                        value={props.assists.preset}
                                        options={ASSISTS}
                                        onPick={(preset) => eventBus.dispatch('race:assists', { preset })}
                                    />
                                </Row>
                                <div className="pm-assist-pills" aria-label="Active assists">
                                    <span className={assistFlags.abs ? 'on' : ''}>ABS</span>
                                    <span className={assistFlags.tractionControl ? 'on' : ''}>TC</span>
                                    <span className={assistFlags.stability ? 'on' : ''}>ESC</span>
                                    <span className={assistFlags.drift ? 'on' : ''}>DRIFT</span>
                                </div>
                                <Row label="Transmission">
                                    <Choice
                                        value={props.assists.autoGears}
                                        options={[
                                            [true, 'Auto'],
                                            [false, 'Manual'],
                                        ]}
                                        onPick={(autoGears) => eventBus.dispatch('race:assists', { autoGears })}
                                    />
                                </Row>
                                <Row label="Steering">
                                    <div className="pm-slider">
                                        <input
                                            type="range"
                                            aria-label="Steering"
                                            min={STEERING_MIN}
                                            max={STEERING_MAX}
                                            step="0.1"
                                            value={props.steering}
                                            onChange={(event) =>
                                                props.onSteering(clampSteering(Number(event.target.value)))
                                            }
                                        />
                                        <span>{Math.round(props.steering * 100)}%</span>
                                    </div>
                                </Row>
                                {track === 'ring' && (
                                    <>
                                        <Row label="Ghost">
                                            <Choice
                                                value={props.ghostMode}
                                                options={[
                                                    ...GHOST_MODES.map(
                                                        (mode) => [mode, GHOST_LABEL[mode]] as [GhostMode, string]
                                                    ),
                                                    ...(props.ghostPick
                                                        ? [['lap', props.ghostPick.name] as [GhostMode, string]]
                                                        : []),
                                                ]}
                                                onPick={props.onGhost}
                                            />
                                        </Row>
                                        <Row label="Driving line">
                                            <Choice
                                                value={props.lineMode}
                                                options={LINE_MODES.map(
                                                    (mode) => [mode, LINE_LABEL[mode]] as [LineMode, string]
                                                )}
                                                onPick={props.onLine}
                                            />
                                        </Row>
                                    </>
                                )}

                                <h4>Audio</h4>
                                <Row label="Master">
                                    <div className="pm-slider">
                                        <input
                                            type="range"
                                            aria-label="Volume"
                                            min="0"
                                            max="1"
                                            step="0.01"
                                            value={props.volume}
                                            onChange={(event) => props.onVolume(Number(event.target.value))}
                                        />
                                        <span>{Math.round(props.volume * 100)}%</span>
                                    </div>
                                </Row>
                                <button
                                    type="button"
                                    role="switch"
                                    aria-checked={props.muted}
                                    className={`pm-switch ${props.muted ? 'on' : ''}`}
                                    onClick={props.onMuteToggle}
                                >
                                    <span>Mute Engine & SFX</span>
                                    <i aria-hidden="true" />
                                </button>
                            </section>
                        </div>

                        {advanced && (
                            <div className="pm-advanced" ref={advancedRef}>
                                <h4>More Graphics & Camera Effects</h4>
                                <p className="pm-note">
                                    Changes apply live behind the menu.
                                </p>
                                <div className="pm-advanced-groups">
                                    {GRAPHICS.map(([group, options]) => (
                                        <div key={group} className="pm-switches">
                                            <h5>{group}</h5>
                                            {options.map(([option, label]) => {
                                                const on = !graphicsOff.includes(option);
                                                return (
                                                    <button
                                                        type="button"
                                                        key={option}
                                                        role="switch"
                                                        aria-checked={on}
                                                        className={`pm-switch ${on ? 'on' : ''}`}
                                                        onClick={() => toggleGraphics(option)}
                                                    >
                                                        <span>{label}</span>
                                                        <i aria-hidden="true" />
                                                    </button>
                                                );
                                            })}
                                        </div>
                                    ))}
                                </div>
                            </div>
                        )}
                    </>
                )}

                {props.tab === 'board' && (
                    <BoardTab
                        track={track}
                        board={props.boardKind}
                        myId={props.myId}
                        onBoard={props.onBoard}
                        onLap={props.onLap}
                        onPlayer={props.onPlayer}
                    />
                )}

                {props.tab === 'profile' && (
                    <ProfileTab
                        name={props.playerName}
                        onName={props.onPlayerName}
                        draft={props.profileDraft}
                        onDraft={props.onProfileDraft}
                        status={props.profileStatus}
                        drivenCar={props.carId}
                        playerId={props.myId}
                        onView={() => props.myId && props.onPlayer(props.myId)}
                        onRemove={props.onRemoveProfile}
                        onSignedIn={props.onSignedIn}
                        onSignedOut={props.onSignedOut}
                    />
                )}

                <footer className="pm-foot">
                    <span>
                        Track © OpenStreetMap contributors (ODbL). Elevation © GeoBasis-DE / LVermGeoRP,
                        dl-de/by-2-0 [Daten bearbeitet]; Copernicus GLO-30 DEM.
                    </span>
                    <button type="button" onClick={() => setHelp('credits')}>
                        Credits
                    </button>
                </footer>
            </div>
            {help && <RaceHelp tab={help} onTab={setHelp} onClose={() => setHelp(null)} />}
        </div>
    );
};

export default PauseMenu;

