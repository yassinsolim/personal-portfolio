import * as THREE from 'three';
import Application from '../Application';
import UIEventBus from '../UI/EventBus';
import NordschleifeTrack, { type TrackFrame } from './Track/NordschleifeTrack';
import { buildDriftParkData, DRIFT_PARK_SPLITS } from './Track/driftPark';
import RaceVehicle, { type WheelVisualMeta } from './Vehicle/RaceVehicle';
import { outsideView } from './Vehicle/cockpit';
import CarLights from './Vehicle/CarLights';
import {
    peakOutput,
    predictStop,
    predictTopSpeed,
    rpmAtSpeed,
    torqueAt,
    type PhysicsSpec,
} from './Vehicle/VehiclePhysics';
import {
    measureEnvelope,
    performanceBars,
    performanceClass,
    performanceIndex,
    simulateLap,
    type Envelope,
} from './Vehicle/performance';
import { buildRacingLine, type RacingLine } from './Track/racingLine';
import { LINE_MODES, readLineMode, writeLineMode, type LineMode } from './Track/lineMode';
import RacingLineView from './Visuals/RacingLineView';
import RaceChaseCamera from './Camera/RaceChaseCamera';
import LapTimer from './Lap/LapTimer';
import LapDelta from './Lap/LapDelta';
import SectorTimer from './Lap/SectorTimer';
import DriftScore, { type DriftEvent } from './Lap/DriftScore';
import {
    decodeTune,
    isStockSetup,
    loadLook,
    loadTune,
    sanitizeLook,
    sanitizeTune,
    STOCK_LOOK,
    STOCK_TUNE,
    tuneCode,
} from './Garage/garage';
import { carHasCalipers } from './Garage/carLook';
import GarageScene, { GARAGE_ORIGIN, TURNTABLE_TOP } from './Garage/GarageScene';
import LocalLeaderboard from './Leaderboard/LocalLeaderboard';
import LeaderboardService from './Leaderboard/LeaderboardService';
import { addRemovedNotices } from './Leaderboard/removedLaps';
import { BOARD_SIZE, sanitizeBoardQuery, type BoardQuery } from './Leaderboard/boardQuery';
import ProfileService from './Profile/ProfileService';
import { importGarage, isPlayerId, readIdentity, sanitizePayload } from './Profile/profile';
import RaceEngineAudio from './Audio/RaceEngineAudio';
import type { RemoteCarAudioState } from './Audio/CarAudio';
import GhostReplay, { type GhostLapReplay } from './Ghost/GhostReplay';
import {
    GHOST_MODES,
    readGhostMode,
    readGhostPick,
    sanitizeGhostPick,
    writeGhostMode,
    writeGhostPick,
    type GhostMode,
    type GhostPick,
} from './Ghost/ghostMode';
import { realEndMs, speedAt, summarizeReplay } from './Ghost/replayStats';
import WatchClock, { type WatchControl } from './Ghost/watchClock';
import DriftSmoke from './Effects/DriftSmoke';
import MultiplayerService, {
    type MultiplayerPlayerState,
} from './Multiplayer/MultiplayerService';
import RaceVisuals, { type TrackWorld } from './Visuals/RaceVisuals';
import CarCollisions, { type RemoteCar } from './Multiplayer/CarCollisions';
import { carOptionsById } from '../carOptions';
import { afterFrame, drain, slice, type Steps } from './slicing';
import RewindBuffer, {
    captureVehicle,
    restoreFields,
    restoreVehicle,
    snapshotFields,
} from './Rewind';
import LobbyRace, {
    RACE_LEAD_MS,
    raceDistance,
    type RaceEntrant,
} from './Multiplayer/LobbyRace';
import { readGraphicsOff } from './Visuals/graphicsOptions';
import type { ClockState } from './Visuals/timeMode';
import type { LobbyRaceMessage } from './Multiplayer/MultiplayerService';
import type { DriftEntry } from './Leaderboard/LocalDriftBoard';

export type TrackMode = 'ring' | 'drift';

type Laps = { lapTimer: LapTimer; sectors: SectorTimer };

// a drift park lap can't be under this
const DRIFT_MIN_LAP_MS = 30_000;
// the longest start() waits for the race's programs
const START_WAIT_MS = 6000;
// into a race, with the car standing still, the garage gets ready
const GARAGE_PREPARE_AFTER_MS = 2500;
// a held horn is sent again this often, the others drop it after 0.8 s
const HORN_RESEND_MS = 400;
// photos are saved at up to this times the css size
const PHOTO_MAX_RATIO = 2;

// who the ghost on the ring is, for the hud
type GhostLabel = {
    kind: GhostMode;
    name?: string;
    lapTimeMs: number;
    carId: string;
};

// a setup's envelope, its ideal ring lap and the driving line's speeds
type SetupPerformance = {
    env: Envelope;
    lapSeconds: number;
    targets: Float32Array;
};

// a drift run at the line: on its way to the board, saved there (or on this
// device when offline), or not counted and why
type DriftResult = {
    kind: 'saving' | 'saved' | 'device' | 'short' | 'cut' | 'empty';
    score: number;
    at: number;
};

type RaceModeState = {
    active: boolean;
    paused: boolean;
};

type MultiplayerActionPayload = {
    playerName?: string;
    lobbyCode?: string;
    startRace?: boolean;
    track?: string;
};

const MAX_VEHICLE_SUBSTEP_SECONDS = 1 / 60;
const MAX_FRAME_DELTA_SECONDS = 0.05;
const MAX_PHYSICS_STEPS_PER_FRAME = 4;
const AUDIO_LISTENER_POSITION = new THREE.Vector3();
const AUDIO_LISTENER_FORWARD = new THREE.Vector3();
const AUDIO_LISTENER_UP = new THREE.Vector3();
const AUDIO_LISTENER_QUAT = new THREE.Quaternion();
const AUDIO_REMOTE_POSITION = new THREE.Vector3();
// how far past its last sample another player's car is guessed on
const REMOTE_PREDICT_SECONDS = 0.45;
// the tightest bend a guess follows, as sideways m/s² (a spin isn't a circle)
const REMOTE_MAX_LATERAL_ACCEL = 20;
// further than the car could have driven since the last sample: a respawn, so jump
const REMOTE_JUMP_SLACK_METERS = 8;
// a remote's speed dropping by more than this, m/s²: the brakes, not the drag
const REMOTE_BRAKING_DECEL = 4.5;
const REMOTE_UP = new THREE.Vector3(0, 1, 0);

type RemoteLinkedWheelVisual = {
    object: THREE.Object3D;
    spinCenter: THREE.Vector3;
    basePosition: THREE.Vector3;
    baseQuaternion: THREE.Quaternion;
};

type RemoteWheelVisual = {
    object: THREE.Object3D;
    front: boolean;
    spinCenter: THREE.Vector3;
    basePosition: THREE.Vector3;
    baseQuaternion: THREE.Quaternion;
    spinAxis: THREE.Vector3;
    spinSign: number;
    linkedVisuals: RemoteLinkedWheelVisual[];
};

type RemoteVehicleVisual = {
    sessionId: string;
    carId: string;
    root: THREE.Group;
    wheelRig: RemoteWheelVisual[];
    rearWheelRig: RemoteWheelVisual[];
    wheelRadius: number;
    wheelSpinAngle: number;
    targetPosition: THREE.Vector3;
    targetQuaternion: THREE.Quaternion;
    model: THREE.Object3D;
    // the look applied last, as json, to spot changes
    lookKey: string;
    halfLength: number;
    halfWidth: number;
    rideHeight: number;
    // the last sample, its height kept over this client's road (builds can differ)
    sampleAtMs: number;
    samplePosition: THREE.Vector3;
    sampleSpeed: number;
    sampleLift: number | null;
    lift: number | null;
    frame: TrackFrame;
    lights: CarLights;
    // 1 while it's losing speed like only the brakes do
    brake: number;
};

export default class RaceManager {
    application: Application;
    scene: THREE.Scene;
    raceRoot: THREE.Group;
    visuals: RaceVisuals;
    collisions: CarCollisions;
    remoteCars: RemoteCar[];
    active: boolean;
    // start() is getting the first frame ready
    starting = false;
    initialized: boolean;
    track: NordschleifeTrack;
    vehicle: RaceVehicle;
    chaseCamera: RaceChaseCamera;
    paused: boolean;
    lapTimer: LapTimer;
    sectors: SectorTimer;
    garageOpen = false;
    photoMode = false;
    // a track to switch to as soon as the fly in from the room is done
    startTrack: TrackMode | null = null;
    rewind = new RewindBuffer();
    lobbyRace = new LobbyRace();
    // the horn as last sent and when, a held one is sent again now and then
    hornOn = false;
    hornSentAt = 0;
    garageScene: GarageScene | null = null;
    private garagePreparing: Promise<void> | null = null;
    private garageReady = false;
    private raceEnteredAt = 0;
    // what the garage hid or swapped, put back when it closes
    garageStash: {
        hidden: THREE.Object3D[];
        environment: THREE.Texture | null;
        environmentIntensity: number;
        fog: THREE.Fog | THREE.FogExp2 | null;
        background: THREE.Color | THREE.Texture | null;
    } | null = null;
    // the homepage transition parks the car while the ring builds around it,
    // so it sits exactly where the room's last frame shows it
    transitionHold = false;
    garageSetupAtOpen = '';
    // the car on the stand the garage screen last heard about
    garageModel: THREE.Object3D | null = null;
    // the engine revved in neutral on the garage stand
    garageRev = { held: false, throttle: 0, rpm: 0, cutUntil: 0 };
    leaderboardBoard: 'stock' | 'tuned' = 'stock';
    leaderboardSerial = 0;
    lastLapTimeMs = 0;
    localLeaderboard: LocalLeaderboard;
    leaderboardService: LeaderboardService;
    profiles: ProfileService;
    // the pause menu's board while it's open, refreshed when laps change
    boardQuery: BoardQuery | null = null;
    boardSerial = 0;
    playerSerial = 0;
    currentLapTimeMs: number;
    lapRunning: boolean;
    // the first lap's clock is at 0, waiting for the car to move
    lapArmed = false;
    lapProgress: number;
    pendingLapTimeMs: number;
    lapSubmitInFlight: boolean;
    lastHudDispatchMs: number;
    private hudClock: ClockState = { minutes: 0, day: true, lamps: false };
    engineAudio: RaceEngineAudio;
    ghostReplay: GhostReplay;
    remoteSmoke: DriftSmoke;
    multiplayer: MultiplayerService;
    remoteVehicles: Map<string, RemoteVehicleVisual>;
    remoteSmokeCooldownBySession: Map<string, number>;
    pendingRemoteCarLoads: Set<string>;
    tmpRemotePosition: THREE.Vector3;
    tmpRemoteQuaternion: THREE.Quaternion;
    tmpRemoteForward: THREE.Vector3;
    tmpRemoteUp: THREE.Vector3;
    tmpRemoteSide: THREE.Vector3;
    tmpRemoteVectorA: THREE.Vector3;
    tmpRemoteVectorB: THREE.Vector3;
    tmpRemoteVectorC: THREE.Vector3;
    tmpRemoteVectorD: THREE.Vector3;
    tmpRemoteVectorE: THREE.Vector3;
    tmpRemoteVectorF: THREE.Vector3;
    tmpRemoteQuatA: THREE.Quaternion;
    tmpRemoteQuatB: THREE.Quaternion;
    tmpRemoteQuatC: THREE.Quaternion;
    tmpRemoteQuatD: THREE.Quaternion;
    tmpRemoteQuatE: THREE.Quaternion;
    tmpRemoteQuatF: THREE.Quaternion;
    remoteSessionScratch: Set<string>;
    hiddenLobbyObjects: THREE.Object3D[];
    defaultSceneBackground: THREE.Color | THREE.Texture | THREE.CubeTexture | null;
    defaultSceneFog: THREE.Fog | THREE.FogExp2 | null;
    ghostLapId: string | null = null;
    ghostSyncSerial = 0;
    garageTunesSerial = 0;
    racingLine: RacingLine | null = null;
    private linePreparing: Promise<void> | null = null;
    lineView: RacingLineView | null = null;
    lineMode: LineMode = readLineMode();
    performance = new Map<string, SetupPerformance>();
    performanceTimer = 0;
    physicsAccumulator: number;
    lastPhysicsStepTimeMs: number;
    debugGameEnabled: boolean;
    ghostMode: GhostMode = readGhostMode();
    // the board lap the ghost replays, null for your own best
    ghostLabel: GhostLabel | null = null;
    // the board lap picked from its card to race (ghost mode 'lap')
    ghostPick: GhostPick | null = readGhostPick();
    lapCardSerial = 0;
    buildCardSerial = 0;
    // a board lap being watched: the race paused under it, its car followed
    watch: {
        lap: GhostPick;
        samples: GhostLapReplay['samples'];
        clock: WatchClock;
        hudAt: number;
    } | null = null;
    watchSerial = 0;
    lapDelta = new LapDelta();
    // this lap used rewind and won't count, the last one did
    lapDirty = false;
    lastLapDirty = false;
    lastStartResets: number;
    // the ring, or the drift park: each a world of its own, the park built
    // the first time it's picked. scoring and its board are the park's
    trackMode: TrackMode = 'ring';
    ringWorld: TrackWorld | null = null;
    ringLaps: Laps | null = null;
    drift: { world: TrackWorld; laps: Laps } | null = null;
    driftBuild: Promise<void> | null = null;
    driftScore = new DriftScore();
    driftEvent: (DriftEvent & { at: number }) | null = null;
    driftLastRun: { score: number; lapTimeMs: number } | null = null;
    pendingDrift: { score: number; lapTimeMs: number } | null = null;
    // what became of the last run at the line, shown under the score
    driftResult: DriftResult | null = null;
    tmpTravel = new THREE.Vector3();

    // built when constructed, or with defer by running pending (the
    // homepage builds it a slice a frame)
    pending: Steps;

    constructor(defer = false) {
        this.pending = this.build();
        if (!defer) drain(this.pending);
    }

    private *build(): Steps {
        this.application = new Application();
        this.scene = this.application.scene;
        this.active = false;
        this.initialized = false;
        this.paused = false;

        this.raceRoot = new THREE.Group();
        this.raceRoot.name = 'race-mode-root';
        this.raceRoot.visible = false;
        this.raceRoot.userData.raceRoot = true;
        this.scene.add(this.raceRoot);

        this.track = new NordschleifeTrack(this.raceRoot, true);
        yield* this.track.pending;
        this.vehicle = new RaceVehicle(this.raceRoot, this.track);
        yield 'vehicle';
        this.chaseCamera = new RaceChaseCamera(this.vehicle);
        this.visuals = new RaceVisuals(this.raceRoot, this.track, this.vehicle, true);
        yield* this.visuals.pending;
        this.collisions = new CarCollisions(this.vehicle);
        this.remoteCars = [];

        this.lapTimer = new LapTimer(this.track.getCurve());
        // sectors split at breidscheid and bruennchen, about 7.7, 6.5 and
        // 6.6 km
        const splitAt = (name: string, fallback: number) => {
            const section = this.track.sections.find((s) => s.name === name);
            return (section ? section.distance : fallback) / this.track.length;
        };
        this.sectors = new SectorTimer(
            [splitAt('Breidscheid', 7720), splitAt('Brünnchen', 14228)],
            ['T13 to Breidscheid', 'Breidscheid to Brünnchen', 'Brünnchen to the line']
        );
        this.localLeaderboard = new LocalLeaderboard();
        this.leaderboardService = new LeaderboardService(this.localLeaderboard);
        this.profiles = new ProfileService(
            () => this.leaderboardService.client(),
            (status) => UIEventBus.dispatch('race:profileStatus', { status })
        );
        this.ringWorld = this.visuals.world();
        this.ringLaps = { lapTimer: this.lapTimer, sectors: this.sectors };
        this.currentLapTimeMs = 0;
        this.lapRunning = false;
        this.lapProgress = 0;
        this.pendingLapTimeMs = 0;
        this.lapSubmitInFlight = false;
        this.lastHudDispatchMs = 0;
        this.engineAudio = new RaceEngineAudio();
        this.ghostReplay = new GhostReplay(
            this.raceRoot,
            (carId) => this.vehicle.getPreparedModel(carId),
            (x, z, normal) => this.track.sampleGround(x, z, normal),
            (carId) => this.vehicle.ensurePreparedModel(carId)
        );
        this.vehicle.carsInUse = () => {
            const ids = [...this.remoteVehicles.values()].map((visual) => visual.carId);
            return this.ghostReplay.ghostCarId ? [...ids, this.ghostReplay.ghostCarId] : ids;
        };
        this.vehicle.beforeShow = (model, carId) => this.readyCar(model, carId);
        this.remoteSmoke = new DriftSmoke(this.raceRoot);
        this.remoteSmoke.root.name = 'race-remote-drift-smoke-root';
        this.remoteSmoke.setActive(false);
        this.setSmokeOn(!readGraphicsOff().includes('smoke'));
        this.multiplayer = new MultiplayerService();
        this.collisions.sendBump = (bump) => this.multiplayer.sendBump(bump);
        this.multiplayer.onBump((bump) => {
            if (this.active) this.collisions.applyBump(bump);
        });
        this.multiplayer.onHorn((from, on) => {
            if (this.active) this.engineAudio.setRemoteHorn(from, on);
        });
        this.multiplayer.onRace((message) => this.handleRaceMessage(message));
        this.remoteVehicles = new Map();
        this.remoteSmokeCooldownBySession = new Map();
        this.pendingRemoteCarLoads = new Set();
        this.tmpRemotePosition = new THREE.Vector3();
        this.tmpRemoteQuaternion = new THREE.Quaternion();
        this.tmpRemoteForward = new THREE.Vector3();
        this.tmpRemoteUp = new THREE.Vector3();
        this.tmpRemoteSide = new THREE.Vector3();
        this.tmpRemoteVectorA = new THREE.Vector3();
        this.tmpRemoteVectorB = new THREE.Vector3();
        this.tmpRemoteVectorC = new THREE.Vector3();
        this.tmpRemoteVectorD = new THREE.Vector3();
        this.tmpRemoteVectorE = new THREE.Vector3();
        this.tmpRemoteVectorF = new THREE.Vector3();
        this.tmpRemoteQuatA = new THREE.Quaternion();
        this.tmpRemoteQuatB = new THREE.Quaternion();
        this.tmpRemoteQuatC = new THREE.Quaternion();
        this.tmpRemoteQuatD = new THREE.Quaternion();
        this.tmpRemoteQuatE = new THREE.Quaternion();
        this.tmpRemoteQuatF = new THREE.Quaternion();
        this.remoteSessionScratch = new Set();
        this.hiddenLobbyObjects = [];
        this.defaultSceneBackground = this.scene.background;
        this.defaultSceneFog = this.scene.fog;
        this.physicsAccumulator = 0;
        this.lastPhysicsStepTimeMs = 0;
        this.lastStartResets = 0;
        this.debugGameEnabled = new URLSearchParams(window.location.search).has(
            'debugGame'
        );
        this.multiplayer.onStateChange((state) => {
            if (state.mode === 'lobby' && state.connected) {
                state.players.forEach((player) => {
                    if (player.sessionId === state.localSessionId) return;
                    this.requestRemoteCarLoad(player.carId);
                });
            }
            // out of the lobby, out of its race
            if (this.lobbyRace.phase !== 'idle' && (state.mode !== 'lobby' || !state.connected)) {
                this.endLobbyRace();
            }
            UIEventBus.dispatch('race:multiplayerState', state);
        });
        this.leaderboardService.onLeaderboardChanged(() => {
            void this.refreshLeaderboard();
            void this.sendBoard();
        });
        this.setupEvents();
        yield 'manager';
    }

    // race mode without the fly in from the room (a lobby's start button, a
    // direct link): its programs compile and its first frame's buffers and
    // textures upload over several frames, and the room shows until then
    async start() {
        if (this.active || this.starting) return;
        this.starting = true;
        const { visuals, vehicle } = this;
        const camera = this.application.camera.instance;
        // software gl compiles for seconds either way
        if (!visuals.software) {
            await Promise.race([
                visuals.prewarm(camera),
                new Promise((resolve) => window.setTimeout(resolve, START_WAIT_MS)),
            ]).catch(() => undefined);
            if (this.starting && !this.active) {
                vehicle.spawnSlot = this.getSpawnSlot();
                vehicle.resetToStart();
                const position = new THREE.Vector3();
                const look = new THREE.Vector3();
                const up = new THREE.Vector3();
                const fov = this.chaseCamera.restPose(position, look, up);
                visuals.streamStart(position, look, up, fov, camera.aspect);
                visuals.streaming = true;
                while (this.starting && !this.active && visuals.streaming) await afterFrame();
                visuals.streaming = false;
            }
        }
        if (!this.starting) return;
        this.starting = false;
        this.enterRaceMode();
    }

    setupEvents() {
        UIEventBus.on('raceMode:start', () => {
            void this.start();
        });

        UIEventBus.on('raceMode:exit', () => {
            this.exitRaceMode();
        });

        UIEventBus.on('race:pauseRequest', () => {
            if (!this.active) return;
            this.setPaused(true);
        });

        UIEventBus.on('race:resetVehicle', () => {
            if (!this.active || this.paused) return;
            this.vehicle.resetToTrack();
            this.physicsAccumulator = 0;
            this.rewind.clear();
            // a reset is a lost chain on the drift park
            if (this.trackMode === 'drift' && this.driftScore.chain > 0) {
                this.driftEvent = {
                    ...this.driftScore.lose('spin'),
                    at: this.application.time.elapsed,
                };
            }
        });

        UIEventBus.on('race:setTrack', (state: { track?: string } | undefined) => {
            void this.setTrackMode(state?.track === 'drift' ? 'drift' : 'ring');
        });

        UIEventBus.on('race:requestDriftBoard', () => {
            void this.refreshDriftBoard();
        });

        UIEventBus.on('race:restartLap', () => {
            if (!this.active || this.paused) return;
            // the grid is behind you once the race is on
            if (this.inLobbyRace()) return;
            this.restartLap();
        });

        UIEventBus.on(
            'race:setPaused',
            (state: { paused?: boolean } | undefined) => {
                if (!this.active) return;
                this.setPaused(Boolean(state?.paused));
            }
        );

        UIEventBus.on('race:photoMode', (state: { on?: boolean } | undefined) => {
            this.setPhotoMode(Boolean(state?.on));
        });

        UIEventBus.on('race:graphicsOff', (state: { off?: string[] } | undefined) => {
            this.setSmokeOn(!(state?.off || []).includes('smoke'));
        });

        UIEventBus.on('race:lobbyRaceStart', (state: { laps?: number } | undefined) => {
            this.startLobbyRace(Number(state?.laps) || 1);
        });

        // the host calls it off for everyone, anyone can leave a finished one
        UIEventBus.on('race:lobbyRaceEnd', () => {
            const state = this.multiplayer.getState();
            if (!state.isHost || this.lobbyRace.phase === 'idle') return;
            this.multiplayer.sendRace({
                kind: 'end',
                from: state.localSessionId,
                raceId: this.lobbyRace.raceId,
            });
            this.endLobbyRace();
        });

        UIEventBus.on('race:lobbyRaceLeave', () => {
            if (this.lobbyRace.phase === 'finished' || !this.inLobbyRace()) this.endLobbyRace();
        });

        UIEventBus.on('race:photoSave', () => {
            if (this.photoMode) this.savePhoto();
        });

        UIEventBus.on('race:requestLeaderboard', () => {
            this.refreshLeaderboard();
        });

        UIEventBus.on('race:multiplayerRequestState', () => {
            this.multiplayer.emitState();
        });

        UIEventBus.on(
            'race:multiplayerSetName',
            (payload: { playerName?: string } | undefined) => {
                const playerName = payload?.playerName || 'Driver';
                this.multiplayer.setLocalPlayerName(playerName);
            }
        );

        UIEventBus.on(
            'race:multiplayerPlaySolo',
            async (payload: MultiplayerActionPayload | undefined) => {
                const playerName = payload?.playerName || 'Driver';
                const startRace = Boolean(payload?.startRace);
                const telemetry = this.vehicle.getTelemetry();
                await this.multiplayer.setSoloMode(playerName, telemetry.carId);
                if (startRace) {
                    // the room's drift park button: on to it once the camera is in
                    this.startTrack = payload?.track === 'drift' ? 'drift' : null;
                    this.enterRaceMode();
                }
            }
        );

        UIEventBus.on(
            'race:multiplayerCreateLobby',
            async (payload: MultiplayerActionPayload | undefined) => {
                await this.multiplayer.initialize();
                const playerName = payload?.playerName || 'Driver';
                const startRace = Boolean(payload?.startRace);
                const telemetry = this.vehicle.getTelemetry();
                const result = await this.multiplayer.createLobby(
                    playerName,
                    telemetry.carId
                );
                if (result.ok && startRace) {
                    this.enterRaceMode();
                }
            }
        );

        UIEventBus.on(
            'race:multiplayerJoinLobby',
            async (payload: MultiplayerActionPayload | undefined) => {
                await this.multiplayer.initialize();
                const playerName = payload?.playerName || 'Driver';
                const lobbyCode = payload?.lobbyCode || '';
                const startRace = Boolean(payload?.startRace);
                const telemetry = this.vehicle.getTelemetry();
                const result = await this.multiplayer.joinLobby(
                    lobbyCode,
                    playerName,
                    telemetry.carId
                );
                if (result.ok && startRace) {
                    this.enterRaceMode();
                }
            }
        );

        UIEventBus.on(
            'race:multiplayerQuickJoin',
            async (payload: MultiplayerActionPayload | undefined) => {
                await this.multiplayer.initialize();
                const playerName = payload?.playerName || 'Driver';
                const telemetry = this.vehicle.getTelemetry();
                await this.multiplayer.quickJoin(playerName, telemetry.carId);
            }
        );

        // a hidden tab drops realtime too. the drift park is solo
        document.addEventListener('visibilitychange', () => {
            if (document.visibilityState === 'hidden') void this.multiplayer.suspend();
            else if (this.active && this.trackMode === 'ring') void this.multiplayer.resume();
        });

        UIEventBus.on('race:multiplayerLeaveLobby', async () => {
            this.endLobbyRace();
            await this.multiplayer.leaveLobby();
            this.clearRemoteVehicles();
        });

        UIEventBus.on('carChange', (carId: string) => {
            if (!carId) return;
            this.rewind.clear();
            this.multiplayer.setLocalCarId(carId);
            // the vehicle loads that car's garage setup on the same event
            window.setTimeout(() => {
                this.publishGarage();
                this.applyLine();
                if (this.garageOpen) {
                    this.dispatchGarage();
                    void this.dispatchGarageTunes();
                }
            }, 0);
        });

        UIEventBus.on('race:garageOpen', (state: { open?: boolean } | undefined) => {
            const open = Boolean(state?.open);
            if (open === this.garageOpen) return;
            if (open) this.stopWatch();
            this.garageOpen = open;
            this.rewind.clear();
            this.chaseCamera.garage = open;
            this.chaseCamera.leaveGarageInterior();
            if (open) void this.openGarageScene();
            else this.hideGarageScene();
            this.garageRev.held = false;
            this.garageRev.rpm = this.vehicle.physics.spec.idleRpm;
            this.vehicle.clusterContext.inGarage = open;
            this.vehicle.clusterContext.track = this.trackMode;
            // the engine is heard on the stand even when the race is paused
            this.engineAudio.setPaused(open ? false : this.paused);
            if (open) {
                this.garageSetupAtOpen = JSON.stringify([this.vehicle.look, this.vehicle.tune]);
                // after the click has painted
                void afterFrame().then(() => this.garageOpen && this.dispatchGarage());
                void this.dispatchGarageTunes();
            } else if (this.garageSetupAtOpen !== JSON.stringify([this.vehicle.look, this.vehicle.tune])) {
                // a lap can't start stock and end tuned
                this.startLapTimer();
            }
            UIEventBus.dispatch('race:inputReset', { source: 'garage' });
        });

        UIEventBus.on('race:garageInterior', (state: { on?: boolean } | undefined) => {
            this.chaseCamera.setGarageInterior(this.garageOpen && Boolean(state?.on));
        });

        UIEventBus.on('race:garageRev', (state: { on?: boolean } | undefined) => {
            this.garageRev.held = this.garageOpen && Boolean(state?.on);
        });

        UIEventBus.on(
            'race:garageApply',
            (state: { look?: unknown; tune?: unknown; save?: boolean } | undefined) => {
                this.vehicle.setGarage(
                    sanitizeLook(state?.look),
                    sanitizeTune(state?.tune),
                    state?.save !== false
                );
                this.publishGarage();
                this.dispatchGarage();
                this.applyLine();
            }
        );

        UIEventBus.on('race:lineMode', (state: { mode?: string } | undefined) => {
            const mode = LINE_MODES.find((option) => option === state?.mode);
            if (!mode || mode === this.lineMode) return;
            this.lineMode = mode;
            writeLineMode(mode);
            this.applyLine();
        });

        UIEventBus.on('race:leaderboardBoard', (state: { board?: string } | undefined) => {
            this.leaderboardBoard = state?.board === 'tuned' ? 'tuned' : 'stock';
            void this.refreshLeaderboard();
        });

        UIEventBus.on('race:ghostMode', (state: { mode?: string } | undefined) => {
            const mode =
                state?.mode === 'lap' && this.ghostPick
                    ? 'lap'
                    : GHOST_MODES.find((option) => option === state?.mode);
            if (!mode || mode === this.ghostMode) return;
            this.ghostMode = mode;
            writeGhostMode(mode);
            if (this.watch) return;
            this.ghostReplay.setActive(
                this.active && this.trackMode === 'ring' && this.ghostPlaybackEnabled
            );
            void this.syncGhost();
        });

        UIEventBus.on('race:ghostLap', (state: unknown) => this.pickGhostLap(state));
        UIEventBus.on('race:lapOpen', (state: unknown) => void this.openLap(state));
        UIEventBus.on('race:buildOpen', (state: unknown) => void this.openBuild(state));
        UIEventBus.on('race:applySetup', (state: unknown) => this.applySetup(state));
        UIEventBus.on('race:profileSave', (payload: unknown) => this.profiles.save(sanitizePayload(payload)));
        // the profile tab's and the name card's questions, each answered with its id
        const answer = (request: string, handle: (state: Record<string, unknown>) => Promise<unknown>) =>
            UIEventBus.on(request, async (state: Record<string, unknown> | undefined) => {
                const result = await handle(state || {});
                UIEventBus.dispatch(`${request}:done`, { id: state?.id, result });
            });
        answer('race:nameFree', (state) => this.profiles.nameFree(String(state.name || '')));
        answer('race:account', () => this.profiles.account());
        answer('race:setPassword', (state) => this.profiles.setPassword(String(state.password || '')));
        answer('race:signOut', () => this.profiles.signOut());
        answer('race:signIn', async (state) => {
            const result = await this.profiles.signIn(
                String(state.name || ''),
                String(state.password || ''),
                state.bring === true
            );
            if (result.status === 'in') {
                importGarage(result.player.garage);
                this.reloadGarage();
            }
            return result;
        });
        UIEventBus.on('race:profileRemove', async () => {
            const status = await this.profiles.remove();
            UIEventBus.dispatch('race:profileStatus', { status });
            void this.sendBoard();
        });
        UIEventBus.on('race:playerOpen', (state: { id?: unknown } | undefined) => void this.openPlayer(state?.id));
        UIEventBus.on('race:boardRequest', (state: unknown) => {
            this.boardQuery = sanitizeBoardQuery(state);
            void this.sendBoard();
        });
        UIEventBus.on('race:boardClose', () => {
            this.boardQuery = null;
        });
        UIEventBus.on('race:watch', (state: unknown) => void this.startWatch(state));
        UIEventBus.on('race:watchStop', () => this.stopWatch());
        UIEventBus.on('race:watchControl', (state: WatchControl | undefined) => {
            const watch = this.watch;
            if (!watch) return;
            // a jump cuts the camera to behind the car instead of swinging
            if (watch.clock.control(state)) this.chaseCamera.initialized = false;
            watch.hudAt = 0;
        });

        UIEventBus.on('race:submitLapName', async (payload: { name?: string }) => {
            const explicitName = (payload?.name || '').trim().slice(0, 16);
            await this.submitPendingLap(explicitName);
        });
    }

    get ghostPlaybackEnabled() {
        return this.ghostMode !== 'off';
    }

    async submitPendingLap(preferredName?: string) {
        if (!this.pendingLapTimeMs) return;
        if (this.lapSubmitInFlight) return;

        this.lapSubmitInFlight = true;
        const lapTimeMs = this.pendingLapTimeMs;
        this.pendingLapTimeMs = 0;

        const fallbackName = this.multiplayer.getLocalPlayerName() || 'Driver';
        const name = (preferredName || fallbackName).trim().slice(0, 16) || 'Driver';
        const lapReplay = this.ghostReplay.getLastCompletedLapReplay(lapTimeMs);

        try {
            const telemetry = this.vehicle.getTelemetry();
            const { tune, look } = this.vehicle;
            const code = isStockSetup(tune, look) ? undefined : tuneCode(tune, look);
            const entry = await this.leaderboardService.submitLap(
                name,
                lapTimeMs,
                telemetry.carId,
                lapReplay,
                code
            );
            this.multiplayer.setLocalPlayerName(name);
            this.multiplayer.publishLap(entry);
            const [standing, online] = await Promise.all([
                this.leaderboardService.getLapStanding(entry.id),
                this.leaderboardService.client(),
                this.refreshLeaderboard(),
            ]);
            UIEventBus.dispatch('race:lapSubmitted', {
                entry,
            });
            // what became of it: the board it went on, and how it did
            // against the driver's best there
            UIEventBus.dispatch('race:lapResult', {
                id: entry.id,
                lapTimeMs: entry.lapTimeMs,
                board: code ? 'tuned' : 'stock',
                saved: entry.source === 'remote',
                online: Boolean(online),
                standing,
            });
        } finally {
            this.lapSubmitInFlight = false;
            if (this.pendingLapTimeMs > 0) {
                void this.submitPendingLap();
            }
        }
    }

    enterRaceMode() {
        if (this.active) return;
        void this.multiplayer.resume();
        UIEventBus.dispatch('race:trackOutline', { points: this.getTrackOutline() });

        this.initialized = true;
        this.active = true;
        this.raceEnteredAt = this.application.time.elapsed;
        this.paused = false;
        this.setLobbyObjectsVisible(false);
        this.raceRoot.visible = true;
        this.visuals.enter();
        this.vehicle.spawnSlot = this.getSpawnSlot();
        this.vehicle.resetToStart();
        this.physicsAccumulator = 0;
        this.lastPhysicsStepTimeMs = 0;
        this.vehicle.setActive(true);
        this.chaseCamera.setActive(true);
        this.chaseCamera.setPaused(false);
        this.pendingLapTimeMs = 0;
        this.lapSubmitInFlight = false;
        this.ghostReplay.setActive(this.ghostPlaybackEnabled);
        this.startLapTimer();
        this.remoteSmoke.setActive(true);
        this.applyLine();

        UIEventBus.dispatch('freeCamToggle', false);
        this.setLayerInteraction(true);
        this.dispatchState();
        UIEventBus.dispatch('race:pauseState', { paused: false });
        UIEventBus.dispatch('race:inputReset', { source: 'enterRaceMode' });
        this.refreshLeaderboard();
        void this.checkRemovedLaps();
        this.engineAudio.setRaceActive(true);
        this.engineAudio.setPaused(false);
    }

    // laps taken off the board that this device set: its own copies go (its
    // board, best lap and ghost) and the player is told why
    async checkRemovedLaps() {
        const removed = await this.leaderboardService.getRemovedLaps();
        const mine = this.leaderboardService.forgetRemovedLaps(removed);
        if (!mine.length) return;
        mine.forEach((lap) => {
            this.lapDelta.forget(lap.carId, lap.tuned, lap.lapTimeMs);
            this.ghostReplay.forgetBest(lap.lapTimeMs);
        });
        addRemovedNotices(mine);
        UIEventBus.dispatch('race:removedLaps', {});
        void this.refreshLeaderboard();
    }

    // back to the start line with a fresh lap, keeping race mode running
    restartLap() {
        this.vehicle.spawnSlot = this.getSpawnSlot();
        this.vehicle.resetToStart();
        this.startLapTimer();
    }

    // the ring or the drift park. the park is built the first time it's
    // picked, then both stay built and only one shows
    async setTrackMode(mode: TrackMode) {
        if (mode === this.trackMode || !this.active) return;
        if (mode === 'drift' && !this.drift) {
            UIEventBus.dispatch('race:trackState', { track: this.trackMode, building: true });
            this.driftBuild ||= this.buildDriftPark();
            await this.driftBuild;
            if (!this.active || this.trackMode === mode) return;
        }
        this.applyTrackMode(mode);
    }

    async buildDriftPark() {
        const track = new NordschleifeTrack(this.raceRoot, true, buildDriftParkData());
        await slice(track.pending);
        const world = await slice(this.visuals.buildWorld(track));
        const split = (name: string) => {
            const section = track.sections.find((s) => s.name === name);
            return section ? (section.distance * track.distanceScale) / track.length : 0.5;
        };
        this.drift = {
            world,
            laps: {
                lapTimer: new LapTimer(track.getCurve(), 900, DRIFT_MIN_LAP_MS),
                sectors: new SectorTimer(
                    DRIFT_PARK_SPLITS.map(split),
                    ['Start to the hairpin', 'Hairpin to the back straight', 'Back straight to the line'],
                    'driftpark:'
                ),
            },
        };
        await this.visuals.prepareWorld(world);
    }

    applyTrackMode(mode: TrackMode) {
        const target =
            mode === 'drift'
                ? this.drift
                : this.ringWorld && this.ringLaps
                  ? { world: this.ringWorld, laps: this.ringLaps }
                  : null;
        if (!target) return;
        this.stopWatch();
        this.trackMode = mode;
        this.track = target.world.track;
        this.visuals.useWorld(target.world);
        this.lapTimer = target.laps.lapTimer;
        this.sectors = target.laps.sectors;
        this.vehicle.spawnSlot = 0;
        this.vehicle.setTrack(target.world.track);
        this.driftEvent = null;
        this.driftLastRun = null;
        this.pendingDrift = null;
        this.driftResult = null;
        if (mode === 'drift') {
            // the park is solo: no lobby and no ghost
            void this.multiplayer.suspend();
            this.clearRemoteVehicles();
            this.ghostReplay.setActive(false);
        } else {
            if (this.active) void this.multiplayer.resume();
            this.ghostReplay.setActive(this.ghostPlaybackEnabled);
        }
        this.startLapTimer();
        this.applyLine();
        UIEventBus.dispatch('race:trackOutline', { points: this.getTrackOutline() });
        UIEventBus.dispatch('race:trackState', { track: mode, building: false });
        if (mode === 'drift') void this.refreshDriftBoard();
        else void this.refreshLeaderboard();
    }

    async refreshDriftBoard() {
        const entries: DriftEntry[] = await this.leaderboardService.getDriftBoard(10);
        UIEventBus.dispatch('race:driftBoard', { entries });
    }

    async submitPendingDrift() {
        const run = this.pendingDrift;
        if (!run) return;
        this.pendingDrift = null;
        const name = this.multiplayer.getLocalPlayerName() || 'Driver';
        const { tune, look } = this.vehicle;
        const entry = await this.leaderboardService.submitDrift(
            name,
            run.score,
            run.lapTimeMs,
            this.vehicle.currentCarId,
            isStockSetup(tune, look) ? undefined : tuneCode(tune, look)
        );
        await this.refreshDriftBoard();
        // online it's on everyone's board, offline only on this device's
        if (this.driftResult?.kind === 'saving' && this.driftResult.score === run.score) {
            this.driftResult = {
                ...this.driftResult,
                kind: entry.source === 'remote' ? 'saved' : 'device',
            };
        }
        UIEventBus.dispatch('race:driftSubmitted', { entry });
    }

    // the drift chain, from the car as it is after this frame's physics
    updateDriftScore(deltaSeconds: number, speedKph: number, nowMs: number) {
        const vehicle = this.vehicle;
        const physics = vehicle.physics;
        // going backwards reads as a spin, crawling as nothing
        const angle =
            physics.vx > 2
                ? (Math.abs(physics.getBodySlip()) * 180) / Math.PI
                : physics.getSpeed() > 3
                  ? 180
                  : 0;
        const onRoad =
            vehicle.wheelSurfaces.filter((s) => s === 'asphalt' || s === 'kerb').length >= 2;
        const event = this.driftScore.update(deltaSeconds, {
            angle,
            speedKph,
            onRoad,
            impact: vehicle.impact,
        });
        if (event) this.driftEvent = { ...event, at: nowMs };
    }

    // lobby players line up by when they joined
    getSpawnSlot() {
        const state = this.multiplayer.getState();
        if (state.mode !== 'lobby') return 0;
        const order = [...state.players]
            .sort(
                (a, b) =>
                    a.connectedAt.localeCompare(b.connectedAt) ||
                    a.sessionId.localeCompare(b.sessionId)
            )
            .map((player) => player.sessionId);
        return Math.max(0, order.indexOf(state.localSessionId));
    }

    startLapTimer() {
        this.physicsAccumulator = 0;
        this.lapTimer.reset();
        this.sectors.reset();
        const nowMs = this.application.time.elapsed;
        const telemetry = this.vehicle.getTelemetry();
        // the clock starts on the first movement (LapTimer.arm), the ghost
        // and the sectors with it
        const lapStart = this.lapTimer.arm(nowMs, telemetry.position);
        this.currentLapTimeMs = lapStart.lapTimeMs;
        this.lapRunning = lapStart.lapRunning;
        this.lapArmed = lapStart.armed;
        this.lapProgress = lapStart.progress;
        this.driftScore.reset();
        if (this.trackMode === 'ring') this.ghostReplay.holdAtStart();
        this.lapDelta.reset();
        this.lapDirty = false;
        this.lastStartResets = this.vehicle.startResets;
        this.rewind.clear();
    }

    exitRaceMode() {
        // asked to leave before the race was ready to show
        this.starting = false;
        if (!this.initialized && !this.active) return;
        this.startTrack = null;
        this.stopWatch();
        this.setPhotoMode(false);
        if (this.garageOpen) {
            this.garageOpen = false;
            this.chaseCamera.garage = false;
            this.chaseCamera.leaveGarageInterior();
            this.hideGarageScene();
        }
        // no realtime traffic outside race mode, the lobby is rejoined on return
        void this.multiplayer.suspend();

        this.active = false;
        this.updateHorn(0);
        // race mode always opens on the ring
        if (this.trackMode !== 'ring') this.applyTrackMode('ring');
        this.paused = false;
        this.transitionHold = false;
        this.raceRoot.visible = false;
        this.visuals.exit();
        this.setLobbyObjectsVisible(true);
        this.scene.background = this.defaultSceneBackground;
        this.scene.fog = this.defaultSceneFog;
        this.vehicle.setActive(false);
        this.physicsAccumulator = 0;
        this.chaseCamera.setPaused(false);
        this.chaseCamera.setActive(false);
        this.pendingLapTimeMs = 0;
        this.lapSubmitInFlight = false;
        this.ghostReplay.cancelLap();
        this.ghostReplay.setActive(false);
        this.applyLine();
        this.remoteSmoke.setActive(false);
        this.clearRemoteVehicles();

        this.setLayerInteraction(false);
        this.dispatchState();
        UIEventBus.dispatch('race:pauseState', { paused: false });
        UIEventBus.dispatch('race:inputReset', { source: 'exitRaceMode' });
        this.engineAudio.setPaused(false);
        this.engineAudio.setRaceActive(false);
    }

    setLayerInteraction(raceActive: boolean) {
        const webgl = document.getElementById('webgl');
        if (webgl) {
            webgl.style.pointerEvents = raceActive ? 'auto' : 'none';
        }

        if (this.application.renderer.cssInstance?.domElement) {
            this.application.renderer.cssInstance.domElement.style.pointerEvents =
                raceActive ? 'none' : 'auto';
        }
    }

    setLobbyObjectsVisible(visible: boolean) {
        if (!visible) {
            this.hiddenLobbyObjects = [];
            this.scene.children.forEach((child) => {
                // the room lights go too, race mode has its own sun and sky
                if (child === this.raceRoot) return;
                if (!child.visible) return;
                child.visible = false;
                // nothing in a hidden room needs its place worked out
                child.matrixWorldAutoUpdate = (child as THREE.Camera).isCamera === true;
                this.hiddenLobbyObjects.push(child);
            });
            return;
        }

        this.hiddenLobbyObjects.forEach((object) => {
            object.visible = true;
            object.matrixWorldAutoUpdate = true;
        });
        this.hiddenLobbyObjects = [];
        // the car may be another one, and the way back measures from it
        // before the next draw
        this.scene.updateMatrixWorld();
    }

    dispatchState() {
        const state: RaceModeState = {
            active: this.active,
            paused: this.paused,
        };
        UIEventBus.dispatch('raceMode:changed', state);
    }

    getTrack() {
        return this.track;
    }

    getVehicle() {
        return this.vehicle;
    }

    setPaused(paused: boolean) {
        if (!paused) {
            this.setPhotoMode(false);
            this.stopWatch();
        }
        this.paused = paused;
        this.vehicle.setActive(!paused);
        this.chaseCamera.setPaused(paused);
        this.physicsAccumulator = 0;
        this.engineAudio.setPaused(paused);
        if (paused) {
            UIEventBus.dispatch('race:inputReset', {
                source: 'setPaused',
            });
        }
        UIEventBus.dispatch('race:pauseState', { paused });
        this.dispatchState();
    }

    // the advanced graphics switch for tire smoke, this car's and the others'
    setSmokeOn(on: boolean) {
        this.vehicle.smoke.enabled = on;
        this.remoteSmoke.enabled = on;
        if (!on) {
            this.vehicle.smoke.clear();
            this.remoteSmoke.clear();
        }
    }

    // the race stays paused under it, the menus hide and the camera orbits
    setPhotoMode(on: boolean) {
        if (on && (!this.active || this.garageOpen)) return;
        if (on === this.photoMode) return;
        if (on) this.stopWatch();
        this.photoMode = on;
        if (on && !this.paused) this.setPaused(true);
        this.chaseCamera.setPhoto(on);
        this.visuals.photo = on;
        UIEventBus.dispatch('race:photoState', { on });
    }

    // the canvas isn't kept between frames, so the photo is drawn again and
    // read straight back, sharper than the screen when it can be
    savePhoto() {
        const renderer = this.application.renderer;
        const gl = renderer.instance;
        const before = gl.getPixelRatio();
        const ratio = Math.max(before, Math.min(PHOTO_MAX_RATIO, window.devicePixelRatio || 1));
        if (ratio !== before) {
            gl.setPixelRatio(ratio);
            renderer.sceneResize?.();
        }
        if (renderer.sceneRender) renderer.sceneRender(0);
        else gl.render(renderer.scene, this.application.camera.instance);
        const url = gl.domElement.toDataURL('image/png');
        if (ratio !== before) {
            gl.setPixelRatio(before);
            renderer.sceneResize?.();
        }
        const stamp = new Date().toISOString().slice(0, 19).replace(/[:T]/g, '-');
        const link = document.createElement('a');
        link.href = url;
        link.download = `yassin-app-${this.vehicle.currentCarId || 'car'}-${stamp}.png`;
        document.body.appendChild(link);
        link.click();
        link.remove();
    }

    publishGarage() {
        const { look, tune } = this.vehicle;
        this.multiplayer.setLocalLook(look, !isStockSetup(tune, look));
    }

    // the engine free revving in neutral: it climbs with the torque it makes
    // there against its inertia, falls on friction and pumping, and the
    // limiter cuts it at the redline
    updateGarageRev(telemetry: ReturnType<RaceVehicle['getTelemetry']>, dt: number) {
        const spec = this.vehicle.physics.spec;
        const rev = this.garageRev;
        const want = rev.held ? 1 : 0;
        rev.throttle += (want - rev.throttle) * Math.min(1, dt * (want > rev.throttle ? 25 : 18));
        rev.rpm = Math.max(rev.rpm, spec.idleRpm);
        const now = this.application.time.elapsed / 1000;
        const cut = now < rev.cutUntil;
        if (rev.throttle > 0.05 && !cut) {
            const share = torqueAt(spec, rev.rpm) / Math.max(1, spec.torqueNm);
            const light = Math.sqrt(0.2 / Math.max(0.05, spec.engineInertia));
            rev.rpm += rev.throttle * 9000 * share * light * dt;
        } else {
            rev.rpm -= (2200 + 3200 * (rev.rpm / spec.redlineRpm)) * dt;
        }
        if (rev.rpm >= spec.redlineRpm) {
            rev.rpm = spec.redlineRpm;
            rev.cutUntil = now + 0.06;
        }
        rev.rpm = THREE.MathUtils.clamp(rev.rpm, spec.idleRpm, spec.redlineRpm);
        return {
            ...telemetry,
            rpm: rev.rpm,
            throttle: rev.throttle,
            gear: 0,
            speedMps: 0,
            slipRatio: 0,
            driftIntensity: 0,
            limiter: rev.held && now < rev.cutUntil,
            shifting: false,
            boost: undefined,
            impact: 0,
            barrierContact: 0,
        };
    }

    // the studio is built, compiled and uploaded a little a frame: while the
    // car stands still early in a race, or as the garage opens before that
    prepareGarage() {
        this.garagePreparing ||= (async () => {
            const garage = (this.garageScene ||= new GarageScene(this.raceRoot));
            await slice(garage.build());
            // software gl compiles for seconds either way
            if (!this.visuals.software) await this.visuals.prepareGarage(garage);
            this.garageReady = true;
            const { carModel, currentCarId } = this.vehicle;
            if (carModel) await this.readyCar(carModel, currentCarId, garage);
        })();
        return this.garagePreparing;
    }

    // a car's programs and textures for where it's about to show, null when
    // they're ready. one picked in the garage gets the race's too, for driving
    // out
    private readyCar(
        model: THREE.Group,
        carId: string,
        garage = this.garageOpen && this.garageReady ? this.garageScene : null
    ): Promise<void> | null {
        const { visuals, vehicle } = this;
        if (!this.active || visuals.software || visuals.carCompiled(model, garage)) return null;
        const wanted = () => vehicle.currentCarId === carId;
        // the look first: its parts have programs of their own
        vehicle.applyLookTo(model, carId, vehicle.look);
        return visuals.compileCar(model, garage, wanted).then(() => {
            if (garage && wanted() && !visuals.carCompiled(model, null))
                void visuals.compileCar(model, null, wanted);
        });
    }

    // the camera goes round the car where it stands until the studio is ready
    async openGarageScene() {
        const { carModel, currentCarId } = this.vehicle;
        const car = this.garageReady && carModel ? this.readyCar(carModel, currentCarId) : null;
        if (!this.garageReady || car) {
            await Promise.race([
                car || this.prepareGarage(),
                new Promise((resolve) => window.setTimeout(resolve, START_WAIT_MS)),
            ]).catch(() => undefined);
        }
        if (this.garageOpen && this.active) this.showGarageScene();
    }

    // the garage is its own room far under the track: the race world is
    // hidden, the car moves onto the garage's stand with its lights and
    // reflections, and the orbit camera circles the stand
    showGarageScene() {
        const garage = this.garageScene;
        if (this.garageStash || !garage) return;
        const scene = this.scene;
        const hidden = this.raceRoot.children.filter(
            (child) => child !== garage.root && child.visible
        );
        hidden.forEach((child) => (child.visible = false));
        this.visuals.hiddenByGarage = hidden;
        this.garageStash = {
            hidden,
            environment: scene.environment,
            environmentIntensity: scene.environmentIntensity,
            fog: scene.fog as THREE.Fog | THREE.FogExp2 | null,
            background: scene.background as THREE.Color | THREE.Texture | null,
        };
        scene.environment = garage.buildEnvironment(this.application.renderer.instance);
        scene.environmentIntensity = 1.2;
        scene.fog = null;
        scene.background = new THREE.Color(0x0b0c0e);
        garage.root.visible = true;
        this.placeOnStand();
        this.vehicle.setModelHolder(garage.stand);
        this.chaseCamera.garageAnchor = GARAGE_ORIGIN.clone().add(garage.stand.position);
    }

    // the car's floor contact is rideHeight under its pivot, on the plate.
    // again on every frame: a car picked in the garage has its own ride height
    placeOnStand() {
        const stand = this.garageScene?.stand;
        if (!stand) return;
        stand.position.set(0, this.vehicle.rideHeight + TURNTABLE_TOP, 0);
        this.chaseCamera.garageAnchor?.copy(GARAGE_ORIGIN).add(stand.position);
    }

    hideGarageScene() {
        const stash = this.garageStash;
        if (!stash) return;
        this.garageStash = null;
        this.visuals.hiddenByGarage = null;
        const garage = this.garageScene!;
        garage.root.visible = false;
        this.vehicle.setModelHolder(null);
        garage.stand.clear();
        stash.hidden.forEach((child) => (child.visible = true));
        const scene = this.scene;
        scene.environment = stash.environment;
        scene.environmentIntensity = stash.environmentIntensity;
        scene.fog = stash.fog;
        scene.background = stash.background;
        this.chaseCamera.garageAnchor = null;
    }

    // what the garage screen shows: the current setup and the car's numbers,
    // worked out from the physics the car drives with
    dispatchGarage() {
        const { look, tune } = this.vehicle;
        const performance = this.performance.get(this.setupKey());
        if (!performance) this.schedulePerformance();
        UIEventBus.dispatch('race:garageState', {
            carId: this.vehicle.currentCarId,
            look,
            tune,
            calipers: carHasCalipers(this.vehicle.currentCarId),
            speedLimiter: this.vehicle.currentTuning.speedLimitKph,
            drive: this.vehicle.currentTuning.drivetrain,
            tuned: !isStockSetup(tune, look),
            stats: this.setupStats(this.vehicle.physics.spec, performance || null),
        });
    }

    // a setup's numbers for the garage and the lap card, the rating once its
    // ideal lap is worked out
    setupStats(spec: PhysicsSpec, performance: SetupPerformance | null) {
        const peak = peakOutput(spec);
        const top = predictTopSpeed(spec);
        const pi = performance ? performanceIndex(performance.lapSeconds) : 0;
        return {
            powerKw: Math.round(peak.powerW / 1000),
            torqueNm: Math.round(peak.torqueNm),
            massKg: Math.round(spec.massKg),
            grip: Math.round(spec.tireGrip * 100) / 100,
            topKph: Math.round(top.speed * 3.6),
            topLimitedBy: top.limitedBy,
            downforce: Math.round(spec.clA * 100) / 100,
            brakeFront: Math.round(spec.brakeBias * 100),
            stop100: Math.round(predictStop(spec, 100 / 3.6)),
            stop200: Math.round(predictStop(spec, 200 / 3.6)),
            rpmAt100: Math.round(rpmAtSpeed(spec, 100 / 3.6, spec.gearRatios.length)),
            rating: performance
                ? {
                      pi,
                      class: performanceClass(pi),
                      bars: performanceBars(performance.env),
                  }
                : null,
        };
    }

    setupKey() {
        return `${this.vehicle.currentCarId}:${tuneCode(this.vehicle.tune, this.vehicle.look)}`;
    }

    // a lap on the board, for its card: its car with its setup as the garage
    // works it out, and what its replay shows
    async openLap(state: unknown) {
        const lap = sanitizeGhostPick(state);
        if (!lap) return;
        const serial = ++this.lapCardSerial;
        const [replay, setup] = await Promise.all([
            this.leaderboardService.getGhostReplayForLap(lap.id, lap.carId, lap.lapTimeMs),
            this.cardSetup(lap.carId, String((state as { tune?: unknown }).tune || '')),
        ]);
        if (serial !== this.lapCardSerial) return;
        const summary = replay && replay.samples.length >= 8 ? summarizeReplay(replay.samples) : null;
        const ringM = Math.round(this.ringWorld?.track.length || 0);
        this.sendCardStats(setup, () => serial === this.lapCardSerial, (stats, pending) =>
            UIEventBus.dispatch('race:lapState', {
                id: lap.id,
                stats,
                pending,
                replay: summary,
                ringM,
            })
        );
    }

    // a driver's car on their card: the same numbers with their setup
    async openBuild(state: unknown) {
        const { carId, tune } = (state || {}) as { carId?: unknown; tune?: unknown };
        if (typeof carId !== 'string' || !carOptionsById[carId]) return;
        const code = typeof tune === 'string' ? tune : '';
        const serial = ++this.buildCardSerial;
        const setup = await this.cardSetup(carId, code);
        if (serial !== this.buildCardSerial) return;
        this.sendCardStats(setup, () => serial === this.buildCardSerial, (stats, pending) =>
            UIEventBus.dispatch('race:buildState', { carId, tune: code, stats, pending })
        );
    }

    // a setup a card shows, as the garage works it out: its physics and its
    // key for the performance index
    async cardSetup(carId: string, code: string) {
        const shared = decodeTune(code);
        const tune = shared ? shared.tune : STOCK_TUNE;
        const look = shared
            ? { ...STOCK_LOOK, ride: shared.ride, spoiler: shared.spoiler, wingAngle: shared.wingAngle }
            : STOCK_LOOK;
        const model = await this.vehicle.ensurePreparedModel(carId);
        return {
            spec: this.vehicle.specFor(carId, tune, look, model),
            key: `${carId}:${tuneCode(tune, look)}`,
        };
    }

    // its numbers, sent once with what's quick and again with the performance
    // index, after the card has drawn (it takes a few frames' worth)
    sendCardStats(
        setup: { spec: PhysicsSpec; key: string },
        current: () => boolean,
        send: (stats: ReturnType<RaceManager['setupStats']>, pending: boolean) => void
    ) {
        const known = this.performance.get(setup.key) || null;
        send(this.setupStats(setup.spec, known), !known);
        if (known) return;
        window.setTimeout(() => {
            if (current()) send(this.setupStats(setup.spec, this.performanceOf(setup.key, setup.spec)), false);
        }, 60);
    }

    // a setup from a driver's or a lap's card, on your car (the menu switches
    // to that car first): its tune, aero and ride height. your paint and
    // wheels stay, and the lap starts over as leaving the garage changed does
    applySetup(state: unknown) {
        if (!this.active || this.garageOpen || this.watch || this.inLobbyRace()) return;
        const shared = decodeTune(String((state as { tune?: unknown } | undefined)?.tune || ''));
        if (!shared) return;
        this.vehicle.setGarage(
            { ...this.vehicle.look, ride: shared.ride, spoiler: shared.spoiler, wingAngle: shared.wingAngle },
            shared.tune,
            true
        );
        this.publishGarage();
        this.applyLine();
        this.startLapTimer();
    }

    // the device's setups changed under the car (signed in to a player with
    // its own): it takes its setup again, and a changed one starts the lap over
    reloadGarage() {
        const carId = this.vehicle.currentCarId;
        const before = JSON.stringify([this.vehicle.look, this.vehicle.tune]);
        this.vehicle.setGarage(loadLook(carId), loadTune(carId), false);
        this.publishGarage();
        this.applyLine();
        if (this.garageOpen) this.dispatchGarage();
        if (this.active && before !== JSON.stringify([this.vehicle.look, this.vehicle.tune])) {
            this.startLapTimer();
        }
    }

    // a board lap picked from its card: the ghost races you on it from now on
    pickGhostLap(state: unknown) {
        const pick = sanitizeGhostPick(state);
        if (!pick) return;
        this.ghostPick = pick;
        writeGhostPick(pick);
        this.ghostMode = 'lap';
        writeGhostMode('lap');
        if (this.watch) return;
        this.ghostReplay.setActive(this.active && this.trackMode === 'ring');
        void this.syncGhost();
    }

    // watching a board lap: the race stays paused under it and the menus
    // hide, the ghost drives the lap whole on its own clock and the camera
    // follows it. your car is hidden and only the watched one is heard
    async startWatch(state: unknown) {
        const lap = sanitizeGhostPick(state);
        if (!lap || !this.active || this.trackMode !== 'ring' || this.garageOpen) return;
        if (this.inLobbyRace() || this.watch) return;
        const serial = ++this.watchSerial;
        const replay = await this.leaderboardService.getGhostReplayForLap(
            lap.id,
            lap.carId,
            lap.lapTimeMs
        );
        if (serial !== this.watchSerial) return;
        if (!replay || replay.samples.length < 8 || !this.active || this.trackMode !== 'ring') {
            UIEventBus.dispatch('race:watchState', { on: false, id: lap.id, failed: true });
            return;
        }
        this.setPhotoMode(false);
        if (!this.paused) this.setPaused(true);
        const carId = replay.carId || lap.carId;
        this.watch = {
            lap,
            samples: replay.samples,
            clock: new WatchClock(realEndMs(replay.samples)),
            hudAt: 0,
        };
        this.ghostReplay.setExternalReplay({ lapTimeMs: lap.lapTimeMs, carId, samples: replay.samples });
        this.ghostLapId = null;
        this.ghostReplay.setActive(true);
        this.ghostReplay.setSolid(true);
        this.vehicle.root.visible = false;
        this.chaseCamera.setWatch(this.ghostReplay.ghostMesh, carOptionsById[carId]?.lengthMeters);
        this.engineAudio.setSpectating(true);
        this.engineAudio.setPaused(false);
        UIEventBus.dispatch('race:watchState', {
            on: true,
            id: lap.id,
            durationMs: this.watch.clock.endMs,
        });
    }

    stopWatch() {
        this.watchSerial++;
        if (!this.watch) return;
        this.watch = null;
        this.ghostReplay.setSolid(false);
        this.ghostReplay.setActive(
            this.active && this.trackMode === 'ring' && this.ghostPlaybackEnabled
        );
        this.vehicle.root.visible = true;
        this.chaseCamera.setWatch(null);
        this.visuals.lit = null;
        this.visuals.focus = null;
        this.engineAudio.setSpectating(false);
        this.engineAudio.setPaused(this.active && this.paused);
        this.ghostLapId = null;
        void this.syncGhost();
        UIEventBus.dispatch('race:watchState', { on: false });
    }

    // the watched lap's clock, its car and the camera on it, and its time and
    // speed for the overlay a few times a second
    updateWatch(delta: number, nowMs: number) {
        const watch = this.watch!;
        watch.clock.advance(delta);
        this.ghostReplay.update(delta, watch.clock.timeMs);
        const target = this.ghostReplay.ghostMesh;
        this.chaseCamera.watchTarget = target;
        this.visuals.focus = target.position;
        const lights = this.ghostReplay.lights;
        this.visuals.lit = lights ? { pivot: target, lights } : null;
        if (nowMs - watch.hudAt < 100) return;
        watch.hudAt = nowMs;
        UIEventBus.dispatch('race:watchHud', {
            timeMs: watch.clock.timeMs,
            speedKph: Math.round(speedAt(watch.samples, watch.clock.timeMs) * 3.6),
            playing: watch.clock.playing,
            rate: watch.clock.rate,
        });
    }

    // the ring's racing line, worked out the first time something needs it
    getRacingLine() {
        if (!this.racingLine && this.ringWorld) {
            this.racingLine = drain(buildRacingLine(this.ringWorld.track));
        }
        return this.racingLine;
    }

    // the setup on the car now: how it does round the ring as a point mass,
    // and the speeds the driving line asks for, with room for a driver
    getPerformance() {
        return this.performanceOf(this.setupKey(), this.vehicle.physics.spec);
    }

    // any setup's, cached by car and tune code (null until the ring's racing
    // line is built)
    performanceOf(key: string, spec: PhysicsSpec) {
        const known = this.performance.get(key);
        const line = this.getRacingLine();
        if (known || !line) return known || null;
        const env = measureEnvelope(spec);
        const careful = {
            ...env,
            grip: env.grip * 0.95,
            aero: env.aero * 0.95,
            brake: env.brake.map((b) => b * 0.85),
        };
        const entry = {
            env,
            lapSeconds: simulateLap(env, line).time,
            targets: simulateLap(careful, line).speed,
        };
        this.performance.set(key, entry);
        if (this.performance.size > 40) {
            this.performance.delete(this.performance.keys().next().value as string);
        }
        return entry;
    }

    // worked out once the setup settles, so a dragged slider stays smooth, and
    // the line it needs a little a frame
    schedulePerformance() {
        window.clearTimeout(this.performanceTimer);
        this.performanceTimer = window.setTimeout(async () => {
            await this.prepareRacingLine();
            if (!this.getPerformance()) return;
            if (this.garageOpen) this.dispatchGarage();
            this.applyLine();
        }, 150);
    }

    prepareRacingLine() {
        const world = this.ringWorld;
        if (this.racingLine || !world) return null;
        this.linePreparing ||= slice(buildRacingLine(world.track)).then((line) => {
            this.racingLine ||= line;
        });
        return this.linePreparing;
    }

    // the driving line on the ring, with this setup's speeds
    applyLine() {
        const view = this.lineView;
        if (this.lineMode === 'off' || this.trackMode !== 'ring' || !this.active) {
            if (view) view.mode = 'off';
            return;
        }
        const line = this.racingLine;
        const ring = this.ringWorld?.track;
        if (!ring) return;
        // comes back here once it's worked out
        if (!line) return this.schedulePerformance();
        if (!view) {
            const point = new THREE.Vector3();
            const tangent = new THREE.Vector3();
            const side = new THREE.Vector3();
            const previous = new THREE.Vector3(1, 0, 0);
            // the road ribbon's own banked frame, so the line lies on it
            this.lineView = new RacingLineView(this.raceRoot, line, (index, offset, normal) => {
                ring.getRibbonFrame(
                    ring.visualCurve,
                    index / line.count,
                    point,
                    tangent,
                    normal,
                    side,
                    previous
                );
                return point.y + side.y * offset;
            });
        }
        const performance = this.performance.get(this.setupKey());
        this.lineView!.mode = this.lineMode;
        this.lineView!.targets = performance ? performance.targets : null;
        if (!performance) this.schedulePerformance();
    }

    // the board's tunes for the car on the stand, for the garage to load
    async dispatchGarageTunes() {
        const carId = this.vehicle.currentCarId;
        const serial = ++this.garageTunesSerial;
        const entries = await this.leaderboardService.getTunesForCar(carId);
        if (serial !== this.garageTunesSerial) return;
        UIEventBus.dispatch('race:garageTunes', { carId, entries });
    }

    async refreshLeaderboard() {
        const board = this.leaderboardBoard;
        const serial = ++this.leaderboardSerial;
        const entries = await this.leaderboardService.getLeaderboard(10, board);
        // a board switched since doesn't get the old one's laps
        if (serial !== this.leaderboardSerial) return;
        UIEventBus.dispatch('race:leaderboardUpdate', {
            entries,
            board,
        });
        void this.syncGhost();
    }

    // the pause menu's board: the top laps or runs with their drivers'
    // badges, then where your best lap is when it's further down
    async sendBoard() {
        const query = this.boardQuery;
        if (!query) return;
        const serial = ++this.boardSerial;
        const service = this.leaderboardService;
        if (query.track === 'drift') {
            const entries = await service.getDriftBoard(BOARD_SIZE);
            if (serial === this.boardSerial) UIEventBus.dispatch('race:boardList', { ...query, entries, mine: null });
            return;
        }
        const entries = await service.getLeaderboard(BOARD_SIZE, query.board, query.carId, query.season);
        if (serial !== this.boardSerial) return;
        UIEventBus.dispatch('race:boardList', { ...query, entries, mine: null });
        const me = readIdentity()?.id;
        if (!me || entries.some((entry) => entry.playerId === me)) return;
        const best = await service.getPlayerBest(me, query.board, query.carId, query.season);
        const rank = best ? await service.getRankOf(best.lapTimeMs, query.board, query.carId, query.season) : 0;
        if (serial !== this.boardSerial || !best) return;
        UIEventBus.dispatch('race:boardList', { ...query, entries, mine: { entry: best, rank } });
    }

    // a driver's card: their profile, fastest laps, best drift run, and their
    // bests from last season
    async openPlayer(id: unknown) {
        if (!isPlayerId(id)) return;
        const serial = ++this.playerSerial;
        const service = this.leaderboardService;
        const [player, laps, drift, online, lastStock, lastTuned] = await Promise.all([
            this.profiles.getPlayer(id),
            service.getPlayerLaps(id),
            service.getPlayerDriftBest(id),
            service.client(),
            service.getPlayerBest(id, 'stock', null, 'last'),
            service.getPlayerBest(id, 'tuned', null, 'last'),
        ]);
        if (serial !== this.playerSerial) return;
        const lastSeason = [lastStock, lastTuned].filter((lap) => lap !== null);
        UIEventBus.dispatch('race:playerState', { id, player, laps, drift, lastSeason, offline: !online });
    }

    // the board your laps go on with the car as it's set up
    setupBoard(): 'stock' | 'tuned' {
        return isStockSetup(this.vehicle.tune, this.vehicle.look) ? 'stock' : 'tuned';
    }

    // the board lap the ghost replays: the record, or a rival just faster
    // than your best with this car (the slowest of the top ten until you
    // have one), or the one picked from its card. no ghost on the board to
    // chase: your own best lap. a lap being watched keeps the ghost
    async syncGhost() {
        if (this.watch) return;
        const serial = ++this.ghostSyncSerial;
        const mode = this.ghostMode;
        if (mode === 'off' || mode === 'best') {
            this.ghostLapId = null;
            this.ghostLabel = null;
            this.ghostReplay.setExternalReplay(null);
            return;
        }
        const board = this.setupBoard();
        const best = this.lapDelta.bestLapMs;
        const service = this.leaderboardService;
        const candidates: GhostPick[] =
            mode === 'lap'
                ? this.ghostPick
                    ? [this.ghostPick]
                    : []
                : mode === 'record'
                  ? await service.getLeaderboard(1, board)
                  : best > 0
                    ? await service.getLapsFasterThan(best, board)
                    : (await service.getLeaderboard(10, board)).slice(-1);
        for (const entry of candidates) {
            if (serial !== this.ghostSyncSerial || this.watch) return;
            if (entry.id === this.ghostLapId) {
                if (this.ghostLabel) this.ghostLabel.kind = mode;
                return;
            }
            const replay = await service.getGhostReplayForLap(
                entry.id,
                entry.carId,
                entry.lapTimeMs
            );
            if (serial !== this.ghostSyncSerial) return;
            if (!replay || replay.samples.length < 2) continue;
            this.ghostLapId = entry.id;
            this.ghostLabel = {
                kind: mode,
                name: entry.name,
                lapTimeMs: entry.lapTimeMs,
                carId: replay.carId || entry.carId,
            };
            this.ghostReplay.setExternalReplay({
                lapTimeMs: entry.lapTimeMs,
                carId: replay.carId || entry.carId,
                samples: replay.samples,
            });
            return;
        }
        if (serial !== this.ghostSyncSerial) return;
        this.ghostLapId = null;
        this.ghostLabel = null;
        this.ghostReplay.setExternalReplay(null);
    }

    // the lap as a few hundred x, z points for the minimap
    getTrackOutline() {
        const curve = this.track.getCurve();
        const points: number[][] = [];
        for (let i = 0; i < 400; i++) {
            const p = curve.getPointAt(i / 400);
            points.push([Math.round(p.x), Math.round(p.z)]);
        }
        return points;
    }

    dispatchHud() {
        const telemetry = this.vehicle.getTelemetry();
        const remotes: Array<{ x: number; z: number }> = [];
        this.remoteVehicles.forEach((visual) => {
            remotes.push({ x: visual.root.position.x, z: visual.root.position.z });
        });
        UIEventBus.dispatch('race:hudUpdate', {
            redlineRpm: this.vehicle.currentTuning.redlineRpm,
            tachMaxRpm: this.vehicle.currentTuning.tachMaxRpm,
            sectors: this.sectors.getState(),
            lastLapMs: this.lastLapTimeMs,
            map: {
                x: telemetry.position.x,
                z: telemetry.position.z,
                heading: Math.atan2(telemetry.forward.x, telemetry.forward.z),
                remotes,
            },
            speedKph: telemetry.speedKph,
            gear: telemetry.gear,
            rpm: telemetry.rpm,
            lapTimeMs: this.currentLapTimeMs,
            lapRunning: this.lapRunning,
            lapArmed: this.lapArmed,
            lapProgress: this.lapProgress,
            paused: this.paused,
            clock: this.visuals.timeOfDay.clock(this.hudClock),
            pendingLapSubmission: this.pendingLapTimeMs > 0,
            bestLapMs: this.lapDelta.bestLapMs,
            lapDelta:
                this.trackMode === 'ring' && this.lapRunning ? this.lapDelta.gap() : null,
            lapDirty: this.trackMode === 'ring' && this.lapDirty,
            race: this.raceHud(),
            rewind: this.rewind.playhead !== null ? this.rewind.left() : null,
            lastLapDirty: this.lastLapDirty,
            ghost:
                this.ghostReplay.active && this.ghostReplay.root.visible
                    ? this.ghostReplay.externalReplay && this.ghostLabel
                        ? this.ghostLabel
                        : {
                              kind: 'best',
                              lapTimeMs: this.ghostReplay.bestLapTimeMs,
                              carId: this.ghostReplay.carId,
                          }
                    : null,
            track: this.trackMode,
            drift:
                this.trackMode === 'drift'
                    ? {
                          total: this.driftScore.total,
                          chain: this.driftScore.chainPoints,
                          multiplier: this.driftScore.multiplier,
                          angle: Math.round(this.driftScore.angle),
                          drifting: this.driftScore.drifting,
                          event: this.driftEvent,
                          lastRun: this.driftLastRun,
                          result: this.driftResult,
                      }
                    : null,
        });
    }

    clearRemoteVehicles() {
        this.remoteVehicles.forEach((visual) => {
            if (visual.root.parent) {
                visual.root.parent.remove(visual.root);
            }
            visual.lights.dispose();
        });
        this.remoteVehicles.clear();
        this.remoteSmokeCooldownBySession.clear();
        this.remoteSmoke.clear();
        this.pendingRemoteCarLoads.clear();
        this.remoteSessionScratch.clear();
    }

    removeRemoteVehicle(sessionId: string) {
        const visual = this.remoteVehicles.get(sessionId);
        if (!visual) return;
        if (visual.root.parent) {
            visual.root.parent.remove(visual.root);
        }
        visual.lights.dispose();
        this.remoteVehicles.delete(sessionId);
        this.remoteSmokeCooldownBySession.delete(sessionId);
    }

    readVec3Tuple(
        tuple: unknown,
        fallback = new THREE.Vector3()
    ): THREE.Vector3 {
        if (!Array.isArray(tuple) || tuple.length < 3) return fallback.clone();
        const x = Number(tuple[0]);
        const y = Number(tuple[1]);
        const z = Number(tuple[2]);
        if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(z)) {
            return fallback.clone();
        }
        return new THREE.Vector3(x, y, z);
    }

    readQuatTuple(
        tuple: unknown,
        fallback = new THREE.Quaternion()
    ): THREE.Quaternion {
        if (!Array.isArray(tuple) || tuple.length < 4) return fallback.clone();
        const x = Number(tuple[0]);
        const y = Number(tuple[1]);
        const z = Number(tuple[2]);
        const w = Number(tuple[3]);
        if (
            !Number.isFinite(x) ||
            !Number.isFinite(y) ||
            !Number.isFinite(z) ||
            !Number.isFinite(w)
        ) {
            return fallback.clone();
        }
        const quat = new THREE.Quaternion(x, y, z, w);
        if (quat.lengthSq() <= 1e-10) return fallback.clone();
        return quat.normalize();
    }

    buildRemoteWheelRig(model: THREE.Object3D): RemoteWheelVisual[] {
        const rawMeta = model.userData.raceWheelMeta;
        if (!Array.isArray(rawMeta)) return [];

        const wheels: RemoteWheelVisual[] = [];
        (rawMeta as WheelVisualMeta[]).forEach((entry) => {
            const objectName = String(entry?.objectName || '').trim();
            if (!objectName) return;
            const object = model.getObjectByName(objectName);
            if (!object) return;

            const spinAxis = this.readVec3Tuple(entry?.spinAxis, new THREE.Vector3(1, 0, 0));
            if (spinAxis.lengthSq() <= 1e-10) {
                spinAxis.set(1, 0, 0);
            } else {
                spinAxis.normalize();
            }

            const linkedVisuals: RemoteLinkedWheelVisual[] = [];
            if (Array.isArray(entry?.linkedVisuals)) {
                entry.linkedVisuals.forEach((linked) => {
                    const linkedName = String(linked?.objectName || '').trim();
                    if (!linkedName) return;
                    const linkedObject = model.getObjectByName(linkedName);
                    if (!linkedObject) return;
                    linkedVisuals.push({
                        object: linkedObject,
                        spinCenter: this.readVec3Tuple(linked?.spinCenter),
                        basePosition: this.readVec3Tuple(linked?.basePosition),
                        baseQuaternion: this.readQuatTuple(linked?.baseQuaternion),
                    });
                });
            }

            wheels.push({
                object,
                front: entry?.front === true,
                spinCenter: this.readVec3Tuple(entry?.spinCenter),
                basePosition: this.readVec3Tuple(entry?.basePosition),
                baseQuaternion: this.readQuatTuple(entry?.baseQuaternion),
                spinAxis,
                spinSign: Number.isFinite(Number(entry?.spinSign))
                    ? Number(entry?.spinSign)
                    : 1,
                linkedVisuals,
            });
        });
        return wheels;
    }

    createRemoteVehicle(
        player: MultiplayerPlayerState
    ): RemoteVehicleVisual | null {
        const preparedModel = this.vehicle.getPreparedModel(player.carId);
        if (!preparedModel) {
            this.requestRemoteCarLoad(player.carId);
            return null;
        }

        const originalWheelRig = preparedModel.userData.raceWheelRig;
        if (originalWheelRig) {
            delete preparedModel.userData.raceWheelRig;
        }

        let model: THREE.Group | null = null;
        try {
            model = preparedModel.clone(true) as THREE.Group;
        } catch (error) {
            console.warn(
                `[RaceManager] Failed to clone remote car model for ${player.carId}`,
                error
            );
            return null;
        } finally {
            if (originalWheelRig) {
                preparedModel.userData.raceWheelRig = originalWheelRig;
            }
        }
        if (!model) return null;
        outsideView(model);

        const root = new THREE.Group();
        root.name = `race-remote-${player.sessionId}`;
        root.userData.remotePoseInitialized = false;
        model.name = `race-remote-model-${player.carId}`;
        root.add(model);
        this.raceRoot.add(root);
        const wheelRig = this.buildRemoteWheelRig(model);
        const rearWheelRig = wheelRig.filter((wheel) => !wheel.front);
        const size = model.userData.raceBodySize as number[] | undefined;
        const frame = this.track.createFrame();
        frame.index = -1;
        const lights = new CarLights(root);
        lights.fit(model);

        const visual: RemoteVehicleVisual = {
            sessionId: player.sessionId,
            carId: player.carId,
            root,
            wheelRig,
            rearWheelRig,
            wheelRadius: Number(model.userData.raceWheelRadius) || 0.34,
            wheelSpinAngle: 0,
            targetPosition: new THREE.Vector3(),
            targetQuaternion: new THREE.Quaternion(),
            model,
            lookKey: '',
            // the same box the armco keeps the real car in
            halfLength: (size ? size[2] : 4.7) * 0.48,
            halfWidth: (size ? size[0] : 1.95) * 0.47,
            rideHeight: Number(model.userData.raceRideHeight) || 0.33,
            sampleAtMs: 0,
            samplePosition: new THREE.Vector3(),
            sampleSpeed: 0,
            sampleLift: null,
            lift: null,
            frame,
            lights,
            brake: 0,
        };
        this.remoteVehicles.set(player.sessionId, visual);
        return visual;
    }

    requestRemoteCarLoad(carId: string) {
        if (!carId || this.pendingRemoteCarLoads.has(carId)) return;
        this.pendingRemoteCarLoads.add(carId);
        this.vehicle
            .ensurePreparedModel(carId)
            .catch(() => null)
            .finally(() => {
                this.pendingRemoteCarLoads.delete(carId);
            });
    }

    ensureRemoteVehicle(player: MultiplayerPlayerState): RemoteVehicleVisual | null {
        const existing = this.remoteVehicles.get(player.sessionId);
        if (existing && existing.carId === player.carId) {
            return existing;
        }
        if (existing) {
            this.removeRemoteVehicle(player.sessionId);
        }
        return this.createRemoteVehicle(player);
    }

    rotateObjectLocalAroundCenter(
        object: THREE.Object3D,
        spinCenter: THREE.Vector3,
        localRotation: THREE.Quaternion
    ) {
        this.tmpRemoteQuatC.copy(object.quaternion);
        object.quaternion.multiply(localRotation);
        this.tmpRemoteQuatD
            .copy(object.quaternion)
            .multiply(this.tmpRemoteQuatC.invert());
        object.position
            .sub(spinCenter)
            .applyQuaternion(this.tmpRemoteQuatD)
            .add(spinCenter);
    }

    updateRemoteWheelVisuals(
        visual: RemoteVehicleVisual,
        speedMps: number,
        deltaSeconds: number
    ) {
        if (!visual.wheelRig.length) return;

        visual.wheelSpinAngle +=
            (speedMps / Math.max(0.1, visual.wheelRadius)) * deltaSeconds;
        visual.wheelRig.forEach((wheel) => {
            wheel.object.position.copy(wheel.basePosition);
            wheel.object.quaternion.copy(wheel.baseQuaternion);
            const spinAngle = visual.wheelSpinAngle * wheel.spinSign;
            const spinQuat = this.tmpRemoteQuatA.setFromAxisAngle(
                wheel.spinAxis,
                spinAngle
            );
            const wheelWorldQuaternionBeforeSpin = wheel.object.getWorldQuaternion(
                this.tmpRemoteQuatE
            );
            const wheelSpinAxisWorld = this.tmpRemoteVectorE
                .copy(wheel.spinAxis)
                .applyQuaternion(wheelWorldQuaternionBeforeSpin)
                .normalize();
            this.rotateObjectLocalAroundCenter(wheel.object, wheel.spinCenter, spinQuat);

            wheel.linkedVisuals.forEach((linked) => {
                linked.object.position.copy(linked.basePosition);
                linked.object.quaternion.copy(linked.baseQuaternion);
                const linkedWorldOrigin = linked.object.getWorldPosition(
                    this.tmpRemoteVectorA
                );
                const linkedWorldAxisTip = this.tmpRemoteVectorB
                    .copy(linkedWorldOrigin)
                    .add(wheelSpinAxisWorld);
                const linkedLocalOrigin = linked.object.worldToLocal(
                    this.tmpRemoteVectorC.copy(linkedWorldOrigin)
                );
                const linkedLocalAxisTip = linked.object.worldToLocal(
                    this.tmpRemoteVectorD.copy(linkedWorldAxisTip)
                );
                const linkedSpinAxisLocal = this.tmpRemoteVectorF
                    .copy(linkedLocalAxisTip)
                    .sub(linkedLocalOrigin);
                if (linkedSpinAxisLocal.lengthSq() <= 1e-10) {
                    linkedSpinAxisLocal.copy(wheel.spinAxis);
                } else {
                    linkedSpinAxisLocal.normalize();
                }
                const linkedSpinQuat = this.tmpRemoteQuatF.setFromAxisAngle(
                    linkedSpinAxisLocal,
                    spinAngle
                );
                this.rotateObjectLocalAroundCenter(
                    linked.object,
                    linked.spinCenter,
                    linkedSpinQuat
                );
            });
        });
    }

    getRemoteRearWheelWorldPositions(visual: RemoteVehicleVisual) {
        if (visual.rearWheelRig.length > 0) {
            return visual.rearWheelRig.map((wheel) =>
                wheel.object.getWorldPosition(new THREE.Vector3())
            );
        }

        const forward = this.tmpRemoteForward
            .set(0, 0, 1)
            .applyQuaternion(visual.root.quaternion)
            .normalize();
        const up = this.tmpRemoteUp
            .set(0, 1, 0)
            .applyQuaternion(visual.root.quaternion)
            .normalize();
        const side = this.tmpRemoteSide.crossVectors(up, forward).normalize();
        // the synced position is the chassis point, about 0.3 m over the road
        return [
            visual.root.position
                .clone()
                .addScaledVector(forward, -1.15)
                .addScaledVector(side, 0.62)
                .addScaledVector(up, -0.28),
            visual.root.position
                .clone()
                .addScaledVector(forward, -1.15)
                .addScaledVector(side, -0.62)
                .addScaledVector(up, -0.28),
        ];
    }

    updateRemoteDriftSmoke(
        visual: RemoteVehicleVisual,
        player: MultiplayerPlayerState,
        speedMps: number,
        deltaSeconds: number
    ) {
        const previousCooldown =
            this.remoteSmokeCooldownBySession.get(visual.sessionId) || 0;
        const cooldown = previousCooldown - deltaSeconds;
        const intensity = THREE.MathUtils.clamp(player.driftIntensity, 0, 1);
        if (intensity > 0.26 && speedMps > 4.5 && cooldown <= 0) {
            this.getRemoteRearWheelWorldPositions(visual).forEach((position) => {
                this.remoteSmoke.emit(position, intensity, Math.abs(speedMps));
            });
            this.remoteSmokeCooldownBySession.set(visual.sessionId, 0.03);
            return;
        }
        this.remoteSmokeCooldownBySession.set(visual.sessionId, Math.max(0, cooldown));
    }

    // the other player's car as a box for contact, from its smoothed pose
    remoteCarFrom(visual: RemoteVehicleVisual, player: MultiplayerPlayerState): RemoteCar {
        const forward = this.tmpRemoteVectorF
            .set(0, 0, 1)
            .applyQuaternion(visual.root.quaternion);
        const model = this.vehicle.getPreparedModel(visual.carId);
        const size = model?.userData.raceBodySize as number[] | undefined;
        return {
            sessionId: player.sessionId,
            x: visual.root.position.x,
            y: visual.root.position.y,
            z: visual.root.position.z,
            yaw: Math.atan2(forward.x, forward.z),
            vx: player.velocity ? player.velocity[0] : 0,
            vz: player.velocity ? player.velocity[1] : 0,
            yawRate: player.yawRate || 0,
            halfLength: (size ? size[2] : 4.7) * 0.48,
            halfWidth: (size ? size[0] : 1.95) * 0.46,
            massKg: carOptionsById[player.carId]?.race.massKg ?? 1700,
            ghost: player.ghost,
            ageMs: Math.max(0, Date.now() - Date.parse(player.lastSeenAt || '')),
        };
    }

    updateRemoteVehicleVisual(
        visual: RemoteVehicleVisual,
        player: MultiplayerPlayerState,
        deltaSeconds: number
    ) {
        if (!player.position || !player.quaternion) return;

        this.tmpRemotePosition.set(
            player.position[0],
            player.position[1],
            player.position[2]
        );
        this.tmpRemoteQuaternion.set(
            player.quaternion[0],
            player.quaternion[1],
            player.quaternion[2],
            player.quaternion[3]
        );
        if (this.tmpRemoteQuaternion.lengthSq() <= 1e-10) {
            this.tmpRemoteQuaternion.identity();
        } else {
            this.tmpRemoteQuaternion.normalize();
        }
        const sample = this.tmpRemotePosition;

        const sampleAt = player.sampleAtMs ?? Date.parse(player.lastSeenAt || '');
        let jumped = false;
        if (sampleAt !== visual.sampleAtMs) {
            const speed = player.speedKph / 3.6;
            if (visual.sampleAtMs) {
                const gap = THREE.MathUtils.clamp((sampleAt - visual.sampleAtMs) / 1000, 0, 2);
                const reach =
                    Math.max(speed, visual.sampleSpeed) * gap * 1.3 + REMOTE_JUMP_SLACK_METERS;
                jumped = visual.samplePosition.distanceToSquared(sample) > reach * reach;
                const slowing = gap > 0 ? (visual.sampleSpeed - speed) / gap : 0;
                visual.brake = slowing > REMOTE_BRAKING_DECEL ? 1 : 0;
            }
            visual.sampleAtMs = sampleAt;
            visual.samplePosition.copy(sample);
            visual.sampleSpeed = speed;
            const ground = this.track.sampleGround(sample.x, sample.z);
            visual.sampleLift = ground === null ? null : sample.y - ground;
        }
        const ageSeconds = Math.max(0, (Date.now() - sampleAt) / 1000);
        const predict = Math.min(ageSeconds, REMOTE_PREDICT_SECONDS) || 0;

        // predicted along the real velocity, which in a slide isn't where the
        // nose points
        let vx = 0;
        let vz = 0;
        if (player.velocity) {
            vx = player.velocity[0];
            vz = player.velocity[1];
        } else if (player.speedKph > 1) {
            const forward = this.tmpRemoteForward
                .set(0, 0, 1)
                .applyQuaternion(this.tmpRemoteQuaternion);
            const flat = Math.hypot(forward.x, forward.z) || 1;
            vx = (forward.x / flat) * (player.speedKph / 3.6);
            vz = (forward.z / flat) * (player.speedKph / 3.6);
        }
        // and around the bend it was in, not straight at the outside armco
        const speed = Math.hypot(vx, vz);
        const maxRate = speed > 1 ? REMOTE_MAX_LATERAL_ACCEL / speed : 0;
        const pathRate = THREE.MathUtils.clamp(player.yawRate || 0, -maxRate, maxRate);
        const turn = pathRate * predict;
        const along = Math.abs(pathRate) > 1e-4 ? Math.sin(turn) / pathRate : predict;
        const across = Math.abs(pathRate) > 1e-4 ? (1 - Math.cos(turn)) / pathRate : 0;
        visual.targetPosition.set(
            sample.x + vx * along + vz * across,
            sample.y,
            sample.z - vx * across + vz * along
        );
        const spin = THREE.MathUtils.clamp((player.yawRate || 0) * predict, -1.2, 1.2);
        visual.targetQuaternion
            .setFromAxisAngle(REMOTE_UP, spin)
            .multiply(this.tmpRemoteQuaternion);

        const root = visual.root;
        const alpha = THREE.MathUtils.clamp(deltaSeconds * 16, 0, 1);
        const teleport = Math.max(70, player.speedKph * 0.45);
        if (
            !root.userData.remotePoseInitialized ||
            jumped ||
            root.position.distanceToSquared(visual.targetPosition) > teleport * teleport
        ) {
            root.position.copy(visual.targetPosition);
            root.quaternion.copy(visual.targetQuaternion);
            root.userData.remotePoseInitialized = true;
            visual.lift = visual.sampleLift;
        } else {
            // move with the car first, so the smoothing only eats corrections
            // and doesn't trail a fast car by a few meters
            if (ageSeconds < REMOTE_PREDICT_SECONDS) {
                const cos = Math.cos(turn);
                const sin = Math.sin(turn);
                root.position.x += (vx * cos + vz * sin) * deltaSeconds;
                root.position.z += (vz * cos - vx * sin) * deltaSeconds;
            }
            root.position.lerp(visual.targetPosition, alpha);
            root.quaternion.slerp(visual.targetQuaternion, alpha);
        }
        this.keepRemoteOnTrack(visual, alpha);
        const speedMps = player.speedKph / 3.6;
        this.updateRemoteWheelVisuals(visual, speedMps, deltaSeconds);
        this.updateRemoteDriftSmoke(visual, player, speedMps, deltaSeconds);
        // on the clock: someone else's switch isn't sent
        const time = this.visuals.timeOfDay;
        visual.lights.update(deltaSeconds, time.street, visual.brake, time.night, false);
    }

    // on this client's road at its sample's height, and between the armco
    keepRemoteOnTrack(visual: RemoteVehicleVisual, alpha: number) {
        const root = visual.root;
        const track = this.track;
        // its own place on the lap, the local car's search is left alone
        const hint = track.frameHint;
        const frame = track.queryFrame(
            root.position.x,
            root.position.z,
            visual.frame,
            visual.frame.index
        );
        track.frameHint = hint;
        const forward = this.tmpRemoteForward.set(0, 0, 1).applyQuaternion(root.quaternion);
        const yaw = Math.atan2(forward.x, forward.z);
        const sin = Math.sin(yaw);
        const cos = Math.cos(yaw);
        const reach =
            Math.abs(visual.halfLength * (sin * frame.leftX + cos * frame.leftZ)) +
            Math.abs(visual.halfWidth * (cos * frame.leftX - sin * frame.leftZ));
        const high = frame.barrierLeft - reach;
        const low = reach - frame.barrierRight;
        if (low < high) {
            const lateral = frame.lateral;
            const shift = lateral > high ? high - lateral : lateral < low ? low - lateral : 0;
            root.position.x += frame.leftX * shift;
            root.position.z += frame.leftZ * shift;
        }

        if (visual.sampleLift === null) return;
        const ground = track.sampleGround(root.position.x, root.position.z);
        if (ground === null) return;
        visual.lift =
            visual.lift === null
                ? visual.sampleLift
                : THREE.MathUtils.lerp(visual.lift, visual.sampleLift, alpha);
        root.position.y = ground + Math.max(visual.lift, visual.rideHeight * 0.85);
    }

    updateRemoteVehicles(deltaSeconds: number) {
        const multiplayerState = this.multiplayer.getState();
        if (
            multiplayerState.mode !== 'lobby' ||
            !multiplayerState.connected ||
            !this.active
        ) {
            this.clearRemoteVehicles();
            return;
        }

        this.remoteSessionScratch.clear();
        this.remoteCars.length = 0;
        multiplayerState.players.forEach((player) => {
            if (player.sessionId === multiplayerState.localSessionId) return;
            if (!player.position || !player.quaternion) return;

            this.remoteSessionScratch.add(player.sessionId);
            const visual = this.ensureRemoteVehicle(player);
            if (!visual) return;
            const look = player.look || STOCK_LOOK;
            const lookKey = JSON.stringify(look);
            if (visual.lookKey !== lookKey) {
                visual.lookKey = lookKey;
                this.vehicle.applyLookTo(visual.model, player.carId, look);
            }
            this.updateRemoteVehicleVisual(visual, player, deltaSeconds);
            this.remoteCars.push(this.remoteCarFrom(visual, player));
        });

        Array.from(this.remoteVehicles.keys()).forEach((sessionId) => {
            if (!this.remoteSessionScratch.has(sessionId)) {
                this.removeRemoteVehicle(sessionId);
            }
        });
        this.remoteSmoke.setLight(this.visuals.timeOfDay.smokeLight);
        this.remoteSmoke.update(deltaSeconds);
    }

    // lined up or racing in a lobby race: the grid holds, and a restart would
    // take the car out of it
    inLobbyRace() {
        const race = this.lobbyRace;
        return (
            (race.phase === 'countdown' || race.phase === 'racing') &&
            race.entered(this.multiplayer.getState().localSessionId)
        );
    }

    // the host: everyone in the lobby lines up by when they joined, the same
    // order as the grid slots
    startLobbyRace(laps: number) {
        const state = this.multiplayer.getState();
        if (!this.active || this.trackMode !== 'ring') return;
        if (state.mode !== 'lobby' || !state.connected || !state.isHost) return;
        if (this.inLobbyRace()) return;
        const grid = [...state.players]
            .sort(
                (a, b) =>
                    a.connectedAt.localeCompare(b.connectedAt) ||
                    a.sessionId.localeCompare(b.sessionId)
            )
            .map((player) => player.sessionId);
        const raceId = this.multiplayer.createRandomToken(8).toLowerCase();
        const startAt = Date.now() + RACE_LEAD_MS;
        const count = Math.round(Math.min(5, Math.max(1, laps)));
        this.multiplayer.sendRace({
            kind: 'start',
            from: state.localSessionId,
            raceId,
            laps: count,
            startAt,
            grid,
        });
        this.beginLobbyRace(raceId, count, startAt, grid);
    }

    handleRaceMessage(message: LobbyRaceMessage) {
        if (!this.active) return;
        if (message.kind === 'start') {
            if (this.trackMode === 'ring') {
                this.beginLobbyRace(message.raceId, message.laps, message.startAt, message.grid);
            }
            return;
        }
        if (message.raceId !== this.lobbyRace.raceId) return;
        if (message.kind === 'finish') this.lobbyRace.finish(message.from, message.timeMs);
        else this.endLobbyRace();
    }

    // onto the grid slot and held there for the countdown. a player who isn't
    // on the grid (joined after the start) just watches the standings
    beginLobbyRace(raceId: string, laps: number, startAt: number, grid: string[]) {
        const local = this.multiplayer.getState().localSessionId;
        this.lobbyRace.start(raceId, laps, startAt, grid);
        if (grid.includes(local)) {
            if (this.photoMode) this.setPhotoMode(false);
            if (this.garageOpen) UIEventBus.dispatch('race:garageOpen', { open: false });
            if (this.paused) this.setPaused(false);
            this.vehicle.spawnSlot = grid.indexOf(local);
            this.vehicle.resetToStart();
            this.startLapTimer();
        }
        UIEventBus.dispatch('race:lobbyRaceState', { phase: this.lobbyRace.phase });
    }

    endLobbyRace() {
        if (this.lobbyRace.phase === 'idle') return;
        this.lobbyRace.end();
        UIEventBus.dispatch('race:lobbyRaceState', { phase: 'idle' });
    }

    // a lap done in a lobby race, and the finish when it was the last one
    countRaceLap() {
        const local = this.multiplayer.getState().localSessionId;
        if (!this.lobbyRace.entered(local)) return;
        const time = this.lobbyRace.completeLap(Date.now(), local);
        if (time === null) return;
        this.multiplayer.sendRace({
            kind: 'finish',
            from: local,
            raceId: this.lobbyRace.raceId,
            timeMs: time,
        });
        UIEventBus.dispatch('race:lobbyRaceState', { phase: this.lobbyRace.phase });
    }

    // how far this car has got in the race, null when it isn't in one
    localRaceProgress() {
        const race = this.lobbyRace;
        if (!race.entered(this.multiplayer.getState().localSessionId)) return null;
        return {
            raceId: race.raceId,
            raceDistance: raceDistance(race.lapsDone, this.lapProgress, this.lapRunning),
        };
    }

    // what the race hud shows: the countdown, the lap, the places
    raceHud() {
        const race = this.lobbyRace;
        if (race.phase === 'idle') return null;
        const state = this.multiplayer.getState();
        const local = state.localSessionId;
        const now = Date.now();
        const entrants: RaceEntrant[] = race.grid.map((sessionId) => {
            const player = state.players.find((p) => p.sessionId === sessionId);
            const distance =
                sessionId === local
                    ? raceDistance(race.lapsDone, this.lapProgress, this.lapRunning)
                    : player?.raceId === race.raceId
                      ? (player.raceDistance ?? -1)
                      : -1;
            return {
                sessionId,
                name: player?.name || 'Driver',
                distance,
                present: Boolean(player),
            };
        });
        const standings = race.standings(entrants);
        const mine = standings.find((standing) => standing.sessionId === local);
        return {
            phase: race.phase,
            entered: race.grid.includes(local),
            host: state.isHost,
            laps: race.laps,
            lap: Math.min(race.laps, race.lapsDone + 1),
            countdown: race.phase === 'countdown' ? race.countdown(now) : 0,
            clockMs:
                race.phase === 'racing'
                    ? now - race.startAt
                    : (mine?.finishMs ?? 0),
            place: mine?.place ?? 0,
            standings: standings.map((standing) => ({
                place: standing.place,
                name: standing.name,
                you: standing.sessionId === local,
                finishMs: standing.finishMs,
                gone: !standing.present,
            })),
        };
    }

    // rewind is for hot laps on the ring alone: in a lobby the others would
    // see the car jump, and the drift park scores every second of a run
    canRewind() {
        return this.trackMode === 'ring' && !this.multiplayer.hasRemotePlayers();
    }

    // hold z or down on the d-pad: the car plays back its last 10 s, and
    // letting go drives on from the frame on screen. true while it plays
    updateRewind(nowMs: number, delta: number) {
        const rewind = this.rewind;
        const playing = rewind.playhead !== null;
        if (this.paused || this.garageOpen || this.transitionHold || !this.canRewind()) {
            if (playing) this.resumeFromRewind(nowMs);
            return false;
        }
        // the physics isn't stepping, so the input is read here
        if (playing) this.vehicle.input.update(delta);
        if (this.vehicle.input.rewind) {
            const frame = rewind.scrub(delta);
            if (!frame) return false;
            restoreVehicle(this.vehicle, frame);
            const clock = frame.extra.clock;
            this.currentLapTimeMs = clock.lapTimeMs as number;
            this.lapProgress = clock.progress as number;
            return true;
        }
        if (playing) this.resumeFromRewind(nowMs);
        return false;
    }

    resumeFromRewind(nowMs: number) {
        const frame = this.rewind.release();
        if (!frame) return;
        restoreVehicle(this.vehicle, frame);
        const { lapTimer, sectors, clock } = frame.extra;
        restoreFields(this.lapTimer, lapTimer);
        restoreFields(this.sectors, sectors);
        // the lap clock goes on from the frame's time: its start moves up by
        // however long ago the frame was
        const shift = nowMs - (clock.now as number);
        this.lapTimer.lapStartMs += shift;
        this.lapTimer.lastCrossTimestampMs += shift;
        this.currentLapTimeMs = clock.lapTimeMs as number;
        this.lapProgress = clock.progress as number;
        this.lapRunning = clock.running as boolean;
        this.lapArmed = clock.armed as boolean;
        if (this.lapRunning) this.lapDirty = true;
        this.physicsAccumulator = 0;
        this.engineAudio.carAudio.resetMotion();
    }

    // h or the left stick click. the others hear it from where the car is
    updateHorn(nowMs: number) {
        const on =
            this.active && !this.paused && !this.garageOpen && this.vehicle.input.horn;
        if (on !== this.hornOn) {
            this.hornOn = on;
            this.engineAudio.setHorn(on);
            this.multiplayer.sendHorn(on);
            this.hornSentAt = nowMs;
        } else if (on && nowMs - this.hornSentAt > HORN_RESEND_MS) {
            this.multiplayer.sendHorn(true);
            this.hornSentAt = nowMs;
        }
    }

    // the camera is the listener; ghost and multiplayer cars are placed in 3d
    updateWorldAudio(deltaSeconds: number) {
        const camera = this.application.camera.instance;
        camera.getWorldPosition(AUDIO_LISTENER_POSITION);
        camera.getWorldDirection(AUDIO_LISTENER_FORWARD);
        camera.getWorldQuaternion(AUDIO_LISTENER_QUAT);
        AUDIO_LISTENER_UP.set(0, 1, 0).applyQuaternion(AUDIO_LISTENER_QUAT);
        const remotes: RemoteCarAudioState[] = [];
        const state = this.multiplayer.getState();
        state.players.forEach((player) => {
            const visual = this.remoteVehicles.get(player.sessionId);
            if (!visual) return;
            const p = visual.root.getWorldPosition(AUDIO_REMOTE_POSITION);
            remotes.push({
                id: player.sessionId,
                carId: visual.carId,
                position: { x: p.x, y: p.y, z: p.z },
                speedKph: player.speedKph,
            });
        });
        const ghostCarId = this.ghostReplay.ghostCarId || this.ghostReplay.carId;
        if (this.ghostReplay.root.visible && ghostCarId && ghostCarId !== 'unknown') {
            const p = this.ghostReplay.ghostMesh.getWorldPosition(AUDIO_REMOTE_POSITION);
            // a watched lap's car is heard like a real one
            remotes.push({
                id: this.watch ? 'watch' : 'ghost',
                carId: ghostCarId,
                position: { x: p.x, y: p.y, z: p.z },
                ghost: !this.watch,
            });
        }
        this.engineAudio.updateWorld(
            {
                position: AUDIO_LISTENER_POSITION,
                forward: AUDIO_LISTENER_FORWARD,
                up: AUDIO_LISTENER_UP,
            },
            remotes,
            deltaSeconds
        );
    }

    update() {
        this.multiplayer.update();
        if (this.visuals.streaming) this.visuals.streamStep();
        if (!this.active) {
            this.clearRemoteVehicles();
            this.physicsAccumulator = 0;
            return;
        }

        const nowMs = this.application.time.elapsed;
        const delta = Math.min(
            MAX_FRAME_DELTA_SECONDS,
            Math.max(0, this.application.time.delta / 1000)
        );
        this.updateRemoteVehicles(delta);
        if (this.startTrack && !this.transitionHold) {
            const track = this.startTrack;
            this.startTrack = null;
            void this.setTrackMode(track);
        }
        if (
            !this.garagePreparing &&
            nowMs - this.raceEnteredAt > GARAGE_PREPARE_AFTER_MS &&
            this.vehicle.velocity.length() < 1 &&
            !this.transitionHold &&
            !this.visuals.streaming
        ) {
            void this.prepareGarage().catch(() => undefined);
        }
        const rewinding = this.updateRewind(nowMs, delta);
        // a lobby race: held on the grid until the light goes green
        if (this.lobbyRace.tick(Date.now())) this.physicsAccumulator = 0;
        const holding = this.inLobbyRace() && this.lobbyRace.phase === 'countdown';
        if (rewinding) {
            // the engine plays back with the car
            this.engineAudio.update(
                { ...this.vehicle.getTelemetry(), throttle: 0, driftIntensity: 0 },
                delta
            );
        } else if (!this.paused && !this.garageOpen && !this.transitionHold && !holding) {
            const ctx = this.vehicle.clusterContext;
            ctx.track = this.trackMode;
            ctx.lapTimeMs = this.currentLapTimeMs;
            ctx.lapRunning = this.lapRunning;
            ctx.bestLapMs = this.lapDelta.bestLapMs;
            ctx.driftScore = this.driftScore.total;
            ctx.driftChain = this.driftScore.chainPoints;
            ctx.driftMultiplier = this.driftScore.multiplier;
            ctx.inGarage = false;

            // equal steps. a leftover sliver (a frame just over 1/60 s) used
            // to run as a microsecond step, and the grounding divides height
            // changes by the step, which could launch the car into the sky
            const physicsSteps =
                delta > 0
                    ? Math.min(
                          MAX_PHYSICS_STEPS_PER_FRAME,
                          Math.ceil(delta / MAX_VEHICLE_SUBSTEP_SECONDS - 1e-6)
                      )
                    : 0;
            const step = physicsSteps ? delta / physicsSteps : 0;
            const physicsStart =
                typeof performance !== 'undefined' ? performance.now() : Date.now();
            for (let i = 0; i < physicsSteps; i++) {
                this.vehicle.update(Math.min(MAX_VEHICLE_SUBSTEP_SECONDS, step));
                // contact with the other players, every step like the barriers
                if (this.remoteCars.length) {
                    this.collisions.localSessionId =
                        this.multiplayer.getState().localSessionId;
                    this.collisions.resolve(this.remoteCars);
                }
            }
            const physicsEnd =
                typeof performance !== 'undefined' ? performance.now() : Date.now();
            this.lastPhysicsStepTimeMs = physicsEnd - physicsStart;
            if (this.vehicle.startResets !== this.lastStartResets) {
                this.startLapTimer();
            }

            const telemetry = this.vehicle.getTelemetry();
            const lapWasRunning = this.lapRunning;
            this.engineAudio.update(telemetry, delta);
            // held throttle, or reverse. not the smoothed input: it's still
            // ramping down for a moment after a restart with the key let go
            const intent = this.vehicle.input.intent;
            // the line counts the way the car travels, not where it points:
            // a drift can cross it well sideways
            const groundSpeed = this.vehicle.velocity.length();
            const travel =
                groundSpeed > 2
                    ? this.tmpTravel.copy(this.vehicle.velocity).divideScalar(groundSpeed)
                    : telemetry.forward;
            const lapUpdate = this.lapTimer.update(
                nowMs,
                telemetry.position,
                groundSpeed > 2 ? groundSpeed : telemetry.speedMps,
                travel,
                intent.throttle > 0.05 || (telemetry.gear < 0 && intent.brake > 0.05)
            );
            this.lapArmed = Boolean(lapUpdate.armed);

            this.currentLapTimeMs = lapUpdate.lapTimeMs;
            this.lapRunning = lapUpdate.lapRunning;
            this.lapProgress = lapUpdate.progress;
            // before the telemetry, so the others never see a lap go missing
            if (lapUpdate.completedLapTimeMs && this.trackMode === 'ring') this.countRaceLap();
            this.multiplayer.publishTelemetry({
                speedKph: telemetry.speedKph,
                lapProgress: this.lapProgress,
                lapTimeMs: this.currentLapTimeMs,
                position: telemetry.position,
                quaternion: telemetry.quaternion,
                gear: telemetry.gear,
                driftIntensity: telemetry.driftIntensity,
                velocity: { x: this.vehicle.velocity.x, z: this.vehicle.velocity.z },
                yawRate: this.vehicle.physics.yawRate,
                ghost: this.collisions.ghost,
                ...(this.localRaceProgress() ?? {}),
            });

            this.sectors.setCar(telemetry.carId);
            const ring = this.trackMode === 'ring';
            // another car or setup has its own best lap, and its own rival.
            // the hud's board turns to the one its laps go on (the other is
            // a click away), which syncs the ghost too
            if (ring && this.lapDelta.setKey(telemetry.carId, this.setupBoard() === 'tuned')) {
                const board = this.setupBoard();
                if (board !== this.leaderboardBoard) {
                    this.leaderboardBoard = board;
                    void this.refreshLeaderboard();
                } else {
                    void this.syncGhost();
                }
            }
            if (!lapWasRunning && lapUpdate.lapRunning) {
                if (ring) this.ghostReplay.startLap(nowMs);
                this.sectors.reset();
                this.lapDelta.reset();
                this.lapDirty = false;
            }
            this.sectors.update(this.lapProgress, this.currentLapTimeMs, this.lapRunning);

            if (lapUpdate.lapRunning && ring) {
                this.ghostReplay.capture(nowMs, {
                    position: telemetry.position,
                    quaternion: telemetry.quaternion,
                    carId: telemetry.carId,
                });
            }
            if (lapUpdate.lapRunning && !ring) {
                this.updateDriftScore(delta, telemetry.speedKph, nowMs);
            }

            if (lapUpdate.completedLapTimeMs) {
                const valid = Boolean(lapUpdate.validLap);
                const clean = valid && !(ring && this.lapDirty);
                this.sectors.completeLap(lapUpdate.completedLapTimeMs, clean);
                this.lastLapTimeMs = lapUpdate.completedLapTimeMs;
                if (ring) {
                    this.ghostReplay.completeLap(clean, lapUpdate.completedLapTimeMs);
                    // the next lap started on the line: record it, and the
                    // ghost races it from its start too
                    this.ghostReplay.startLap(nowMs);
                    const best = this.lapDelta.bestLapMs;
                    this.lapDelta.complete(lapUpdate.completedLapTimeMs, clean);
                    // a new best moves the rival up the board
                    if (this.lapDelta.bestLapMs !== best) void this.syncGhost();
                    this.lastLapDirty = valid && this.lapDirty;
                    this.lapDirty = false;
                    // rewind can't reach back over the line
                    this.rewind.clear();
                } else {
                    // a drift run is a lap: what's building counts, then the
                    // next one starts from nothing
                    const score = this.driftScore.finish();
                    this.driftLastRun = valid
                        ? { score, lapTimeMs: lapUpdate.completedLapTimeMs }
                        : null;
                    UIEventBus.dispatch('race:driftRun', {
                        score,
                        lapTimeMs: lapUpdate.completedLapTimeMs,
                        valid,
                    });
                    // a lap that doesn't count says why, so a run never just
                    // vanishes at the line
                    this.driftResult = {
                        kind: !valid
                            ? lapUpdate.completedLapTimeMs < DRIFT_MIN_LAP_MS
                                ? 'short'
                                : 'cut'
                            : score > 0
                              ? 'saving'
                              : 'empty',
                        score,
                        at: nowMs,
                    };
                    if (valid && score > 0) {
                        this.pendingDrift = { score, lapTimeMs: lapUpdate.completedLapTimeMs };
                        void this.submitPendingDrift();
                    }
                    this.driftScore.reset();
                }
            }
            if (ring && lapUpdate.lapRunning) {
                this.lapDelta.update(lapUpdate.exact, lapUpdate.lapTimeMs);
            }

            if (
                lapUpdate.completedLapTimeMs &&
                lapUpdate.validLap &&
                ring &&
                !this.lastLapDirty
            ) {
                this.pendingLapTimeMs = lapUpdate.completedLapTimeMs;
                UIEventBus.dispatch('race:lapCompleted', {
                    lapTimeMs: lapUpdate.completedLapTimeMs,
                    carId: telemetry.carId,
                    autoSubmitted: true,
                });
                void this.submitPendingLap();
            }
            if (this.canRewind()) {
                this.rewind.record(delta * 1000, (at) =>
                    captureVehicle(this.vehicle, at, {
                        lapTimer: snapshotFields(this.lapTimer),
                        sectors: snapshotFields(this.sectors),
                        clock: {
                            now: nowMs,
                            lapTimeMs: this.currentLapTimeMs,
                            progress: this.lapProgress,
                            running: this.lapRunning,
                            armed: this.lapArmed,
                        },
                    })
                );
            }
        } else {
            const telemetry = this.vehicle.getTelemetry();
            // stopped for the others too, or their last moving sample is guessed on
            if (this.paused || this.garageOpen || holding) {
                this.multiplayer.publishTelemetry({
                    speedKph: 0,
                    lapProgress: this.lapProgress,
                    lapTimeMs: this.currentLapTimeMs,
                    position: telemetry.position,
                    quaternion: telemetry.quaternion,
                    gear: telemetry.gear,
                    driftIntensity: 0,
                    velocity: { x: 0, z: 0 },
                    yawRate: 0,
                    ghost: this.collisions.ghost,
                    ...(this.localRaceProgress() ?? {}),
                });
            }
            if (this.garageOpen) {
                this.placeOnStand();
                // a car picked in the garage: its body kits once its model is in
                if (this.vehicle.carModel !== this.garageModel) {
                    this.garageModel = this.vehicle.carModel;
                    this.dispatchGarage();
                }
                const rev = this.updateGarageRev(telemetry, delta);
                this.engineAudio.update(rev, delta);
                this.vehicle.updateCluster({
                    speedKph: 0,
                    gear: 0,
                    rpm: rev.rpm,
                    throttle: rev.throttle,
                    brake: 0,
                    limiter: rev.limiter,
                    inGarage: true,
                    track: this.trackMode,
                });
            } else if (holding) {
                // the throttle revs it on the grid, like on the stand
                this.vehicle.input.update(delta);
                this.garageRev.held = this.vehicle.input.intent.throttle > 0.1;
                const rev = this.updateGarageRev(telemetry, delta);
                this.engineAudio.update(rev, delta);
                this.vehicle.updateCluster({
                    rpm: rev.rpm,
                    throttle: rev.throttle,
                    limiter: rev.limiter,
                });
            } else {
                this.engineAudio.update(
                    { ...telemetry, throttle: 0, driftIntensity: 0 },
                    delta
                );
            }
        }
        this.track.update();
        if (this.watch) {
            this.updateWatch(delta, nowMs);
        } else {
            // the ghost follows the lap clock, so a pause or a ghost picked
            // mid lap stays in step
            this.ghostReplay.update(
                delta,
                this.trackMode === 'ring' && this.lapRunning ? this.currentLapTimeMs : undefined
            );
        }
        this.chaseCamera.update(delta);
        if (this.garageOpen) {
            const camera = this.chaseCamera;
            this.garageScene?.lightCabin(camera.interiorMix, camera.cockpitEye(camera.tmpEye));
        }
        if (this.lineView) {
            if (this.photoMode || this.watch) {
                this.lineView.mesh.visible = false;
            } else {
                const position = this.vehicle.position;
                this.lineView.update(position.x, position.z, this.vehicle.velocity.length());
            }
        }
        this.visuals.rewinding = rewinding;
        this.visuals.clockRunning =
            !this.paused && !this.garageOpen && !this.transitionHold;
        const time = this.visuals.timeOfDay;
        this.ghostReplay.updateLights(delta, time.street, time.night);
        this.visuals.update(delta);
        this.updateWorldAudio(delta);
        this.updateHorn(nowMs);

        if (nowMs - this.lastHudDispatchMs > 75) {
            this.lastHudDispatchMs = nowMs;
            this.dispatchHud();
        }

        if (this.debugGameEnabled && nowMs % 500 < this.application.time.delta) {
            const telemetry = this.vehicle.getTelemetry();
            UIEventBus.dispatch('race:debugStats', {
                fps: Math.round(1000 / Math.max(1, this.application.time.delta)),
                frameMs: Math.round(this.application.time.delta * 10) / 10,
                physicsMs: Math.round(this.lastPhysicsStepTimeMs * 100) / 100,
                speedKph: Math.round(telemetry.speedKph),
                grounded: telemetry.grounded,
                wheelContactCount: telemetry.wheelContactCount,
                suspensionCompression: telemetry.suspensionCompression,
                roadNormal: telemetry.surfaceNormal,
            });
        }
    }
}
