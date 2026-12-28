import React, { useCallback, useEffect, useMemo, useState } from 'react';
import ReactDOM from 'react-dom';
import LoadingScreen from './components/LoadingScreen';
import HybridLoader from './components/loaders/HybridLoader';
import { loaderVariant } from './loaders/variant';
import { isWebGLAvailable } from '../Utils/webgl';
import InterfaceUI from './components/InterfaceUI';
import LobbyChoice from './components/LobbyChoice';
import LiveHud, { LiveStandings } from './components/LiveHud';
import { useHud } from './hudState';
import Garage, { GarageState, type GarageTunes } from './components/Garage';
import CarPicker, { carThumb } from './components/CarPicker';
import { isLowPowerDevice } from '../Utils/Device';
import GraphicsInfo from './components/GraphicsInfo';
import PhotoMode from './components/PhotoMode';
import eventBus from './EventBus';
import { carOptions, getStoredCarId, storeCarId } from '../carOptions';
import type { MultiplayerState } from '../Racing/Multiplayer/MultiplayerService';
import { readAssistSettings } from '../Racing/Vehicle/assists';
import './style.css';
import ShellCredits from './components/ShellCredits';
import { buildInviteLink, getInviteLobbyCode } from '../Racing/Multiplayer/invite';
import { padShared } from '../Gamepad/pad';
import { readGhostMode, readGhostPick, type GhostMode, type GhostPick } from '../Racing/Ghost/ghostMode';
import { readLineMode, type LineMode } from '../Racing/Track/lineMode';
import { STEERING_KEY, readSteering } from '../Racing/Input/steering';
import { readStartTrack, writeStartTrack, type StartTrack } from '../Racing/Track/startTrack';
import PauseMenu, { type CameraViewName, type MenuTab } from './components/PauseMenu';
import {
    readResolutionScale,
    readShowFps,
    writeResolutionScale,
    writeShowFps,
} from '../Racing/Visuals/graphicsPresets';
import { readCockpitFov, writeCockpitFov } from '../Racing/Vehicle/cockpit';
import LapCard, { type LapEntry } from './components/LapCard';
import PlayerCard from './components/PlayerCard';
import LapResultBanner from './components/LapResultBanner';
import WatchMode from './components/WatchMode';
import RemovedLapCard from './components/RemovedLapCard';
import {
    dismissRemovedNotice,
    readRemovedNotices,
    type RemovedLap,
} from '../Racing/Leaderboard/removedLaps';
import TrackMap from './components/TrackMap';
import NameCard from './components/NameCard';
import { isDefaultDriverName } from '../Racing/Multiplayer/driverName';
import {
    DEFAULT_DRAFT,
    profilePayload,
    readDraft,
    readIdentity,
    writeDraft,
    type PlayerProfile,
    type ProfileDraft,
} from '../Racing/Profile/profile';
import type { SaveStatus } from '../Racing/Profile/ProfileService';
import { CONTACT } from '../World/screens/roomFacts';

const QUALITY_MODE_KEY = 'yassinverse:qualityMode';
const RENDER_MODE_KEY = 'yassinverse:renderMode';
const VOLUME_KEY = 'yassinverse:masterVolume';
const MUTE_KEY = 'yassinverse:muted';
const MULTIPLAYER_NAME_KEY = 'yassinverse:nordschleife:multiplayer:name:v1';
const LAST_LOBBY_CODE_KEY = 'yassinverse:nordschleife:multiplayer:lastLobbyCode:v1';

type QualityMode = 'auto' | 'quality' | 'performance';

// the room panel's two ways in, so the drift park isn't only behind a menu
const START_TRACKS: Array<[StartTrack, string, string]> = [
    ['ring', 'Nordschleife', 'Hot laps, ghosts and lobbies'],
    ['drift', 'Drift park', 'Points for every drift'],
];

const RENDER_MODES: { mode: QualityMode; label: string }[] = [
    { mode: 'auto', label: 'Auto' },
    { mode: 'quality', label: 'Quality' },
    { mode: 'performance', label: 'Performance' },
];

const RenderModeButtons = ({
    mode,
    onChange,
}: {
    mode: QualityMode;
    onChange: (mode: QualityMode) => void;
}) => (
    <>
        {RENDER_MODES.map((option) => (
            <button
                key={option.mode}
                type="button"
                className={mode === option.mode ? 'active' : ''}
                onClick={() => onChange(option.mode)}
            >
                {option.label}
            </button>
        ))}
    </>
);

type DriftBoardEntry = {
    id: string;
    name: string;
    score: number;
    lapTimeMs: number;
    carId: string;
};

type DebugStats = {
    fps?: number;
    frameMs?: number;
    physicsMs?: number;
    speedKph?: number;
    grounded?: boolean;
    wheelContactCount?: number;
    suspensionCompression?: number[];
    roadNormal?: [number, number, number];
};

type TouchControlName = 'throttle' | 'brake' | 'steerLeft' | 'steerRight' | 'handbrake';

type LeaderboardEntry = LapEntry;

const defaultMultiplayerState: MultiplayerState = {
    mode: 'solo',
    supported: false,
    connecting: false,
    connected: false,
    lobbyCode: null,
    localSessionId: '',
    localPlayerName: 'Driver',
    localCarId: getStoredCarId(),
    isHost: false,
    error: null,
    players: [],
    laps: [],
};

const getStoredQualityMode = (): QualityMode => {
    try {
        const value = window.localStorage.getItem(RENDER_MODE_KEY);
        if (
            value === 'auto' ||
            value === 'quality' ||
            value === 'performance'
        ) {
            return value;
        }
        // the old setting saved 'quality' on every visit, so only an explicit
        // performance pick carries over
        return window.localStorage.getItem(QUALITY_MODE_KEY) === 'performance'
            ? 'performance'
            : 'auto';
    } catch {
        return 'auto';
    }
};

const getStoredVolume = () => {
    try {
        const value = window.localStorage.getItem(VOLUME_KEY);
        const parsed = value ? Number(value) : 1;
        if (Number.isFinite(parsed)) {
            return Math.min(1, Math.max(0, parsed));
        }
    } catch (error) {
        return 1;
    }
    return 1;
};

const getStoredMuted = () => {
    try {
        return window.localStorage.getItem(MUTE_KEY) === '1';
    } catch {
        return false;
    }
};

const isTouchRaceDevice = () =>
    Boolean(
        window.matchMedia?.('(pointer: coarse)').matches ||
            window.matchMedia?.('(max-width: 820px)').matches ||
            window.matchMedia?.('(max-height: 520px)').matches
    );

// phones: the room panel folds to a menu button and the hint
const COMPACT_PANEL_QUERY = '(max-width: 768px), (max-height: 520px)';
const isCompactScreen = () =>
    Boolean(window.matchMedia?.(COMPACT_PANEL_QUERY).matches);

const setTouchControl = (control: TouchControlName, active: boolean) => {
    eventBus.dispatch('race:touchControl', { control, active });
};

const RaceTouchButton = ({
    control,
    label,
    className = '',
}: {
    control: TouchControlName;
    label: string;
    className?: string;
}) => {
    const activate = (event: React.PointerEvent<HTMLButtonElement>) => {
        event.preventDefault();
        event.currentTarget.setPointerCapture?.(event.pointerId);
        setTouchControl(control, true);
    };
    const deactivate = (event: React.PointerEvent<HTMLButtonElement>) => {
        event.preventDefault();
        setTouchControl(control, false);
    };

    return (
        <button
            type="button"
            className={`race-touch-button ${className}`}
            onPointerDown={activate}
            onPointerUp={deactivate}
            onPointerCancel={deactivate}
            onPointerLeave={deactivate}
        >
            {label}
        </button>
    );
};

const getStoredMultiplayerName = () => {
    try {
        const value = window.localStorage.getItem(MULTIPLAYER_NAME_KEY);
        const clean = String(value || '')
            .replace(/[^a-zA-Z0-9 _-]/g, '')
            .trim()
            .slice(0, 16);
        return isDefaultDriverName(clean) ? '' : clean;
    } catch {
        return '';
    }
};

// nobody has picked a name on this device yet. no storage, no asking every time
const needsDriverName = () => {
    try {
        return isDefaultDriverName(window.localStorage.getItem(MULTIPLAYER_NAME_KEY));
    } catch {
        return false;
    }
};

const sanitizeLobbyCode = (value: string) =>
    String(value || '')
        .toUpperCase()
        .replace(/[^A-Z0-9]/g, '')
        .slice(0, 8);

const getStoredLobbyCode = () => {
    const invite = getInviteLobbyCode();
    if (invite) return invite;
    try {
        return sanitizeLobbyCode(
            window.localStorage.getItem(LAST_LOBBY_CODE_KEY) || ''
        );
    } catch {
        return '';
    }
};

const formatLapTime = (valueMs: number) => {
    const totalMs = Math.max(0, Math.floor(valueMs));
    const minutes = Math.floor(totalMs / 60000);
    const seconds = Math.floor((totalMs % 60000) / 1000);
    const milliseconds = totalMs % 1000;
    return `${String(minutes).padStart(2, '0')}:${String(seconds).padStart(
        2,
        '0'
    )}.${String(milliseconds).padStart(3, '0')}`;
};

// the hybrid by default; ?loader=bios, or no webgl, gets the bios screen
const Loader = () => {
    const [variant] = useState(() => (isWebGLAvailable() ? loaderVariant() : 'bios'));
    return variant === 'hybrid' ? <HybridLoader /> : <LoadingScreen />;
};

const App = () => {
    const [showHint, setShowHint] = useState(false);
    const [selectedCar, setSelectedCar] = useState(() => getStoredCarId());
    const [pickerOpen, setPickerOpen] = useState(false);
    const [pickLive] = useState(() => !isLowPowerDevice());
    const closePicker = useCallback(() => setPickerOpen(false), []);
    const openPicker = useCallback(() => setPickerOpen(true), []);
    const [freeCamActive, setFreeCamActive] = useState(false);
    const [freeCamPending, setFreeCamPending] = useState(false);
    const [raceModeActive, setRaceModeActive] = useState(false);
    // a monitor (or the flipper, the pc) is the camera's focus: the room
    // panel steps aside so it doesn't sit over the screen
    const [roomFocus, setRoomFocus] = useState(false);
    // the desk view: the panel folds to a small tab so it clears the top screen
    const [deskView, setDeskView] = useState(false);
    const [compactPanel, setCompactPanel] = useState(() => isCompactScreen());
    const [panelOpen, setPanelOpen] = useState(false);
    const [tapToBegin] = useState(
        () => Boolean(window.matchMedia?.('(pointer: coarse)').matches)
    );
    const [racePaused, setRacePaused] = useState(false);
    const [photoMode, setPhotoMode] = useState(false);
    // the fly in from the room is still going
    const [transitionLocked, setTransitionLocked] = useState(false);
    const [askName, setAskName] = useState(false);
    const [pointerLocked, setPointerLocked] = useState(false);
    const [qualityMode, setQualityMode] = useState<QualityMode>(() =>
        getStoredQualityMode()
    );
    const [renderScale, setRenderScale] = useState<number | null>(null);
    const [resolutionScale, setResolutionScale] = useState<number | null>(() =>
        readResolutionScale()
    );
    const [showFps, setShowFps] = useState<boolean>(() => readShowFps());
    const [cameraView, setCameraView] = useState<CameraViewName>('chase');
    const [cockpitFov, setCockpitFov] = useState<number>(() => readCockpitFov());
    const [trackMenuOpen, setTrackMenuOpen] = useState(false);
    const [volume, setVolume] = useState(() => getStoredVolume());
    const [muted, setMuted] = useState(() => getStoredMuted());
    const bestLapMs = useHud((hud) => hud.bestLapMs || 0);
    const raceEntered = useHud((hud) => Boolean(hud.race?.entered));
    // lined up or racing in a lobby race: no garage until it's over
    const inLobbyRace = useHud((hud) =>
        Boolean(hud.race?.entered && hud.race.phase !== 'finished')
    );
    // only the menu shows it here, and it changes with every update
    const menuRace = useHud((hud) => (racePaused && hud.race) || null);
    const [leaderboard, setLeaderboard] = useState<LeaderboardEntry[]>([]);
    const [playerName, setPlayerName] = useState(() => getStoredMultiplayerName());
    const [lobbyCodeInput, setLobbyCodeInput] = useState(() => getStoredLobbyCode());
    const [multiplayer, setMultiplayer] = useState<MultiplayerState>(
        defaultMultiplayerState
    );
    const [lobbyCodeCopyState, setLobbyCodeCopyState] = useState('');
    const [graphicsInfoOpen, setGraphicsInfoOpen] = useState(false);
    const raceDebugView = new URLSearchParams(window.location.search).has(
        'raceDebug'
    );
    const [touchRaceDevice, setTouchRaceDevice] = useState(() =>
        isTouchRaceDevice()
    );
    const [rotateHint, setRotateHint] = useState(false);
    const [graphicsContextLost, setGraphicsContextLost] = useState(false);
    const [debugStats, setDebugStats] = useState<DebugStats | null>(null);
    const [assists, setAssists] = useState(() => readAssistSettings());
    const [ghostMode, setGhostMode] = useState<GhostMode>(() => readGhostMode());
    const [ghostPick, setGhostPick] = useState<GhostPick | null>(() => readGhostPick());
    // a board lap's card, open over the pause menu, and the lap being watched
    const [lapCard, setLapCard] = useState<LapEntry | null>(null);
    // its place on the board it was opened from, 0 when that isn't known
    const [lapCardRank, setLapCardRank] = useState(0);
    const [watching, setWatching] = useState<{ durationMs: number } | null>(null);
    const closeLapCard = useCallback(() => setLapCard(null), []);
    const openLapCard = useCallback((entry: LapEntry, rank: number) => {
        setLapCardRank(rank);
        setLapCard(entry);
    }, []);
    // a driver's card, the menu's tab, and this device's profile
    const [playerCard, setPlayerCard] = useState<string | null>(null);
    const closePlayerCard = useCallback(() => setPlayerCard(null), []);
    const [menuTab, setMenuTab] = useState<MenuTab>('quick');
    const [profileDraft, setProfileDraft] = useState<ProfileDraft>(() => readDraft());
    const [profileStatus, setProfileStatus] = useState<SaveStatus | null>(null);
    const [myId, setMyId] = useState<string | null>(() => readIdentity()?.id || null);
    // the saved name turned out to be another driver's
    const [nameTaken, setNameTaken] = useState(false);
    const stopWatching = useCallback(() => eventBus.dispatch('race:watchStop', {}), []);
    // this device's laps taken off the board, waiting to be explained
    const [removedLaps, setRemovedLaps] = useState<RemovedLap[]>(() => readRemovedNotices());
    const dismissRemovedLap = useCallback(
        () => setRemovedLaps((laps) => (laps[0] ? dismissRemovedNotice(laps[0].lapId) : laps)),
        []
    );
    const [lineMode, setLineMode] = useState<LineMode>(() => readLineMode());
    const [steering, setSteering] = useState(() => readSteering());
    const [lobbyChoiceOpen, setLobbyChoiceOpen] = useState(false);
    const [trackOutline, setTrackOutline] = useState<number[][]>([]);
    const [garageOpen, setGarageOpen] = useState(false);
    const [leaderboardBoard, setLeaderboardBoard] = useState<'stock' | 'tuned'>('stock');
    const [trackState, setTrackState] = useState<{ track: 'ring' | 'drift'; building: boolean }>({
        track: 'ring',
        building: false,
    });
    const [driftBoard, setDriftBoard] = useState<DriftBoardEntry[]>([]);
    const [startTrack, setStartTrack] = useState<StartTrack>(readStartTrack);
    const pickStartTrack = (track: StartTrack) => {
        setStartTrack(track);
        writeStartTrack(track);
    };
    const [garageState, setGarageState] = useState<GarageState | null>(null);
    const [garageTunes, setGarageTunes] = useState<GarageTunes | null>(null);
    // the lobby card comes back after the garage when it was opened from it
    const [garageFromCard, setGarageFromCard] = useState(false);
    const openGarage = useCallback((fromCard: boolean) => {
        setGarageFromCard(fromCard);
        setLobbyChoiceOpen(false);
        setGarageOpen(true);
        eventBus.dispatch('race:garageOpen', { open: true });
    }, []);
    const closeGarage = useCallback(() => {
        setGarageOpen(false);
        eventBus.dispatch('race:garageOpen', { open: false });
        setGarageFromCard((fromCard) => {
            if (fromCard) setLobbyChoiceOpen(true);
            return false;
        });
    }, []);
    const closeLobbyChoice = useCallback(() => setLobbyChoiceOpen(false), []);
    // the race panel's garage button and its G key. a locked mouse is let go
    // so the garage can be clicked, and the lobby card comes back after it
    const openGarageFromRace = useCallback(() => {
        if (document.pointerLockElement) document.exitPointerLock();
        openGarage(lobbyChoiceOpen);
    }, [openGarage, lobbyChoiceOpen]);
    // the black cut in and out of the garage from the homepage button
    const [garageFade, setGarageFade] = useState<'' | 'open' | 'home'>('');
    const openGarageFromHome = useCallback(() => {
        setGarageFade('open');
        eventBus.dispatch('garage:fromHome', {});
    }, []);
    const garageToHome = useCallback(() => {
        setGarageFade('home');
        setGarageOpen(false);
        setGarageFromCard(false);
        eventBus.dispatch('race:garageOpen', { open: false });
        // the cut is black before the room comes back
        window.setTimeout(() => eventBus.dispatch('garage:backHome', {}), 280);
    }, []);

    useEffect(() => {
        // holdHint: the loading screen says when (loader:showHint), after its
        // finish, so the panel doesn't crowd it. a timeout in case it never does
        eventBus.on('loadingScreenDone', (data?: { holdHint?: boolean }) => {
            if (!data?.holdHint) {
                setShowHint(true);
                return;
            }
            const show = () => setShowHint(true);
            eventBus.on('loader:showHint', show);
            window.setTimeout(show, 6000);
        });

        eventBus.on(
            'raceMode:changed',
            (state: { active?: boolean; paused?: boolean } | undefined) => {
                const active = Boolean(state?.active);
                setRaceModeActive(active);
                setRacePaused(Boolean(state?.paused));
                if (active) {
                    setFreeCamActive(false);
                    setFreeCamPending(false);
                }
                if (!active) {
                    setPointerLocked(false);
                    setLobbyChoiceOpen(false);
                    setGarageOpen(false);
                    setLapCard(null);
                    setPlayerCard(null);
                }
            }
        );

        eventBus.on('race:lobbyChoice', () => setLobbyChoiceOpen(true));
        eventBus.on('race:transitionLock', (state?: { locked?: boolean }) =>
            setTransitionLocked(Boolean(state?.locked))
        );
        eventBus.on('race:garageFromHome', (state?: { failed?: boolean }) => {
            if (!state?.failed) {
                setGarageFromCard(false);
                setLobbyChoiceOpen(false);
                setGarageOpen(true);
                eventBus.dispatch('race:garageOpen', { open: true });
            }
            window.setTimeout(() => setGarageFade(''), state?.failed ? 0 : 350);
        });
        eventBus.on('garage:home', () => window.setTimeout(() => setGarageFade(''), 300));
        eventBus.on('race:garageState', (state: GarageState) => setGarageState(state));
        eventBus.on('race:garageTunes', (tunes: GarageTunes) => setGarageTunes(tunes));
        eventBus.on('race:trackOutline', (state: { points?: number[][] } | undefined) => {
            if (state?.points?.length) setTrackOutline(state.points);
        });
        eventBus.on(
            'race:trackState',
            (state: { track?: 'ring' | 'drift'; building?: boolean } | undefined) => {
                setTrackState({
                    track: state?.track === 'drift' ? 'drift' : 'ring',
                    building: Boolean(state?.building),
                });
            }
        );
        eventBus.on('race:driftBoard', (state: { entries?: DriftBoardEntry[] } | undefined) => {
            setDriftBoard(state?.entries || []);
        });

        eventBus.on('race:pauseState', (state: { paused?: boolean }) => {
            setRacePaused(Boolean(state?.paused));
            setTrackMenuOpen(false);
            if (!state?.paused) {
                setLapCard(null);
                setPlayerCard(null);
                // esc opens the quick menu with Track Switcher & live Graphics right up front
                setMenuTab('quick');
            }
        });

        eventBus.on('race:cameraView', (state: { view?: string } | undefined) => {
            const v = state?.view;
            if (
                v === 'cockpit' ||
                v === 'hood' ||
                v === 'chase' ||
                v === 'far' ||
                v === 'bumper'
            ) {
                setCameraView(v);
            }
        });

        eventBus.on('race:profileStatus', (state: { status?: SaveStatus } | undefined) => {
            setProfileStatus(state?.status || null);
            setMyId(readIdentity()?.id || null);
            // someone else has the name: the name card asks for another
            if (state?.status === 'taken') setNameTaken(true);
            else if (state?.status === 'saved') setNameTaken(false);
        });

        eventBus.on('race:watchState', (state: { on?: boolean; durationMs?: number } | undefined) => {
            setWatching(state?.on ? { durationMs: Number(state.durationMs) || 0 } : null);
        });

        eventBus.on('race:removedLaps', () => setRemovedLaps(readRemovedNotices()));

        eventBus.on('race:photoState', (state: { on?: boolean } | undefined) => {
            setPhotoMode(Boolean(state?.on));
        });

        // lining up for a lobby race closes whatever is open over the race
        eventBus.on('race:lobbyRaceState', (state: { phase?: string } | undefined) => {
            if (state?.phase !== 'countdown') return;
            setGarageOpen(false);
            setGarageFromCard(false);
            setLobbyChoiceOpen(false);
            setPickerOpen(false);
        });

        eventBus.on(
            'race:pointerLockChanged',
            (state: { locked?: boolean } | undefined) => {
                setPointerLocked(Boolean(state?.locked));
            }
        );

        eventBus.on('room:focus', (state: { target?: string | null } | undefined) => {
            const focused = Boolean(state?.target);
            setRoomFocus(focused);
            const active = document.activeElement;
            if (focused && active instanceof HTMLElement && active.closest('.look-hint')) active.blur();
        });
        eventBus.on('camera:view', (state: { key?: string } | undefined) => {
            setDeskView(state?.key === 'desk');
            setPanelOpen(false);
        });

        eventBus.on(
            'freeCam:state',
            (state: { active?: boolean; pending?: boolean } | undefined) => {
                setFreeCamActive(Boolean(state?.active));
                setFreeCamPending(Boolean(state?.pending));
            }
        );

        eventBus.on(
            'race:leaderboardUpdate',
            (payload: { entries?: LeaderboardEntry[]; board?: string }) => {
                setLeaderboard(payload?.entries || []);
                // the race turns the hud to the board your laps go on
                if (payload?.board === 'stock' || payload?.board === 'tuned') {
                    setLeaderboardBoard(payload.board);
                }
            }
        );

        eventBus.on(
            'race:multiplayerState',
            (state: MultiplayerState | undefined) => {
                if (!state) return;
                setMultiplayer(state);
            }
        );

        eventBus.on('graphics:contextLost', () => {
            setGraphicsContextLost(true);
        });

        eventBus.on(
            'render:resolution',
            (state: { ratio?: number } | undefined) => {
                if (state?.ratio) setRenderScale(state.ratio);
            }
        );

        eventBus.on('graphics:contextRestored', () => {
            setGraphicsContextLost(false);
        });

        eventBus.on('race:debugStats', (stats: DebugStats) => {
            setDebugStats(stats);
        });

        // the vehicle stores the choice, this just mirrors it
        eventBus.on('race:assists', () => {
            window.setTimeout(() => setAssists(readAssistSettings()), 0);
        });

        eventBus.dispatch('race:requestLeaderboard', {});
        eventBus.dispatch('race:multiplayerSetName', { playerName });
        eventBus.dispatch('race:multiplayerRequestState', {});
    }, []);

    useEffect(() => {
        const query = window.matchMedia?.(COMPACT_PANEL_QUERY);
        if (!query) return;
        const update = () => setCompactPanel(query.matches);
        query.addEventListener?.('change', update);
        return () => query.removeEventListener?.('change', update);
    }, []);

    useEffect(() => {
        const mediaQueries = [
            window.matchMedia?.('(pointer: coarse)'),
            window.matchMedia?.('(max-width: 820px)'),
            window.matchMedia?.('(max-height: 520px)'),
        ].filter(Boolean) as MediaQueryList[];
        const updateTouchDevice = () => setTouchRaceDevice(isTouchRaceDevice());
        mediaQueries.forEach((query) => {
            query.addEventListener?.('change', updateTouchDevice);
        });
        window.addEventListener('resize', updateTouchDevice);
        return () => {
            mediaQueries.forEach((query) => {
                query.removeEventListener?.('change', updateTouchDevice);
            });
            window.removeEventListener('resize', updateTouchDevice);
        };
    }, []);

    useEffect(() => {
        document.body.classList.toggle('race-mode-active', raceModeActive);
        document.body.classList.toggle(
            'race-mode-touch',
            raceModeActive && touchRaceDevice
        );
        return () => {
            document.body.classList.remove('race-mode-active');
            document.body.classList.remove('race-mode-touch');
        };
    }, [raceModeActive, touchRaceDevice]);

    useEffect(() => {
        if (!raceModeActive) {
            setRotateHint(false);
            eventBus.dispatch('race:inputReset', { source: 'raceModeInactive' });
        }
    }, [raceModeActive]);

    useEffect(() => {
        eventBus.dispatch('race:qualityChange', { mode: qualityMode });
        try {
            window.localStorage.setItem(RENDER_MODE_KEY, qualityMode);
        } catch (error) {
            return;
        }
    }, [qualityMode]);

    useEffect(() => {
        eventBus.dispatch('race:resolutionScale', { scale: resolutionScale });
        writeResolutionScale(resolutionScale);
    }, [resolutionScale]);

    useEffect(() => {
        writeShowFps(showFps);
    }, [showFps]);

    useEffect(() => {
        eventBus.dispatch('race:cockpitFov', { fov: cockpitFov });
        writeCockpitFov(cockpitFov);
    }, [cockpitFov]);

    useEffect(() => {
        eventBus.dispatch('masterVolumeChange', { volume });
        try {
            window.localStorage.setItem(VOLUME_KEY, String(volume));
        } catch (error) {
            return;
        }
    }, [volume]);

    useEffect(() => {
        eventBus.dispatch('muteToggle', muted);
        try {
            window.localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
        } catch (error) {
            return;
        }
    }, [muted]);

    useEffect(() => {
        eventBus.dispatch('race:steering', { sensitivity: steering });
        try {
            window.localStorage.setItem(STEERING_KEY, String(steering));
        } catch {
            // still applies, just not saved
        }
    }, [steering]);

    useEffect(() => {
        if (!multiplayer.lobbyCode) return;
        try {
            window.localStorage.setItem(
                LAST_LOBBY_CODE_KEY,
                sanitizeLobbyCode(multiplayer.lobbyCode)
            );
        } catch {
            // no-op
        }
    }, [multiplayer.lobbyCode]);

    const selectCar = (nextCar: string) => {
        setSelectedCar(nextCar);
        storeCarId(nextCar);
        eventBus.dispatch('carChange', nextCar);
    };
    // a setup from a driver's or a lap's card on your car, switched to theirs.
    // your profile shows it once it's saved again
    const [setupsUsed, setSetupsUsed] = useState(0);
    const applySetup = (carId: string, tune: string) => {
        if (!carOptions.some((car) => car.id === carId)) return;
        if (carId !== selectedCar) selectCar(carId);
        eventBus.dispatch('race:applySetup', { tune });
        setSetupsUsed((count) => count + 1);
    };
    const handleCarChange = (
        event: React.ChangeEvent<HTMLSelectElement>
    ) => selectCar(event.target.value);

    const handleViewToggle = () => {
        if (raceModeActive || freeCamPending) return;
        const nextState = !freeCamActive;
        if (nextState) {
            setFreeCamPending(true);
        } else {
            setFreeCamActive(false);
            setFreeCamPending(false);
        }
        eventBus.dispatch('freeCamToggle', nextState);
    };

    const requestMobileRacePresentation = async () => {
        if (!touchRaceDevice) return;
        setRotateHint(true);
        try {
            const root = document.documentElement as HTMLElement & {
                requestFullscreen?: () => Promise<void>;
            };
            if (root.requestFullscreen && !document.fullscreenElement) {
                await root.requestFullscreen();
            }
        } catch {
            // Fullscreen is best-effort on mobile browsers.
        }

        try {
            const orientation = (screen as Screen & {
                orientation?: {
                    lock?: (orientation: string) => Promise<void>;
                };
            }).orientation;
            await orientation?.lock?.('landscape');
        } catch {
            // iOS Safari and some embedded browsers do not expose orientation lock.
        }
    };

    const handleRaceToggle = () => {
        if (raceModeActive) {
            eventBus.dispatch('raceMode:exit', {
                fromUI: true,
            });
            return;
        }

        if (multiplayer.mode === 'lobby' && multiplayer.connected) {
            void requestMobileRacePresentation();
            eventBus.dispatch('raceMode:start', {
                fromUI: true,
            });
            return;
        }

        void requestMobileRacePresentation();
        eventBus.dispatch('race:multiplayerPlaySolo', {
            playerName,
            startRace: true,
            track: startTrack,
        });
    };

    const handlePauseMenu = (tab: MenuTab = 'quick') => {
        setTrackMenuOpen(false);
        setMenuTab(tab);
        eventBus.dispatch('race:setPaused', { paused: true });
    };

    const handleCameraView = (view: CameraViewName) => {
        setCameraView(view);
        eventBus.dispatch('race:setCameraView', { view });
    };

    const handleSwitchTrackFromHud = (next: 'ring' | 'drift') => {
        setTrackMenuOpen(false);
        if (next === trackState.track) return;
        eventBus.dispatch('race:setTrack', { track: next });
    };

    const handleDriveTrackFromGarage = useCallback(
        (next: 'ring' | 'drift') => {
            if (next !== trackState.track) {
                eventBus.dispatch('race:setTrack', { track: next });
            }
            closeGarage();
        },
        [trackState.track, closeGarage]
    );

    const handleResumeRace = () => {
        eventBus.dispatch('race:setPaused', { paused: false });
        // a controller drives without the mouse, and a lock needs a click
        if (!padShared.active) {
            eventBus.dispatch('race:requestPointerLock', { fromUI: true });
        }
    };

    const handleResetVehicle = () => {
        eventBus.dispatch('race:resetVehicle', {});
    };

    const handleMuteToggle = () => {
        setMuted((current) => !current);
    };

    const handleQualityChange = (mode: QualityMode) => {
        setQualityMode(mode);
    };

    const savePlayerName = (nextName: string) => {
        setPlayerName(nextName);
        eventBus.dispatch('race:multiplayerSetName', {
            playerName: nextName,
        });
        try {
            window.localStorage.setItem(MULTIPLAYER_NAME_KEY, nextName);
        } catch {
            // no-op
        }
    };

    const handlePlayerNameChange = (
        event: React.ChangeEvent<HTMLInputElement>
    ) => {
        savePlayerName(event.target.value.slice(0, 16));
    };

    const handlePlaySolo = () => {
        void requestMobileRacePresentation();
        // opened from an invite link: the play button joins that lobby
        const invite = getInviteLobbyCode();
        if (invite && multiplayer.mode !== 'lobby') {
            eventBus.dispatch('race:multiplayerJoinLobby', {
                playerName,
                lobbyCode: invite,
                startRace: true,
            });
            return;
        }
        eventBus.dispatch('race:multiplayerPlaySolo', {
            playerName,
            startRace: true,
            track: startTrack,
        });
    };

    const handleCreateLobby = () => {
        void requestMobileRacePresentation();
        eventBus.dispatch('race:multiplayerCreateLobby', {
            playerName,
            startRace: true,
        });
    };

    const handleJoinLobby = () => {
        const lobbyCode = sanitizeLobbyCode(lobbyCodeInput);
        setLobbyCodeInput(lobbyCode);
        if (!lobbyCode) return;
        try {
            window.localStorage.setItem(LAST_LOBBY_CODE_KEY, lobbyCode);
        } catch {
            // no-op
        }
        void requestMobileRacePresentation();
        eventBus.dispatch('race:multiplayerJoinLobby', {
            playerName,
            lobbyCode,
            startRace: true,
        });
    };

    const handleLeaveLobby = () => {
        const rememberedCode = sanitizeLobbyCode(multiplayer.lobbyCode || lobbyCodeInput);
        if (rememberedCode) {
            setLobbyCodeInput(rememberedCode);
            try {
                window.localStorage.setItem(LAST_LOBBY_CODE_KEY, rememberedCode);
            } catch {
                // no-op
            }
        }
        eventBus.dispatch('race:multiplayerLeaveLobby', {});
    };

    const handleRejoinLastLobby = () => {
        const code = sanitizeLobbyCode(multiplayer.lobbyCode || lobbyCodeInput);
        if (!code) return;
        setLobbyCodeInput(code);
        void requestMobileRacePresentation();
        eventBus.dispatch('race:multiplayerJoinLobby', {
            playerName,
            lobbyCode: code,
            startRace: true,
        });
    };

    // copies a link that joins this lobby, not just the code
    const handleCopyLobbyCode = async () => {
        const lobby = multiplayer.lobbyCode || '';
        if (!lobby) return;
        const code = buildInviteLink(lobby);

        try {
            if (navigator.clipboard?.writeText) {
                await navigator.clipboard.writeText(code);
            } else {
                const input = document.createElement('input');
                input.value = code;
                document.body.appendChild(input);
                input.select();
                document.execCommand('copy');
                document.body.removeChild(input);
            }
            setLobbyCodeCopyState('Copied');
        } catch {
            setLobbyCodeCopyState('Copy failed');
        }

        window.setTimeout(() => {
            setLobbyCodeCopyState('');
        }, 1200);
    };

    // photo mode and a watched lap leave nothing over the view but their bar
    const sceneOnly = photoMode || Boolean(watching);
    // a lap on the board: paused, its card over the menu
    const openLap = (entry: LapEntry, rank: number) => {
        if (!racePaused) eventBus.dispatch('race:pauseRequest', { source: 'board' });
        openLapCard(entry, rank);
    };
    const multiplayerBusy = multiplayer.connecting;
    const hasJoinCode = sanitizeLobbyCode(lobbyCodeInput).length >= 4;
    const panelMenu = compactPanel && !raceModeActive && !deskView;
    const panelFolded = panelMenu && !panelOpen;
    // the room view on a desktop: folded until hovered, like the desk view's tab
    const panelHover = !raceModeActive && !panelMenu && !deskView;
    // a clicked button keeps the focus, which would hold a hover panel open
    const releasePanel = useCallback((event: React.MouseEvent<HTMLElement>) => {
        const active = document.activeElement;
        if (
            active instanceof HTMLElement &&
            event.currentTarget.contains(active) &&
            !active.matches(':focus-visible')
        )
            active.blur();
    }, []);

    useEffect(() => {
        if (!raceModeActive || garageOpen || racePaused) return undefined;
        const onKey = (event: KeyboardEvent) => {
            if (event.repeat || event.metaKey || event.ctrlKey || event.altKey) return;
            const target = event.target as HTMLElement | null;
            if (target?.closest('input, textarea, select, [contenteditable]')) return;
            // not while the camera flies in from the room
            if (document.body.classList.contains('race-transition')) return;
            if (event.code === 'KeyG' && !inLobbyRace) {
                event.preventDefault();
                openGarageFromRace();
            } else if (event.code === 'KeyM') {
                event.preventDefault();
                if (document.pointerLockElement) document.exitPointerLock();
                setMenuTab('quick');
                eventBus.dispatch('race:setPaused', { paused: true });
            } else if (event.code === 'KeyL') {
                event.preventDefault();
                eventBus.dispatch('race:toggleLamps', undefined);
            }
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [raceModeActive, garageOpen, racePaused, inLobbyRace, openGarageFromRace]);

    // the first drive on a device asks for a name, once the car is on the
    // road, and so does a name that turned out to be someone else's
    useEffect(() => {
        if (!raceModeActive) setAskName(false);
        else if (!racePaused && !garageOpen && !transitionLocked && (nameTaken || needsDriverName())) {
            setAskName(true);
        }
    }, [raceModeActive, racePaused, garageOpen, transitionLocked, nameTaken]);

    // the profile goes out a moment after the last change, as a race starts
    // and when the garage closes or a card's setup goes on (its setups are on
    // the profile). an unchanged one isn't sent again
    useEffect(() => {
        if (!raceModeActive || askName || garageOpen || transitionLocked) return undefined;
        // the first drive's name card comes first
        if (isDefaultDriverName(playerName)) return undefined;
        const timer = window.setTimeout(
            () => eventBus.dispatch('race:profileSave', profilePayload(playerName, profileDraft, selectedCar)),
            900
        );
        return () => window.clearTimeout(timer);
    }, [raceModeActive, askName, garageOpen, transitionLocked, playerName, profileDraft, selectedCar, setupsUsed]);

    const changeProfile = useCallback((draft: ProfileDraft) => {
        setProfileDraft(draft);
        writeDraft(draft);
    }, []);

    // this device signed in to a profile from another: its name and badge
    // here too (its setups are on the car already)
    const signedIn = (player: PlayerProfile) => {
        savePlayerName(player.name);
        changeProfile({
            avatar: player.avatar,
            color: player.color,
            number: player.number,
            bio: player.bio,
            car: player.car,
        });
        setMyId(player.id);
        setProfileStatus(null);
        setNameTaken(false);
        setAskName(false);
    };

    // signed out: a new driver, asked for a name on the next drive
    const signedOut = () => {
        savePlayerName('');
        changeProfile({ ...DEFAULT_DRAFT });
        setMyId(null);
        setProfileStatus(null);
    };

    // your own card falls back on what's on this device
    const localPlayer = useMemo(
        () =>
            myId && playerCard === myId
                ? { id: myId, ...profilePayload(playerName, profileDraft, selectedCar), createdAt: '' }
                : null,
        [myId, playerCard, playerName, profileDraft, selectedCar]
    );

    return (
        <div id="ui-app" className={garageOpen ? 'garage-open' : ''}>
            <Loader />
            {pickerOpen && (
                <CarPicker
                    selected={selectedCar}
                    live={pickLive}
                    right={raceModeActive && garageOpen}
                    onSelect={selectCar}
                    onClose={closePicker}
                />
            )}
            {showHint && !sceneOnly && (
                <div
                    className={[
                        'look-hint',
                        raceModeActive && 'racing',
                        roomFocus && 'room-focused',
                        deskView && !roomFocus && 'room-desk',
                        panelHover && !roomFocus && 'room-hover',
                        panelMenu && 'compact',
                        panelFolded && 'folded',
                    ]
                        .filter(Boolean)
                        .join(' ')}
                    data-label="Menu"
                    data-prevent-click
                    tabIndex={deskView || panelHover ? 0 : -1}
                    onMouseLeave={deskView || panelHover ? releasePanel : undefined}
                >
                    {panelMenu && (
                        <button
                            type="button"
                            className="look-hint-menu"
                            aria-expanded={panelOpen}
                            onClick={() => setPanelOpen((open) => !open)}
                        >
                            {panelOpen ? 'Close' : 'Menu'}
                        </button>
                    )}
                    <div className="look-hint-begin">
                        <span className="look-hint-pulse" aria-hidden="true" />
                        {raceModeActive ? (
                            <div className="race-track-pill-wrap">
                                <button
                                    type="button"
                                    className={`race-track-pill ${trackMenuOpen ? 'open' : ''}`}
                                    aria-expanded={trackMenuOpen}
                                    aria-haspopup="menu"
                                    disabled={trackState.building || inLobbyRace}
                                    onClick={() => setTrackMenuOpen((open) => !open)}
                                >
                                    <span>
                                        {trackState.track === 'drift'
                                            ? 'Drift Park'
                                            : 'Nordschleife'}
                                    </span>
                                    <em aria-hidden="true">▾</em>
                                </button>
                                {trackMenuOpen && (
                                    <div className="race-track-popover" role="menu">
                                        <button
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={trackState.track === 'ring'}
                                            className={trackState.track === 'ring' ? 'on' : ''}
                                            onClick={() => handleSwitchTrackFromHud('ring')}
                                        >
                                            <strong>Nordschleife (20.8 km)</strong>
                                            <small>Hot laps, ghosts & lobbies</small>
                                        </button>
                                        <button
                                            type="button"
                                            role="menuitemradio"
                                            aria-checked={trackState.track === 'drift'}
                                            className={trackState.track === 'drift' ? 'on' : ''}
                                            onClick={() => handleSwitchTrackFromHud('drift')}
                                        >
                                            <strong>Drift Park</strong>
                                            <small>Wide drift course & scoreboard</small>
                                        </button>
                                    </div>
                                )}
                            </div>
                        ) : (
                            `${tapToBegin ? 'Tap' : 'Click'} anywhere to begin`
                        )}
                    </div>
                    {!raceModeActive && (
                        <a
                            className="look-hint-os"
                            href="https://os.yassin.app"
                            rel="noreferrer noopener"
                            target="_blank"
                        >
                            Visit the inner OS <strong>yassinOS</strong>
                            <svg viewBox="0 0 24 24" aria-hidden="true">
                                <path d="M7 17 17 7M9 7h8v8" />
                            </svg>
                        </a>
                    )}
                    <div className="car-switcher" data-prevent-click>
                        <label htmlFor="car-picker-open">Car</label>
                        <button
                            type="button"
                            id="car-picker-open"
                            className="car-picker-open"
                            aria-haspopup="dialog"
                            onClick={() => setPickerOpen(true)}
                        >
                            <img src={carThumb(selectedCar)} alt="" width={64} height={36} />
                            <span>
                                {carOptions.find((car) => car.id === selectedCar)?.label}
                            </span>
                            <em>Browse</em>
                        </button>
                        {/* kept for scripts and the test harness */}
                        <select
                            id="car-switcher"
                            className="car-switcher-native"
                            aria-hidden="true"
                            tabIndex={-1}
                            value={selectedCar}
                            onChange={handleCarChange}
                        >
                            {carOptions.map((car) => (
                                <option key={car.id} value={car.id}>
                                    {car.label}
                                </option>
                            ))}
                        </select>
                    </div>
                    {!raceModeActive && (
                        <div className="render-mode" data-prevent-click>
                            <span className="look-hint-label">Render</span>
                            <div className="look-hint-segment" role="group" aria-label="Render mode">
                                <RenderModeButtons
                                    mode={qualityMode}
                                    onChange={handleQualityChange}
                                />
                            </div>
                            {qualityMode === 'auto' && renderScale ? (
                                <span className="render-mode-scale">
                                    {renderScale.toFixed(2)}x
                                </span>
                            ) : null}
                            <button
                                type="button"
                                className={`look-hint-chip ${graphicsInfoOpen ? 'active' : ''}`}
                                onClick={() => setGraphicsInfoOpen((v) => !v)}
                            >
                                Info
                            </button>
                        </div>
                    )}
                    {!raceModeActive && graphicsInfoOpen && <GraphicsInfo />}
                    {!raceModeActive && (
                        <div className="view-toggle" data-prevent-click>
                            <button
                                type="button"
                                onClick={handleViewToggle}
                                disabled={freeCamPending}
                            >
                                {freeCamPending
                                    ? 'Entering look around'
                                    : freeCamActive
                                    ? 'Exit look around'
                                    : 'Look around'}
                            </button>
                        </div>
                    )}
                    {!raceModeActive && (
                        <div className="multiplayer-menu" data-prevent-click>
                            <span className="look-hint-label">Drive</span>
                            <div className="track-pick" role="group" aria-label="Track">
                                {START_TRACKS.map(([track, label, hint]) => (
                                    <button
                                        type="button"
                                        key={track}
                                        className={startTrack === track ? 'on' : ''}
                                        aria-pressed={startTrack === track}
                                        onClick={() => pickStartTrack(track)}
                                    >
                                        <TrackMap track={track} />
                                        <strong>{label}</strong>
                                        <small>{hint}</small>
                                    </button>
                                ))}
                            </div>
                            {startTrack === 'drift' && (
                                <p className="track-pick-note">
                                    The drift park is solo. Lobbies drive the Nordschleife.
                                </p>
                            )}
                            <div className="multiplayer-row">
                                <label htmlFor="multiplayer-name">Driver</label>
                                <input
                                    id="multiplayer-name"
                                    value={playerName}
                                    onChange={handlePlayerNameChange}
                                    maxLength={16}
                                    placeholder="Your name"
                                />
                            </div>
                            <div className="multiplayer-actions">
                                <button
                                    type="button"
                                    className="look-hint-primary"
                                    onClick={handlePlaySolo}
                                    disabled={multiplayerBusy}
                                >
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M7 4.5v15l12.5-7.5z" />
                                    </svg>
                                    {startTrack === 'drift' ? 'Play Drift Park' : 'Play Solo'}
                                </button>
                                <button
                                    type="button"
                                    onClick={handleCreateLobby}
                                    disabled={multiplayerBusy}
                                >
                                    Create Lobby
                                </button>
                            </div>
                            <div className="multiplayer-row">
                                <label htmlFor="multiplayer-code">Lobby</label>
                                <input
                                    id="multiplayer-code"
                                    value={lobbyCodeInput}
                                    onChange={(event) =>
                                        setLobbyCodeInput(
                                            sanitizeLobbyCode(event.target.value)
                                        )
                                    }
                                    placeholder="CODE"
                                />
                                <button
                                    type="button"
                                    onClick={handleJoinLobby}
                                    disabled={multiplayerBusy || !hasJoinCode}
                                >
                                    Join
                                </button>
                            </div>
                            <div className="multiplayer-secondary-actions">
                                <button
                                    type="button"
                                    className="look-hint-link"
                                    onClick={handleRejoinLastLobby}
                                    disabled={multiplayerBusy || !hasJoinCode}
                                >
                                    Rejoin Last Lobby
                                </button>
                            </div>
                            {multiplayer.connecting && (
                                <div className="race-lock-hint">
                                    Connecting to lobby...
                                </div>
                            )}
                            {multiplayer.error && (
                                <div className="race-error">
                                    {multiplayer.error}
                                    <button
                                        type="button"
                                        onClick={handleRejoinLastLobby}
                                        disabled={multiplayerBusy || !hasJoinCode}
                                    >
                                        Retry
                                    </button>
                                </div>
                            )}
                            <ShellCredits />
                            {multiplayer.connected && multiplayer.lobbyCode && (
                                <div className="multiplayer-status">
                                    <span>
                                        Lobby {multiplayer.lobbyCode} |{' '}
                                        {multiplayer.players.length} players
                                    </span>
                                    <button
                                        type="button"
                                        onClick={handleCopyLobbyCode}
                                        disabled={multiplayerBusy}
                                    >
                                        {lobbyCodeCopyState || 'Copy Code'}
                                    </button>
                                    <button
                                        type="button"
                                        onClick={handleLeaveLobby}
                                        disabled={multiplayerBusy}
                                    >
                                        Leave
                                    </button>
                                </div>
                            )}
                        </div>
                    )}
                    {raceModeActive && (
                        <div className="race-actions" data-prevent-click>
                            <button
                                type="button"
                                className="race-garage"
                                onClick={openGarageFromRace}
                                disabled={inLobbyRace}
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M21.7 7.1a6 6 0 0 1-7.9 6.7l-7.4 7.4a2.1 2.1 0 0 1-3-3l7.4-7.4a6 6 0 0 1 6.7-7.9l-3.6 3.6 1 2.9 2.9 1z" />
                                </svg>
                                <span>Garage</span>
                                <kbd>G</kbd>
                            </button>
                            {!racePaused && (
                                <button
                                    type="button"
                                    className="race-pause-toggle"
                                    title="Quick Menu, Graphics & Switch Track"
                                    onClick={() => handlePauseMenu('quick')}
                                >
                                    <svg viewBox="0 0 24 24" aria-hidden="true">
                                        <path d="M12 8.8A3.2 3.2 0 1 0 15.2 12 3.2 3.2 0 0 0 12 8.8zm8.9 4.2a7.5 7.5 0 0 0 0-2l2-1.5-2-3.4-2.3.9a7.3 7.3 0 0 0-1.7-1l-.4-2.4h-4l-.4 2.4a7.3 7.3 0 0 0-1.7 1l-2.3-.9-2 3.4 2 1.5a7.5 7.5 0 0 0 0 2l-2 1.5 2 3.4 2.3-.9a7.3 7.3 0 0 0 1.7 1l.4 2.4h4l.4-2.4a7.3 7.3 0 0 0 1.7-1l2.3.9 2-3.4z" />
                                    </svg>
                                    <span>Settings</span>
                                    <kbd>M</kbd>
                                </button>
                            )}
                            <button
                                type="button"
                                className="race-toggle"
                                onClick={handleRaceToggle}
                            >
                                <svg viewBox="0 0 24 24" aria-hidden="true">
                                    <path d="M10.5 5 4 12l6.5 7v-4.5H20v-5h-9.5z" />
                                </svg>
                                <span>Exit</span>
                            </button>
                        </div>
                    )}
                    {raceModeActive && !racePaused && !pointerLocked && !touchRaceDevice && (
                        <div className="race-lock-hint">
                            M / Esc · Switch Track &amp; Graphics · Click road to steer
                        </div>
                    )}
                </div>
            )}
            {multiplayer.mode === 'lobby' && multiplayer.lobbyCode && !sceneOnly && !raceEntered && (
                <div className="lobby-code-banner" data-prevent-click>
                    <span>Lobby Code: {multiplayer.lobbyCode}</span>
                    <button type="button" onClick={handleCopyLobbyCode}>
                        {lobbyCodeCopyState || 'Copy invite link'}
                    </button>
                </div>
            )}
            {raceModeActive && !sceneOnly && (
                <LiveHud
                    garageOpen={garageOpen}
                    showFps={showFps}
                    outline={trackOutline}
                    bestDrift={driftBoard[0]?.score || 0}
                />
            )}
            {raceModeActive && (
                <LapResultBanner hidden={trackState.track !== 'ring' || sceneOnly || garageOpen} />
            )}
            {raceModeActive && trackState.building && (
                <div className="drift-building" data-prevent-click>
                    Building the drift park
                </div>
            )}
            {raceModeActive && trackState.track === 'drift' && !sceneOnly && (
                <div className="race-hud" data-prevent-click>
                    <div className="race-hud-board">
                        <h4 className="race-board-head">Drift park</h4>
                        {driftBoard.length === 0 ? (
                            <p>No runs yet. Drift a full lap to score.</p>
                        ) : (
                            <ol>
                                {driftBoard.slice(0, 5).map((entry) => (
                                    <li key={entry.id}>
                                        <span>{entry.name}</span>
                                        <span>{Math.round(entry.score).toLocaleString('en-US')}</span>
                                    </li>
                                ))}
                            </ol>
                        )}
                    </div>
                </div>
            )}
            {raceModeActive && trackState.track === 'ring' && !sceneOnly && (
                <div className="race-hud" data-prevent-click>
                    <LiveStandings />

                    <div className="race-hud-board">
                        <h4 className="race-board-head">
                            Leaderboard
                            <span className="race-board-switch">
                                {(['stock', 'tuned'] as const).map((board) => (
                                    <button
                                        type="button"
                                        key={board}
                                        className={leaderboardBoard === board ? 'on' : ''}
                                        onClick={() => {
                                            setLeaderboardBoard(board);
                                            eventBus.dispatch('race:leaderboardBoard', { board });
                                        }}
                                    >
                                        {board === 'stock' ? 'Stock' : 'Tuned'}
                                    </button>
                                ))}
                            </span>
                        </h4>
                        {leaderboard.length === 0 ? (
                            <p>No laps yet.</p>
                        ) : (
                            <ol>
                                {leaderboard.slice(0, 5).map((entry, index) => (
                                    <li
                                        key={entry.id}
                                        className={myId && entry.playerId === myId ? 'mine' : undefined}
                                    >
                                        <button
                                            type="button"
                                            title={`${entry.player?.name || entry.name}'s car, setup and replay`}
                                            onClick={() => openLap(entry, index + 1)}
                                        >
                                            <span>{entry.player?.name || entry.name}</span>
                                            <span>{formatLapTime(entry.lapTimeMs)}</span>
                                        </button>
                                    </li>
                                ))}
                            </ol>
                        )}
                        <button
                            type="button"
                            className="race-board-more"
                            onClick={() => handlePauseMenu('board')}
                        >
                            Full board and profiles <kbd>Esc</kbd>
                        </button>
                    </div>
                    {multiplayer.connected && multiplayer.mode === 'lobby' && (
                        <div className="race-hud-board">
                            <h4>Lobby {multiplayer.lobbyCode}</h4>
                            {multiplayer.players.length === 0 ? (
                                <p>No players connected.</p>
                            ) : (
                                <ol>
                                    {multiplayer.players.slice(0, 5).map((player) => (
                                        <li key={player.sessionId}>
                                            <span>
                                                {player.name}
                                                {player.sessionId ===
                                                    multiplayer.localSessionId
                                                    ? ' (you)'
                                                    : ''}
                                            </span>
                                            <span>
                                                {Math.round(player.lapProgress * 100)}%
                                            </span>
                                        </li>
                                    ))}
                                </ol>
                            )}
                            <h4 className="race-hud-subtitle">Lobby Lap Times</h4>
                            {multiplayer.laps.length === 0 ? (
                                <p>No submitted laps yet.</p>
                            ) : (
                                <ol>
                                    {multiplayer.laps.slice(0, 5).map((lap) => (
                                        <li key={lap.id}>
                                            <span>{lap.name}</span>
                                            <span>{formatLapTime(lap.lapTimeMs)}</span>
                                        </li>
                                    ))}
                                </ol>
                            )}
                        </div>
                    )}
                </div>
            )}
            {raceModeActive && touchRaceDevice && rotateHint && (
                <div className="race-rotate-hint" data-prevent-click>
                    Rotate your phone for the best racing experience.
                </div>
            )}
            {raceModeActive && touchRaceDevice && !racePaused && (
                <div className="race-touch-controls" data-prevent-click>
                    <div className="race-touch-cluster race-touch-steer">
                        <RaceTouchButton
                            control="steerRight"
                            label="A"
                            className="race-touch-secondary"
                        />
                        <RaceTouchButton
                            control="steerLeft"
                            label="D"
                            className="race-touch-secondary"
                        />
                    </div>
                    <div className="race-touch-cluster race-touch-actions">
                        <button
                            type="button"
                            className="race-touch-button race-touch-reset"
                            onClick={handleResetVehicle}
                        >
                            Reset
                        </button>
                        <RaceTouchButton
                            control="brake"
                            label="Brake"
                            className="race-touch-secondary"
                        />
                        <RaceTouchButton control="throttle" label="Gas" />
                    </div>
                </div>
            )}
            {raceDebugView && raceModeActive && !racePaused && (
                <GraphicsInfo floating />
            )}
            {graphicsContextLost && (
                <div className="graphics-context-lost" data-prevent-click>
                    Graphics context lost. Reload game.
                </div>
            )}
            {debugStats && (
                <div className="race-debug-panel" data-prevent-click>
                    <div>FPS {debugStats.fps ?? '--'}</div>
                    <div>Frame {debugStats.frameMs ?? '--'}ms</div>
                    <div>Physics {debugStats.physicsMs ?? '--'}ms</div>
                    <div>Speed {debugStats.speedKph ?? 0} km/h</div>
                    <div>
                        Ground {debugStats.grounded ? 'yes' : 'no'} / wheels{' '}
                        {debugStats.wheelContactCount ?? 0}
                    </div>
                    <div>
                        Susp{' '}
                        {(debugStats.suspensionCompression || [])
                            .map((value) => value.toFixed(2))
                            .join(' ')}
                    </div>
                </div>
            )}
            {raceModeActive && lobbyChoiceOpen && !garageOpen && !askName && (
                <LobbyChoice
                    multiplayer={multiplayer}
                    playerName={playerName}
                    onClose={closeLobbyChoice}
                    onGarage={() => openGarage(true)}
                />
            )}
            {raceModeActive && garageOpen && (
                <Garage
                    state={garageState}
                    tunes={
                        garageTunes && garageTunes.carId === garageState?.carId
                            ? garageTunes.entries
                            : []
                    }
                    track={trackState.track}
                    onClose={closeGarage}
                    onDriveTrack={handleDriveTrackFromGarage}
                    onHome={garageToHome}
                    onPickCar={openPicker}
                    onSelectCar={selectCar}
                />
            )}
            {showHint && !raceModeActive && !roomFocus && !deskView && !freeCamActive && !garageFade && (
                <button
                    type="button"
                    className="garage-launch"
                    data-prevent-click
                    onClick={openGarageFromHome}
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M21.7 7.1a6 6 0 0 1-7.9 6.7l-7.4 7.4a2.1 2.1 0 0 1-3-3l7.4-7.4a6 6 0 0 1 6.7-7.9l-3.6 3.6 1 2.9 2.9 1z" />
                    </svg>
                    <span>
                        <strong>Garage</strong>
                        <small>Customize your car</small>
                    </span>
                </button>
            )}
            {showHint && !raceModeActive && !roomFocus && !deskView && !freeCamActive && !garageFade && (
                <a
                    className="discord-link"
                    data-prevent-click
                    href={CONTACT.discord}
                    rel="noreferrer noopener"
                    target="_blank"
                >
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                        <path d="M20.317 4.3698a19.7913 19.7913 0 00-4.8851-1.5152.0741.0741 0 00-.0785.0371c-.211.3753-.4447.8648-.6083 1.2495-1.8447-.2762-3.68-.2762-5.4868 0-.1636-.3933-.4058-.8742-.6177-1.2495a.077.077 0 00-.0785-.037 19.7363 19.7363 0 00-4.8852 1.515.0699.0699 0 00-.0321.0277C.5334 9.0458-.319 13.5799.0992 18.0578a.0824.0824 0 00.0312.0561c2.0528 1.5076 4.0413 2.4228 5.9929 3.0294a.0777.0777 0 00.0842-.0276c.4616-.6304.8731-1.2952 1.226-1.9942a.076.076 0 00-.0416-.1057c-.6528-.2476-1.2743-.5495-1.8722-.8923a.077.077 0 01-.0076-.1277c.1258-.0943.2517-.1923.3718-.2914a.0743.0743 0 01.0776-.0105c3.9278 1.7933 8.18 1.7933 12.0614 0a.0739.0739 0 01.0785.0095c.1202.099.246.1981.3728.2924a.077.077 0 01-.0066.1276 12.2986 12.2986 0 01-1.873.8914.0766.0766 0 00-.0407.1067c.3604.698.7719 1.3628 1.225 1.9932a.076.076 0 00.0842.0286c1.961-.6067 3.9495-1.5219 6.0023-3.0294a.077.077 0 00.0313-.0552c.5004-5.177-.8382-9.6739-3.5485-13.6604a.061.061 0 00-.0312-.0286zM8.02 15.3312c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9555-2.4189 2.157-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.9555 2.4189-2.1569 2.4189zm7.9748 0c-1.1825 0-2.1569-1.0857-2.1569-2.419 0-1.3332.9554-2.4189 2.1569-2.4189 1.2108 0 2.1757 1.0952 2.1568 2.419 0 1.3332-.946 2.4189-2.1568 2.4189z" />
                    </svg>
                    <strong>Discord</strong>
                </a>
            )}
            <div className={`garage-fade ${garageFade ? 'on' : ''}`} data-prevent-click={garageFade ? '' : undefined}>
                <span>{garageFade === 'home' ? 'Back to the room' : 'Opening the garage'}</span>
            </div>
            {raceModeActive && racePaused && !lobbyChoiceOpen && !sceneOnly && !askName && (
                <PauseMenu
                    track={trackState.track}
                    building={trackState.building}
                    carId={selectedCar}
                    bestLapMs={bestLapMs}
                    driftBoard={driftBoard}
                    multiplayer={multiplayer}
                    multiplayerBusy={multiplayerBusy}
                    lobbyCodeCopyState={lobbyCodeCopyState}
                    race={menuRace}
                    inLobbyRace={inLobbyRace}
                    volume={volume}
                    muted={muted}
                    qualityMode={qualityMode}
                    renderScale={renderScale}
                    resolutionScale={resolutionScale}
                    showFps={showFps}
                    cameraView={cameraView}
                    cockpitFov={cockpitFov}
                    assists={assists}
                    ghostMode={ghostMode}
                    ghostPick={ghostPick}
                    boardKind={leaderboardBoard}
                    onBoard={(board) => {
                        setLeaderboardBoard(board);
                        eventBus.dispatch('race:leaderboardBoard', { board });
                    }}
                    onLap={openLapCard}
                    onPlayer={setPlayerCard}
                    dimmed={Boolean(lapCard || playerCard)}
                    tab={menuTab}
                    onTab={setMenuTab}
                    myId={myId}
                    profileDraft={profileDraft}
                    onProfileDraft={changeProfile}
                    profileStatus={profileStatus}
                    onRemoveProfile={() => eventBus.dispatch('race:profileRemove', {})}
                    onSignedIn={signedIn}
                    onSignedOut={signedOut}
                    lineMode={lineMode}
                    steering={steering}
                    onResume={handleResumeRace}
                    onExit={handleRaceToggle}
                    onGarage={() => {
                        eventBus.dispatch('race:setPaused', { paused: false });
                        openGarage(false);
                    }}
                    onPickCar={openPicker}
                    onDriveWithOthers={() => setLobbyChoiceOpen(true)}
                    onCopyLobbyCode={handleCopyLobbyCode}
                    onLeaveLobby={handleLeaveLobby}
                    onVolume={(next) => setVolume(Math.min(1, Math.max(0, next)))}
                    onMuteToggle={handleMuteToggle}
                    onQuality={handleQualityChange}
                    onResolutionScale={setResolutionScale}
                    onShowFps={setShowFps}
                    onCameraView={handleCameraView}
                    onCockpitFov={setCockpitFov}
                    onGhost={(mode) => {
                        setGhostMode(mode);
                        eventBus.dispatch('race:ghostMode', { mode });
                    }}
                    onLine={(mode) => {
                        setLineMode(mode);
                        eventBus.dispatch('race:lineMode', { mode });
                    }}
                    onSteering={setSteering}
                    playerName={playerName}
                    onPlayerName={savePlayerName}
                />
            )}
            {raceModeActive && photoMode && <PhotoMode />}
            {raceModeActive && racePaused && playerCard && !sceneOnly && !lobbyChoiceOpen && (
                <PlayerCard
                    playerId={playerCard}
                    mine={playerCard === myId}
                    local={localPlayer}
                    covered={Boolean(lapCard)}
                    canUse={!inLobbyRace}
                    onUse={applySetup}
                    onLap={(entry) => openLapCard(entry, 0)}
                    onEdit={() => {
                        setPlayerCard(null);
                        setMenuTab('profile');
                    }}
                    onClose={closePlayerCard}
                />
            )}
            {raceModeActive && racePaused && lapCard && !sceneOnly && !lobbyChoiceOpen && (
                <LapCard
                    entry={lapCard}
                    rank={lapCardRank}
                    board={lapCard.tune ? 'tuned' : 'stock'}
                    outline={trackOutline}
                    canWatch={trackState.track === 'ring' && !inLobbyRace}
                    racing={ghostMode === 'lap' && ghostPick?.id === lapCard.id}
                    canUse={!inLobbyRace}
                    onUse={applySetup}
                    onWatch={() =>
                        eventBus.dispatch('race:watch', {
                            id: lapCard.id,
                            name: lapCard.name,
                            lapTimeMs: lapCard.lapTimeMs,
                            carId: lapCard.carId,
                        })
                    }
                    onRace={() => {
                        const pick = {
                            id: lapCard.id,
                            name: lapCard.name,
                            lapTimeMs: lapCard.lapTimeMs,
                            carId: lapCard.carId,
                        };
                        setGhostPick(pick);
                        setGhostMode('lap');
                        eventBus.dispatch('race:ghostLap', pick);
                    }}
                    onClose={closeLapCard}
                />
            )}
            {raceModeActive && watching && lapCard && (
                <WatchMode entry={lapCard} durationMs={watching.durationMs} onBack={stopWatching} />
            )}
            {raceModeActive && askName && (
                <NameCard
                    taken={nameTaken ? playerName || null : null}
                    canBring={Boolean(myId)}
                    onDone={(name) => {
                        savePlayerName(name);
                        setNameTaken(false);
                        setAskName(false);
                    }}
                    onSignedIn={signedIn}
                />
            )}
            {raceModeActive && !askName && !sceneOnly && removedLaps[0] && (
                <RemovedLapCard lap={removedLaps[0]} onDone={dismissRemovedLap} />
            )}
        </div>
    );
};

const createUI = () => {
    ReactDOM.render(<App />, document.getElementById('ui'));
};

const createVolumeUI = () => {
    ReactDOM.render(
        <InterfaceUI />,
        document.getElementById('ui-interactive')
    );
};

export { createUI, createVolumeUI };

