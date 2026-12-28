import * as THREE from 'three';
import Application from '../../Application';
import UIEventBus from '../../UI/EventBus';
import type NordschleifeTrack from '../Track/NordschleifeTrack';
import type RaceVehicle from '../Vehicle/RaceVehicle';
import RaceAtmosphere from './RaceAtmosphere';
import RacePostProcessing from './RacePostProcessing';
import {
    detectGpu,
    isSoftwareGl,
    resolvePreset,
    settingsFor,
    type GpuTier,
    type PresetSettings,
    type RacePreset,
} from './qualityPresets';
import {
    calibrate,
    readSlowHint,
    writeSlowHint,
    type GpuClass,
} from '../../Utils/gpuClass';
import RaceTerrain from './RaceTerrain';
import RaceForest from './RaceForest';
import RaceTrackside from './RaceTrackside';
import RaceTracksideExtras from './RaceTracksideExtras';
import TrackLamps, { LampPool } from '../Track/TrackLamps';
import type CarLights from '../Vehicle/CarLights';
import Headlights from '../Vehicle/Headlights';
import TimeOfDay from './TimeOfDay';
import { readTimeMode, TIME_MODES, writeTimeMode, type TimeMode } from './timeMode';
import type GarageScene from '../Garage/GarageScene';
import Sparks from '../Effects/Sparks';
import SkidMarks from '../Effects/SkidMarks';
import { useCheapMaterials } from './cheapMaterials';
import { applyRevealTo, applySkyReveal } from './reveal';
import RaceReveal from './RaceReveal';
import VrScanDome from './VrScanDome';
import { afterFrame, drain, slice, type Steps } from '../slicing';
import { freezeStatic } from '../../Utils/freezeStatic';
import { readPrograms } from '../../Utils/readPrograms';
import { SCENE_CUBE_SIZE, warmPmrem } from '../../Utils/warmPmrem';
import { readGraphicsOff, withGraphicsOff, type GraphicsOption } from './graphicsOptions';

// everything race mode looks like: sky and light, the land around the road,
// sparks and skid marks, and the post chain it all renders through. the room
// scene is untouched, this swaps renderer settings in on enter and out on exit
const EXPOSURE = 0.95;
// the sky probe is bright, at full strength it washes the woods out and
// fills the sun's shadows in. its sun haze is capped (glare off the car)
const ENVIRONMENT_INTENSITY = 0.5;
// streaming the race world's uploads: a spare layer (1 is the collider, 3
// the trees' shadow casters) and meshes per frame
const UPLOAD_LAYER = 6;
const UPLOAD_BATCH = 24;
// materials per program compile while prewarming
const COMPILE_BATCH = 6;
// of a car on its way to the screen
const CAR_TEXTURES_A_FRAME = 4;
// what the drift park's floodlights add to the moon, and to the fill
const FLOOD_LIGHT = 1.5;
const FLOOD_FILL = 0.55;
const FLOOD_COLOR = new THREE.Color(0xdbe8ff);

type RenderMode = 'auto' | 'quality' | 'performance';

// what of the settings is in the race world's programs
type RenderState = Pick<PresetSettings, 'post' | 'shadows'>;
const stateKey = (state: RenderState) => `${state.post}-${state.shadows}`;

// auto's governor: the frame times it steps down or up at, and how long
// they have to hold
const AUTO_CHECK_MS = 1000;
const AUTO_SLOW_MS = 21.5;
const AUTO_FAST_MS = 13;
const AUTO_FAST_WORK_MS = 9;
const AUTO_DOWN_AFTER_MS = 4000;
const AUTO_DOWN_GAP_MS = 8000;
const AUTO_UP_AFTER_MS = 20000;
const AUTO_UP_GAP_MS = 30000;
// a barrier hit (m/s taken out at the contact) that bursts sparks and flashes
const HIT_MIN_IMPACT = 1.5;
const HIT_GAP_MS = 150;

// a lap and what's built around it: the land, trees and trackside
export type TrackWorld = {
    track: NordschleifeTrack;
    terrain: RaceTerrain;
    forest: RaceForest;
    trackside: RaceTrackside;
    extras: RaceTracksideExtras;
    lamps: TrackLamps;
};

const worldRoots = (world: TrackWorld) => [
    world.track.root,
    world.terrain.root,
    world.forest.root,
    world.trackside.root,
    world.extras.root,
    world.lamps.root,
];

export default class RaceVisuals {
    application: Application;
    scene: THREE.Scene;
    track: NordschleifeTrack;
    vehicle: RaceVehicle;
    root: THREE.Group;
    atmosphere: RaceAtmosphere;
    terrain: RaceTerrain;
    forest: RaceForest;
    trackside: RaceTrackside;
    extras: RaceTracksideExtras;
    lamps: TrackLamps;
    timeOfDay: TimeOfDay;
    headlights: Headlights;
    lampPool: LampPool;
    // the clock holds still while the race does
    clockRunning = false;
    // the car the headlights are on, if it isn't yours (a watched lap's)
    lit: { pivot: THREE.Object3D; lights: CarLights } | null = null;
    private litAt = new THREE.Vector3();
    private litAhead = new THREE.Vector3();
    sparks: Sparks;
    skids: SkidMarks;
    post: RacePostProcessing | null;
    active: boolean;
    renderMode: RenderMode;
    effectsLow: boolean;
    tier: GpuTier;
    // the gpu is high tier but the homepage or an old slow race made it low
    calibratedDown = false;
    // software gl: shader compiles take seconds, the transition does them
    // where nothing on screen moves
    software: boolean;
    // what auto found and why, for the graphics info panel
    gpu: GpuClass & { renderer: string; vendor: string; forced: boolean };
    // auto's steps down from the tier it started at: 1 is the performance
    // preset, 2 the light limits on top
    autoStep: number;
    autoSlowMs: number;
    autoFastMs: number;
    autoChangedAt: number;
    autoCheckedAt: number;
    private singlePassed = new WeakSet<THREE.Object3D>();
    preset: RacePreset | null;
    settings: PresetSettings;
    saved: {
        toneMapping: THREE.ToneMapping;
        exposure: number;
        environment: THREE.Texture | null;
        environmentIntensity: number;
    } | null;
    raceRoot: THREE.Object3D;
    reveal: RaceReveal;
    vrScanDome: VrScanDome;
    prewarming: Promise<void> | null = null;
    private prewarmKey = '';
    // post chain and sun shadow states whose programs are compiled, and the
    // one compiling for a switch to it
    private compiledStates = new Set<string>();
    private switching: string | null = null;
    private uploads: {
        camera: THREE.PerspectiveCamera;
        textures: THREE.Texture[];
        batches: THREE.Mesh[][];
        // set when these aren't showing (prepareWorld)
        roots?: THREE.Object3D[];
    } | null = null;
    // the studio once it's prepared, and what it hides while it's open
    private garage: GarageScene | null = null;
    hiddenByGarage: THREE.Object3D[] | null = null;
    // the places each car's programs are compiled for (carKey)
    private compiledCars = new WeakMap<THREE.Object3D, Set<string>>();
    // RaceManager.update takes an upload step a frame, ahead of the frame's
    // own draw
    streaming = false;
    private uploadTarget: THREE.WebGLRenderTarget | null = null;
    private texturesSent = new WeakSet<THREE.Texture>();
    private revealBackground: THREE.Color;
    private wheelContact: THREE.Vector3;
    private wheelUp: THREE.Vector3;
    private away: THREE.Vector3;
    // barrier sparks: fractional sparks owed, and the last frame's contact
    private sparkDebt = 0;
    private scraping = false;
    // photo mode: no speed streaks on a still
    photo = false;
    // a rewind playing back: no new skid marks or sparks along the way
    rewinding = false;
    // a watched lap's car: shadows and the sky go with it, not your car
    focus: THREE.Vector3 | null = null;
    // the advanced graphics switches that are off
    graphicsOff = new Set<GraphicsOption>(readGraphicsOff());
    private lastImpact = 0;
    private lastHitAt = 0;
    private hitPoint = new THREE.Vector3();

    // built when constructed, or with defer by running pending
    pending: Steps;

    constructor(
        parent: THREE.Object3D,
        track: NordschleifeTrack,
        vehicle: RaceVehicle,
        defer = false
    ) {
        this.pending = this.build(parent, track, vehicle);
        if (!defer) drain(this.pending);
    }

    private *build(
        parent: THREE.Object3D,
        track: NordschleifeTrack,
        vehicle: RaceVehicle
    ): Steps {
        this.application = new Application();
        this.scene = this.application.scene;
        this.track = track;
        this.vehicle = vehicle;
        this.raceRoot = parent;
        this.root = new THREE.Group();
        this.root.name = 'race-visuals';
        parent.add(this.root);
        const renderer = this.application.renderer;
        const found = detectGpu(renderer.instance.getContext());
        const home = renderer.frameStats.home;
        this.renderMode = renderer.renderMode;
        // an explicit quality pick gets the world the gpu itself earned: the
        // homepage timing and an old slow race only steer auto
        this.gpu =
            found.forced || this.renderMode === 'quality'
                ? found
                : {
                      ...found,
                      ...calibrate(found, {
                          homeP50: home.percentile(0.5),
                          homeFrames: home.count,
                          slowBefore: readSlowHint(found.renderer),
                      }),
                  };
        this.tier = this.gpu.tier;
        this.calibratedDown = found.tier === 'high' && this.tier === 'low';
        this.autoStep = 0;
        this.autoSlowMs = 0;
        this.autoFastMs = 0;
        this.autoChangedAt = 0;
        this.autoCheckedAt = 0;
        this.software = isSoftwareGl(this.application.renderer.instance.getContext());
        this.preset = null;
        this.settings = settingsFor(this.getPreset(), this.tier);
        // tree count is set once at build time, from the gpu tier
        const lite = this.tier === 'low';
        this.atmosphere = new RaceAtmosphere(this.root);
        yield 'visuals:atmosphere';
        this.terrain = new RaceTerrain(this.root, track, lite ? 'low' : 'high', true);
        yield* this.terrain.pending;
        this.forest = new RaceForest(
            this.root,
            this.application.renderer.instance,
            track,
            this.terrain,
            lite ? 'low' : 'high',
            true
        );
        yield* this.forest.pending;
        this.trackside = new RaceTrackside(this.root, track, lite, true);
        yield* this.trackside.pending;
        this.extras = new RaceTracksideExtras(this.root, track, this.terrain, lite, true);
        yield* this.extras.pending;
        this.lamps = new TrackLamps(this.root, track, true);
        yield* this.lamps.pending;
        this.timeOfDay = new TimeOfDay(readTimeMode());
        this.headlights = new Headlights(this.root);
        this.lampPool = new LampPool(this.root);
        this.sparks = new Sparks(this.root);
        this.skids = new SkidMarks(this.root);
        this.post = null;
        this.active = false;
        this.effectsLow = this.application.renderer.effectsLow;
        this.saved = null;
        this.wheelContact = new THREE.Vector3();
        this.wheelUp = new THREE.Vector3();
        this.away = new THREE.Vector3();

        if (lite) {
            vehicle.useCheapMaterials();
            useCheapMaterials(track.root);
            useCheapMaterials(this.trackside.root);
            useCheapMaterials(this.extras.root);
            useCheapMaterials(this.lamps.root);
        }
        yield 'visuals:misc';
        // the homepage transition builds the ring out from the car. one set
        // of uniforms in every race world material, so whatever else lands
        // in the race root joins in (prepareReveal catches late additions)
        this.reveal = new RaceReveal(this.atmosphere.fog.color, EXPOSURE);
        this.vrScanDome = new VrScanDome(parent);
        this.revealBackground = new THREE.Color();
        applyRevealTo(parent, this.reveal.uniforms);
        applySkyReveal(this.atmosphere.sky.material, this.reveal.skyHaze, this.reveal.sky);
        yield 'visuals:reveal';
        // none of this moves once built, so its matrices needn't be redone
        // every frame (about 800 objects)
        [
            this.terrain.root,
            this.forest.root,
            this.trackside.root,
            this.extras.root,
            this.lamps.root,
            track.root,
        ].forEach(freezeStatic);

        UIEventBus.on(
            'render:effects',
            (state: { low?: boolean } | undefined) => {
                this.effectsLow = Boolean(state?.low);
                this.applyQuality();
            }
        );
        UIEventBus.on(
            'race:qualityChange',
            (state: { mode?: RenderMode } | undefined) => {
                this.renderMode =
                    state?.mode === 'quality' || state?.mode === 'performance'
                        ? state.mode
                        : 'auto';
                // the world stays as built, the car can come back now
                if (this.renderMode === 'quality' && this.calibratedDown)
                    this.vehicle.useFullMaterials();
                this.applyQuality();
            }
        );
        UIEventBus.on(
            'race:graphicsOff',
            (state: { off?: GraphicsOption[] } | undefined) => {
                this.graphicsOff = new Set(state?.off || []);
                this.applyQuality();
            }
        );
        UIEventBus.on('race:timeMode', (state: { mode?: TimeMode } | undefined) => {
            const mode = TIME_MODES.find((option) => option === state?.mode);
            if (!mode || mode === this.timeOfDay.mode) return;
            writeTimeMode(mode);
            this.timeOfDay.setMode(mode);
        });
        UIEventBus.on('race:toggleLamps', () => {
            if (this.active && !this.hiddenByGarage) this.timeOfDay.toggleLamps();
        });
    }

    getPreset(): RacePreset {
        return resolvePreset(
            this.renderMode,
            this.tier,
            this.effectsLow ||
                (this.renderMode === 'auto' && this.autoStep >= 1)
        );
    }

    world(): TrackWorld {
        return {
            track: this.track,
            terrain: this.terrain,
            forest: this.forest,
            trackside: this.trackside,
            extras: this.extras,
            lamps: this.lamps,
        };
    }

    // another lap's land, trees and trackside, built the way the ring's are.
    // it starts hidden, useWorld puts it in place of the one showing
    *buildWorld(track: NordschleifeTrack): Generator<string | void, TrackWorld, void> {
        const lite = this.tier === 'low';
        const terrain = new RaceTerrain(this.root, track, lite ? 'low' : 'high', true);
        yield* terrain.pending;
        const forest = new RaceForest(
            this.root,
            this.application.renderer.instance,
            track,
            terrain,
            lite ? 'low' : 'high',
            true
        );
        yield* forest.pending;
        const trackside = new RaceTrackside(this.root, track, lite, true);
        yield* trackside.pending;
        const extras = new RaceTracksideExtras(this.root, track, terrain, lite, true);
        yield* extras.pending;
        const lamps = new TrackLamps(this.root, track, true);
        yield* lamps.pending;
        if (lite) {
            useCheapMaterials(track.root);
            useCheapMaterials(trackside.root);
            useCheapMaterials(extras.root);
            useCheapMaterials(lamps.root);
        }
        const world = { track, terrain, forest, trackside, extras, lamps };
        worldRoots(world).forEach((root) => {
            freezeStatic(root);
            root.visible = false;
        });
        yield 'visuals:world';
        return world;
    }

    useWorld(world: TrackWorld) {
        worldRoots(this.world()).forEach((root) => (root.visible = false));
        this.track = world.track;
        this.terrain = world.terrain;
        this.forest = world.forest;
        this.trackside = world.trackside;
        this.extras = world.extras;
        this.lamps = world.lamps;
        worldRoots(world).forEach((root) => (root.visible = true));
        this.skids.clear();
        this.sparks.clear();
        this.applyQuality();
    }

    // the tier the settings follow: auto's second step puts a gpu it built
    // the full world for on the light limits
    settingsTier(): GpuTier {
        return this.renderMode === 'auto' && this.autoStep >= 2
            ? 'low'
            : this.tier;
    }

    // once a second in auto: step down when frames stay long after the
    // resolution has done what it can (or the cpu is what's slow), step back
    // up only after a long run with headroom. never in a manual mode
    updateAuto() {
        const now = performance.now();
        if (now - this.autoCheckedAt < AUTO_CHECK_MS) return;
        const elapsed = this.autoCheckedAt ? now - this.autoCheckedAt : 0;
        this.autoCheckedAt = now;
        if (this.renderMode !== 'auto' || this.gpu.forced) return;
        const renderer = this.application.renderer;
        const stats = renderer.frameStats.summary(90);
        if (stats.frames < 20) return;
        const slow = stats.frameP50 > AUTO_SLOW_MS;
        // at a capped refresh rate the frame time can't show headroom, the
        // work inside it can
        const work = Math.max(stats.cpuP50, stats.gpuP50 ?? 0);
        const fast =
            stats.frameP50 < AUTO_FAST_MS ||
            (stats.gpuP50 !== null && work < AUTO_FAST_WORK_MS);
        this.autoSlowMs = slow ? this.autoSlowMs + elapsed : 0;
        this.autoFastMs = fast ? this.autoFastMs + elapsed : 0;
        // light because of an old slow race, and fast now: the next visit
        // measures the full world again
        if (
            this.calibratedDown &&
            this.autoStep === 0 &&
            this.autoFastMs >= AUTO_UP_AFTER_MS &&
            readSlowHint(this.gpu.renderer)
        )
            writeSlowHint(this.gpu.renderer, false);
        const adaptive = renderer.adaptive;
        const scaled = adaptive.ratio <= adaptive.min + 0.051;
        if (
            this.autoStep < 2 &&
            this.autoSlowMs >= AUTO_DOWN_AFTER_MS &&
            now - this.autoChangedAt > AUTO_DOWN_GAP_MS &&
            (scaled ||
                stats.bound === 'cpu' ||
                stats.frameP50 > AUTO_SLOW_MS * 2.5)
        ) {
            this.setAutoStep(this.autoStep + 1, now);
        } else if (
            this.autoStep > 0 &&
            this.autoFastMs >= AUTO_UP_AFTER_MS &&
            now - this.autoChangedAt > AUTO_UP_GAP_MS
        ) {
            this.setAutoStep(this.autoStep - 1, now);
        }
    }

    setAutoStep(step: number, now: number) {
        this.autoStep = step;
        this.autoChangedAt = now;
        this.autoSlowMs = 0;
        this.autoFastMs = 0;
        writeSlowHint(this.gpu.renderer, step >= 2);
        const renderer = this.application.renderer;
        renderer.frameStats.reset();
        renderer.adaptive.reset();
        this.applyQuality();
        UIEventBus.dispatch('race:autoStep', { step });
    }

    // three draws a transparent double sided material twice a frame (backs,
    // then fronts), rebuilding its program lookup both times. the car's glass
    // is 17 of those; one pass looks the same from outside
    singlePassGlass(model: THREE.Object3D | null = this.vehicle.carModel) {
        if (!model || this.singlePassed.has(model)) return;
        this.singlePassed.add(model);
        model.traverse((object) => {
            const mesh = object as THREE.Mesh;
            if (!mesh.isMesh) return;
            (Array.isArray(mesh.material)
                ? mesh.material
                : [mesh.material]
            ).forEach((material) => {
                if (material.transparent && material.side === THREE.DoubleSide)
                    material.forceSinglePass = true;
            });
        });
    }

    // what the mode, tier, auto's steps and the graphics toggles add up to
    wantedSettings() {
        return withGraphicsOff(
            settingsFor(this.getPreset(), this.settingsTier()),
            this.graphicsOff
        );
    }

    // the post chain and the sun's shadows are in every lit material's
    // program, so switching either links them all again in one frame (140 ms
    // on an m5, far longer on the laptops auto steps down on, and right as
    // the race starts). while racing, the new state compiles in the
    // background first and is switched to once it's ready
    private readyFor(settings: PresetSettings) {
        const key = stateKey(settings);
        if (!this.active || key === stateKey(this.settings) || this.compiledStates.has(key)) return true;
        if (this.switching !== key) {
            this.switching = key;
            void this.compileState(settings)
                .catch(() => undefined)
                .then(() => {
                    this.compiledStates.add(key);
                    if (this.switching !== key) return;
                    this.switching = null;
                    this.applyQuality();
                });
        }
        return false;
    }

    private async compileState(state: RenderState) {
        const camera = this.application.camera.instance;
        await afterFrame();
        await this.compileRaceWorld(camera, state);
        if (this.garage && this.hiddenByGarage)
            await this.compileRaceWorld(camera, state, [this.garage.root], this.garage);
        if (state.post) await this.ensurePost().compileAsync(camera, THREE.AgXToneMapping);
        await slice(this.warmShadows(camera, state));
        await readPrograms(this.application.renderer.instance);
    }

    applyQuality(now = false) {
        const preset = this.getPreset();
        const wanted = this.wantedSettings();
        // the post chain and the sun's shadows stay as they are until the
        // new state's programs are ready
        const settings = now || this.readyFor(wanted)
            ? wanted
            : { ...wanted, post: this.settings.post, shadows: this.settings.shadows };
        this.settings = settings;
        this.post?.applyPreset(settings);
        // flipping this recompiles the lit materials, so only on a change
        if (this.atmosphere.sun.castShadow !== settings.shadows) {
            this.atmosphere.sun.castShadow = settings.shadows;
        }
        this.atmosphere.setShadowSize(settings.shadowSize);
        this.atmosphere.setClouds(settings.post && settings.sky);
        this.extras.root.visible = !this.graphicsOff.has('trackside');
        document.body.classList.toggle(
            'race-lite',
            this.active && (this.tier === 'low' || preset === 'performance')
        );
        if (this.active) {
            this.atmosphere.setDistance(
                settings.drawDistance,
                settings.sky,
                this.scene
            );
            UIEventBus.dispatch('race:drawDistance', {
                far: settings.drawDistance,
            });
        }
        this.forest.applyPreset(settings);
        if (this.active) {
            this.application.renderer.setSceneMaxPixelRatio(
                settings.maxPixelRatio
            );
        }
        if (preset !== this.preset) {
            this.preset = preset;
            UIEventBus.dispatch('race:preset', { preset });
        }
        this.application.renderer.raceGraphics = {
            tier: this.settingsTier(),
            reason: this.gpu.reason,
            forced: this.gpu.forced,
            preset,
            autoStep: this.autoStep,
        };
    }

    enter() {
        if (this.active) return;
        this.active = true;
        const renderer = this.application.renderer;
        const gl = renderer.instance;
        this.saved = {
            toneMapping: gl.toneMapping,
            exposure: gl.toneMappingExposure,
            environment: this.scene.environment,
            environmentIntensity: this.scene.environmentIntensity,
        };
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = EXPOSURE;
        this.scene.environment = this.atmosphere.buildEnvironment(gl);
        this.scene.environmentIntensity = ENVIRONMENT_INTENSITY;
        this.scene.background = null;
        this.scene.fog = this.atmosphere.fog;
        this.timeOfDay.restart();
        this.lit = null;
        this.ensurePost();
        renderer.setSceneRenderer(
            (deltaSeconds) => this.render(deltaSeconds),
            () => this.post?.resize(),
            settingsFor(this.getPreset(), this.settingsTier()).maxPixelRatio
        );
        // the prewarm compiled this state (or the first frame does, as ever)
        this.applyQuality(true);
        this.atmosphere.sun.shadow.intensity = this.reveal.shadows;
        this.skids.clear();
        this.sparks.clear();
    }

    // the race world's first frame uploads every buffer and texture it draws
    // (tens of ms, far more in webkit). the homepage transition streams them
    // during its camera move instead: from where the race camera starts, a
    // texture and a batch of meshes a frame, drawn into a tiny target in
    // the race's own state (its lights, sky, fog, tone mapping) so nothing
    // new compiles. only the batch and the race lights are on the camera's
    // layer
    streamStart(position: THREE.Vector3, look: THREE.Vector3, up: THREE.Vector3, fov: number, aspect: number) {
        const camera = new THREE.PerspectiveCamera(fov, aspect, 0.1, this.settings.drawDistance || 16000);
        camera.position.copy(position);
        camera.up.copy(up);
        camera.lookAt(look);
        camera.updateMatrixWorld();
        camera.layers.set(UPLOAD_LAYER);
        // the trees the first frames draw
        this.forest.update(camera, this.vehicle.position, 0);
        const meshes: THREE.Mesh[] = [];
        this.raceRoot.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (mesh.isMesh && mesh.layers.isEnabled(0)) meshes.push(mesh);
        });
        const batches: THREE.Mesh[][] = [];
        for (let i = 0; i < meshes.length; i += UPLOAD_BATCH) batches.push(meshes.slice(i, i + UPLOAD_BATCH));
        const sent = this.texturesSent;
        this.uploads = {
            camera,
            textures: this.raceTextures().filter((texture) => !sent.has(texture)),
            batches,
        };
    }

    // meshes of a lap that isn't showing, wherever they are
    private uploadHidden(batch: THREE.Mesh[], roots: THREE.Object3D[], camera: THREE.Camera) {
        const culled = batch.map((mesh) => mesh.frustumCulled);
        const visible = roots.map((root) => root.visible);
        batch.forEach((mesh) => (mesh.frustumCulled = false));
        roots.forEach((root) => (root.visible = true));
        try {
            this.drawForUpload(batch, camera);
        } finally {
            batch.forEach((mesh, i) => (mesh.frustumCulled = culled[i]));
            roots.forEach((root, i) => (root.visible = visible[i]));
        }
    }

    // true while there's more to stream. one thing a frame: a texture (the
    // hover prewarm has usually sent them already, a big canvas one takes
    // webkit ~20 ms) or a batch of meshes
    streamStep() {
        const uploads = this.uploads;
        if (!uploads) return false;
        const texture = uploads.textures.shift();
        if (texture) this.application.renderer.instance.initTexture(texture);
        else {
            const batch = uploads.batches.shift();
            if (batch && uploads.roots) this.uploadHidden(batch, uploads.roots, uploads.camera);
            else if (batch) this.drawForUpload(batch, uploads.camera);
        }
        if (!uploads.textures.length && !uploads.batches.length) {
            this.uploads = null;
            this.streaming = false;
        }
        return Boolean(this.uploads);
    }

    // a lap built while racing (the drift park): its programs compile and its
    // buffers and textures go to the gpu a little a frame, while the lap that's
    // on still shows. all at once, the switch to it froze for most of a second
    async prepareWorld(world: TrackWorld) {
        const roots = worldRoots(world);
        this.prepareReveal();
        await this.compileRaceWorld(this.application.camera.instance, this.settings, roots);
        await readPrograms(this.application.renderer.instance);
        if (!this.active) return;
        const camera = new THREE.PerspectiveCamera();
        camera.layers.set(UPLOAD_LAYER);
        const meshes: THREE.Mesh[] = [];
        roots.forEach((root) =>
            root.traverse((node) => {
                const mesh = node as THREE.Mesh;
                if (mesh.isMesh && mesh.layers.isEnabled(0)) meshes.push(mesh);
            })
        );
        const batches: THREE.Mesh[][] = [];
        for (let i = 0; i < meshes.length; i += UPLOAD_BATCH) batches.push(meshes.slice(i, i + UPLOAD_BATCH));
        this.uploads = {
            camera,
            textures: roots.flatMap((root) => this.raceTextures(root)),
            batches,
            roots,
        };
        this.streaming = true;
        while (this.streaming && this.active) await afterFrame();
        this.uploads = null;
        this.streaming = false;
    }

    // every texture the race world draws with, sent to the gpu (a no op for
    // ones already there)
    raceTextures(root: THREE.Object3D = this.raceRoot) {
        const textures = new Set<THREE.Texture>();
        root.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (!mesh.isMesh || !mesh.layers.isEnabled(0)) return;
            (Array.isArray(mesh.material) ? mesh.material : [mesh.material]).forEach((material) => {
                Object.values(material).forEach((value) => {
                    const texture = value as THREE.Texture & { isRenderTargetTexture?: boolean };
                    if (texture?.isTexture && !texture.isRenderTargetTexture) textures.add(texture);
                });
            });
        });
        return [...textures];
    }

    private drawForUpload(batch: THREE.Mesh[], camera: THREE.Camera) {
        const gl = this.application.renderer.instance;
        const settings = settingsFor(this.getPreset(), this.tier);
        const lights = [
            this.atmosphere.sun,
            this.atmosphere.hemi,
            this.headlights.light,
            ...this.lampPool.lights,
        ];
        batch.forEach((mesh) => mesh.layers.enable(UPLOAD_LAYER));
        lights.forEach((light) => light.layers.enable(UPLOAD_LAYER));
        const saved = {
            raceVisible: this.raceRoot.visible,
            environment: this.scene.environment,
            environmentIntensity: this.scene.environmentIntensity,
            fog: this.scene.fog,
            background: this.scene.background,
            toneMapping: gl.toneMapping,
            exposure: gl.toneMappingExposure,
            castShadow: this.atmosphere.sun.castShadow,
            target: gl.getRenderTarget(),
            viewport: gl.getViewport(new THREE.Vector4()),
        };
        this.raceRoot.visible = true;
        this.scene.environment = this.atmosphere.buildEnvironment(gl);
        this.scene.environmentIntensity = ENVIRONMENT_INTENSITY;
        this.scene.fog = this.atmosphere.fog;
        this.scene.background = null;
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = EXPOSURE;
        this.atmosphere.sun.castShadow = settings.shadows;
        // into the kind of target race mode draws into. straight to the
        // screen, one pixel of it, which the frame's own draw then covers
        if (settings.post) {
            if (!this.uploadTarget) {
                this.uploadTarget = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
            }
            gl.setRenderTarget(this.uploadTarget);
        } else {
            gl.setRenderTarget(null);
            gl.setViewport(0, 0, 1, 1);
        }
        try {
            gl.render(this.scene, camera);
        } finally {
            gl.setRenderTarget(saved.target);
            gl.setViewport(saved.viewport);
            this.raceRoot.visible = saved.raceVisible;
            this.scene.environment = saved.environment;
            this.scene.environmentIntensity = saved.environmentIntensity;
            this.scene.fog = saved.fog;
            this.scene.background = saved.background;
            gl.toneMapping = saved.toneMapping;
            gl.toneMappingExposure = saved.exposure;
            this.atmosphere.sun.castShadow = saved.castShadow;
            batch.forEach((mesh) => mesh.layers.disable(UPLOAD_LAYER));
            lights.forEach((light) => light.layers.disable(UPLOAD_LAYER));
        }
    }

    // the resolution cap race mode will draw with
    maxPixelRatio() {
        return settingsFor(this.getPreset(), this.tier).maxPixelRatio;
    }

    ensurePost() {
        if (this.post) return this.post;
        this.post = new RacePostProcessing(
            this.application.renderer.instance,
            this.scene,
            this.application.camera.instance,
            this.reveal.plateUniforms
        );
        return this.post;
    }

    // things added to the race world since it was built join the reveal.
    // returns how many materials were new
    prepareReveal() {
        return applyRevealTo(this.raceRoot, this.reveal.uniforms);
    }

    // the state race mode draws with, for fn: only its own lights, its sky
    // map and fog, its tone mapping and the post chain's kind of target
    // bound. three keys programs on exactly these, so compiling in it has
    // the race frames find them ready. the stand-in scene carries the sky
    // and fog, the race root brings its lights (it has to be visible for that)
    //
    // or the garage's, which has lights and reflections of its own and no
    // fog. only the open place's half of the race root shows, whichever of
    // the two is on screen now
    private inRaceState<T>(
        fn: (stage: THREE.Scene) => T,
        state: RenderState = this.wantedSettings(),
        garage: GarageScene | null = null
    ): T {
        const gl = this.application.renderer.instance;
        const stage = new THREE.Scene();
        stage.environment = (garage || this.atmosphere).buildEnvironment(gl);
        stage.environmentIntensity = ENVIRONMENT_INTENSITY;
        stage.fog = garage ? null : this.atmosphere.fog;
        const saved = {
            raceVisible: this.raceRoot.visible,
            toneMapping: gl.toneMapping,
            exposure: gl.toneMappingExposure,
            castShadow: this.atmosphere.sun.castShadow,
            target: gl.getRenderTarget(),
        };
        const children = this.raceRoot.children.map((child) => ({ child, visible: child.visible }));
        const hidden = this.hiddenByGarage;
        children.forEach(({ child }) => {
            if (garage) child.visible = child === garage.root;
            else if (hidden) child.visible = hidden.includes(child);
        });
        this.raceRoot.visible = true;
        gl.toneMapping = THREE.AgXToneMapping;
        gl.toneMappingExposure = EXPOSURE;
        this.atmosphere.sun.castShadow = state.shadows;
        const target = state.post
            ? new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType })
            : null;
        gl.setRenderTarget(target);
        try {
            return fn(stage);
        } finally {
            gl.setRenderTarget(saved.target);
            target?.dispose();
            children.forEach(({ child, visible }) => (child.visible = visible));
            this.raceRoot.visible = saved.raceVisible;
            gl.toneMapping = saved.toneMapping;
            gl.toneMappingExposure = saved.exposure;
            this.atmosphere.sun.castShadow = saved.castShadow;
        }
    }

    // a few materials at a time, each batch done before the next: all of
    // them at once queued so much in the gpu process that the room's next
    // frame waited on it (60 ms and more). the rest have no material for
    // the compile, which is how three skips them
    private async compileRaceWorld(
        camera: THREE.Camera,
        state?: RenderState,
        roots: THREE.Object3D[] = this.raceRoot.children.filter((child) => child !== this.garage?.root),
        garage: GarageScene | null = null
    ) {
        const gl = this.application.renderer.instance;
        const drawn: { material: THREE.Material | THREE.Material[] | null }[] = [];
        const loose = roots.filter((root) => !root.parent);
        [this.raceRoot, ...loose].forEach((root) =>
            root.traverse((node) => {
                const object = node as unknown as { material?: THREE.Material | THREE.Material[] | null };
                if (!object.material) return;
                drawn.push(object as { material: THREE.Material | THREE.Material[] });
            })
        );
        const materials = new Set<THREE.Material>();
        roots.forEach((root) =>
            root.traverse((node) => {
                const { material } = node as THREE.Mesh;
                if (material) [material].flat().forEach((one) => materials.add(one));
            })
        );
        const list = [...materials];
        for (let i = 0; i < list.length; i += COMPILE_BATCH) {
            const batch = new Set(list.slice(i, i + COMPILE_BATCH));
            const kept = drawn.map((object) => object.material);
            drawn.forEach((object, k) => {
                const own = kept[k]!;
                const inBatch = Array.isArray(own) ? own.some((m) => batch.has(m)) : batch.has(own);
                if (!inBatch) object.material = null;
            });
            let pending: Promise<unknown>;
            const vrWasVisible = this.vrScanDome.root.visible;
            this.vrScanDome.root.visible = true;
            // a car that isn't shown yet joins for the compile only
            const added = loose.filter((root) => !root.parent);
            added.forEach((root) => this.raceRoot.add(root));
            try {
                pending = this.inRaceState(
                    (stage) => gl.compileAsync(this.raceRoot, camera, stage),
                    state,
                    garage
                );
            } finally {
                added.forEach((root) => root.removeFromParent());
                this.vrScanDome.root.visible = vrWasVisible;
                drawn.forEach((object, k) => (object.material = kept[k]));
            }
            await pending;
            await afterFrame();
        }
    }

    // the garage lights a car differently from the race, and the post chain
    // changes both
    private carKey(garage: GarageScene | null, state: RenderState = this.settings) {
        return `${garage ? 'garage' : 'race'}-${stateKey(state)}`;
    }

    carCompiled(model: THREE.Object3D, garage: GarageScene | null) {
        return Boolean(this.compiledCars.get(model)?.has(this.carKey(garage)));
    }

    private markCompiled(model: THREE.Object3D, key: string) {
        this.compiledCars.set(model, (this.compiledCars.get(model) || new Set<string>()).add(key));
    }

    // a car picked while racing or in the garage: its programs link and its
    // textures upload while the last car still shows. on its first frame they
    // held the page for a second or two
    async compileCar(model: THREE.Object3D, garage: GarageScene | null, wanted: () => boolean) {
        const key = this.carKey(garage);
        const gl = this.application.renderer.instance;
        this.singlePassGlass(model);
        await this.compileRaceWorld(this.application.camera.instance, this.settings, [model], garage);
        await readPrograms(gl);
        const textures = this.raceTextures(model);
        for (let i = 0; i < textures.length; i += CAR_TEXTURES_A_FRAME) {
            // it may be out of memory again by now
            if (!wanted()) return;
            textures.slice(i, i + CAR_TEXTURES_A_FRAME).forEach((texture) => gl.initTexture(texture));
            await afterFrame();
        }
        this.markCompiled(model, key);
    }

    // the built garage, ready to draw: what it reflects, its programs and its
    // textures
    async prepareGarage(garage: GarageScene) {
        this.garage = garage;
        const gl = this.application.renderer.instance;
        await warmPmrem(gl, SCENE_CUBE_SIZE);
        await afterFrame();
        garage.buildEnvironment(gl);
        await afterFrame();
        await this.compileRaceWorld(this.application.camera.instance, this.settings, [garage.root], garage);
        await readPrograms(gl);
        for (const texture of this.raceTextures(garage.root)) {
            gl.initTexture(texture);
            await afterFrame();
        }
    }

    // the sun's shadow programs only build in a shadow pass, which links
    // them on the spot (about 60 ms for all of them). so a pass per caster
    // material, around the car's start with the trees there filled in. the
    // lights only compile before each is what sets up the race lights for it
    private *warmShadows(camera: THREE.Camera, state: RenderState = this.wantedSettings()): Steps {
        if (!state.shadows) return;
        const gl = this.application.renderer.instance;
        this.atmosphere.follow(this.vehicle.position);
        this.forest.update(camera, this.vehicle.position, 0);
        this.raceRoot.updateMatrixWorld(true);
        const casters: THREE.Mesh[] = [];
        const groups = new Map<string, THREE.Mesh[]>();
        this.raceRoot.traverse((node) => {
            const mesh = node as THREE.Mesh;
            if (!mesh.isMesh || !mesh.castShadow) return;
            casters.push(mesh);
            const materials = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
            const key = materials.map((material) => material.uuid).join() + mesh.customDepthMaterial?.uuid;
            groups.set(key, [...(groups.get(key) || []), mesh]);
        });
        const lightsOnly = new THREE.Scene();
        yield 'shadows:casters';
        for (const group of groups.values()) {
            casters.forEach((mesh) => (mesh.castShadow = false));
            group.forEach((mesh) => (mesh.castShadow = true));
            try {
                this.inRaceState(() => {
                    gl.compile(lightsOnly, camera, this.raceRoot as THREE.Scene);
                    gl.shadowMap.render([this.atmosphere.sun], this.raceRoot as THREE.Scene, camera);
                }, state);
            } finally {
                casters.forEach((mesh) => (mesh.castShadow = true));
            }
            yield 'shadows:pass';
        }
    }

    // what the first race frame would otherwise do at once: the sky's
    // environment map, the post chain, and every race program, compiled in
    // parallel (off the main thread where the driver can) for the exact state
    // race mode draws with. one step per frame so none of it is a long one.
    // the homepage starts this when the car is hovered
    prewarm(camera: THREE.Camera) {
        // again if the preset moved on since (the room's resolution can drop
        // it to performance) or the car did (the lite car loads late, a
        // garage look adds parts), new programs only
        const settings = this.wantedSettings();
        const car = this.vehicle.carModel;
        const key = `${settings.post}-${settings.shadows}-${car?.uuid}-${JSON.stringify(this.vehicle.look)}`;
        // the glass draws in one pass in the race, a program of its own. set
        // before the compile, or the first race frame links it (30 ms)
        this.singlePassGlass();
        const added = this.prepareReveal();
        if (this.prewarming && this.prewarmKey === key && !added) return this.prewarming;
        this.prewarmKey = key;
        const gl = this.application.renderer.instance;
        // each step in a task of its own after a frame, not in the frame's
        const frame = afterFrame;
        this.prewarming = this.application.renderer.holdResolution((async () => {
            await this.atmosphere.compileEnvironment(gl);
            await frame();
            this.atmosphere.buildEnvironment(gl);
            await frame();
            await this.compileRaceWorld(camera, settings);
            await (settings.post
                ? this.ensurePost().compileAsync(camera, THREE.AgXToneMapping)
                : this.reveal.compileOverlay(gl));
            await slice(this.warmShadows(camera, settings));
            this.compiledStates.add(stateKey(settings));
            if (car) this.markCompiled(car, this.carKey(null, settings));
            await readPrograms(gl);
            // and the textures, one a frame while the room is still, not
            // waited for. once the transition streams, it sends the rest
            void (async () => {
                for (const texture of this.raceTextures()) {
                    if (this.uploads || this.active) return;
                    if (this.texturesSent.has(texture)) continue;
                    gl.initTexture(texture);
                    this.texturesSent.add(texture);
                    await frame();
                }
            })();
        })());
        return this.prewarming;
    }

    render(deltaSeconds: number) {
        const reveal = this.reveal;
        const post = this.settings.post ? this.post : null;
        reveal.setOutput(Boolean(post));
        if (post) {
            post.render(deltaSeconds, this.application.time.elapsed / 1000);
            return;
        }
        const gl = this.application.renderer.instance;
        gl.render(this.scene, this.application.camera.instance);
        if (reveal.active) reveal.drawOverlay(gl);
    }

    exit() {
        if (!this.active) return;
        this.active = false;
        this.reveal.finish();
        this.vrScanDome.hide();
        document.body.classList.remove('race-lite');
        const renderer = this.application.renderer;
        renderer.setSceneRenderer(null, null);
        if (this.saved) {
            renderer.instance.toneMapping = this.saved.toneMapping;
            renderer.instance.toneMappingExposure = this.saved.exposure;
            this.scene.environment = this.saved.environment;
            this.scene.environmentIntensity = this.saved.environmentIntensity;
        }
        this.saved = null;
    }

    // how hard one wheel is sliding or spinning, 0..1
    wheelSlide(index: number) {
        const physics = this.vehicle.physics;
        const spec = physics.spec;
        const lateral = Math.abs(physics.slipAngle[index]);
        const longitudinal = Math.abs(physics.slipRatio[index]);
        const slide =
            (lateral - spec.slipAnglePeak) / (spec.slipAnglePeak * 1.8);
        const spin =
            (longitudinal - spec.slipRatioPeak * 1.3) /
            (spec.slipRatioPeak * 2.5);
        return Math.min(1, Math.max(0, slide, spin));
    }

    // the homepage transition's timeline: shadows fade in, and with no sky
    // shader the background clears from the haze to the fog color
    updateReveal() {
        const reveal = this.reveal;
        reveal.update();
        this.atmosphere.sun.shadow.intensity = reveal.shadows;
        if (!this.settings.sky) {
            this.scene.background = reveal.active
                ? this.revealBackground
                      .copy(reveal.background)
                      .lerp(this.atmosphere.fog.color, reveal.sky.value)
                : this.atmosphere.fog.color;
        }
    }

    // your brake pedal, or the gas while it backs up: the pedals change over
    private brakePedal() {
        const { input, gear } = this.vehicle;
        const pedal = gear < 0 ? input.intent.throttle : input.intent.brake;
        return Math.max(pedal, input.getState().handbrake);
    }

    // the hour's light on everything, and every lamp of yours and the road's
    private updateTime(deltaSeconds: number) {
        const { timeOfDay: time, reveal, atmosphere, vehicle, lamps } = this;
        // a race opens in the afternoon the homepage's reveal is matched to
        if (!reveal.active) time.update(deltaSeconds, this.clockRunning);
        atmosphere.setTime(time, this.application.time.elapsed / 1000);
        const gl = this.application.renderer.instance;
        const seen = this.hiddenByGarage ? 0 : reveal.active ? reveal.sky.value : 1;
        // the studio has a light of its own
        gl.toneMappingExposure = this.hiddenByGarage
            ? EXPOSURE
            : THREE.MathUtils.lerp(EXPOSURE, time.exposure, seen);
        if (!this.hiddenByGarage) this.scene.environmentIntensity = time.environment;

        const flood = lamps.flood * time.moonlight;
        if (flood > 0) {
            atmosphere.sun.color.lerp(FLOOD_COLOR, flood * 0.8);
            atmosphere.sun.intensity += flood * FLOOD_LIGHT;
            atmosphere.hemi.intensity += flood * FLOOD_FILL;
        }
        vehicle.smoke.setLight(time.smokeLight);

        const on = time.lamps * seen;
        vehicle.lights.update(deltaSeconds, time.lamps, this.brakePedal(), time.night, vehicle.cockpitView, seen);
        const pivot = this.lit?.pivot || vehicle.carPivot;
        const anchors = this.lit ? this.lit.lights.anchors : vehicle.lights.anchors;
        // against the sun they'd be a lamp nobody sees, dimmed the same
        const dark = THREE.MathUtils.clamp(1.15 - time.lightIntensity / 3 + time.night * 0.2, 0.12, 1);
        this.headlights.update(pivot, anchors, on * dark);
        const ahead = this.litAhead.set(0, 0, 1).applyQuaternion(pivot.quaternion);
        this.lampPool.update(lamps, pivot.position, ahead, time.street * time.night * seen);
        lamps.setLevels(time.street * seen, on, this.litAt.copy(this.headlights.light.position), ahead);
    }

    update(deltaSeconds: number) {
        if (!this.active) return;
        const vehicle = this.vehicle;
        this.updateAuto();
        this.singlePassGlass();
        this.updateReveal();
        this.updateTime(deltaSeconds);
        const focus = this.focus || vehicle.position;
        this.atmosphere.follow(focus);
        this.extras.update(this.application.camera.instance.position);
        this.terrain.update(this.application.camera.instance);
        this.forest.update(
            this.application.camera.instance,
            focus,
            this.application.time.elapsed / 1000
        );

        const speedKph =
            Math.hypot(vehicle.speedMps, vehicle.lateralSpeed) * 3.6;
        const streak = this.photo ? 0 : Math.min(1, Math.max(0, (speedKph - 120) / 200));
        // less at night: they'd pull the stars into snow
        this.post?.setSpeed(Math.pow(streak, 1.25) * (1 - 0.65 * this.timeOfDay.night));

        // sparks where the body grinds a barrier: a stream by the second while
        // it scrapes, and a burst with a flash when it hits
        if (
            vehicle.barrierContact !== 0 &&
            speedKph > 20 &&
            !this.rewinding &&
            !this.graphicsOff.has('sparks')
        ) {
            const frame = vehicle.trackFrame;
            this.away
                .set(frame.leftX, 0, frame.leftZ)
                .multiplyScalar(-vehicle.barrierContact);
            const ground = vehicle.position.y - vehicle.rideHeight;
            const point = vehicle.barrierPoint;
            const impact = vehicle.impact;
            const now = this.application.time.elapsed;
            // a scrape keeps touching and letting go: only a real hit flashes
            if (
                impact > HIT_MIN_IMPACT &&
                (!this.scraping || impact > this.lastImpact * 1.5 + 0.5) &&
                now - this.lastHitAt > HIT_GAP_MS
            ) {
                this.lastHitAt = now;
                const strength = Math.min(1, impact / 12 + speedKph / 400);
                this.sparks.burst(point, vehicle.velocity, this.away, strength, ground);
                if (strength > 0.3) {
                    this.hitPoint.set(point.x, ground, point.z);
                    vehicle.smoke.emit(this.hitPoint, strength * 0.8, speedKph / 3.6);
                    vehicle.smoke.emit(this.hitPoint, strength * 0.6, speedKph / 3.6);
                }
            }
            this.sparkDebt += deltaSeconds * Math.min(150, 20 + speedKph * 0.7);
            const count = Math.floor(this.sparkDebt);
            this.sparkDebt -= count;
            if (count > 0)
                this.sparks.emit(
                    point,
                    vehicle.velocity,
                    this.away,
                    count,
                    ground,
                    Math.min(1, speedKph / 250)
                );
            this.scraping = true;
        } else {
            this.scraping = false;
            this.sparkDebt = 0;
        }
        this.lastImpact = vehicle.impact;

        // skid marks under sliding tires on the road
        const up = this.wheelUp
            .set(0, 1, 0)
            .applyQuaternion(vehicle.carPivot.quaternion);
        const wheels = vehicle.getWheelContactPoints();
        wheels.forEach((point, index) => {
            const surface = vehicle.wheelSurfaces[index];
            const onRoad = surface === 'asphalt' || surface === 'kerb';
            const slide =
                vehicle.grounded && onRoad && !this.rewinding && !this.graphicsOff.has('skids')
                    ? this.wheelSlide(index)
                    : 0;
            this.wheelContact.copy(point);
            this.skids.track(index, this.wheelContact, up, slide);
        });
        this.sparks.update(deltaSeconds);
        this.skids.update(deltaSeconds);
    }
}
