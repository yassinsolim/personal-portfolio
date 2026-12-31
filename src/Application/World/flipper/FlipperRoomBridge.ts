import * as THREE from 'three';
import Application from '../../Application';
import UIEventBus from '../../UI/EventBus';
import { carOptions, carOptionsById } from '../../carOptions';
import { FLOOR_Y } from '../screens/layout';
import {
    BADUSB_SCRIPTS,
    RGB_PRESETS,
    lookupActionSpec,
    nextRgbPresetIndex,
    pickNextCarId,
    type FlipperActionEvent,
    type GlanceTarget,
} from './flipperRoomActions';

// connects the desk flipper zero's interactive apps (Sub-GHz, Infrared,
// Bad USB, NFC, GPIO) to visible, audible reactions on the parked car and
// across the 3d room.

type PulseWave = {
    ring: THREE.Mesh;
    material: THREE.MeshBasicMaterial;
    start: THREE.Vector3;
    end: THREE.Vector3;
    born: number;
    duration: number;
    maxScale: number;
};

type CarRig = {
    car: THREE.Object3D;
    carId: string;
    group: THREE.Group;
    headlights: [THREE.Sprite, THREE.Sprite];
    headlightMat: THREE.SpriteMaterial;
    headBeamMat: THREE.MeshBasicMaterial;
    indicators: THREE.Sprite[];
    indicatorMat: THREE.SpriteMaterial;
    amberFloorMat: THREE.MeshBasicMaterial;
    taillights: [THREE.Sprite, THREE.Sprite];
    taillightMat: THREE.SpriteMaterial;
    tailFloorMat: THREE.MeshBasicMaterial;
    exhaust: THREE.Sprite;
    exhaustMat: THREE.SpriteMaterial;
    headLight: THREE.PointLight | null;
    amberLight: THREE.PointLight | null;
    baseY: number;
    baseRotX: number;
    baseRotZ: number;
};

const CAR_IDS = carOptions.map((c) => c.id);
const UNITS_SCALE = 1;

function createGlowTexture(inner: string, mid: string): THREE.CanvasTexture {
    const size = 128;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    const g = ctx.createRadialGradient(size / 2, size / 2, 2, size / 2, size / 2, size / 2);
    g.addColorStop(0, inner);
    g.addColorStop(0.28, mid);
    g.addColorStop(0.65, 'rgba(0,0,0,0.08)');
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, size, size);
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

function createBeamTexture(): THREE.CanvasTexture {
    const w = 128;
    const h = 256;
    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    // centered soft elliptical falloff that hits 0 well inside all four edges
    ctx.save();
    ctx.translate(w / 2, h / 2);
    ctx.scale(1, 2);
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, w * 0.44);
    g.addColorStop(0, 'rgba(245,250,255,0.82)');
    g.addColorStop(0.32, 'rgba(218,238,255,0.44)');
    g.addColorStop(0.68, 'rgba(195,225,255,0.12)');
    g.addColorStop(1, 'rgba(180,220,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(-w, -h, w * 2, h * 2);
    ctx.restore();
    const tex = new THREE.CanvasTexture(canvas);
    tex.colorSpace = THREE.SRGBColorSpace;
    return tex;
}

export default class FlipperRoomBridge {
    private application: Application;
    private scene: THREE.Scene;
    private lowTier: boolean;
    private onGlance: (target: GlanceTarget, ms: number) => void;
    private getFlipperOrigin: () => THREE.Vector3;

    private rig: CarRig | null = null;
    private whiteGlow: THREE.CanvasTexture;
    private amberGlow: THREE.CanvasTexture;
    private redGlow: THREE.CanvasTexture;
    private beamTex: THREE.CanvasTexture;
    private planeGeo: THREE.PlaneGeometry;
    private waveGeo: THREE.TorusGeometry;
    private waves: PulseWave[] = [];
    private rgbLight: THREE.PointLight | null = null;
    private rgbFloorMat: THREE.MeshBasicMaterial | null = null;

    // car state
    private carUnlocked = false;
    private headlightsToggle = false;
    private headlightsAutoUntil = 0;
    private blinkPattern: Array<{ start: number; end: number }> = [];
    private alarmUntil = 0;
    private alarmNextBeep = 0;
    private engineUntil = 0;
    private engineStart = 0;
    private bounceStart = 0;
    private bounceDuration = 0;
    private bounceAmp = 0;
    private welcomeStart = 0;
    private welcomeUntil = 0;
    private swapGreetPending = false;

    // room state
    private roomDimmed = false;
    private roomLightScale = 1;
    private rgbIndex = 0;
    private rgbParty = false;
    private screensOff = false;
    private screensAutoRestore = 0;
    private tempColor = new THREE.Color();

    // audio + ui
    private audioCtx: AudioContext | null = null;
    private toast: HTMLDivElement;
    private toastTimer = 0;
    private raceActive = false;

    constructor(options: {
        lowTier: boolean;
        onGlance: (target: GlanceTarget, ms: number) => void;
        getFlipperOrigin: () => THREE.Vector3;
    }) {
        this.application = new Application();
        this.scene = this.application.scene;
        this.lowTier = options.lowTier;
        this.onGlance = options.onGlance;
        this.getFlipperOrigin = options.getFlipperOrigin;

        this.whiteGlow = createGlowTexture('rgba(255,255,255,1)', 'rgba(225,242,255,0.85)');
        this.amberGlow = createGlowTexture('rgba(255,236,170,1)', 'rgba(255,152,20,0.88)');
        this.redGlow = createGlowTexture('rgba(255,190,190,1)', 'rgba(255,28,45,0.85)');
        this.beamTex = createBeamTexture();
        this.planeGeo = new THREE.PlaneGeometry(1, 1);
        this.waveGeo = new THREE.TorusGeometry(260, 22, 10, 40);

        const pc = this.application.world.room.anchor('anchor_pc');
        this.rgbFloorMat = new THREE.MeshBasicMaterial({
            map: this.whiteGlow,
            color: 0xbcd4ec,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });
        const rgbPool = new THREE.Mesh(this.planeGeo, this.rgbFloorMat);
        rgbPool.rotation.x = -Math.PI / 2;
        rgbPool.scale.set(4200, 4200, 1);
        rgbPool.position.set(pc.x - 120, FLOOR_Y + 14, pc.z + 450);
        rgbPool.renderOrder = 6;
        this.scene.add(rgbPool);

        if (!this.lowTier) {
            this.rgbLight = new THREE.PointLight(0xbcd4ec, 0, 12000, 0);
            this.rgbLight.position.set(pc.x - 450, pc.y + 900, pc.z + 750);
            this.scene.add(this.rgbLight);
        }

        this.toast = this.createToast();

        UIEventBus.on('carChange', () => {
            this.clearRig();
            if (this.swapGreetPending) {
                this.swapGreetPending = false;
                window.setTimeout(() => {
                    this.triggerUnlockFX(false);
                }, 180);
            }
        });
        UIEventBus.on('raceMode:changed', (state: { active?: boolean } | undefined) => {
            this.raceActive = Boolean(state?.active);
            if (this.raceActive) this.resetForRace();
        });
        UIEventBus.on('race:transitionLock', (state: { locked?: boolean } | undefined) => {
            if (state?.locked) this.resetForRace();
        });
    }

    handleAction(event: FlipperActionEvent) {
        if (this.raceActive) return;
        const spec = lookupActionSpec(event.kind, event.action);
        if (!spec) return;

        const key = `${event.kind}:${event.action}`;
        const now = performance.now();
        const carLabel = this.currentCarLabel();

        // spawn two staggered visible 3d rf/ir/nfc rings shooting out of the flipper
        this.spawnWave(spec.color, spec.glance);
        window.setTimeout(() => {
            if (!this.raceActive) this.spawnWave(spec.color, spec.glance);
        }, 160);

        let message = spec.summary;
        switch (key) {
            case 'subghz:car_unlock':
                this.carUnlocked = true;
                this.alarmUntil = 0;
                this.triggerUnlockFX(true);
                message = `Unlocked ${carLabel}`;
                break;
            case 'subghz:car_lock':
                this.carUnlocked = false;
                this.alarmUntil = 0;
                this.headlightsToggle = false;
                this.headlightsAutoUntil = 0;
                this.triggerLockFX();
                message = `Locked ${carLabel}`;
                break;
            case 'subghz:car_start':
            case 'nfc:vip_start':
                this.carUnlocked = true;
                this.alarmUntil = 0;
                this.triggerRemoteStartFX(now);
                message = `Remote started ${carLabel}`;
                break;
            case 'subghz:car_panic':
                if (this.alarmUntil > now) {
                    this.alarmUntil = 0;
                    this.blinkPattern = [];
                    message = 'Car alarm silenced';
                } else {
                    this.alarmUntil = now + 4000;
                    this.alarmNextBeep = now;
                    this.bounceStart = now;
                    this.bounceDuration = 420;
                    this.bounceAmp = 26;
                    message = `Alarm triggered on ${carLabel}!`;
                }
                break;
            case 'subghz:car_lights':
                this.headlightsToggle = !this.headlightsToggle;
                this.headlightsAutoUntil = 0;
                this.playRelayClick(true);
                message = `${carLabel} headlights ${this.headlightsToggle ? 'ON' : 'OFF'}`;
                break;
            case 'subghz:car_next': {
                const currentId = this.application.world.car?.currentCarId || CAR_IDS[0];
                const nextId = pickNextCarId(CAR_IDS, currentId);
                if (nextId) {
                    this.swapGreetPending = true;
                    this.playChirp(2);
                    UIEventBus.dispatch('carChange', nextId);
                    message = `Swapped to ${carOptionsById[nextId]?.label || nextId}`;
                }
                break;
            }
            case 'infrared:room_dim':
                this.roomDimmed = !this.roomDimmed;
                this.playIrTick();
                message = this.roomDimmed ? 'Night garage lighting ON' : 'Studio lighting restored';
                break;
            case 'infrared:led_cycle': {
                this.rgbIndex = nextRgbPresetIndex(this.rgbIndex);
                const preset = RGB_PRESETS[this.rgbIndex];
                this.rgbParty = Boolean(preset.party);
                if (!this.rgbParty) {
                    this.applyRoomRgb(preset.hex, this.rgbIndex !== 0);
                }
                this.playIrTick();
                message = `PC RGB: ${preset.name}`;
                break;
            }
            case 'infrared:led_party':
                this.rgbParty = !this.rgbParty;
                if (!this.rgbParty) {
                    const preset = RGB_PRESETS[this.rgbIndex];
                    this.applyRoomRgb(preset.party ? RGB_PRESETS[0].hex : preset.hex, !preset.party && this.rgbIndex !== 0);
                }
                this.playIrTick();
                message = this.rgbParty ? 'PC RGB Party Mode ON' : 'PC RGB Party Mode OFF';
                break;
            case 'infrared:screens_toggle':
                this.screensOff = !this.screensOff;
                this.application.world.screens?.setPowerOff(this.screensOff);
                this.screensAutoRestore = this.screensOff ? now + 7000 : 0;
                this.playIrTick();
                message = this.screensOff ? 'TV-B-Gone: monitors off (auto-restore in 7s)' : 'Monitors powered back on';
                break;
            case 'badusb:garage':
                this.dispatchBadUsb('garage');
                this.carUnlocked = true;
                this.alarmUntil = 0;
                this.triggerUnlockFX(true);
                window.setTimeout(() => {
                    if (!this.raceActive) this.triggerRemoteStartFX(performance.now());
                }, 700);
                message = `Bad USB -> m3 + unlocked ${carLabel}`;
                break;
            case 'badusb:dolphin':
                this.dispatchBadUsb('dolphin');
                this.playWelcomeChime();
                message = 'Bad USB -> Dolphin banner on m3';
                break;
            case 'badusb:disco':
                this.dispatchBadUsb('disco');
                this.roomDimmed = true;
                this.rgbParty = true;
                this.headlightsToggle = true;
                this.blinkPattern = [
                    { start: now, end: now + 220 },
                    { start: now + 400, end: now + 620 },
                    { start: now + 800, end: now + 1020 },
                    { start: now + 1200, end: now + 1420 },
                    { start: now + 1600, end: now + 1820 },
                ];
                this.playWelcomeChime();
                message = 'Bad USB -> Garage disco mode!';
                break;
            case 'nfc:vip_welcome':
                this.carUnlocked = true;
                this.welcomeStart = now;
                this.welcomeUntil = now + 2600;
                this.headlightsAutoUntil = now + 6000;
                this.blinkPattern = [
                    { start: now + 120, end: now + 260 },
                    { start: now + 380, end: now + 520 },
                ];
                this.bounceStart = now + 100;
                this.bounceDuration = 520;
                this.bounceAmp = 24;
                this.playWelcomeChime();
                message = `VIP NFC accepted -> ${carLabel} welcome show`;
                break;
            case 'gpio:horn':
                this.blinkPattern = [
                    { start: now, end: now + 140 },
                    { start: now + 220, end: now + 360 },
                ];
                this.bounceStart = now;
                this.bounceDuration = 340;
                this.bounceAmp = 18;
                this.playHorn(2);
                message = `Honked ${carLabel}`;
                break;
            case 'gpio:wave':
                this.spawnWave(0xff8a16, 'car');
                window.setTimeout(() => !this.raceActive && this.spawnWave(0x38e8ff, 'car'), 180);
                window.setTimeout(() => !this.raceActive && this.spawnWave(0xffd036, 'room'), 360);
                this.playIrTick();
                message = '5V antenna wave burst sent';
                break;
        }

        this.showToast(spec.badge, message, spec.color);
        UIEventBus.dispatch('flipper:action', {
            kind: event.kind,
            action: event.action,
            badge: spec.badge,
            summary: message,
        });
        this.onGlance(spec.glance, spec.glanceMs);
    }

    private dispatchBadUsb(script: string) {
        const lines = BADUSB_SCRIPTS[script];
        if (!lines) return;
        UIEventBus.dispatch('flipper:badusb', { script, lines });
    }

    private triggerUnlockFX(sound: boolean) {
        const now = performance.now();
        this.headlightsAutoUntil = now + 5500;
        this.blinkPattern = [
            { start: now, end: now + 140 },
            { start: now + 240, end: now + 380 },
        ];
        this.bounceStart = now;
        this.bounceDuration = 480;
        this.bounceAmp = 28;
        if (sound) {
            this.playChirp(2);
            this.playRelayClick(true);
        }
    }

    private triggerLockFX() {
        const now = performance.now();
        this.blinkPattern = [{ start: now, end: now + 300 }];
        this.bounceStart = now;
        this.bounceDuration = 360;
        this.bounceAmp = -18;
        this.playChirp(1);
        this.playRelayClick(false);
    }

    private triggerRemoteStartFX(now: number) {
        this.headlightsAutoUntil = now + 6500;
        this.engineStart = now;
        this.engineUntil = now + 3600;
        this.blinkPattern = [
            { start: now, end: now + 140 },
            { start: now + 220, end: now + 360 },
        ];
        this.playEngineStart();
    }

    private currentCarLabel() {
        const id = this.application.world.car?.currentCarId || '';
        return carOptionsById[id]?.label || 'the car';
    }

    private ensureCarRig(): CarRig | null {
        const carWorld = this.application.world?.car;
        const car = carWorld?.model;
        if (!car || !carWorld) return null;
        if (this.rig && this.rig.car === car && this.rig.carId === carWorld.currentCarId) {
            return this.rig;
        }
        this.clearRig();

        car.updateMatrixWorld(true);
        const box = new THREE.Box3().setFromObject(car);
        const center = box.getCenter(new THREE.Vector3());
        const size = box.getSize(new THREE.Vector3());

        // true world-space forward direction for all 21 cars (matches CarFinish.ts)
        const option = carOptionsById[carWorld.currentCarId];
        const forwardSign = option?.race.visualForwardAxis === 'negativeZ' ? -1 : 1;
        const forward = new THREE.Vector3(0, 0, forwardSign);
        if (option?.race.visualYawOffsetDeg) {
            forward.applyAxisAngle(
                new THREE.Vector3(0, 1, 0),
                THREE.MathUtils.degToRad(option.race.visualYawOffsetDeg)
            );
        }
        forward.applyQuaternion(car.quaternion);
        forward.y = 0;
        if (forward.lengthSq() < 1e-6) forward.set(-1, 0, 0);
        forward.normalize();

        const right = new THREE.Vector3().crossVectors(forward, new THREE.Vector3(0, 1, 0)).normalize();
        const halfLength =
            (Math.abs(forward.x) * size.x + Math.abs(forward.z) * size.z) * 0.5;
        const halfWidth =
            (Math.abs(right.x) * size.x + Math.abs(right.z) * size.z) * 0.5;
        const lampY = box.min.y + size.y * 0.39;
        const tailY = box.min.y + size.y * 0.42;

        const group = new THREE.Group();
        group.name = 'flipper-car-lights';

        const makeSprite = (mat: THREE.SpriteMaterial, pos: THREE.Vector3, scale: number) => {
            const sprite = new THREE.Sprite(mat);
            sprite.position.copy(pos);
            sprite.scale.set(scale, scale, 1);
            sprite.renderOrder = 10;
            group.add(sprite);
            return sprite;
        };

        const headlightMat = new THREE.SpriteMaterial({
            map: this.whiteGlow,
            color: 0xf0f7ff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });
        const indicatorMat = new THREE.SpriteMaterial({
            map: this.amberGlow,
            color: 0xffa61a,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });
        const taillightMat = new THREE.SpriteMaterial({
            map: this.redGlow,
            color: 0xff2230,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });
        const exhaustMat = new THREE.SpriteMaterial({
            map: this.amberGlow,
            color: 0xff6a1a,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });

        const frontNose = center.clone().addScaledVector(forward, halfLength * 0.74);
        frontNose.y = lampY;
        const rearTail = center.clone().addScaledVector(forward, -halfLength * 0.8);
        rearTail.y = tailY;

        const headScale = Math.max(540, halfWidth * 0.42) * UNITS_SCALE;
        const indScale = Math.max(500, halfWidth * 0.38) * UNITS_SCALE;
        const tailScale = Math.max(480, halfWidth * 0.36) * UNITS_SCALE;

        const hlL = makeSprite(
            headlightMat,
            frontNose.clone().addScaledVector(right, -halfWidth * 0.66),
            headScale
        );
        const hlR = makeSprite(
            headlightMat,
            frontNose.clone().addScaledVector(right, halfWidth * 0.66),
            headScale
        );

        const indicators = [
            makeSprite(
                indicatorMat,
                frontNose.clone().addScaledVector(right, -halfWidth * 0.72),
                indScale
            ),
            makeSprite(
                indicatorMat,
                frontNose.clone().addScaledVector(right, halfWidth * 0.72),
                indScale
            ),
            makeSprite(
                indicatorMat,
                rearTail.clone().addScaledVector(right, -halfWidth * 0.68),
                indScale * 0.92
            ),
            makeSprite(
                indicatorMat,
                rearTail.clone().addScaledVector(right, halfWidth * 0.68),
                indScale * 0.92
            ),
        ];

        const tlL = makeSprite(
            taillightMat,
            rearTail.clone().addScaledVector(right, -halfWidth * 0.62),
            tailScale
        );
        const tlR = makeSprite(
            taillightMat,
            rearTail.clone().addScaledVector(right, halfWidth * 0.62),
            tailScale
        );

        const exhaustPos = rearTail.clone().addScaledVector(forward, -halfLength * 0.08);
        exhaustPos.y = box.min.y + size.y * 0.18;
        const exhaust = makeSprite(exhaustMat, exhaustPos, tailScale * 0.9);

        // additive floor pools so headlights, hazards & taillights visibly illuminate the unlit studio floor
        const headBeamMat = new THREE.MeshBasicMaterial({
            map: this.beamTex,
            color: 0xeaf6ff,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });
        const yaw = Math.atan2(forward.x, forward.z);
        for (const side of [-0.54, 0.54]) {
            const beam = new THREE.Mesh(this.planeGeo, headBeamMat);
            const beamLen = halfLength * 2.05;
            const beamWid = halfWidth * 1.55;
            beam.scale.set(beamWid, beamLen, 1);
            beam.rotation.order = 'YXZ';
            beam.rotation.y = yaw + Math.PI;
            beam.rotation.x = -Math.PI / 2;
            const origin = center
                .clone()
                .addScaledVector(forward, halfLength * 0.68 + beamLen * 0.44)
                .addScaledVector(right, halfWidth * side);
            beam.position.set(origin.x, FLOOR_Y + 15, origin.z);
            beam.renderOrder = 7;
            group.add(beam);
        }

        const amberFloorMat = new THREE.MeshBasicMaterial({
            map: this.amberGlow,
            color: 0xff9a1a,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });
        const amberPool = new THREE.Mesh(this.planeGeo, amberFloorMat);
        amberPool.rotation.x = -Math.PI / 2;
        amberPool.scale.set(halfLength * 3.1, halfLength * 2.6, 1);
        amberPool.position.set(center.x, FLOOR_Y + 14, center.z);
        amberPool.renderOrder = 6;
        group.add(amberPool);

        const tailFloorMat = new THREE.MeshBasicMaterial({
            map: this.redGlow,
            color: 0xff2230,
            transparent: true,
            opacity: 0,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });
        const tailPool = new THREE.Mesh(this.planeGeo, tailFloorMat);
        tailPool.rotation.x = -Math.PI / 2;
        tailPool.scale.set(halfWidth * 3.4, halfWidth * 3.4, 1);
        const tailOrigin = center.clone().addScaledVector(forward, -halfLength * 1.35);
        tailPool.position.set(tailOrigin.x, FLOOR_Y + 14, tailOrigin.z);
        tailPool.renderOrder = 6;
        group.add(tailPool);

        let headLight: THREE.PointLight | null = null;
        let amberLight: THREE.PointLight | null = null;
        if (!this.lowTier) {
            // decay = 0 because the room is 2,764 scene units per metre
            headLight = new THREE.PointLight(0xdceeff, 0, 12000, 0);
            headLight.position.copy(frontNose).addScaledVector(forward, halfLength * 0.45);
            headLight.position.y = box.min.y + size.y * 0.4;
            group.add(headLight);

            amberLight = new THREE.PointLight(0xff9a1a, 0, 11000, 0);
            amberLight.position.copy(center);
            amberLight.position.y = box.min.y + size.y * 0.75;
            amberLight.position.z += halfWidth * 1.15;
            group.add(amberLight);
        }

        this.scene.add(group);
        this.rig = {
            car,
            carId: carWorld.currentCarId,
            group,
            headlights: [hlL, hlR],
            headlightMat,
            headBeamMat,
            indicators,
            indicatorMat,
            amberFloorMat,
            taillights: [tlL, tlR],
            taillightMat,
            tailFloorMat,
            exhaust,
            exhaustMat,
            headLight,
            amberLight,
            baseY: car.position.y,
            baseRotX: car.rotation.x,
            baseRotZ: car.rotation.z,
        };
        return this.rig;
    }

    private clearRig() {
        if (!this.rig) return;
        this.rig.car.position.y = this.rig.baseY;
        this.rig.car.rotation.x = this.rig.baseRotX;
        this.rig.car.rotation.z = this.rig.baseRotZ;
        this.scene.remove(this.rig.group);
        this.rig.headlightMat.dispose();
        this.rig.headBeamMat.dispose();
        this.rig.indicatorMat.dispose();
        this.rig.amberFloorMat.dispose();
        this.rig.taillightMat.dispose();
        this.rig.tailFloorMat.dispose();
        this.rig.exhaustMat.dispose();
        this.rig = null;
    }

    private spawnWave(color: number, target: GlanceTarget) {
        const origin = this.getFlipperOrigin();
        const end = new THREE.Vector3();
        if (target === 'car' && this.application.world.car?.model) {
            new THREE.Box3().setFromObject(this.application.world.car.model).getCenter(end);
        } else if (target === 'terminal') {
            end.copy(this.application.world.screens?.screens.m3.pose.center || origin);
        } else {
            end.copy(this.application.world.screens?.screens.m1.pose.center || origin);
        }

        const material = new THREE.MeshBasicMaterial({
            color,
            transparent: true,
            opacity: 0.9,
            blending: THREE.AdditiveBlending,
            depthWrite: false,
            toneMapped: false,
        });
        const ring = new THREE.Mesh(this.waveGeo, material);
        ring.position.copy(origin);
        ring.lookAt(end);
        ring.scale.setScalar(0.35);
        ring.renderOrder = 12;
        this.scene.add(ring);

        this.waves.push({
            ring,
            material,
            start: origin.clone(),
            end,
            born: performance.now(),
            duration: 900,
            maxScale: target === 'car' ? 7.5 : 4.2,
        });
    }

    private applyRoomRgb(hex: number, glowOn: boolean) {
        this.application.world.room?.setLedAccent(glowOn ? hex : null);
        if (this.rgbFloorMat) {
            this.rgbFloorMat.color.setHex(hex);
            this.rgbFloorMat.opacity = glowOn ? (this.roomDimmed ? 0.65 : 0.35) : 0;
        }
        if (this.rgbLight) {
            this.rgbLight.color.setHex(hex);
            this.rgbLight.intensity = glowOn ? 1.8 : 0;
        }
    }

    update() {
        const now = performance.now();

        // auto-restore TV-B-Gone monitors so visitors never get stuck
        if (this.screensOff && this.screensAutoRestore > 0 && now >= this.screensAutoRestore) {
            this.screensOff = false;
            this.screensAutoRestore = 0;
            this.application.world.screens?.setPowerOff(false);
        }

        // smooth room studio & baked-backdrop dimming
        const targetScale = this.roomDimmed ? 0.34 : 1;
        if (Math.abs(this.roomLightScale - targetScale) > 0.004) {
            this.roomLightScale += (targetScale - this.roomLightScale) * 0.1;
            this.application.world.car?.setLightScale(this.roomLightScale);
            this.application.world.room?.setLightScale(this.roomLightScale);
        }

        // live RGB party rainbow
        if (this.rgbParty) {
            const hue = ((now * 0.00028) % 1 + 1) % 1;
            this.tempColor.setHSL(hue, 0.92, 0.56);
            const hex = this.tempColor.getHex();
            this.application.world.room?.setLedAccent(hex);
            if (this.rgbFloorMat) {
                this.rgbFloorMat.color.copy(this.tempColor);
                this.rgbFloorMat.opacity = this.roomDimmed ? 0.72 : 0.42;
            }
            if (this.rgbLight) {
                this.rgbLight.color.copy(this.tempColor);
                this.rgbLight.intensity = 2.2;
            }
        }

        // update expanding 3d signal rings
        for (let i = this.waves.length - 1; i >= 0; i--) {
            const w = this.waves[i];
            const t = (now - w.born) / w.duration;
            if (t >= 1) {
                this.scene.remove(w.ring);
                w.material.dispose();
                this.waves.splice(i, 1);
                continue;
            }
            const ease = 1 - Math.pow(1 - t, 2.2);
            w.ring.position.lerpVectors(w.start, w.end, ease);
            w.ring.scale.setScalar(0.35 + ease * w.maxScale);
            w.material.opacity = (1 - t) * 0.85;
        }

        if (this.raceActive) return;

        // car visual rig updates (only allocate when an effect is active)
        const needRig =
            this.rig !== null ||
            this.headlightsToggle ||
            this.headlightsAutoUntil > now ||
            this.blinkPattern.length > 0 ||
            this.alarmUntil > now ||
            this.engineUntil > now ||
            this.welcomeUntil > now ||
            (this.bounceDuration > 0 && now - this.bounceStart < this.bounceDuration);

        if (!needRig) return;
        const rig = this.ensureCarRig();
        if (!rig) return;

        // headlights & taillights intensity
        let headTarget = this.headlightsToggle || this.headlightsAutoUntil > now ? 1 : 0;
        let tailTarget = headTarget > 0 ? 0.75 : 0;

        if (this.welcomeUntil > now) {
            const p = (now - this.welcomeStart) / (this.welcomeUntil - this.welcomeStart);
            const sweep = Math.sin(Math.min(1, p * 1.4) * Math.PI * 0.5);
            headTarget = Math.max(headTarget, 0.35 + 0.65 * sweep);
            tailTarget = Math.max(tailTarget, 0.85);
        }

        // amber indicators (timed pulses + alarm strobe)
        let amberOn = false;
        this.blinkPattern = this.blinkPattern.filter((b) => b.end > now);
        for (const b of this.blinkPattern) {
            if (now >= b.start && now <= b.end) amberOn = true;
        }
        if (this.alarmUntil > now) {
            const phase = Math.floor((now % 380) / 190);
            amberOn = phase === 0;
            headTarget = Math.max(headTarget, phase === 1 ? 0.95 : 0.15);
            tailTarget = Math.max(tailTarget, amberOn ? 1 : 0.2);
            if (now >= this.alarmNextBeep) {
                this.alarmNextBeep = now + 420;
                this.playHorn(1, 0.18);
            }
        }

        // engine start & V8 torque-rock
        let yOffset = 0;
        let rollOffset = 0;
        let pitchOffset = 0;
        let exhaustOpacity = 0;

        if (this.engineUntil > now) {
            const elapsed = (now - this.engineStart) / 1000;
            const remaining = (this.engineUntil - now) / 1000;
            const fade = Math.min(1, remaining / 0.8);
            headTarget = Math.max(headTarget, 0.92);
            tailTarget = Math.max(tailTarget, 0.9);
            if (elapsed < 0.45) {
                // starter motor crank shudder
                yOffset += Math.sin(elapsed * 55) * 9;
                rollOffset += Math.sin(elapsed * 42) * 0.008;
            } else if (elapsed < 1.35) {
                // deep cold-start bark & rev torque rock
                const rev = Math.sin(((elapsed - 0.45) / 0.9) * Math.PI);
                rollOffset += rev * 0.028 * Math.sin(elapsed * 16);
                pitchOffset += rev * 0.014;
                yOffset += rev * 16;
                exhaustOpacity = rev * 0.9;
            } else {
                // smooth V8 idle purr
                yOffset += Math.sin(elapsed * 32) * 4.5 * fade;
                rollOffset += Math.sin(elapsed * 18) * 0.004 * fade;
                exhaustOpacity = 0.22 * fade;
            }
        }

        // unlock / lock / horn spring settle bounce
        if (this.bounceDuration > 0 && now - this.bounceStart < this.bounceDuration) {
            const p = (now - this.bounceStart) / this.bounceDuration;
            const decay = Math.exp(-p * 4.5);
            yOffset += Math.sin(p * Math.PI * 2.5) * this.bounceAmp * decay;
            pitchOffset += Math.sin(p * Math.PI * 2) * 0.008 * decay;
        }

        // apply light visuals smoothly
        rig.headlightMat.opacity += (headTarget - rig.headlightMat.opacity) * 0.26;
        rig.taillightMat.opacity += (tailTarget - rig.taillightMat.opacity) * 0.26;
        const amberTarget = amberOn ? 1 : 0;
        rig.indicatorMat.opacity += (amberTarget - rig.indicatorMat.opacity) * 0.5;
        rig.exhaustMat.opacity += (exhaustOpacity - rig.exhaustMat.opacity) * 0.28;

        const floorBoost = this.roomDimmed ? 0.92 : 0.62;
        rig.headBeamMat.opacity = rig.headlightMat.opacity * floorBoost;
        rig.amberFloorMat.opacity = rig.indicatorMat.opacity * (this.roomDimmed ? 0.72 : 0.48);
        rig.tailFloorMat.opacity = rig.taillightMat.opacity * (this.roomDimmed ? 0.68 : 0.42);

        if (rig.headLight) {
            rig.headLight.intensity = rig.headlightMat.opacity * (this.roomDimmed ? 3.2 : 1.9);
        }
        if (rig.amberLight) {
            rig.amberLight.intensity = rig.indicatorMat.opacity * (this.roomDimmed ? 2.8 : 1.7);
        }

        // apply car suspension offset (only while not mid-race-transition)
        rig.car.position.y = rig.baseY + yOffset;
        rig.car.rotation.x = rig.baseRotX + pitchOffset;
        rig.car.rotation.z = rig.baseRotZ + rollOffset;
    }

    private resetForRace() {
        this.alarmUntil = 0;
        this.engineUntil = 0;
        this.blinkPattern = [];
        this.bounceDuration = 0;
        this.headlightsAutoUntil = 0;
        this.headlightsToggle = false;
        this.clearRig();
        if (this.screensOff) {
            this.screensOff = false;
            this.screensAutoRestore = 0;
            this.application.world.screens?.setPowerOff(false);
        }
        if (this.roomDimmed) {
            this.roomDimmed = false;
            this.roomLightScale = 1;
            this.application.world.car?.setLightScale(1);
            this.application.world.room?.setLightScale(1);
        }
        this.toast.style.opacity = '0';
    }

    // --- procedural WebAudio (crisp, polite volume, zero network fetches) ---

    private getAudio(): AudioContext | null {
        if (typeof AudioContext === 'undefined') return null;
        if (!this.audioCtx) {
            try {
                this.audioCtx = new AudioContext();
            } catch {
                return null;
            }
        }
        if (this.audioCtx.state === 'suspended') {
            void this.audioCtx.resume().catch(() => undefined);
        }
        return this.audioCtx;
    }

    private playChirp(count: 1 | 2) {
        const ctx = this.getAudio();
        if (!ctx) return;
        const base = ctx.currentTime;
        for (let i = 0; i < count; i++) {
            const t = base + i * 0.14;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'triangle';
            osc.frequency.setValueAtTime(2450, t);
            osc.frequency.exponentialRampToValueAtTime(2720, t + 0.055);
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.exponentialRampToValueAtTime(0.11, t + 0.008);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.075);
            osc.connect(gain).connect(ctx.destination);
            osc.start(t);
            osc.stop(t + 0.085);
        }
    }

    private playRelayClick(unlock: boolean) {
        const ctx = this.getAudio();
        if (!ctx) return;
        const t = ctx.currentTime + 0.025;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(unlock ? 175 : 130, t);
        osc.frequency.exponentialRampToValueAtTime(52, t + 0.055);
        gain.gain.setValueAtTime(0.14, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.065);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.07);
    }

    private playHorn(count: 1 | 2, dur = 0.11) {
        const ctx = this.getAudio();
        if (!ctx) return;
        const base = ctx.currentTime;
        for (let i = 0; i < count; i++) {
            const t = base + i * (dur + 0.1);
            for (const freq of [415, 520]) {
                const osc = ctx.createOscillator();
                const filter = ctx.createBiquadFilter();
                const gain = ctx.createGain();
                osc.type = 'sawtooth';
                osc.frequency.setValueAtTime(freq, t);
                filter.type = 'lowpass';
                filter.frequency.setValueAtTime(1400, t);
                gain.gain.setValueAtTime(0.0001, t);
                gain.gain.linearRampToValueAtTime(0.055, t + 0.012);
                gain.gain.setValueAtTime(0.055, t + dur - 0.02);
                gain.gain.exponentialRampToValueAtTime(0.0001, t + dur);
                osc.connect(filter).connect(gain).connect(ctx.destination);
                osc.start(t);
                osc.stop(t + dur + 0.02);
            }
        }
    }

    private playEngineStart() {
        const ctx = this.getAudio();
        if (!ctx) return;
        const t = ctx.currentTime;

        // starter crank (3 pulses)
        for (let i = 0; i < 3; i++) {
            const ct = t + i * 0.14;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sawtooth';
            osc.frequency.setValueAtTime(92, ct);
            osc.frequency.linearRampToValueAtTime(125, ct + 0.09);
            gain.gain.setValueAtTime(0.045, ct);
            gain.gain.exponentialRampToValueAtTime(0.001, ct + 0.11);
            osc.connect(gain).connect(ctx.destination);
            osc.start(ct);
            osc.stop(ct + 0.12);
        }

        // cold-start V8 bark & rev settle
        const rt = t + 0.44;
        const filter = ctx.createBiquadFilter();
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(260, rt);
        filter.frequency.exponentialRampToValueAtTime(980, rt + 0.35);
        filter.frequency.exponentialRampToValueAtTime(240, rt + 2.4);

        const master = ctx.createGain();
        master.gain.setValueAtTime(0.0001, rt);
        master.gain.linearRampToValueAtTime(0.11, rt + 0.12);
        master.gain.exponentialRampToValueAtTime(0.045, rt + 1.1);
        master.gain.exponentialRampToValueAtTime(0.0001, rt + 2.8);
        filter.connect(master).connect(ctx.destination);

        for (const mult of [1, 1.5, 2.02]) {
            const osc = ctx.createOscillator();
            osc.type = mult === 1 ? 'sawtooth' : 'triangle';
            osc.frequency.setValueAtTime(48 * mult, rt);
            osc.frequency.exponentialRampToValueAtTime(132 * mult, rt + 0.36);
            osc.frequency.exponentialRampToValueAtTime(64 * mult, rt + 1.2);
            osc.frequency.linearRampToValueAtTime(56 * mult, rt + 2.75);
            osc.connect(filter);
            osc.start(rt);
            osc.stop(rt + 2.85);
        }
    }

    private playIrTick() {
        const ctx = this.getAudio();
        if (!ctx) return;
        const t = ctx.currentTime;
        const osc = ctx.createOscillator();
        const gain = ctx.createGain();
        osc.type = 'sine';
        osc.frequency.setValueAtTime(1320, t);
        osc.frequency.exponentialRampToValueAtTime(1760, t + 0.045);
        gain.gain.setValueAtTime(0.055, t);
        gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.06);
        osc.connect(gain).connect(ctx.destination);
        osc.start(t);
        osc.stop(t + 0.065);
    }

    private playWelcomeChime() {
        const ctx = this.getAudio();
        if (!ctx) return;
        const base = ctx.currentTime;
        const notes = [587.33, 880, 1174.66]; // D5 -> A5 -> D6
        notes.forEach((freq, idx) => {
            const t = base + idx * 0.11;
            const osc = ctx.createOscillator();
            const gain = ctx.createGain();
            osc.type = 'sine';
            osc.frequency.setValueAtTime(freq, t);
            gain.gain.setValueAtTime(0.0001, t);
            gain.gain.linearRampToValueAtTime(0.08, t + 0.015);
            gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.42);
            osc.connect(gain).connect(ctx.destination);
            osc.start(t);
            osc.stop(t + 0.45);
        });
    }

    // --- non-intrusive signal toast pill ---

    private createToast() {
        const el = document.createElement('div');
        el.setAttribute('data-prevent-click', '');
        el.setAttribute('role', 'status');
        el.setAttribute('aria-live', 'polite');
        el.style.cssText = [
            'position:fixed',
            'left:50%',
            'top:22px',
            'transform:translateX(-50%) translateY(-6px)',
            'display:flex',
            'align-items:center',
            'gap:8px',
            'padding:8px 15px',
            'border-radius:999px',
            'background:rgba(14,14,18,0.86)',
            'border:1px solid rgba(255,138,22,0.45)',
            'box-shadow:0 8px 26px rgba(0,0,0,0.35)',
            'color:#f4f1ec',
            'font:500 13px/1.25 -apple-system,BlinkMacSystemFont,Segoe UI,Roboto,sans-serif',
            'letter-spacing:0.01em',
            'z-index:40',
            'opacity:0',
            'pointer-events:none',
            'transition:opacity 200ms ease,transform 200ms ease',
        ].join(';');
        document.body.appendChild(el);
        return el;
    }

    private showToast(badge: string, text: string, colorHex: number) {
        const cssColor = `#${colorHex.toString(16).padStart(6, '0')}`;
        this.toast.style.borderColor = `${cssColor}88`;
        this.toast.textContent = '';

        const tag = document.createElement('span');
        tag.textContent = badge;
        tag.style.cssText = [
            `background:${cssColor}`,
            'color:#12100d',
            'font-weight:700',
            'font-size:11px',
            'padding:2px 8px',
            'border-radius:999px',
            'letter-spacing:0.03em',
        ].join(';');

        const msg = document.createElement('span');
        msg.textContent = text;

        this.toast.append(tag, msg);
        this.toast.style.opacity = '1';
        this.toast.style.transform = 'translateX(-50%) translateY(0)';

        window.clearTimeout(this.toastTimer);
        this.toastTimer = window.setTimeout(() => {
            this.toast.style.opacity = '0';
            this.toast.style.transform = 'translateX(-50%) translateY(-6px)';
        }, 2800);
    }

    // exposed for test harnesses (scripts/flipper-room-check.mjs)
    getDebugState() {
        return {
            carUnlocked: this.carUnlocked,
            headlightsToggle: this.headlightsToggle,
            roomDimmed: this.roomDimmed,
            rgbParty: this.rgbParty,
            rgbPreset: RGB_PRESETS[this.rgbIndex]?.name,
            screensOff: this.screensOff,
            activeWaves: this.waves.length,
            alarmActive: this.alarmUntil > performance.now(),
            engineActive: this.engineUntil > performance.now(),
        };
    }
}
