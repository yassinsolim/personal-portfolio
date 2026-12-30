import * as THREE from 'three';
import TWEEN from '@tweenjs/tween.js';
import BezierEasing from 'bezier-easing';
import Application from '../Application';
import UIEventBus from '../UI/EventBus';
import { CameraKey } from '../Camera/Camera';
import { getInviteLobbyCode } from '../Racing/Multiplayer/invite';
import { readStartTrack } from '../Racing/Track/startTrack';
import type RaceManager from '../Racing/RaceManager';
import { VR_REVEAL_SECONDS, type RevealPlate } from '../Racing/Visuals/RaceReveal';
import { copyCarLook, finishOf, paintMaterialsOf } from '../Racing/Garage/carLook';
import { dressRoomCarAtStart } from '../sources';
import { reportStage } from '../Utils/loadStages';
import { HYBRID } from '../UI/loaders/hybridConfig';
import { prefersReducedMotion } from '../UI/loaders/variant';
import { opensLobbyChoice } from './soloLaunch';
import VrVisorOverlay from './VrVisorOverlay';

// click the car in the room: it rocks on its springs and the camera swings
// round behind it, landing exactly where the race camera will start, with its
// lens. the room car and the race car are clones of one model, so the matrix
// between their frames maps the race camera into the room, and from there the
// room car covers the very pixels the race car will. the room's last frame is
// kept (the plate), the race starts under it with the car parked, and the ring
// builds out from the car (Racing/Visuals/RaceReveal): the plate melts away
// from the tyres outward, exactly where the ring comes out of the haze under
// it. any key or click skips, prefers-reduced-motion gets a short cross-fade
//
// click the sim rig instead and the camera sits down in the bucket seat
// (0.00 -> 1.35 s), pauses briefly facing the wheel & Quest 3 (0.35 s), lifts
// the Meta Quest 3 onto the driver's face with a binocular visor boot pulse
// (1.70 -> 3.15 s), and materializes the first-person cockpit & Nordschleife
// around you behind an expanding cyan holographic scan-grid dome & ground
// scan-ring (3.15 -> 5.40 s)
const FLY_SECONDS = 1.9;
const SIT_SECONDS = 0.95;
const VR_SIT_SECONDS = 1.35;
const VR_SETTLE_SECONDS = 0.35;
const VR_LIFT_SECONDS = 1.45;
const VR_LIFT_NEAR = 25;
const SIT_EASE = BezierEasing(0.4, 0, 0.15, 1);
// slow to leave, long soft landing behind the car
const FLY_EASE = BezierEasing(0.45, 0, 0.12, 1);

const smoothstep = (edge0: number, edge1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - edge0) / (edge1 - edge0)));
    return t * t * (3 - 2 * t);
};

export type VrTransitionPhase = 'idle' | 'sit' | 'quest3' | 'materialize';

type VrLift = {
    seconds: number;
    started: number;
    resolve: () => void;
};
// how long the camera waits behind the car for the race programs at most
const COMPILE_WAIT_MS = 2500;
const JOIN_WAIT_MS = 4000;
const NAME_KEY = 'yassinverse:nordschleife:multiplayer:name:v1';
// the longest a returning visitor's car waits out of sight for its look
const DRESS_WAIT_MS = 4000;
// the longest the cut to the garage stays black for the studio
const GARAGE_WAIT_MS = 6000;
const WORLD_UP = new THREE.Vector3(0, 1, 0);
// leaving the race: the startup's pull-back off the terminal screen again
const RETURN_MS = 1300;
const RETURN_EASE = BezierEasing(0.45, 0, 0.2, 1);

type Pose = {
    position: THREE.Vector3;
    look: THREE.Vector3;
    up: THREE.Vector3;
    fov: number;
};

// a seat to sit down in on the way: progress runs 0 to 1 with the camera
export type Seat = {
    position: THREE.Vector3;
    look: THREE.Vector3;
    fov: number;
    progress?: (t: number) => void;
};

type SitIn = {
    seat: Seat;
    position: THREE.Vector3;
    from: THREE.Quaternion;
    fov: number;
    seconds: number;
    started: number;
    resolve: () => void;
};

type Flight = {
    center: THREE.Vector3;
    from: Pose;
    to: Pose;
    radius: [number, number];
    angle: [number, number];
    height: [number, number];
    // from a seat the head turns to the car, from yaw and by how much. a
    // lerped aim would swing through the camera, the seat faces away
    head: { yaw: number; turn: number; pitch: [number, number] } | null;
    // the race's resolution, switched to at the end of the fly
    maxPixelRatio: number;
    resized: boolean;
    started: number;
    resolve: () => void;
};

const nextFrame = () => new Promise((resolve) => requestAnimationFrame(resolve));

// phases for scripts/race-transition-record.mjs to split frame times by, and
// for a loader to follow ('load:stage' events, Utils/loadStages)
const mark = (phase: string) => {
    performance.mark?.(`race-transition:${phase}`);
    reportStage('race', phase, phase === 'done' ? 1 : 0);
};

const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
const yawOf = (direction: THREE.Vector3) => Math.atan2(direction.x, direction.z);
const pitchOf = (direction: THREE.Vector3) =>
    Math.atan2(direction.y, Math.hypot(direction.x, direction.z));

// the room panel and the like sit over the scene, the car can be behind them
const overUi = (event: MouseEvent) =>
    Boolean((event.target as Element | null)?.closest?.('#prevent-click, [data-prevent-click]'));

export default class RaceTransition {
    application: Application;
    busy: boolean;
    skipped: boolean;
    raycaster: THREE.Raycaster;
    pickBox = new THREE.Box3();
    boxHit = new THREE.Vector3();
    boxSize = new THREE.Vector3();
    pointer: THREE.Vector2;
    lastHover: number;
    // what a click under the pointer would start
    hoverTarget: 'car' | 'rig' | null;
    skipHandler: (event: Event) => void;
    plate: (RevealPlate & { dispose: () => void }) | null;
    groundMaterial: THREE.ShaderMaterial;
    groundCarMaterial: THREE.ShaderMaterial;
    groundOutlineMaterial: THREE.ShaderMaterial;
    vrVisor: VrVisorOverlay;
    vrPhase: VrTransitionPhase = 'idle';
    private flight: Flight | null;
    private sitting: SitIn | null = null;
    private vrLift: VrLift | null = null;
    // sat in the rig for this start
    private seated = false;
    private vrMode = false;
    private savedNear: number | null = null;
    private streaming = false;
    private joining = false;
    private tickActions: Array<() => void> = [];
    // the room's furniture as boxes, for the fly's path (the room never moves)
    private roomBoxes: THREE.Box3[] | null = null;
    private respray: {
        paint: THREE.Color | null;
        finish: { metalness: number; roughness: number } | null;
        materials: {
            material: THREE.MeshStandardMaterial;
            color: THREE.Color;
            metalness: number;
            roughness: number;
        }[];
    } | null = null;
    private lookMatrix: THREE.Matrix4;
    private releaseResolution: (() => void) | null = null;

    // the homepage garage button's start: skips the fly, opens the garage
    toGarage = false;
    // false when this launch is already a solo lap, so the lobby card stays down
    askAfter = true;
    // race mode was on, so its end goes back to the room the long way
    private racing = false;
    // how long the camera holds on the terminal before pulling back
    private returnHold = 0;
    private returning: Promise<void> | null = null;
    private dressSerial = 0;
    // puts the room car back down while it rocks
    private settleCar: (() => void) | null = null;

    constructor() {
        this.application = new Application();
        this.busy = false;
        this.skipped = false;
        this.raycaster = new THREE.Raycaster();
        this.pointer = new THREE.Vector2();
        this.lastHover = 0;
        this.hoverTarget = null;
        this.plate = null;
        this.flight = null;
        this.vrVisor = new VrVisorOverlay();
        this.lookMatrix = new THREE.Matrix4();
        this.groundMaterial = this.createGroundMaterial();
        this.groundCarMaterial = this.createGroundMaterial(1);
        // the race car, drawn from its own camera over whatever depth the
        // room left, only needs the flag
        this.groundOutlineMaterial = this.createGroundMaterial(1);
        this.groundOutlineMaterial.depthTest = false;
        this.groundOutlineMaterial.depthWrite = false;
        this.skipHandler = (event: Event) => {
            if (event instanceof KeyboardEvent && event.repeat) return;
            this.skip();
        };
        // the homepage's garage button: into race mode without the fly, and
        // straight into the garage. back from it lands on the room again
        UIEventBus.on('garage:fromHome', () => void this.startGarage());
        UIEventBus.on('garage:backHome', () => void this.backHome());
        // the room's car wears the garage look once the race manager has it,
        // and leaving the race replays the startup's pull-back onto it
        UIEventBus.on('raceMode:changed', (state: { active?: boolean } | undefined) => {
            if (state?.active) {
                this.racing = true;
                return;
            }
            if (!this.racing) {
                this.resetVrEffects();
                void this.dressRoomCar();
                return;
            }
            this.racing = false;
            this.resetVrEffects();
            const hold = this.returnHold;
            this.returnHold = 0;
            this.returning = this.returnHome(hold);
        });
        UIEventBus.on('carChange', () => window.setTimeout(() => void this.dressRoomCar(), 0));
        UIEventBus.on('car:roomModelReady', () => void this.dressRoomCar());

        // capture phase, ahead of the camera's own click handler
        document.addEventListener(
            'mousedown',
            (event) => {
                if (event.button !== 0 || !this.canStart() || overUi(event)) return;
                const target = this.clickableAt(event.clientX, event.clientY);
                if (!target) return;
                event.stopImmediatePropagation();
                event.preventDefault();
                if (target === 'rig') void this.startFromRig();
                else void this.start({ ask: false });
            },
            true
        );
        document.addEventListener('mousemove', (event) => {
            const now = performance.now();
            if (now - this.lastHover < 90) return;
            this.lastHover = now;
            const over =
                this.canStart() && !overUi(event)
                    ? this.clickableAt(event.clientX, event.clientY)
                    : null;
            if (over === this.hoverTarget) return;
            this.hoverTarget = over;
            document.body.style.cursor = over ? 'pointer' : '';
            if (over) this.holdResolution();
            else if (!this.busy) this.letResolutionGo();
            // building the ring takes most of a second on the main thread, so
            // start it on hover and the click doesn't have to wait. then the
            // race programs compile in the background
            if (over) void this.prepareOnHover();
        });
    }

    // one step a frame: the race programs, then what the fly and the capture
    // need the first time (the room's boxes, the capture's two programs)
    async prepareOnHover() {
        // a failed download is retried by the click
        const manager = await this.application.world.ensureRaceManager().catch(() => null);
        if (!manager) return;
        await nextFrame();
        // software gl compiles for seconds, which the room shouldn't stall
        // on. the transition does it behind the car instead
        if (manager.active || this.busy || manager.visuals.software) return;
        await manager.visuals.prewarm(this.application.camera.instance);
        const car = this.application.world.car?.model;
        if (!car || this.roomBoxes || this.busy) return;
        await nextFrame();
        if (this.busy) return;
        this.roomBoxes = this.obstacles(car);
        await nextFrame();
        if (this.busy) return;
        const target = new THREE.WebGLRenderTarget(4, 4, { type: THREE.HalfFloatType });
        this.drawGround(target, { raceFromRoom: new THREE.Matrix4(), center: new THREE.Vector3() });
        // the race car's outline pass has its own geometry variants, and the
        // car is out of this view, so those compile instead of drawing
        const raceCar = manager.vehicle.carModel;
        if (raceCar) {
            const renderer = this.application.renderer.instance;
            const materials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
            raceCar.traverse((child) => {
                const mesh = child as THREE.Mesh;
                if (!mesh.isMesh) return;
                materials.set(mesh, mesh.material);
                mesh.material = this.groundOutlineMaterial;
            });
            renderer.setRenderTarget(target);
            renderer.compile(raceCar, this.application.camera.instance);
            renderer.setRenderTarget(null);
            materials.forEach((original, mesh) => (mesh.material = original));
        }
        target.dispose();
    }

    // the room's resolution stays put while the pointer is on the car or the
    // rig and through the transition. a change resizes the canvas, which stalls
    // that frame on the gpu for 50 ms or more
    holdResolution() {
        if (this.releaseResolution) return;
        void this.application.renderer.holdResolution(
            new Promise<void>((resolve) => (this.releaseResolution = resolve))
        );
    }

    letResolutionGo() {
        this.releaseResolution?.();
        this.releaseResolution = null;
    }

    canStart() {
        const camera = this.application.camera;
        const world = this.application.world;
        if (this.busy || camera.freeCam || camera.raceModeActive) return false;
        if (world?.raceManager?.active) return false;
        const key = camera.currentKeyframe ?? camera.targetKeyframe;
        return key === CameraKey.IDLE || key === CameraKey.DESK;
    }

    // the car or the rig, when it's the first thing under the pointer and not
    // behind the desk
    clickableAt(x: number, y: number): 'car' | 'rig' | null {
        const world = this.application.world;
        const car = world?.car?.model;
        const rig = world?.simRig?.model;
        const canvas = this.application.renderer.instance.domElement;
        const rect = canvas.getBoundingClientRect();
        this.pointer.set(
            ((x - rect.left) / rect.width) * 2 - 1,
            -((y - rect.top) / rect.height) * 2 + 1
        );
        this.raycaster.setFromCamera(
            this.pointer,
            this.application.camera.instance
        );
        // most moves miss both boxes, and that's two box tests
        let far = 0;
        for (const object of [car, rig]) {
            if (!object) continue;
            this.pickBox.setFromObject(object);
            const hit = this.raycaster.ray.intersectBox(this.pickBox, this.boxHit);
            if (!hit) continue;
            far = Math.max(
                far,
                hit.distanceTo(this.raycaster.ray.origin) +
                    this.pickBox.getSize(this.boxSize).length()
            );
        }
        if (!far) return null;
        const shown = (object: THREE.Object3D | null) => {
            for (let node = object; node; node = node.parent) {
                if (!node.visible) return false;
            }
            return true;
        };
        // over a box: the room between the camera and its far side, without
        // the race world (prebuilt and hidden, but raycasts don't skip hidden
        // objects)
        this.raycaster.far = far;
        const room = this.application.scene.children.filter(
            (child) => !child.userData.raceRoot
        );
        const hit = this.raycaster
            .intersectObjects(room, true)
            .find((h) => (h.object as THREE.Mesh).isMesh && shown(h.object));
        this.raycaster.far = Infinity;
        for (let node = hit?.object ?? null; node; node = node.parent) {
            if (node === car) return 'car';
            if (node === rig) return 'rig';
        }
        return null;
    }

    // sit down in the rig, then the same race start in the cockpit view
    startFromRig() {
        const seat = this.application.world.simRig?.seat();
        return this.start({ ask: false, view: 'cockpit', seat });
    }

    // view: the race camera's for this drive only, else the player's own
    async start(options?: { ask?: boolean; view?: string; seat?: Seat }) {
        const car = this.application.world?.car?.model;
        if (!car || this.busy) return;
        this.askAfter = options?.ask !== false;
        this.busy = true;
        this.skipped = false;
        this.joining = false;
        this.holdResolution();
        mark('start');
        document.body.style.cursor = '';
        // the monitor's iframe stops taking clicks until the race is up, so a
        // click to skip reaches us instead of focusing yassinOS
        UIEventBus.dispatch('race:transitionLock', { locked: true });
        // the click's default was stopped, so focus can still be inside the
        // monitor's iframe, where a key to skip would never reach us
        this.returnFocus();
        // capture, the page's own key handlers stop some keys from bubbling
        window.addEventListener('keydown', this.skipHandler, true);
        window.addEventListener('pointerdown', this.skipHandler, true);
        document.body.classList.add('race-transition');
        const reduced = Boolean(
            window.matchMedia?.('(prefers-reduced-motion: reduce)').matches
        );
        const baseY = car.position.y;
        const seat = options?.seat;
        this.seated = Boolean(seat);
        this.vrMode = Boolean(seat && !this.toGarage);
        try {
            if (this.vrMode && seat) {
                await this.runVrSequence(seat, car, baseY, options?.view ?? 'cockpit', reduced);
                return;
            }
            if (seat) {
                // only the download runs next to the glide: the build holds up
                // frames, and a seated driver doesn't mind the wait
                void this.application.world.loadRace().catch(() => undefined);
                await this.sit(seat, reduced);
            } else if (!reduced && !this.toGarage) {
                this.rock(car, baseY);
            }
            await this.launch(car, baseY, reduced, options?.view ?? null);
        } catch (error) {
            // the race code or track didn't download, or a step on the way in
            // threw: the room comes back, and the next click tries again
            console.warn('[RaceTransition] the race did not start', error);
            this.abort();
        }
    }

    private async launch(
        car: THREE.Object3D,
        baseY: number,
        reduced: boolean,
        view: string | null
    ) {
        const camera = this.application.camera;
        // the race world builds while the car rocks, then the camera flies,
        // so the fly never stutters on the build
        const manager = await this.application.world.ensureRaceManager();
        await nextFrame();
        if (!this.busy) return;
        const invite = getInviteLobbyCode();
        // solo goes to the track picked on the room panel (the drift park
        // comes on once the fly in is done); an invite is always the ring
        manager.startTrack = !invite && readStartTrack() === 'drift' ? 'drift' : null;
        manager.chaseCamera.setEntryView(view);
        camera.currentKeyframe = undefined;
        camera.targetKeyframe = undefined;
        // the fly and the race start run inside the app's frame, before it
        // draws
        camera.externalControl = () => this.tick();
        if (this.skipped) {
            await this.skipToRace(manager, invite);
            return;
        }
        const software = manager.visuals.software;
        const warm = software ? Promise.resolve() : manager.visuals.prewarm(camera.instance);
        // an invite joins first, so the grid slot (where the car starts) is
        // known. solo leaves any lobby
        if (invite) await this.joinFirst(manager, invite);
        else await manager.multiplayer.setSoloMode(this.playerName(), manager.vehicle.currentCarId);
        const target = await this.raceStart(manager, car, baseY);
        if (!this.busy) return;
        if (!target || this.skipped) {
            await this.skipToRace(manager, invite);
            return;
        }
        // the car is ready now (a lite car loads late), anything new of it
        // compiles during the fly
        const ready = software ? null : warm.then(() => manager.visuals.prewarm(camera.instance));

        mark('fly');
        if (!reduced && !software) {
            const race = target.race;
            manager.visuals.streamStart(race.position, race.look, race.up, race.fov, camera.instance.aspect);
            this.streaming = true;
        }
        if (!reduced) await this.fly(car, target.pose, manager.visuals.maxPixelRatio());
        this.streaming = false;
        mark('settled');
        // behind the car the view is still, so waiting for the programs is
        // just the camera settling. software gl compiles everything here
        await Promise.race([
            ready || manager.visuals.prewarm(camera.instance),
            this.until(() => false, software ? 60000 : COMPILE_WAIT_MS),
        ]);
        if (!this.busy) return;
        if (this.skipped) {
            await this.skipToRace(manager, invite);
            return;
        }

        const reveal = manager.visuals.reveal;
        await this.inTick(() => {
            mark('handoff');
            // the race's resolution first: resizing clears the canvas, and
            // the capture below draws it straight back
            this.application.renderer.matchScenePixelRatio(manager.visuals.maxPixelRatio());
            this.plate = this.capturePlate(target, !reduced);
            reveal.arm(target.center, target.base, this.plate, !reduced);
            manager.transitionHold = true;
            this.keepRoomGrain(true);
            manager.enterRaceMode();
        });
        if (!this.busy) return;
        // its first frames under the plate, where a slow one can't be seen
        await this.smoothFrames(true, software ? 20000 : 1500);
        if (this.skipped || !this.busy) {
            this.finish(manager);
            return;
        }
        // the car spawned somewhere else (the lobby's grid changed): no 1:1
        // handoff to melt through, so the room just fades off the race
        if (!reduced && manager.vehicle.position.distanceTo(target.spawn) > 0.05) {
            reveal.arm(target.center, target.base, this.plate, false);
        }
        mark('reveal');
        reveal.start();
        await this.until(() => reveal.done, 12000, () => {
            this.keepRoomGrain(true, reveal.roomGrain);
        });
        this.finish(manager);
    }

    // the transition's part of every frame, from the camera's update: the fly,
    // the race world's uploads streamed while it flies, one-off actions
    tick() {
        this.sitStep();
        this.vrLiftStep();
        this.flyStep();
        // from a few frames in, so the camera starts off clean
        const flight = this.flight;
        if (this.streaming && flight && performance.now() - flight.started > 100) {
            this.streaming = this.application.world.raceManager?.visuals.streamStep() || false;
        }
        const actions = this.tickActions;
        this.tickActions = [];
        actions.forEach((action) => action());
    }

    // 3-phase Ready Player One Meta Quest 3 VR race-entry sequence (~5.40 s):
    // Phase 1 (0.00 -> 1.35 s + 0.35 s settle): sit smoothly into the bucket seat
    // Phase 2 (1.70 -> 3.15 s): lift Meta Quest 3 onto eyes + binocular boot pulse
    // Phase 3 (3.15 -> 5.40 s): expanding holographic scan-grid dome & ground
    //         scan-ring materialize the Nordschleife & first-person cockpit
    async runVrSequence(
        seat: Seat,
        car: THREE.Object3D,
        baseY: number,
        view: string,
        reduced: boolean
    ) {
        const camera = this.application.camera;
        // Phase 1: sit smoothly into the bucket seat while race downloads in background
        this.vrPhase = 'sit';
        mark('vr-sit');
        void this.application.world.loadRace().catch(() => undefined);
        await this.sit(seat, reduced, VR_SIT_SECONDS);
        if (!this.busy) return;
        if (!reduced && !this.skipped) {
            await this.until(() => this.skipped || !this.busy, VR_SETTLE_SECONDS * 1000);
            if (!this.busy) return;
        }

        // Phase 2: lift Meta Quest 3 onto face + engage binocular VR boot visor
        if (!reduced && !this.skipped) {
            this.vrPhase = 'quest3';
            mark('vr-quest3');
            await this.runQuest3Lift();
            if (!this.busy) return;
        }

        // build/fetch race manager while the glowing Quest 3 optical visor holds
        const manager = await this.application.world.ensureRaceManager();
        await nextFrame();
        if (!this.busy) return;

        const invite = getInviteLobbyCode();
        manager.startTrack = !invite && readStartTrack() === 'drift' ? 'drift' : null;
        manager.chaseCamera.setEntryView(view);
        camera.currentKeyframe = undefined;
        camera.targetKeyframe = undefined;
        camera.externalControl = () => this.tick();

        if (this.skipped) {
            this.resetVrEffects(manager);
            await this.skipToRace(manager, invite);
            return;
        }

        const software = manager.visuals.software;
        const warm = software ? Promise.resolve() : manager.visuals.prewarm(camera.instance);
        if (invite) await this.joinFirst(manager, invite);
        else await manager.multiplayer.setSoloMode(this.playerName(), manager.vehicle.currentCarId);
        const target = await this.raceStart(manager, car, baseY);
        if (!this.busy) return;
        if (!target || this.skipped) {
            this.resetVrEffects(manager);
            await this.skipToRace(manager, invite);
            return;
        }

        await Promise.race([
            warm.then(() => manager.visuals.prewarm(camera.instance)),
            this.until(() => false, software ? 60000 : COMPILE_WAIT_MS),
        ]);
        if (!this.busy) return;
        if (this.skipped) {
            this.resetVrEffects(manager);
            await this.skipToRace(manager, invite);
            return;
        }

        // Phase 3 handoff: capture seated view snapshot, restore camera near before
        // RaceChaseCamera records defaultNear, enter cockpit race mode under visor
        const reveal = manager.visuals.reveal;
        await this.inTick(() => {
            this.vrPhase = 'materialize';
            mark('handoff');
            this.restoreNear();
            this.application.renderer.matchScenePixelRatio(manager.visuals.maxPixelRatio());
            const simRig = this.application.world.simRig;
            if (simRig?.quest3) simRig.quest3.visible = false;
            this.plate = this.captureVrPlate();
            if (reduced) {
                reveal.arm(target.center, target.base, this.plate, false);
            } else {
                reveal.armVr(target.center, target.base, this.plate);
                manager.visuals.vrScanDome.start(
                    target.center,
                    target.base,
                    target.race.position,
                    target.race.look
                );
            }
            manager.transitionHold = true;
            this.keepRoomGrain(true);
            manager.enterRaceMode();
            // room is hidden now: put Quest 3 back on its tray for exit
            simRig?.resetQuest3();
        });
        if (!this.busy) return;

        await this.smoothFrames(true, software ? 20000 : 800);
        if (this.skipped || !this.busy) {
            this.finish(manager);
            return;
        }

        mark('reveal');
        reveal.start();
        await this.until(() => reveal.done, 10000, () => {
            this.keepRoomGrain(true, reveal.roomGrain);
            if (reduced) return;
            const p = Math.min(1, Math.max(0, reveal.time / VR_REVEAL_SECONDS));
            manager.visuals.vrScanDome.update(p, reveal.time);
            this.vrVisor.setState({
                active: true,
                bootPulse: 1 - smoothstep(0.0, 0.22, p),
                widen: smoothstep(0.72, 1.0, p),
                seal: 1 - smoothstep(0.74, 1.0, p),
                hudOpacity: 0.92 * (1 - smoothstep(0.66, 0.94, p)),
                progress: Math.min(1, 0.08 + p * 0.92),
                status: p < 0.72 ? 'SPATIAL MESH SYNC' : 'NORDSCHLEIFE · LIVE',
            });
        });
        this.finish(manager);
    }

    runQuest3Lift() {
        const camera = this.application.camera;
        const instance = camera.instance;
        if (this.savedNear === null) {
            this.savedNear = instance.near;
            instance.near = VR_LIFT_NEAR;
            instance.updateProjectionMatrix();
        }
        return new Promise<void>((resolve) => {
            this.vrLift = {
                seconds: VR_LIFT_SECONDS,
                started: performance.now(),
                resolve,
            };
            camera.externalControl = () => this.tick();
        });
    }

    vrLiftStep() {
        const lift = this.vrLift;
        if (!lift) return;
        const elapsed = (performance.now() - lift.started) / 1000;
        const u = this.skipped || elapsed >= lift.seconds ? 1 : Math.max(0, elapsed / lift.seconds);
        const instance = this.application.camera.instance;
        this.application.world.simRig?.setQuest3Lift(u, instance);

        // engage binocular Quest 3 lens rim + cyan-white optical boot pulse as
        // the facial gasket reaches the viewport (kept clear through u=0.62 so
        // the dual pancake lenses are unmistakably readable during the lift)
        if (!this.skipped && u >= 0.62) {
            const seal = smoothstep(0.62, 0.96, u);
            const bootPulse = smoothstep(0.72, 0.99, u);
            const hudOpacity = smoothstep(0.78, 1.0, u) * 0.9;
            this.vrVisor.setState({
                active: true,
                seal,
                bootPulse,
                hudOpacity,
                widen: 0,
                progress: 0.08 * smoothstep(0.70, 1.0, u),
                status: 'VR LINK · CALIBRATING',
            });
        }
        if (u < 1) return;
        this.vrLift = null;
        lift.resolve();
    }

    captureVrPlate() {
        const renderer = this.application.renderer.instance;
        const scene = this.application.scene;
        const camera = this.application.camera.instance;
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        const color = new THREE.FramebufferTexture(size.x, size.y);
        color.minFilter = THREE.LinearFilter;
        color.magFilter = THREE.LinearFilter;
        renderer.copyFramebufferToTexture(color);
        return {
            color,
            ground: color,
            dispose: () => {
                color.dispose();
            },
        };
    }

    restoreNear() {
        if (this.savedNear === null) return;
        const instance = this.application?.camera?.instance;
        if (instance) {
            instance.near = this.savedNear;
            instance.updateProjectionMatrix();
        }
        this.savedNear = null;
    }

    resetVrEffects(manager?: RaceManager | null) {
        this.vrLift = null;
        this.vrPhase = 'idle';
        this.vrMode = false;
        this.vrVisor?.hide();
        this.restoreNear();
        const mgr = manager ?? this.application?.world?.raceManager;
        mgr?.visuals?.vrScanDome?.hide();
        this.application?.world?.simRig?.resetQuest3?.();
    }

    // runs action inside the next frame, before it draws. what it throws goes
    // to the caller, not into the app's frame
    inTick(action: () => void) {
        return new Promise<void>((resolve, reject) => {
            this.tickActions.push(() => {
                try {
                    action();
                    resolve();
                } catch (error) {
                    reject(error);
                }
            });
        });
    }

    // no plate, no reveal: the race, as soon as it can draw. an invite's
    // join (started now if it wasn't) gets its few seconds first
    async skipToRace(manager: RaceManager, invite: string) {
        if (!manager.active) {
            if (invite) {
                if (!this.joining) this.startJoin(invite);
                await this.until(() => this.inLobby(manager), JOIN_WAIT_MS, undefined, true);
            } else {
                await manager.multiplayer.setSoloMode(this.playerName(), manager.vehicle.currentCarId);
            }
            await this.inTick(() => {
                this.application.renderer.matchScenePixelRatio(manager.visuals.maxPixelRatio());
                if (!manager.active) manager.enterRaceMode();
            });
        }
        await this.until(() => manager.active, 8000, undefined, true);
        await this.smoothFrames(true);
        this.finish(manager);
    }

    // a rev on its springs
    rock(car: THREE.Object3D, baseY: number) {
        const rock = { t: 0 };
        this.settleCar = () => {
            car.position.y = baseY;
            this.settleCar = null;
        };
        new TWEEN.Tween(rock)
            .to({ t: 1 }, 420)
            .onUpdate(() => {
                car.position.y =
                    baseY + Math.sin(rock.t * Math.PI * 3) * (1 - rock.t) * 0.6;
            })
            .onComplete(() => this.settleCar?.())
            .start();
    }

    // the camera glides into a seat with its eyes on where it will look. it
    // comes in over the back of it, level first and then down, so it never
    // cuts through the headrest
    sit(seat: Seat, reduced: boolean, seconds = SIT_SECONDS) {
        const camera = this.application.camera;
        const instance = camera.instance;
        // a camera move still on its way would keep writing the pose
        if (camera.targetKeyframe !== undefined) TWEEN.removeAll();
        camera.currentKeyframe = undefined;
        camera.targetKeyframe = undefined;
        return new Promise<void>((resolve) => {
            this.sitting = {
                seat,
                position: instance.position.clone(),
                from: instance.quaternion.clone(),
                fov: instance.fov,
                seconds: reduced ? 0 : seconds,
                started: performance.now(),
                resolve,
            };
            camera.externalControl = () => this.tick();
        });
    }

    sitStep() {
        const sitting = this.sitting;
        if (!sitting) return;
        const { seat, position, from, fov, seconds } = sitting;
        const camera = this.application.camera;
        const instance = camera.instance;
        const elapsed = (performance.now() - sitting.started) / 1000;
        const t = this.skipped || elapsed >= seconds ? 1 : elapsed / seconds;
        const level = SIT_EASE(Math.min(1, t / 0.8));
        const drop = SIT_EASE(Math.max(0, (t - 0.2) / 0.8));
        const e = SIT_EASE(t);
        instance.position.set(
            THREE.MathUtils.lerp(position.x, seat.position.x, level),
            THREE.MathUtils.lerp(position.y, seat.position.y, drop),
            THREE.MathUtils.lerp(position.z, seat.position.z, level)
        );
        this.lookMatrix.lookAt(instance.position, seat.look, WORLD_UP);
        instance.quaternion
            .setFromRotationMatrix(this.lookMatrix)
            .slerp(from, 1 - SIT_EASE(Math.min(1, t / 0.6)));
        instance.fov = THREE.MathUtils.lerp(fov, seat.fov, e);
        instance.updateProjectionMatrix();
        seat.progress?.(t);
        if (t < 1) return;
        // the fly picks the camera up from here
        camera.position.copy(seat.position);
        camera.focalPoint.copy(seat.look);
        this.sitting = null;
        sitting.resolve();
    }

    // the race itself starts later, from the transition
    startJoin(lobbyCode: string) {
        this.joining = true;
        UIEventBus.dispatch('race:multiplayerJoinLobby', {
            playerName: this.playerName(),
            lobbyCode,
            startRace: false,
        });
    }

    inLobby(manager: RaceManager) {
        const state = manager.multiplayer.getState();
        return state.mode === 'lobby' && state.connected;
    }

    async joinFirst(manager: RaceManager, lobbyCode: string) {
        this.startJoin(lobbyCode);
        await this.until(() => this.inLobby(manager), JOIN_WAIT_MS);
    }

    // puts the race car on its grid slot, and works out where the race camera
    // starts and what that is in the room
    async raceStart(manager: RaceManager, car: THREE.Object3D, baseY: number) {
        const vehicle = manager.vehicle;
        const loaded = await vehicle.ensurePreparedModel(vehicle.currentCarId);
        // rims from another car come from that car's model
        const wheels = vehicle.look.wheels;
        if (wheels !== 'stock' && wheels !== vehicle.currentCarId) {
            await vehicle.ensurePreparedModel(wheels);
            await nextFrame();
        }
        // a weak gpu's driver's seat is in another version of the car, there
        // from the first frame
        if (vehicle.cheapMaterials && manager.chaseCamera.getView().cockpit) {
            vehicle.setCockpitView(true);
            if (await vehicle.loadCloseModel(vehicle.currentCarId)) await nextFrame();
        }
        const model = vehicle.carModel;
        if (!loaded || !model || (model !== loaded && model !== vehicle.closeCar?.model)) return null;
        vehicle.spawnSlot = manager.getSpawnSlot();
        vehicle.resetToStart();
        const race: Pose = {
            position: new THREE.Vector3(),
            look: new THREE.Vector3(),
            up: new THREE.Vector3(),
            fov: 0,
        };
        race.fov = manager.chaseCamera.restPose(race.position, race.look, race.up);

        // race car frame to room car frame, with the room car at rest
        const rocking = car.position.y;
        car.position.y = baseY;
        car.updateMatrixWorld(true);
        vehicle.root.updateMatrixWorld(true);
        const roomFromRace = new THREE.Matrix4().multiplyMatrices(
            car.matrixWorld,
            model.matrixWorld.clone().invert()
        );
        car.position.y = rocking;
        car.updateMatrixWorld(true);
        const pose: Pose = {
            position: race.position.clone().applyMatrix4(roomFromRace),
            look: race.look.clone().applyMatrix4(roomFromRace),
            up: race.up.clone().transformDirection(roomFromRace),
            fov: race.fov,
        };
        const spawn = vehicle.position.clone();
        const center = new THREE.Vector3(spawn.x, 0, spawn.z);
        const base = manager.track.sampleGround(spawn.x, spawn.z) ?? spawn.y - vehicle.rideHeight;
        center.y = base;
        // the race camera's first view, for drawing the race car's outline
        const raceCamera = new THREE.PerspectiveCamera(
            race.fov,
            this.application.camera.instance.aspect,
            0.1,
            100
        );
        raceCamera.position.copy(race.position);
        raceCamera.up.copy(race.up);
        raceCamera.lookAt(race.look);
        raceCamera.updateMatrixWorld();
        this.prepareRespray(car, vehicle.currentCarId, vehicle.look);
        return {
            pose,
            race,
            raceFromRoom: roomFromRace.clone().invert(),
            center,
            base,
            spawn,
            raceCamera,
            raceCar: model,
        };
    }

    // the room car takes the saved garage paint and finish while the camera
    // swings round, so it's already the player's color when the view settles.
    // only uniforms change (no new programs), and the room gets its own look
    // back once the race is up
    prepareRespray(car: THREE.Object3D, carId: string, look: { paint: string | null; finish: Parameters<typeof finishOf>[0] }) {
        const paint = look.paint ? new THREE.Color(look.paint) : null;
        const finish = finishOf(look.finish);
        this.respray =
            paint || finish
                ? {
                      paint,
                      finish,
                      materials: paintMaterialsOf(car, carId).map((material) => ({
                          material,
                          color: material.color.clone(),
                          metalness: material.metalness,
                          roughness: material.roughness,
                      })),
                  }
                : null;
    }

    applyRespray(amount: number) {
        const respray = this.respray;
        if (!respray) return;
        respray.materials.forEach((entry) => {
            entry.material.color.copy(entry.color);
            if (respray.paint) entry.material.color.lerp(respray.paint, amount);
            if (respray.finish) {
                entry.material.metalness = THREE.MathUtils.lerp(entry.metalness, respray.finish.metalness, amount);
                entry.material.roughness = THREE.MathUtils.lerp(entry.roughness, respray.finish.roughness, amount);
            }
        });
    }

    // radius, angle and height about the room car blend on their own, so the
    // path swings round the car instead of cutting through it, while the aim,
    // the up vector (the road's slight lean) and the lens blend onto the race
    // camera's. the camera itself is driven from the app's frame, no lag
    fly(car: THREE.Object3D, to: Pose, maxPixelRatio: number) {
        const camera = this.application.camera;
        const instance = camera.instance;
        const box = new THREE.Box3().setFromObject(car);
        const center = box.getCenter(new THREE.Vector3()).setY(box.min.y);
        const from: Pose = {
            position: instance.position.clone(),
            look: camera.focalPoint.clone(),
            up: WORLD_UP.clone(),
            fov: instance.fov,
        };
        const a = from.position.clone().sub(center);
        const b = to.position.clone().sub(center);
        const angleFrom = Math.atan2(a.x, a.z);
        const shortest = wrapAngle(Math.atan2(b.x, b.z) - angleFrom);
        const longest = shortest - Math.sign(shortest || 1) * Math.PI * 2;
        const flight: Flight = {
            center,
            from,
            to,
            radius: [Math.max(1, Math.hypot(a.x, a.z)), Math.max(1, Math.hypot(b.x, b.z))],
            angle: [angleFrom, angleFrom + shortest],
            height: [a.y, b.y],
            head: null,
            maxPixelRatio,
            resized: false,
            started: 0,
            resolve: () => {},
        };
        if (this.seated) {
            // out of the seat and into the car next to it: straight there,
            // the head turning past the car and not away from it
            const out = from.look.clone().sub(from.position);
            const into = to.look.clone().sub(to.position);
            const yaw = yawOf(out);
            const near = wrapAngle(yawOf(into) - yaw);
            const other = near - Math.sign(near || 1) * Math.PI * 2;
            const toCar = yawOf(center.clone().sub(from.position)) - yaw;
            const facesCar = (turn: number) => Math.cos(turn / 2 - toCar);
            flight.head = {
                yaw,
                turn: facesCar(other) > facesCar(near) ? other : near,
                pitch: [pitchOf(out), pitchOf(into)],
            };
        }
        // round the side where the desk and the rest block the car least
        const boxes = this.roomBoxes || this.obstacles(car);
        const blocked = (turn: number) => {
            flight.angle[1] = angleFrom + turn;
            const eye = new THREE.Vector3();
            const ray = new THREE.Ray();
            const hit = new THREE.Vector3();
            let count = 0;
            for (let i = 1; i < 24; i++) {
                this.pathPoint(flight, i / 24, eye);
                const distance = eye.distanceTo(center);
                ray.set(eye, center.clone().sub(eye).normalize());
                if (
                    boxes.some(
                        (box) =>
                            box.containsPoint(eye) ||
                            (ray.intersectBox(box, hit) && eye.distanceTo(hit) < distance)
                    )
                )
                    count++;
            }
            return count;
        };
        const turn =
            !this.seated && blocked(longest) < blocked(shortest) ? longest : shortest;
        flight.angle[1] = angleFrom + turn;
        return new Promise<void>((resolve) => {
            flight.started = performance.now();
            flight.resolve = resolve;
            this.flight = flight;
        });
    }

    // the other things in the room, as boxes. the room's shell (floor and
    // walls around everything) doesn't count
    obstacles(car: THREE.Object3D) {
        const raceRoot = this.application.world.raceManager?.raceRoot;
        const boxes: THREE.Box3[] = [];
        this.application.scene.children.forEach((child) => {
            if (child === car || child === raceRoot || !child.visible) return;
            if ((child as THREE.Light).isLight || (child as THREE.Camera).isCamera) return;
            const box = new THREE.Box3().setFromObject(child);
            if (box.isEmpty()) return;
            const size = box.getSize(new THREE.Vector3());
            if (Math.max(size.x, size.z) > 40000) return;
            boxes.push(box);
        });
        return boxes;
    }

    pathPoint(flight: Flight, e: number, target: THREE.Vector3) {
        const [r0, r1] = flight.radius;
        const radius = r0 * Math.pow(r1 / r0, e);
        const angle = flight.angle[0] + (flight.angle[1] - flight.angle[0]) * e;
        return target.set(
            flight.center.x + Math.sin(angle) * radius,
            flight.center.y + flight.height[0] + (flight.height[1] - flight.height[0]) * e,
            flight.center.z + Math.cos(angle) * radius
        );
    }

    flyStep() {
        const flight = this.flight;
        if (!flight) return;
        const camera = this.application.camera;
        const instance = camera.instance;
        const t = Math.min(1, (performance.now() - flight.started) / (FLY_SECONDS * 1000));
        const e = this.skipped ? 1 : FLY_EASE(t);
        this.applyRespray(THREE.MathUtils.smoothstep(t, 0.15, 0.75));
        // the resize is a slow frame, so it goes where the camera has all but
        // stopped
        if (!flight.resized && t > 0.95) {
            flight.resized = true;
            this.application.renderer.matchScenePixelRatio(flight.maxPixelRatio);
        }
        this.pathPoint(flight, e, instance.position);
        const look = flight.from.look.clone();
        if (flight.head) {
            const { yaw, turn, pitch } = flight.head;
            look.setFromSphericalCoords(
                1000,
                Math.PI / 2 - THREE.MathUtils.lerp(pitch[0], pitch[1], e),
                yaw + turn * e
            ).add(instance.position);
        } else {
            look.lerp(flight.to.look, e);
        }
        const up = flight.from.up.clone().lerp(flight.to.up, e).normalize();
        this.lookMatrix.lookAt(instance.position, look, up);
        instance.quaternion.setFromRotationMatrix(this.lookMatrix);
        instance.fov = flight.from.fov + (flight.to.fov - flight.from.fov) * e;
        instance.updateProjectionMatrix();
        if (e >= 1) {
            instance.position.copy(flight.to.position);
            this.lookMatrix.lookAt(flight.to.position, flight.to.look, flight.to.up);
            instance.quaternion.setFromRotationMatrix(this.lookMatrix);
            instance.fov = flight.to.fov;
            instance.updateProjectionMatrix();
            // the room camera rests here once the race is over
            camera.position.copy(flight.to.position);
            camera.focalPoint.copy(flight.to.look);
            this.flight = null;
            flight.resolve();
        }
    }

    playerName() {
        try {
            return window.localStorage.getItem(NAME_KEY) || 'Driver';
        } catch {
            return 'Driver';
        }
    }

    // a few even frames in a row, past the first frames' uploads. software gl
    // never gets under 40 ms, it counts frames not slower than twice the last
    smoothFrames(held: boolean, timeoutMs = held ? 1500 : 6000) {
        let last = performance.now();
        let previous = Infinity;
        let smooth = 0;
        return this.until(
            () => {
                const now = performance.now();
                const interval = now - last;
                smooth = interval < 40 || interval < previous * 2 ? smooth + 1 : 0;
                previous = interval;
                last = now;
                return smooth >= 3;
            },
            timeoutMs,
            undefined,
            held
        );
    }

    // resolves on the first frame check() holds, after timeoutMs, or when
    // skipped (unless held through a skip)
    until(check: () => boolean, timeoutMs: number, each?: () => void, throughSkip = false) {
        return new Promise<void>((resolve) => {
            const started = performance.now();
            const frame = () => {
                each?.();
                if (
                    (this.skipped && !throughSkip) ||
                    !this.busy ||
                    check() ||
                    performance.now() - started > timeoutMs
                ) {
                    resolve();
                    return;
                }
                requestAnimationFrame(frame);
            };
            frame();
        });
    }

    // every surface writes where it lands on the ring, through the car to car
    // mapping into the race world: meters from the reveal center along the
    // ground, height above the road, and whether it's the car
    createGroundMaterial(car = 0) {
        return new THREE.ShaderMaterial({
            name: 'race-transition-ground',
            uniforms: {
                uRaceFromRoom: { value: new THREE.Matrix4() },
                uCenter: { value: new THREE.Vector3() },
                uCar: { value: car },
            },
            vertexShader: /* glsl */ `
                uniform mat4 uRaceFromRoom;
                uniform vec3 uCenter;
                varying vec3 vGround;
                void main() {
                    vec4 world = modelMatrix * vec4(position, 1.0);
                    vGround = (uRaceFromRoom * world).xyz - uCenter;
                    gl_Position = projectionMatrix * viewMatrix * world;
                }
            `,
            fragmentShader: /* glsl */ `
                uniform float uCar;
                varying vec3 vGround;
                void main() {
                    gl_FragColor = vec4(vGround.xz, vGround.y, uCar);
                }
            `,
        });
    }

    // the room's last frame exactly as the screen shows it (its own pixels,
    // copied off the drawing buffer), and for the reveal to melt it by, where
    // each pixel lands on the ring. the car is drawn again on its own, flagged
    capturePlate(
        handoff: {
            raceFromRoom: THREE.Matrix4;
            center: THREE.Vector3;
            raceCamera: THREE.Camera;
            raceCar: THREE.Object3D;
        },
        spatial: boolean
    ) {
        const renderer = this.application.renderer.instance;
        const scene = this.application.scene;
        const camera = this.application.camera.instance;
        const size = renderer.getDrawingBufferSize(new THREE.Vector2());
        renderer.setRenderTarget(null);
        renderer.render(scene, camera);
        const color = new THREE.FramebufferTexture(size.x, size.y);
        color.minFilter = THREE.LinearFilter;
        color.magFilter = THREE.LinearFilter;
        renderer.copyFramebufferToTexture(color);
        const target = new THREE.WebGLRenderTarget(spatial ? size.x : 1, spatial ? size.y : 1, {
            type: THREE.HalfFloatType,
            minFilter: THREE.NearestFilter,
            magFilter: THREE.NearestFilter,
        });
        if (spatial) this.drawGround(target, handoff);
        return {
            color,
            ground: target.texture,
            dispose: () => {
                color.dispose();
                target.dispose();
            },
        };
    }

    // the room with every surface writing its ring position, then the car on
    // its own with its flag set, then the race car's outline flagged too (a
    // garage wing or other rims reach past the room car's), from the race
    // camera it will be seen from
    drawGround(
        target: THREE.WebGLRenderTarget,
        handoff: {
            raceFromRoom: THREE.Matrix4;
            center: THREE.Vector3;
            raceCamera?: THREE.Camera;
            raceCar?: THREE.Object3D;
        }
    ) {
        const renderer = this.application.renderer.instance;
        const scene = this.application.scene;
        const camera = this.application.camera.instance;
        const car = this.application.world.car?.model;
        if (!car) return;
        [this.groundMaterial, this.groundCarMaterial].forEach((material) => {
            material.uniforms.uRaceFromRoom.value.copy(handoff.raceFromRoom);
            material.uniforms.uCenter.value.copy(handoff.center);
        });
        const clearColor = renderer.getClearColor(new THREE.Color());
        const clearAlpha = renderer.getClearAlpha();
        const autoClear = renderer.autoClear;
        const override = scene.overrideMaterial;
        const previous = renderer.getRenderTarget();
        // nothing drawn reads as far away, it goes last
        renderer.setClearColor(new THREE.Color(1e4, 1e4, 0), 0);
        renderer.setRenderTarget(target);
        renderer.clear();
        renderer.autoClear = false;
        scene.overrideMaterial = this.groundMaterial;
        car.visible = false;
        renderer.render(scene, camera);
        car.visible = true;
        scene.overrideMaterial = override;
        // the soft contact shadow under each car is floor, not car: it melts
        // with the floor around it
        const drawFlagged = (model: THREE.Object3D, material: THREE.Material, view: THREE.Camera) => {
            const materials = new Map<THREE.Mesh, THREE.Material | THREE.Material[]>();
            const hidden: THREE.Object3D[] = [];
            model.traverse((child) => {
                const mesh = child as THREE.Mesh;
                if (!mesh.isMesh) return;
                if (/shadow/i.test(mesh.name) && mesh.visible) {
                    mesh.visible = false;
                    hidden.push(mesh);
                    return;
                }
                materials.set(mesh, mesh.material);
                mesh.material = material;
            });
            renderer.render(model, view);
            materials.forEach((original, mesh) => (mesh.material = original));
            hidden.forEach((mesh) => (mesh.visible = true));
        };
        drawFlagged(car, this.groundCarMaterial, camera);
        if (handoff.raceCar && handoff.raceCamera) {
            drawFlagged(handoff.raceCar, this.groundOutlineMaterial, handoff.raceCamera);
        }
        renderer.autoClear = autoClear;
        renderer.setRenderTarget(previous);
        renderer.setClearColor(clearColor, clearAlpha);
    }

    // the room's film grain stays on (it's its own layer over the scene) and
    // fades with the room, instead of blinking off when the race starts
    keepRoomGrain(on: boolean, amount = 1) {
        const renderer = this.application.renderer;
        const grain = renderer.grain;
        renderer.keepGrain = on;
        if (!on) {
            grain.style.opacity = String(renderer.grainOpacity);
            renderer.applyEffects();
            return;
        }
        if (!renderer.effectsLow && renderer.grainAllowed)
            grain.style.display = '';
        grain.style.opacity = String(renderer.grainOpacity * amount);
    }

    skip() {
        if (!this.busy || this.skipped) return;
        this.skipped = true;
        this.returnFocus();
        // the camera jump and the race start still happen, just at once
        TWEEN.removeAll();
        this.settleCar?.();
        UIEventBus.dispatch('race:transitionSkip', {});
        this.sitStep();
        this.vrLiftStep();
        this.flyStep();
        this.resetVrEffects();
        this.application.world.raceManager?.visuals.reveal.finish();
    }

    // undoes start() when the race didn't: the room as it was, the camera back
    // on its view. startGarage tells the page about its own start
    abort() {
        const manager = this.application.world.raceManager;
        // too late to go back, the room is already hidden
        if (manager?.active) {
            this.finish(manager);
            return;
        }
        this.resetVrEffects();
        this.seated = false;
        this.busy = false;
        this.settleCar?.();
        this.flight = null;
        this.streaming = false;
        this.tickActions = [];
        this.applyRespray(0);
        this.respray = null;
        this.plate?.dispose();
        this.plate = null;
        if (manager) manager.transitionHold = false;
        this.keepRoomGrain(false);
        const { camera, renderer } = this.application;
        renderer.matchScenePixelRatio(renderer.sceneMaxPixelRatio);
        camera.externalControl = null;
        // a skip stops the camera's own move too, so it may be between views
        if (!camera.currentKeyframe) camera.transition(camera.targetKeyframe ?? CameraKey.IDLE);
        this.letResolutionGo();
        window.removeEventListener('keydown', this.skipHandler, true);
        window.removeEventListener('pointerdown', this.skipHandler, true);
        document.body.classList.remove('race-transition');
        UIEventBus.dispatch('race:transitionLock', { locked: false });
    }

    async startGarage() {
        if (!this.canStart()) {
            UIEventBus.dispatch('race:garageFromHome', { failed: true });
            return;
        }
        this.toGarage = true;
        const started = this.start();
        this.skip();
        await started;
        // the race didn't load: the room stays
        if (this.toGarage) {
            this.toGarage = false;
            UIEventBus.dispatch('race:garageFromHome', { failed: true });
        }
    }

    // out of race mode onto the room, the car dressed. the camera holds on
    // the terminal while the black cut clears, then pulls back
    async backHome() {
        const manager = this.application.world.raceManager;
        if (manager?.active) {
            this.returnHold = 320;
            manager.exitRaceMode();
        }
        if (this.returning) await this.returning;
        else await this.returnHome(0);
        UIEventBus.dispatch('garage:home', {});
    }

    // back from the race the way the site starts: the camera on the
    // terminal screen, pulling back to the room and the car in its new look.
    // resolves once the car is dressed, the pull-back runs after holdMs
    async returnHome(holdMs: number) {
        const camera = this.application.camera;
        camera.externalControl = null;
        camera.currentKeyframe = undefined;
        camera.targetKeyframe = undefined;
        const screens = this.application.world?.screens;
        const docked = Boolean(screens?.get(HYBRID.dockTarget)) && !prefersReducedMotion();
        if (screens && docked) {
            const pose = screens.dockPose(camera.getAspect());
            camera.position.copy(pose.position);
            camera.focalPoint.copy(pose.focal);
        }
        await this.dressRoomCar();
        const pull = () => {
            this.returning = null;
            // raced again in the meantime
            if (camera.raceModeActive || this.busy) return;
            camera.transition(CameraKey.IDLE, docked ? RETURN_MS : 0, RETURN_EASE);
        };
        if (holdMs > 0) window.setTimeout(pull, holdMs);
        else pull();
    }

    // a returning visitor's saved rims, kit and ride height need the race's
    // prepared car. capable devices build it once the room has warmed up and
    // the car stays out of sight until it's dressed (or DRESS_WAIT_MS), with
    // the loading screen waiting for it (PipelineIntro), so it's never seen
    // stock first. phones show them after their first visit to the race
    dressAtStart(warming: Promise<void> | null): Promise<void> | null {
        if (!dressRoomCarAtStart) return null;
        const world = this.application.world;
        const car = world.car?.model;
        if (!car) return null;
        car.visible = false;
        const dressed = Promise.resolve(warming)
            .then(() => world.ensureRaceManager())
            .then(() => this.dressRoomCar())
            .catch(() => undefined);
        return Promise.race([
            dressed,
            new Promise<void>((resolve) => window.setTimeout(resolve, DRESS_WAIT_MS)),
        ]).then(() => {
            car.visible = true;
        });
    }

    // the room car takes the saved look off the race's prepared model of
    // the same car (wheel names, rims, body kit), see copyCarLook
    async dressRoomCar() {
        const manager = this.application.world.raceManager;
        const room = this.application.world.car;
        if (!manager || manager.active || !room) return;
        const vehicle = manager.vehicle;
        const carId = vehicle.currentCarId;
        if (room.currentCarId !== carId) return;
        const serial = ++this.dressSerial;
        const [model, target] = await Promise.all([
            vehicle.ensurePreparedModel(carId),
            room.ensureCarModel(carId),
        ]);
        const wheels = vehicle.look.wheels;
        if (wheels !== 'stock' && wheels !== carId) await vehicle.ensurePreparedModel(wheels);
        if (
            serial !== this.dressSerial ||
            !model ||
            !target ||
            manager.active ||
            room.currentCarId !== carId ||
            room.model !== target ||
            (target.userData.roomCarId && target.userData.roomCarId !== carId)
        ) {
            return;
        }
        vehicle.applyLookTo(model, carId, vehicle.look);
        const copy = () => copyCarLook(model, target, carId, vehicle.look);
        // while the loading screen's stages are up, it takes the new parts in
        const intro = this.application.world.intro;
        if (intro) intro.alter(copy);
        else copy();
    }

    finish(manager: RaceManager) {
        mark('done');
        this.flight = null;
        this.tickActions = [];
        this.resetVrEffects(manager);
        // the room is hidden now, it gets its own car look back
        this.applyRespray(0);
        this.respray = null;
        this.application.camera.externalControl = null;
        manager.visuals.reveal.finish();
        this.plate?.dispose();
        this.plate = null;
        if (manager.transitionHold) {
            manager.transitionHold = false;
            // the lap clock starts as the hud comes in
            manager.startLapTimer();
        }
        this.keepRoomGrain(false);
        this.busy = false;
        this.letResolutionGo();
        window.removeEventListener('keydown', this.skipHandler, true);
        window.removeEventListener('pointerdown', this.skipHandler, true);
        this.returnFocus();
        UIEventBus.dispatch('race:transitionLock', { locked: false });
        // the race's panels fade in
        const body = document.body.classList;
        body.add('race-transition-out');
        body.remove('race-transition');
        window.setTimeout(() => body.remove('race-transition-out'), 700);
        // solo, quick join or an invite link, asked once the ring is built.
        // an invite link already picked the lobby
        if (this.toGarage) {
            this.toGarage = false;
            // the cut stays black until the studio can be drawn
            const ready = Promise.race([
                manager.prepareGarage(),
                new Promise((resolve) => window.setTimeout(resolve, GARAGE_WAIT_MS)),
            ]);
            void ready.catch(() => undefined).then(() => {
                UIEventBus.dispatch('race:garageFromHome', { failed: !manager.active });
            });
        } else if (
            opensLobbyChoice({
                active: manager.active,
                toGarage: this.toGarage,
                hasInvite: Boolean(getInviteLobbyCode()),
                ask: this.askAfter,
            })
        ) {
            UIEventBus.dispatch('race:lobbyChoice', {});
        }
    }

    // keys go to the page, never to the iframe or a button left focused
    returnFocus() {
        const active = document.activeElement as HTMLElement | null;
        if (active && active !== document.body) active.blur?.();
        window.focus();
    }
}
