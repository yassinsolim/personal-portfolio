import * as THREE from 'three';
import BezierEasing from 'bezier-easing';
import Application from '../Application';
import Camera, { CameraKey } from '../Camera/Camera';
import type { ThorKeyframe } from '../Camera/CameraKeyframes';
import UIEventBus from '../UI/EventBus';
import { assetUrl } from '../Utils/assetUrl';
import { isLowPowerDevice, isMobileDevice } from '../Utils/Device';
import type Sizes from '../Utils/Sizes';
import { addContactShadow } from './CarContactShadow';
import { UNITS_PER_METRE } from './screens/layout';
import { THOR_POSITION, THOR_YAW } from './thorLayout';
import Redraw, { DESK_SCALE, fitMipmaps, fitScale } from './thor/redraw';
import type { Due } from './thor/redraw';
import { BOTTOM, TOP } from './thor/size';
import type * as thorSoftware from './thor/software';
import type BottomScreen from './thor/BottomScreen';
import type ThorHud from './thor/ThorHud';
import type { ScreenPoint } from './thor/ThorHud';
import type ThorOs from './thor/ThorOs';
import type { ScreenName, ThorButton } from './thor/ThorOs';
import type ThorSound from './thor/ThorSound';
import type TopScreen from './thor/TopScreen';
import type { DeviceStatus } from './thor/TopScreen';

// the white ayn thor on the desk, open, both screens on. model:
// scripts/blender/build-ayn-thor.py. a click zooms in (the THOR camera
// keyframe) and the screens, the buttons, the keyboard and a gamepad work it.
// thor/ is the software: ThorOs is the state, TopScreen and BottomScreen draw
// it to the two canvases here. it is its own chunk (thor/software.ts) and
// comes after the room, the screens are dark until then

const ENV_INTENSITY = 0.95;
const SHADOW_GAP = 2;

// between the two screens' own angles, so both are seen nearly head on
const ELEVATION = 71 * THREE.MathUtils.DEG2RAD;
// the open device from there, in metres: its middle and its size
const VIEW_CENTER = new THREE.Vector3(0, 0.0365, -0.0348);
const VIEW_WIDTH = 0.152;
const VIEW_HEIGHT = 0.178;
const HEIGHT_SHARE = 0.88;
const WIDTH_SHARE = 0.94;
const FOCUS_MS = 1000;

// the sticks' light, brighter under the pointer
const GLOW = 1;
const GLOW_HOVER = 3;

// the software comes once the page has a moment, at the latest after this
const LOAD_WITHIN_MS = 500;
// the canvases wait this long before they shrink, so a swaying camera does not
// flip them back and forth
const SHRINK_AFTER_MS = 150;
const SCREEN_OFF = '#05060a';

// the keys on the deck: middle and size in metres. the deck leans, deckY()
const CONTROLS: [ThorButton, number, number, number, number][] = [
    ['up', -0.0554, 0.0085, 0.009, 0.009],
    ['down', -0.0554, 0.0215, 0.009, 0.009],
    ['left', -0.0619, 0.015, 0.009, 0.009],
    ['right', -0.0489, 0.015, 0.009, 0.009],
    // the left stick is a second d-pad
    ['up', -0.0563, -0.0192, 0.01, 0.007],
    ['down', -0.0563, -0.0092, 0.01, 0.007],
    ['left', -0.0613, -0.0142, 0.007, 0.01],
    ['right', -0.0513, -0.0142, 0.007, 0.01],
    ['x', 0.0562, -0.0237, 0.0085, 0.0085],
    ['b', 0.0562, -0.0073, 0.0085, 0.0085],
    ['y', 0.048, -0.0155, 0.0085, 0.0085],
    ['a', 0.0644, -0.0155, 0.0085, 0.0085],
    ['select', -0.0463, -0.0319, 0.007, 0.006],
    ['start', 0.0463, -0.0319, 0.007, 0.006],
    ['home', -0.0458, 0.0358, 0.007, 0.007],
    ['b', 0.0458, 0.0358, 0.007, 0.007],
    ['home', 0, 0.0415, 0.012, 0.007],
    ['l1', -0.063, -0.0485, 0.024, 0.008],
    ['r1', 0.063, -0.0485, 0.024, 0.008],
];
const deckY = (z: number) => 0.0183 - 0.055 * z;

const KEYS: Record<string, ThorButton> = {
    arrowup: 'up',
    arrowdown: 'down',
    arrowleft: 'left',
    arrowright: 'right',
    w: 'up',
    s: 'down',
    a: 'left',
    d: 'right',
    enter: 'a',
    ' ': 'a',
    z: 'a',
    x: 'b',
    backspace: 'b',
    c: 'x',
    v: 'y',
    q: 'l1',
    e: 'r1',
    p: 'start',
    tab: 'select',
    home: 'home',
};

type BatteryManager = EventTarget & { level: number; charging: boolean };

// a flat screen in the scene, for turning a ray into a place on it
type Glass = {
    corner: THREE.Vector3;
    across: THREE.Vector3;
    down: THREE.Vector3;
    plane: THREE.Plane;
    size: { w: number; h: number };
};

type Hit = { point?: ScreenPoint; button?: ThorButton };

type Code = typeof thorSoftware;
type Software = {
    code: Code;
    os: ThorOs;
    top: TopScreen;
    bottom: BottomScreen;
    hud: ThorHud;
    sound: ThorSound;
};

// what the gamepad needs of the software, and what it gets before it is here
type Buttons = Pick<ThorOs, 'view' | 'press' | 'release'>;
const STARTING: Buttons = {
    view: 'home',
    press: () => undefined,
    release: () => undefined,
};

const gigabytes = (bytes: number) =>
    bytes < 1e9
        ? `${Math.max(1, Math.round(bytes / 1e6))} MB`
        : `${(bytes / 1e9).toFixed(bytes < 1e10 ? 1 : 0)} GB`;

export default class Thor {
    application: Application;
    camera: Camera;
    sizes: Sizes;
    model: THREE.Group;
    software: Software | null = null;
    focused = false;
    hovered = false;

    private lowTier = isLowPowerDevice();
    // the sharpest the canvases get on this display
    private most = this.lowTier ? 1 : window.devicePixelRatio >= 1.5 ? 2 : 1.5;
    private fit = { scale: DESK_SCALE, mipmaps: true };
    private fittedAt = 0;
    private loading: Promise<void> | null = null;
    private asked = false;
    private canvases: Record<ScreenName, HTMLCanvasElement>;
    private textures: Record<ScreenName, THREE.CanvasTexture>;
    private materials: Record<ScreenName, THREE.MeshBasicMaterial>;
    // what the bottom shows while the top one has both pictures
    private asleep: THREE.CanvasTexture | null = null;
    private glasses: Record<ScreenName, Glass>;
    private controls: THREE.Mesh[] = [];
    private led: THREE.MeshStandardMaterial | null = null;
    private status: DeviceStatus = {
        battery: null,
        charging: false,
        storage: 'Not shared by this browser',
    };
    private statusVersion = 0;
    private fingers = new Map<number, (event: PointerEvent) => ScreenPoint>();
    private pressing = new Map<number, ThorButton>();
    private keys = new Map<string, ThorButton>();
    private raceActive = false;
    private pointerShown = false;
    private lastUpdate = 0;
    private redraw = new Redraw();
    private focusDistance = 1;
    private bounds = new THREE.Sphere();
    private frustum = new THREE.Frustum();
    private matrix = new THREE.Matrix4();
    private raycaster = new THREE.Raycaster();
    private pointer = new THREE.Vector2();
    private temp = new THREE.Vector3();
    private temp2 = new THREE.Vector3();

    constructor() {
        this.application = new Application();
        this.camera = this.application.camera;
        this.sizes = this.application.sizes;

        this.canvases = {
            top: this.screenCanvas(TOP, DESK_SCALE),
            bottom: this.screenCanvas(BOTTOM, DESK_SCALE),
        };
        this.setModel();
        this.bindInput();
        void this.loadFonts();
        void this.readStatus();

        UIEventBus.on('loadingScreenDone', () => this.loadWhenIdle());
        UIEventBus.on(
            'raceMode:changed',
            (state: { active?: boolean } | undefined) => {
                this.raceActive = Boolean(state?.active);
                if (this.raceActive) this.leave(false);
            },
        );
        document.addEventListener('visibilitychange', () => {
            if (document.hidden) this.letGo();
        });
        // test harnesses find the device through this
        if (new URLSearchParams(window.location.search).has('handheldDebug')) {
            (window as unknown as { __thor: Thor }).__thor = this;
        }
    }

    // --- software ---

    private loadWhenIdle() {
        if (this.asked) return;
        this.asked = true;
        const load = () => void this.load();
        if (typeof window.requestIdleCallback === 'function')
            window.requestIdleCallback(load, { timeout: LOAD_WITHIN_MS });
        else load();
    }

    private load() {
        this.loading ||= import('./thor/software')
            .then((code) => this.start(code))
            .catch((error) => {
                // the next hover or click tries again
                console.warn('[Thor] the software did not load', error);
                this.loading = null;
            });
        return this.loading;
    }

    private start(code: Code) {
        const { top, bottom } = this.canvases;
        const { scale } = this.fit;
        const sound = new code.ThorSound();
        const os = this.createOs(code, sound);
        const hud = new code.ThorHud(top, bottom, {
            leave: () => this.leave(),
            down: (event, at) => {
                event.preventDefault();
                this.touchScreen(event, at);
            },
            hover: ({ screen, x, y }) => os.hover(screen, x, y),
            changed: () => this.redraw.forget(),
        });
        this.software = {
            code,
            os,
            hud,
            sound,
            top: new code.TopScreen(top, scale, this.most),
            bottom: new code.BottomScreen(bottom, scale, this.most),
        };
        // somebody was faster than the download
        if (this.focused) {
            sound.unlock();
            hud.show();
        }
    }

    // the gamepad's way in
    get os(): Buttons {
        return this.software?.os ?? STARTING;
    }

    private createOs({ ThorOs }: Code, sound: ThorSound) {
        return new ThorOs({
            store: {
                get: (key) => {
                    try {
                        return window.localStorage.getItem(key);
                    } catch {
                        return null;
                    }
                },
                set: (key, value) => {
                    try {
                        window.localStorage.setItem(key, value);
                    } catch {
                        // private windows: it lasts as long as the page
                    }
                },
            },
            sound: (name) => sound.play(name),
            tone: (tone) => sound.tone(tone),
            loadCart: async (id) => {
                const response = await fetch(assetUrl(`thor/${id}.wasm`));
                if (!response.ok)
                    throw new Error(`${response.status} for ${id}.wasm`);
                return response.arrayBuffer();
            },
            open: (url) => this.openPage(url),
            room: (what) => this.goTo(what),
        });
    }

    // a browser only opens a tab from a real press, a gamepad's isn't one
    private openPage(url: string) {
        if (navigator.userActivation && !navigator.userActivation.isActive)
            return false;
        const page = window.open(url, '_blank');
        if (!page) return false;
        page.opener = null;
        return true;
    }

    private goTo(what: 'flipper' | 'desktop') {
        this.leave(false);
        const { flipper, screens } = this.application.world;
        if (what === 'flipper') flipper.focus();
        else screens.focus('m1');
    }

    // --- model ---

    private setModel() {
        const { resources, scene, renderer } = this.application;
        const model = resources.items.gltfModel.thorModel.scene as THREE.Group;
        this.model = model;
        model.name = 'thor-root';
        model.scale.setScalar(UNITS_PER_METRE);
        model.position.copy(THOR_POSITION);
        model.rotation.y = THOR_YAW;

        this.textures = {
            top: this.screenTexture(this.canvases.top),
            bottom: this.screenTexture(this.canvases.bottom),
        };
        this.materials = {
            top: this.screenMaterial(this.textures.top),
            bottom: this.screenMaterial(this.textures.bottom),
        };
        const envMap = resources.items.cubeTexture.environmentMapTexture;
        if (envMap) envMap.colorSpace = THREE.SRGBColorSpace;
        const screens: Partial<Record<ScreenName, THREE.Mesh>> = {};
        model.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const material = mesh.material as THREE.MeshStandardMaterial;
            const name = /^thor[-_]screen[-_](top|bottom)/.exec(
                mesh.name || material.name,
            )?.[1] as ScreenName | undefined;
            if (name) {
                mesh.material = this.materials[name];
                screens[name] = mesh;
                return;
            }
            material.envMap = envMap || null;
            material.envMapIntensity = ENV_INTENSITY;
            if (material.name === 'thor-led') this.led = material;
        });
        scene.add(model);
        addContactShadow(renderer.instance, model, THOR_POSITION.y, SHADOW_GAP);
        model.updateMatrixWorld(true);
        this.glasses = {
            top: this.glass(screens.top as THREE.Mesh, TOP),
            bottom: this.glass(screens.bottom as THREE.Mesh, BOTTOM),
        };
        this.setControls();
        new THREE.Box3().setFromObject(model).getBoundingSphere(this.bounds);
    }

    // dark like a screen that is off, until something is drawn on it
    private screenCanvas({ w, h }: { w: number; h: number }, scale: number) {
        const canvas = document.createElement('canvas');
        canvas.width = w * scale;
        canvas.height = h * scale;
        const ctx = canvas.getContext('2d') as CanvasRenderingContext2D;
        ctx.fillStyle = SCREEN_OFF;
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        return canvas;
    }

    private screenTexture(canvas: HTMLCanvasElement) {
        const texture = new THREE.CanvasTexture(canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        // the glass has v = 0 at its far edge, like a canvas
        texture.flipY = false;
        texture.anisotropy = this.lowTier ? 2 : 8;
        return texture;
    }

    private screenMaterial(map: THREE.Texture) {
        return new THREE.MeshBasicMaterial({
            map,
            toneMapped: false,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
        });
    }

    // where the glass is in the scene, from the corners its uvs name
    private glass(mesh: THREE.Mesh, size: { w: number; h: number }): Glass {
        const position = mesh.geometry.getAttribute('position');
        const uv = mesh.geometry.getAttribute('uv');
        const at = (u: number, v: number) => {
            let best = 0;
            let least = Infinity;
            for (let i = 0; i < uv.count; i++) {
                const off = Math.hypot(uv.getX(i) - u, uv.getY(i) - v);
                if (off < least) {
                    least = off;
                    best = i;
                }
            }
            return new THREE.Vector3()
                .fromBufferAttribute(position, best)
                .applyMatrix4(mesh.matrixWorld);
        };
        const corner = at(0, 0);
        const right = at(1, 0);
        const near = at(0, 1);
        return {
            corner,
            across: right.clone().sub(corner),
            down: near.clone().sub(corner),
            plane: new THREE.Plane().setFromCoplanarPoints(corner, near, right),
            size,
        };
    }

    // boxes over the keys, not drawn, bigger for fingers
    private setControls() {
        const material = new THREE.MeshBasicMaterial({ visible: false });
        const grow = isMobileDevice() ? 1.5 : 1.1;
        this.controls = CONTROLS.map(([button, x, z, w, d]) => {
            const box = new THREE.Mesh(
                new THREE.BoxGeometry(w * grow, 0.006, d * grow),
                material,
            );
            box.name = `thor-hit-${button}`;
            box.position.set(x, deckY(z), z);
            box.userData.button = button;
            this.model.add(box);
            return box;
        });
        this.model.updateMatrixWorld(true);
    }

    private async loadFonts() {
        if (typeof FontFace === 'undefined') return;
        const faces = ['700', '800'].map(
            (weight) =>
                new FontFace(
                    'Thor Nunito',
                    `url(${assetUrl(`fonts/nunito-${weight}.woff2`)})`,
                    { weight },
                ),
        );
        await Promise.all(
            faces.map(async (face) => {
                document.fonts.add(face);
                await face.load().catch(() => undefined);
            }),
        );
        // the pictures kept from before have the fallback font in them
        this.software?.code.forgetSprites();
        this.redraw.forget();
    }

    // this computer's battery and room for site data, where a browser says
    private async readStatus() {
        try {
            const { quota = 0, usage = 0 } =
                (await navigator.storage?.estimate?.()) || {};
            if (quota) {
                this.status.storage = `${gigabytes(quota - usage)} free for this site`;
                this.statusVersion++;
            }
        } catch {
            // it stays out of the panel
        }
        try {
            const battery = await (
                navigator as Navigator & {
                    getBattery?: () => Promise<BatteryManager>;
                }
            ).getBattery?.();
            if (!battery) return;
            const read = () => {
                this.status.battery = battery.level;
                this.status.charging = battery.charging;
                this.statusVersion++;
            };
            read();
            battery.addEventListener('levelchange', read);
            battery.addEventListener('chargingchange', read);
        } catch {
            // no battery to show
        }
    }

    // --- input ---

    private bindInput() {
        this.camera.clickInterceptors.push((event) => this.onMouseDown(event));
        window.addEventListener('pointerdown', (e) => this.onPointerDown(e), {
            capture: true,
        });
        window.addEventListener('pointermove', (e) => this.onPointerMove(e));
        window.addEventListener('pointerup', (e) => this.onPointerUp(e, false));
        window.addEventListener('pointercancel', (e) =>
            this.onPointerUp(e, true),
        );
        window.addEventListener('blur', () => this.letGo());
        window.addEventListener('keydown', (e) => this.onKeyDown(e), true);
        window.addEventListener('keyup', (e) => this.onKeyUp(e), true);
    }

    private interactive() {
        return (
            !this.raceActive &&
            !this.camera.freeCam &&
            !this.camera.introLock &&
            !this.camera.externalControl
        );
    }

    private aim(clientX: number, clientY: number) {
        this.pointer.set(
            (clientX / this.sizes.width) * 2 - 1,
            -(clientY / this.sizes.height) * 2 + 1,
        );
        this.raycaster.setFromCamera(this.pointer, this.camera.instance);
    }

    // a place on a screen, past its edges too: a drag can leave the glass
    private onGlass(screen: ScreenName): ScreenPoint {
        const { corner, across, down, plane, size } = this.glasses[screen];
        const at = this.raycaster.ray.intersectPlane(plane, this.temp);
        if (!at) return { screen, x: -1, y: -1 };
        at.sub(corner);
        return {
            screen,
            x: (at.dot(across) / across.lengthSq()) * size.w,
            y: (at.dot(down) / down.lengthSq()) * size.h,
        };
    }

    private pick(clientX: number, clientY: number): Hit | null {
        this.aim(clientX, clientY);
        if (this.focused) {
            for (const screen of ['top', 'bottom'] as ScreenName[]) {
                const point = this.onGlass(screen);
                const { w, h } = this.glasses[screen].size;
                if (point.x >= 0 && point.y >= 0 && point.x < w && point.y < h)
                    return { point };
            }
            // the boxes overlap once they are finger sized: the key whose
            // middle is closest to the ray is the one that was meant
            let button: ThorButton | undefined;
            let least = Infinity;
            for (const hit of this.raycaster.intersectObjects(
                this.controls,
                false,
            )) {
                hit.object.getWorldPosition(this.temp);
                const off = this.raycaster.ray.distanceSqToPoint(this.temp);
                if (off < least) {
                    least = off;
                    button = hit.object.userData.button as ThorButton;
                }
            }
            if (button) return { button };
        }
        return this.raycaster.ray.intersectsSphere(this.bounds) &&
            this.raycaster.intersectObject(this.model, true).length
            ? {}
            : null;
    }

    private overPage(event: Event) {
        const element = event.target as HTMLElement | null;
        return Boolean(
            element?.closest?.('[data-prevent-click], #prevent-click'),
        );
    }

    // from the desk a click opens it, a press beside it goes back
    private onMouseDown(event: MouseEvent) {
        if (!this.interactive()) return false;
        const hit = this.pick(event.clientX, event.clientY);
        if (!this.focused) {
            if (!hit) return false;
            this.software?.sound.unlock();
            this.focus();
            return true;
        }
        if (!hit) this.leave();
        return true;
    }

    private onPointerDown(event: PointerEvent) {
        if (!this.focused) return;
        this.software?.sound.unlock();
        // still starting: there is nothing to press yet
        if (!this.software || event.button !== 0) return;
        if (this.overPage(event) || !this.interactive()) return;
        const hit = this.pick(event.clientX, event.clientY);
        if (hit?.point) {
            const { screen } = hit.point;
            this.touchScreen(event, ({ clientX, clientY }) => {
                this.aim(clientX, clientY);
                return this.onGlass(screen);
            });
        } else if (hit?.button) {
            this.pressing.set(event.pointerId, hit.button);
            this.os.press(hit.button);
        } else {
            return;
        }
        // no mouse event after this one, so nothing else takes the press
        event.preventDefault();
    }

    private touchScreen(
        event: PointerEvent,
        at: (event: PointerEvent) => ScreenPoint,
    ) {
        if (event.button !== 0 || !this.software) return;
        const { screen, x, y } = at(event);
        this.fingers.set(event.pointerId, at);
        this.software.os.pointerDown(
            screen,
            x,
            y,
            event.pointerId,
            event.pointerType === 'mouse',
        );
    }

    private onPointerMove(event: PointerEvent) {
        const at = this.fingers.get(event.pointerId);
        if (at) {
            const { screen, x, y } = at(event);
            this.software?.os.pointerMove(screen, x, y, event.pointerId);
            return;
        }
        if (event.pointerType !== 'mouse' || this.pressing.size) return;
        const free = this.interactive() && !this.overPage(event);
        const hit = free ? this.pick(event.clientX, event.clientY) : null;
        let over = Boolean(hit);
        if (this.focused) {
            const point = hit?.point;
            over = point
                ? Boolean(
                      this.software?.os.hover(point.screen, point.x, point.y),
                  )
                : Boolean(hit?.button);
        }
        if (hit && !this.hovered) void this.load();
        this.hovered = Boolean(hit);
        this.showPointer(over);
    }

    // the car and the screens set the cursor too, so only on a change
    private showPointer(over: boolean) {
        if (over === this.pointerShown) return;
        this.pointerShown = over;
        document.body.style.cursor = over ? 'pointer' : '';
    }

    private onPointerUp(event: PointerEvent, cancelled: boolean) {
        if (this.fingers.delete(event.pointerId))
            this.software?.os.pointerUp(event.pointerId, cancelled);
        const button = this.pressing.get(event.pointerId);
        if (!button) return;
        this.pressing.delete(event.pointerId);
        this.os.release(button);
    }

    private onKeyDown(event: KeyboardEvent) {
        if (!this.focused || event.ctrlKey || event.metaKey || event.altKey)
            return;
        const key = event.key.toLowerCase();
        // the buttons on the line at the bottom keep their own keys
        const element = event.target as HTMLElement | null;
        if (key !== 'escape' && element?.closest?.('button, a[href]')) return;
        const { software } = this;
        software?.sound.unlock();
        let used = true;
        if (key === 'escape') {
            if (!event.repeat && !software?.os.back()) this.leave();
        } else if (!software?.os.typeFromKeyboard(event.key)) {
            const button = KEYS[key];
            if (!button) used = false;
            else if (!event.repeat && !this.keys.has(event.code)) {
                this.keys.set(event.code, button);
                this.os.press(button);
            }
        }
        if (!used) return;
        event.preventDefault();
        event.stopPropagation();
    }

    private onKeyUp(event: KeyboardEvent) {
        const button = this.keys.get(event.code);
        if (!button) return;
        this.keys.delete(event.code);
        this.os.release(button);
        event.stopPropagation();
    }

    // the page lost the pointer and the keys: nothing stays held
    private letGo() {
        this.fingers.clear();
        this.pressing.clear();
        this.keys.clear();
        this.software?.os.rest();
    }

    // --- focus ---

    focus() {
        if (this.focused) return;
        this.focused = true;
        void this.load();
        // a focused iframe (the monitor's yassinOS) would swallow the keys
        const active = document.activeElement as HTMLElement | null;
        if (active && active !== document.body) active.blur();
        window.focus();
        this.updateFocusPose();
        const reduced = window.matchMedia?.(
            '(prefers-reduced-motion: reduce)',
        ).matches;
        this.camera.transition(
            CameraKey.THOR,
            reduced ? 1 : FOCUS_MS,
            BezierEasing(0.13, 0.99, 0, 1),
        );
        this.showPointer(false);
        // fingers play on it, they don't scroll or zoom the page
        document.body.style.touchAction = 'none';
        this.software?.hud.show();
        UIEventBus.dispatch('room:focus', { target: 'thor' });
    }

    leave(moveCamera = true) {
        if (!this.focused) return;
        this.focused = false;
        this.letGo();
        this.software?.hud.hide();
        this.software?.sound.sleep();
        this.hovered = false;
        this.showPointer(false);
        document.body.style.touchAction = '';
        if (moveCamera) this.camera.transition(CameraKey.DESK);
        // a screen that took over has already said it is the focus
        if (moveCamera || !this.application.world.screens.focused)
            UIEventBus.dispatch('room:focus', { target: null });
    }

    // frame the open device from its size and the page's shape
    private updateFocusPose() {
        const { model } = this;
        const { fov, aspect } = this.camera.instance;
        const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        const distance =
            Math.max(
                VIEW_HEIGHT / HEIGHT_SHARE / (2 * tan),
                VIEW_WIDTH / WIDTH_SHARE / (2 * tan * aspect),
            ) * model.scale.x;
        this.focusDistance = distance;
        const center = this.temp
            .copy(VIEW_CENTER)
            .multiplyScalar(model.scale.x)
            .applyQuaternion(model.quaternion)
            .add(model.position);
        const eye = this.temp2
            .set(0, Math.sin(ELEVATION), Math.cos(ELEVATION))
            .multiplyScalar(distance)
            .applyQuaternion(model.quaternion)
            .add(center);
        (this.camera.keyframes[CameraKey.THOR] as ThorKeyframe).setPose(
            eye,
            center,
        );
    }

    // --- every frame ---

    private inView() {
        this.matrix.multiplyMatrices(
            this.camera.instance.projectionMatrix,
            this.camera.instance.matrixWorldInverse,
        );
        this.frustum.setFromProjectionMatrix(this.matrix);
        return this.frustum.intersectsSphere(this.bounds);
    }

    // how many rows of the display the top screen covers from this far
    private rowsOnScreen(distance: number) {
        const { fov } = this.camera.instance;
        const tan = Math.tan(THREE.MathUtils.degToRad(fov / 2));
        return (
            (this.glasses.top.down.length() / (2 * tan * distance)) *
            this.sizes.height *
            this.sizes.pixelRatio
        );
    }

    // small canvases for the desk, sharp ones up close. sharper is at once,
    // the way back waits a moment
    private fitCanvases(now: number, { top, bottom, hud }: Software) {
        const { across, corner, down } = this.glasses.top;
        const middle = this.temp
            .copy(corner)
            .addScaledVector(across, 0.5)
            .addScaledVector(down, 0.5);
        // the big view on the page is as large as the page
        const rows = hud.open
            ? Infinity
            : this.rowsOnScreen(
                  middle.distanceTo(this.camera.instance.position),
              );
        // in use the size is right for where the camera is going, so it is
        // drawn once on the way there
        let scale = fitScale(
            this.focused && !hud.open
                ? this.rowsOnScreen(this.focusDistance)
                : rows,
            this.most,
            this.focused ? 1 : DESK_SCALE,
        );
        const { fit } = this;
        if (scale === fit.scale) this.fittedAt = now;
        else if (
            !this.focused &&
            scale < fit.scale &&
            now - this.fittedAt < SHRINK_AFTER_MS
        )
            scale = fit.scale;
        // the mipmaps are for where it is now, or it glitters on the way
        const mipmaps = fitMipmaps(scale, rows, fit.mipmaps);
        if (scale === fit.scale && mipmaps === fit.mipmaps) return;
        if (scale !== fit.scale) {
            top.setScale(scale);
            bottom.setScale(scale);
        }
        this.fit = { scale, mipmaps };
        for (const texture of [this.textures.top, this.textures.bottom]) {
            texture.generateMipmaps = mipmaps;
            texture.minFilter = mipmaps
                ? THREE.LinearMipmapLinearFilter
                : THREE.LinearFilter;
            // the gpu's copy has the old size. both are drawn in this frame,
            // so the empty canvases are never seen
            texture.dispose();
        }
        this.redraw.forget();
    }

    update() {
        const now = performance.now();
        const ms = Math.min(1000, now - this.lastUpdate);
        this.lastUpdate = now;
        if (this.focused) {
            this.updateFocusPose();
            // the camera went somewhere else (a monitor, the race, look around)
            const key =
                this.camera.currentKeyframe ?? this.camera.targetKeyframe;
            if (key !== CameraKey.THOR) this.leave(false);
        }
        if (this.led) {
            const glow = this.hovered && !this.focused ? GLOW_HOVER : GLOW;
            this.led.emissiveIntensity +=
                (glow - this.led.emissiveIntensity) * 0.15;
        }
        if (document.hidden || this.raceActive) return;
        const { software } = this;
        if (!software) {
            // with ?debug the loading screen was done before the room was
            if (this.camera.currentKeyframe !== CameraKey.LOADING)
                this.loadWhenIdle();
            return;
        }
        const { os, top, bottom } = software;
        os.update(ms, this.focused);
        if (!this.focused && !this.inView()) return;
        this.fitCanvases(now, software);
        const due = this.redraw.next(now, {
            version: os.version,
            minute: Math.floor(Date.now() / 60000),
            status: this.statusVersion,
            picture: os.game?.run?.frames ?? 0,
            score: os.game?.run?.score ?? 0,
            playing: os.playing,
            // a cart's screens stand still by themselves
            alive: this.focused && os.view !== 'game',
            topMoving: top.moving || os.animating,
            bottomMoving: bottom.moving || os.animating,
            single: os.settings.single,
        });
        if (due.top || due.bottom) this.draw(now, software, due);
    }

    private draw(now: number, software: Software, due: Due) {
        const { code, os, top, bottom, hud, sound } = software;
        const { single, brightness, muted, volume } = os.settings;
        sound.setLevel(muted ? 0 : volume);
        hud.setSingle(single);
        if (due.bottom) {
            bottom.draw(os, now);
            if (!single) this.textures.bottom.needsUpdate = true;
        }
        if (due.top) {
            top.draw(os, now, this.status, bottom.canvas);
            this.textures.top.needsUpdate = true;
        }

        if (single && !this.asleep) {
            const canvas = this.screenCanvas(BOTTOM, 1);
            new code.BottomScreen(canvas, 1, 1).drawAsleep();
            this.asleep = this.screenTexture(canvas);
        }
        this.materials.bottom.map =
            single && this.asleep ? this.asleep : this.textures.bottom;
        this.materials.top.color.setScalar(brightness);
        this.materials.bottom.color.setScalar(brightness);
    }
}
