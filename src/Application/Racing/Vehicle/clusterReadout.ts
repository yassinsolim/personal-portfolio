import * as THREE from 'three';

// the models' own dials are painted on, or their screens black (the amg one's
// shows a fixed P). from the seat every car gets a live OEM TFT cluster over
// them: sweeping RPM arc, progressive shift lights, gear badge, speed and live
// telemetry pods

export const CLUSTER = 'race-cluster';

type Screen = {
    // the middle of the model's screen in the car's frame, its height and
    // width in meters, and how far its face leans back from upright (radians)
    center: [number, number, number];
    size: [number, number];
    lean: number;
    // on the steering wheel, and turns with it
    onWheel?: boolean;
};

// measured from each model's own screen or dials, a hair in front of them and
// inside the hood's opening as the driver sees it. the crown has none, so it
// gets one on the plain dash behind its wheel, where the real car's is
export const SCREENS: Record<string, Screen> = {
    'amg-one': { center: [0.332, 0.412, 0.868], size: [0.25, 0.115], lean: 0.16 },
    'bmw-m8-competition-coupe': { center: [0.395, 0.56, 0.38], size: [0.26, 0.095], lean: 0.3 },
    'ferrari-sf90-stradale': { center: [0.342, 0.41, 0.9], size: [0.24, 0.1], lean: 0.25 },
    'lamborghini-aventador-s': { center: [0.37, 0.435, 0.885], size: [0.24, 0.08], lean: 0 },
    'lamborghini-huracan': { center: [0.359, 0.4, 0.944], size: [0.22, 0.075], lean: 0.42 },
    'mclaren-senna': { center: [0.317, 0.441, 1.03], size: [0.12, 0.034], lean: -0.2 },
    'toyota-crown-platinum': { center: [0.401, 0.768, 0.4], size: [0.115, 0.042], lean: 0.25 },
    'bmw-e92-m3': { center: [0.354, 0.529, 0.431], size: [0.225, 0.086], lean: 0.31 },
    'amg-c63-507': { center: [0.349, 0.571, 0.385], size: [0.31, 0.112], lean: 0.05 },
    'amg-c63s-coupe': { center: [0.344, 0.591, 0.39], size: [0.284, 0.092], lean: 0.28 },
    'amg-c43-coupe': { center: [0.344, 0.591, 0.362], size: [0.284, 0.092], lean: 0.28 },
    'bmw-f82-m4': { center: [0.349, 0.63, 0.441], size: [0.288, 0.107], lean: 0.24 },
    'bmw-f90-m5-competition': { center: [0.391, 0.632, 0.409], size: [0.304, 0.099], lean: 0.36 },
    'mercedes-gt63s-edition-one': { center: [0.376, 0.58, 0.423], size: [0.325, 0.151], lean: 0.23 },
    'ferrari-laferrari': { center: [0.323, 0.398, 1.01], size: [0.249, 0.082], lean: 0.06 },
    'mclaren-p1': { center: [0.317, 0.457, 0.952], size: [0.228, 0.08], lean: 0.16 },
    'porsche-918-spyder': { center: [0.335, 0.41, 0.868], size: [0.33, 0.118], lean: 0.5 },
    'bugatti-chiron-super-sport': { center: [0.391, 0.456, 0.994], size: [0.266, 0.113], lean: 0.32 },
    'koenigsegg-jesko': { center: [0.316, 0.448, 0.78], size: [0.131, 0.076], lean: 0.24 },
    'pagani-huayra': { center: [0.318, 0.411, 0.9], size: [0.222, 0.087], lean: 0.5 },
    'toyota-supra-mk4': { center: [0.339, 0.502, 0.276], size: [0.285, 0.094], lean: 0.19 },
    'aston-martin-valkyrie': {
        center: [0.2235, 0.301, 0.816],
        size: [0.1, 0.046],
        lean: 0.18,
        onWheel: true,
    },
};

export type ClusterTheme = {
    id: string;
    brand: string;
    accent: string;
    accentSoft: string;
    mid: string;
    redline: string;
    bgCenter: string;
    bgEdge: string;
    bezel: string;
    stripes?: readonly [string, string, string];
    hexBadge?: boolean;
    // a lit ring around a full round dial, in this color
    ring?: string;
    // brighter, larger small print
    label?: string;
};

export const CLUSTER_THEMES: Record<string, ClusterTheme> = {
    amg: {
        id: 'amg',
        brand: 'AMG · F1 HYBRID',
        accent: '#00d2be',
        accentSoft: 'rgba(0, 210, 190, 0.24)',
        mid: '#ffb020',
        redline: '#ff2b3a',
        bgCenter: '#111c21',
        bgEdge: '#070b0f',
        bezel: '#25323a',
    },
    mercedes: {
        id: 'mercedes',
        brand: 'MERCEDES-AMG',
        accent: '#dfe6ee',
        accentSoft: 'rgba(223, 230, 238, 0.2)',
        mid: '#ffb020',
        redline: '#e4002b',
        bgCenter: '#15181d',
        bgEdge: '#07080a',
        bezel: '#30353c',
    },
    // the facelift's screen in its supersport style, all electric blue
    supersport: {
        id: 'supersport',
        brand: 'MERCEDES-AMG',
        accent: '#21c8ff',
        accentSoft: 'rgba(33, 160, 255, 0.34)',
        mid: '#ffb020',
        redline: '#ff2b3a',
        bgCenter: '#08193c',
        bgEdge: '#01030a',
        bezel: '#12305e',
        ring: '#1794ff',
        label: '#d5ecff',
    },
    bugatti: {
        id: 'bugatti',
        brand: 'BUGATTI · W16',
        accent: '#4aa3ff',
        accentSoft: 'rgba(74, 163, 255, 0.24)',
        mid: '#ffb84d',
        redline: '#ff2b3a',
        bgCenter: '#0f1828',
        bgEdge: '#060910',
        bezel: '#2a3a55',
    },
    koenigsegg: {
        id: 'koenigsegg',
        brand: 'KOENIGSEGG',
        accent: '#ffc83d',
        accentSoft: 'rgba(255, 200, 61, 0.22)',
        mid: '#ff8a1f',
        redline: '#ff2a2a',
        bgCenter: '#14161a',
        bgEdge: '#07080a',
        bezel: '#34373d',
    },
    pagani: {
        id: 'pagani',
        brand: 'PAGANI · V12',
        accent: '#e8c48a',
        accentSoft: 'rgba(232, 196, 138, 0.22)',
        mid: '#ff9a3d',
        redline: '#ff3030',
        bgCenter: '#1b1611',
        bgEdge: '#090706',
        bezel: '#43372a',
    },
    aston: {
        id: 'aston',
        brand: 'ASTON MARTIN',
        accent: '#b8e62e',
        accentSoft: 'rgba(184, 230, 46, 0.22)',
        mid: '#ffb020',
        redline: '#ff2e3b',
        bgCenter: '#0e1c18',
        bgEdge: '#050a08',
        bezel: '#21382f',
    },
    ferrari: {
        id: 'ferrari',
        brand: 'FERRARI · RACE',
        accent: '#ffd000',
        accentSoft: 'rgba(255, 208, 0, 0.24)',
        mid: '#ff7b00',
        redline: '#ff1e1e',
        bgCenter: '#1c150d',
        bgEdge: '#090706',
        bezel: '#3b2e1e',
    },
    lamborghini: {
        id: 'lamborghini',
        brand: 'LAMBORGHINI · CORSA',
        accent: '#00e5ff',
        accentSoft: 'rgba(0, 229, 255, 0.22)',
        mid: '#ff8a00',
        redline: '#ff2a2a',
        bgCenter: '#18140f',
        bgEdge: '#080706',
        bezel: '#382e20',
        hexBadge: true,
    },
    bmw: {
        id: 'bmw',
        brand: 'BMW ///M',
        accent: '#38bdf8',
        accentSoft: 'rgba(56, 189, 248, 0.24)',
        mid: '#ffaa1d',
        redline: '#ff2e3b',
        bgCenter: '#101826',
        bgEdge: '#060910',
        bezel: '#243147',
        stripes: ['#1c69d4', '#00a3e0', '#e21c2a'],
    },
    mclaren: {
        id: 'mclaren',
        brand: 'McLAREN · TRACK',
        accent: '#ff8000',
        accentSoft: 'rgba(255, 128, 0, 0.26)',
        mid: '#ffbb33',
        redline: '#ff2424',
        bgCenter: '#1b140d',
        bgEdge: '#090706',
        bezel: '#3a2b1c',
    },
    porsche: {
        id: 'porsche',
        brand: 'PORSCHE · SPORT+',
        accent: '#ffaa1d',
        accentSoft: 'rgba(255, 170, 29, 0.24)',
        mid: '#ff6a00',
        redline: '#ff2929',
        bgCenter: '#171510',
        bgEdge: '#080807',
        bezel: '#322d22',
    },
    toyota: {
        id: 'toyota',
        brand: 'TOYOTA · GR',
        accent: '#e8edf5',
        accentSoft: 'rgba(232, 237, 245, 0.22)',
        mid: '#ff9500',
        redline: '#e60023',
        bgCenter: '#131821',
        bgEdge: '#07090e',
        bezel: '#2a3240',
    },
    default: {
        id: 'default',
        brand: 'TELEMETRY',
        accent: '#38bdf8',
        accentSoft: 'rgba(56, 189, 248, 0.24)',
        mid: '#ffb020',
        redline: '#ff2e3b',
        bgCenter: '#121822',
        bgEdge: '#070a0f',
        bezel: '#26303d',
    },
};

export const clusterTheme = (carId = ''): ClusterTheme => {
    const id = carId.toLowerCase();
    if (id.includes('amg-one')) return CLUSTER_THEMES.amg;
    if (id.includes('amg-c43')) return CLUSTER_THEMES.supersport;
    if (id.includes('amg') || id.includes('mercedes')) return CLUSTER_THEMES.mercedes;
    if (id.includes('bugatti')) return CLUSTER_THEMES.bugatti;
    if (id.includes('koenigsegg')) return CLUSTER_THEMES.koenigsegg;
    if (id.includes('pagani')) return CLUSTER_THEMES.pagani;
    if (id.includes('aston')) return CLUSTER_THEMES.aston;
    if (id.includes('ferrari')) return CLUSTER_THEMES.ferrari;
    if (id.includes('lamborghini')) return CLUSTER_THEMES.lamborghini;
    if (id.includes('bmw')) return CLUSTER_THEMES.bmw;
    if (id.includes('mclaren')) return CLUSTER_THEMES.mclaren;
    if (id.includes('porsche')) return CLUSTER_THEMES.porsche;
    if (id.includes('toyota')) return CLUSTER_THEMES.toyota;
    return CLUSTER_THEMES.default;
};

export type ClusterState = {
    speedKph: number;
    gear: number;
    rpm: number;
    redlineRpm: number;
    maxRpm: number;
    carId?: string;
    throttle?: number;
    brake?: number;
    track?: 'ring' | 'drift';
    absEnabled?: boolean;
    tcEnabled?: boolean;
    absActive?: boolean;
    tcActive?: boolean;
    driftMode?: boolean;
    lapTimeMs?: number;
    lapRunning?: boolean;
    bestLapMs?: number;
    driftScore?: number;
    driftChain?: number;
    driftMultiplier?: number;
    boost?: number;
    limiter?: boolean;
    inGarage?: boolean;
};

const BARS = 40;
const SHIFT_LEDS = 15;
const HEIGHT = 320;
// ~30 Hz cadence keeps the cluster silky smooth without hammering GPU uploads
const REDRAW_MS = 33;
const STRIP_ASPECT = 3.15;

// the telemetry pods beside the arc take what it leaves of the width. a
// screen too narrow for readable ones (the jesko's) shows the dial alone
const podWidth = (width: number, height: number) => {
    const free = width * 0.5 - height * 0.425 - 38;
    return free < 138 ? 0 : free;
};

// most dials are a wide half arc, a ringed one goes most of the way around
const dialShape = (width: number, height: number, theme: ClusterTheme) =>
    theme.ring
        ? { cx: width * 0.5, cy: height * 0.57, r: height * 0.33, startA: Math.PI * 0.78, endA: Math.PI * 2.22 }
        : { cx: width * 0.5, cy: height * 0.65, r: height * 0.425, startA: Math.PI * 0.96, endA: Math.PI * 2.04 };

// what the screen shows, so an unchanged one is not drawn or uploaded again
export const clusterText = ({ speedKph, gear, rpm, redlineRpm, maxRpm }: ClusterState) => {
    const top = Math.max(1, maxRpm, redlineRpm);
    return {
        speed: String(Math.round(Math.max(0, speedKph))),
        gear: gear < 0 ? 'R' : gear === 0 ? 'N' : String(gear),
        lit: Math.round(THREE.MathUtils.clamp(rpm / top, 0, 1) * BARS),
        red: Math.floor((redlineRpm / top) * BARS),
    };
};

const formatClusterLap = (ms: number) => {
    if (!(ms > 0)) return '--:--.--';
    const minutes = Math.floor(ms / 60000);
    const seconds = Math.floor((ms % 60000) / 1000);
    const hundredths = Math.floor((ms % 1000) / 10);
    return `${minutes}:${String(seconds).padStart(2, '0')}.${String(hundredths).padStart(2, '0')}`;
};

export type ClusterTelemetry = {
    speed: string;
    gear: string;
    rpm: number;
    rpmNorm: number;
    redNorm: number;
    shiftLit: number;
    shiftFlash: boolean;
    throttlePct: number;
    brakePct: number;
    modeLabel: string;
    absOn: boolean;
    tcOn: boolean;
    absHot: boolean;
    tcHot: boolean;
    rightTitle: string;
    rightPrimary: string;
    rightSubLabel: string;
    rightSecondary: string;
    ersPct: number;
    tempC: number;
};

export const clusterTelemetry = (state: ClusterState): ClusterTelemetry => {
    const { speed, gear } = clusterText(state);
    const top = Math.max(1, state.maxRpm, state.redlineRpm);
    const rpm = Math.max(0, Math.round(state.rpm / 25) * 25);
    const rpmNorm = THREE.MathUtils.clamp(state.rpm / top, 0, 1);
    const redNorm = THREE.MathUtils.clamp(state.redlineRpm / top, 0.5, 1);
    const shiftStart = state.redlineRpm * 0.7;
    const shiftSpan = Math.max(1, state.redlineRpm * 0.99 - shiftStart);
    const shiftRatio = THREE.MathUtils.clamp((state.rpm - shiftStart) / shiftSpan, 0, 1);
    const shiftLit = Math.round(shiftRatio * SHIFT_LEDS);
    const shiftFlash = Boolean(state.limiter) || state.rpm >= state.redlineRpm * 0.975;
    const throttlePct = Math.round(THREE.MathUtils.clamp(state.throttle ?? 0, 0, 1) * 100);
    const brakePct = Math.round(THREE.MathUtils.clamp(state.brake ?? 0, 0, 1) * 100);

    const modeLabel = state.inGarage
        ? 'STUDIO'
        : state.track === 'drift'
          ? 'DRIFT'
          : state.driftMode
            ? 'SPORT'
            : 'RACE';

    const ersSource =
        typeof state.boost === 'number'
            ? state.boost
            : THREE.MathUtils.clamp(throttlePct * 0.0065 + rpmNorm * 0.45, 0.08, 1);
    const ersPct = Math.round(THREE.MathUtils.clamp(ersSource, 0, 1) * 100);
    const tempC = Math.round(86 + rpmNorm * 12 + Math.min(8, Math.max(0, state.speedKph) * 0.025));

    if (state.track === 'drift') {
        const total = Math.round(Math.max(0, state.driftScore ?? 0));
        const chain = Math.round(Math.max(0, state.driftChain ?? 0));
        const mult = state.driftMultiplier ?? 1;
        return {
            speed,
            gear,
            rpm,
            rpmNorm,
            redNorm,
            shiftLit,
            shiftFlash,
            throttlePct,
            brakePct,
            modeLabel,
            absOn: state.absEnabled !== false,
            tcOn: Boolean(state.tcEnabled),
            absHot: Boolean(state.absActive),
            tcHot: Boolean(state.tcActive),
            rightTitle: 'DRIFT PTS',
            rightPrimary: total.toLocaleString('en-US'),
            rightSubLabel: 'CHAIN',
            rightSecondary: chain > 0 ? `+${chain} x${mult.toFixed(1)}` : 'READY',
            ersPct,
            tempC,
        };
    }

    return {
        speed,
        gear,
        rpm,
        rpmNorm,
        redNorm,
        shiftLit,
        shiftFlash,
        throttlePct,
        brakePct,
        modeLabel,
        absOn: state.absEnabled !== false,
        tcOn: state.tcEnabled !== false,
        absHot: Boolean(state.absActive),
        tcHot: Boolean(state.tcActive),
        rightTitle: 'LAP TIME',
        rightPrimary: state.lapRunning ? formatClusterLap(state.lapTimeMs ?? 0) : '--:--.--',
        rightSubLabel: 'BEST',
        rightSecondary: formatClusterLap(state.bestLapMs ?? 0),
        ersPct,
        tempC,
    };
};

const FONT = '"Segoe UI", -apple-system, Roboto, Helvetica, Arial, sans-serif';
const font = (weight: number, size: number) => `${weight} ${size}px ${FONT}`;

const roundedRect = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    r: number
) => {
    const rad = Math.min(r, w / 2, h / 2);
    ctx.beginPath();
    ctx.moveTo(x + rad, y);
    ctx.lineTo(x + w - rad, y);
    ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
    ctx.lineTo(x + w, y + h - rad);
    ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
    ctx.lineTo(x + rad, y + h);
    ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
    ctx.lineTo(x, y + rad);
    ctx.quadraticCurveTo(x, y, x + rad, y);
    ctx.closePath();
};

const hexBadgePath = (
    ctx: CanvasRenderingContext2D,
    cx: number,
    cy: number,
    hw: number,
    hh: number,
    cut: number
) => {
    ctx.beginPath();
    ctx.moveTo(cx - hw + cut, cy - hh);
    ctx.lineTo(cx + hw - cut, cy - hh);
    ctx.lineTo(cx + hw, cy - hh + cut);
    ctx.lineTo(cx + hw, cy + hh - cut);
    ctx.lineTo(cx + hw - cut, cy + hh);
    ctx.lineTo(cx - hw + cut, cy + hh);
    ctx.lineTo(cx - hw, cy + hh - cut);
    ctx.lineTo(cx - hw, cy - hh + cut);
    ctx.closePath();
};

const pill = (
    ctx: CanvasRenderingContext2D,
    x: number,
    y: number,
    w: number,
    h: number,
    label: string,
    fill: string,
    border: string,
    textColor: string,
    size = 13
) => {
    roundedRect(ctx, x, y, w, h, 5);
    ctx.fillStyle = fill;
    ctx.fill();
    ctx.strokeStyle = border;
    ctx.lineWidth = 1.25;
    ctx.stroke();
    ctx.fillStyle = textColor;
    ctx.font = font(700, size);
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(label, x + w / 2, y + h / 2 + 0.5);
};

// a flat screen with rounded corners, the picture across all of it
const panel = (w: number, h: number) => {
    const x = w / 2;
    const y = h / 2;
    const r = h * 0.08;
    const outline = new THREE.Shape();
    outline.moveTo(-x + r, -y);
    outline.lineTo(x - r, -y).quadraticCurveTo(x, -y, x, -y + r);
    outline.lineTo(x, y - r).quadraticCurveTo(x, y, x - r, y);
    outline.lineTo(-x + r, y).quadraticCurveTo(-x, y, -x, y - r);
    outline.lineTo(-x, -y + r).quadraticCurveTo(-x, -y, -x + r, -y);
    const geometry = new THREE.ShapeGeometry(outline, 5);
    const uv = geometry.getAttribute('uv');
    for (let i = 0; i < uv.count; i++) uv.setXY(i, uv.getX(i) / w + 0.5, uv.getY(i) / h + 0.5);
    return geometry;
};

export default class ClusterReadout {
    canvas: HTMLCanvasElement;
    bgCanvas: HTMLCanvasElement;
    texture: THREE.CanvasTexture;
    material: THREE.MeshBasicMaterial;
    carId = '';
    bgKey = '';
    shown = '';
    drawnAt = 0;

    constructor() {
        this.canvas = document.createElement('canvas');
        this.bgCanvas = document.createElement('canvas');
        this.texture = this.createTexture();
        this.material = new THREE.MeshBasicMaterial({
            name: CLUSTER,
            map: this.texture,
            toneMapped: false,
            fog: false,
        });
    }

    createTexture() {
        const texture = new THREE.CanvasTexture(this.canvas);
        texture.colorSpace = THREE.SRGBColorSpace;
        texture.anisotropy = 8;
        return texture;
    }

    // puts the car's screen on its model, hidden until the driver sits down.
    // the model stands in the car's frame, not yet in a scene
    addTo(model: THREE.Object3D, carId: string, steering: THREE.Object3D | null) {
        const screen = SCREENS[carId];
        if (!screen) return;
        const mesh = new THREE.Mesh(panel(...screen.size), this.material);
        mesh.name = CLUSTER;
        mesh.visible = false;
        mesh.position.fromArray(screen.center);
        // a plane faces +z, the driver is behind it
        mesh.rotation.set(-screen.lean, Math.PI, 0, 'YXZ');
        mesh.updateMatrixWorld(true);
        model.updateMatrixWorld(true);
        ((screen.onWheel && steering) || model).attach(mesh);
    }

    // the canvas takes the shape of the car's screen. a texture can't change
    // size once it's on the gpu, so it goes and comes back
    fit(carId: string, redlineRpm = 8000, maxRpm = 9000) {
        const screen = SCREENS[carId];
        if (!screen) return;
        this.carId = carId;
        const width = Math.round((HEIGHT * screen.size[0]) / screen.size[1]);
        this.shown = '';
        if (this.canvas.width !== width || this.canvas.height !== HEIGHT) {
            this.canvas.width = width;
            this.canvas.height = HEIGHT;
            this.bgCanvas.width = width;
            this.bgCanvas.height = HEIGHT;
            this.texture.dispose();
        }
        this.ensureBackground(carId, redlineRpm, maxRpm);
    }

    ensureBackground(carId: string, redlineRpm: number, maxRpm: number) {
        const width = this.canvas.width;
        const height = this.canvas.height;
        if (!width || !height) return;
        const top = Math.max(1000, maxRpm, redlineRpm);
        const key = `${carId}|${width}x${height}|${Math.round(redlineRpm)}|${Math.round(top)}`;
        if (key === this.bgKey) return;
        this.bgKey = key;
        if (this.bgCanvas.width !== width || this.bgCanvas.height !== height) {
            this.bgCanvas.width = width;
            this.bgCanvas.height = height;
        }
        // kept off the gpu: a texture reads it straight from memory, and the
        // screen's canvas is drawn from this one
        const ctx = this.bgCanvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        const theme = clusterTheme(carId);
        const strip = width / height >= STRIP_ASPECT;

        // recessed gunmetal / carbon gradient (never flat black)
        const bg = ctx.createRadialGradient(
            width * 0.5,
            height * 0.45,
            height * 0.08,
            width * 0.5,
            height * 0.5,
            width * 0.62
        );
        bg.addColorStop(0, theme.bgCenter);
        bg.addColorStop(1, theme.bgEdge);
        ctx.fillStyle = bg;
        ctx.fillRect(0, 0, width, height);

        // subtle carbon micro-weave texture
        ctx.save();
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.022)';
        ctx.lineWidth = 1;
        ctx.beginPath();
        for (let x = -height; x < width + height; x += 10) {
            ctx.moveTo(x, 0);
            ctx.lineTo(x + height, height);
        }
        ctx.stroke();
        ctx.restore();

        // machined outer bezel & recessed visor frame
        roundedRect(ctx, 4, 4, width - 8, height - 8, 16);
        ctx.strokeStyle = theme.bezel;
        ctx.lineWidth = 3;
        ctx.stroke();
        roundedRect(ctx, 8, 8, width - 16, height - 16, 13);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.11)';
        ctx.lineWidth = 1;
        ctx.stroke();

        // subtle top visor anti-glare reflection
        const sheen = ctx.createLinearGradient(0, 8, 0, height * 0.34);
        sheen.addColorStop(0, 'rgba(255, 255, 255, 0.075)');
        sheen.addColorStop(1, 'rgba(255, 255, 255, 0)');
        roundedRect(ctx, 9, 9, width - 18, height * 0.32, 12);
        ctx.fillStyle = sheen;
        ctx.fill();

        // subtle accent pinstripe at bottom edge
        ctx.fillStyle = theme.accentSoft;
        ctx.fillRect(width * 0.24, height - 11, width * 0.52, 2);

        if (strip) {
            this.drawStripStatic(ctx, width, height, theme, redlineRpm, top);
        } else {
            this.drawArcStatic(ctx, width, height, theme, redlineRpm, top);
        }
    }

    drawArcStatic(
        ctx: CanvasRenderingContext2D,
        width: number,
        height: number,
        theme: ClusterTheme,
        redlineRpm: number,
        top: number
    ) {
        const { cx, cy, r, startA, endA } = dialShape(width, height, theme);
        const sweep = endA - startA;
        const redA = startA + sweep * THREE.MathUtils.clamp(redlineRpm / top, 0.5, 1);

        // recessed left & right telemetry pods
        const podW = podWidth(width, height);
        const podY = 56;
        const podH = height - 76;
        const leftX = 18;
        const rightX = width - 18 - podW;
        for (const px of podW ? [leftX, rightX] : []) {
            roundedRect(ctx, px, podY, podW, podH, 10);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.028)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.08)';
            ctx.lineWidth = 1;
            ctx.stroke();
            // corner accent ticks
            ctx.fillStyle = theme.accent;
            ctx.fillRect(px + 10, podY, 24, 2);
        }

        // the supersport dial: a dark blue face inside a ring of light
        if (theme.ring) {
            const rim = r + 17;
            const face = ctx.createRadialGradient(cx, cy, r * 0.3, cx, cy, rim);
            face.addColorStop(0, '#01040b');
            face.addColorStop(0.72, '#041029');
            face.addColorStop(1, '#0b3a86');
            ctx.beginPath();
            ctx.arc(cx, cy, rim, 0, Math.PI * 2);
            ctx.fillStyle = face;
            ctx.fill();
            for (const [lineWidth, alpha, color] of [
                [24, 0.14, theme.ring],
                [15, 0.26, theme.ring],
                [8, 1, theme.ring],
                [2.5, 1, '#c9f4ff'],
            ] as const) {
                ctx.beginPath();
                ctx.arc(cx, cy, rim, 0, Math.PI * 2);
                ctx.strokeStyle = color;
                ctx.globalAlpha = alpha;
                ctx.lineWidth = lineWidth;
                ctx.stroke();
            }
            ctx.globalAlpha = 1;
        }

        // inner faint motorsport concentric ring
        ctx.beginPath();
        ctx.arc(cx, cy, r - 24, startA, endA);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.07)';
        ctx.lineWidth = 1.25;
        ctx.stroke();

        // base unlit tachometer track
        ctx.beginPath();
        ctx.arc(cx, cy, r, startA, endA);
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.lineWidth = 18;
        ctx.lineCap = 'butt';
        ctx.stroke();

        // unlit redline zone backdrop
        ctx.beginPath();
        ctx.arc(cx, cy, r, redA, endA);
        ctx.strokeStyle = 'rgba(255, 45, 58, 0.28)';
        ctx.lineWidth = 18;
        ctx.stroke();

        // graduated major/minor RPM ticks & numbers
        const maxK = Math.ceil(top / 1000);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        for (let half = 0; half <= maxK * 2; half++) {
            const rpmVal = half * 500;
            if (rpmVal > top + 1) break;
            const frac = rpmVal / top;
            const a = startA + sweep * frac;
            const major = half % 2 === 0;
            const hot = rpmVal >= redlineRpm;
            const r0 = r + (major ? 10 : 9);
            const r1 = r - (major ? 13 : 6);
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0);
            ctx.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
            ctx.strokeStyle = hot
                ? 'rgba(255, 65, 72, 0.9)'
                : major
                  ? theme.ring
                      ? '#ffffff'
                      : 'rgba(236, 243, 252, 0.78)'
                  : 'rgba(236, 243, 252, 0.28)';
            ctx.lineWidth = major ? 2.2 : 1.2;
            ctx.stroke();

            if (major && (maxK <= 10 || (half / 2) % 2 === 0 || rpmVal >= redlineRpm)) {
                const rl = r - 29;
                const size = maxK > 10 ? 13 : 14;
                ctx.font = font(700, theme.ring ? 18 : size);
                ctx.fillStyle = hot ? '#ff4d57' : theme.ring ? '#ffffff' : 'rgba(218, 228, 240, 0.75)';
                ctx.fillText(String(half / 2), cx + Math.cos(a) * rl, cy + Math.sin(a) * rl);
            }
        }

        // subtle brand signature in bottom center
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        if (theme.stripes) {
            const sx = cx - 64;
            const sy = height - 24;
            theme.stripes.forEach((col, i) => {
                ctx.fillStyle = col;
                ctx.beginPath();
                ctx.moveTo(sx + i * 7, sy + 5);
                ctx.lineTo(sx + i * 7 + 4, sy - 5);
                ctx.lineTo(sx + i * 7 + 9, sy - 5);
                ctx.lineTo(sx + i * 7 + 5, sy + 5);
                ctx.closePath();
                ctx.fill();
            });
            ctx.font = font(700, 12);
            ctx.fillStyle = 'rgba(220, 232, 248, 0.65)';
            ctx.fillText(theme.brand, cx + 10, height - 24);
        } else if (theme.ring) {
            // in the gap under the dial's scale, like the real one
            ctx.font = `italic ${font(800, 19)}`;
            ctx.fillStyle = '#ffffff';
            ctx.fillText('AMG', cx, cy + 89);
        } else {
            ctx.font = font(700, 11);
            ctx.fillStyle = 'rgba(220, 232, 248, 0.56)';
            ctx.fillText(theme.brand, cx, height - 24);
        }
    }

    drawStripStatic(
        ctx: CanvasRenderingContext2D,
        width: number,
        height: number,
        theme: ClusterTheme,
        redlineRpm: number,
        top: number
    ) {
        // ultra-wide folding motorsport display (McLaren Senna style)
        const barX = 28;
        const barW = width - 56;
        const barY = 54;
        const barH = 38;
        roundedRect(ctx, barX, barY, barW, barH, 8);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.06)';
        ctx.fill();

        const redX = barX + barW * THREE.MathUtils.clamp(redlineRpm / top, 0.5, 1);
        ctx.fillStyle = 'rgba(255, 42, 42, 0.24)';
        ctx.fillRect(redX, barY, barX + barW - redX, barH);

        const maxK = Math.ceil(top / 1000);
        ctx.textAlign = 'center';
        ctx.textBaseline = 'top';
        ctx.font = font(700, 14);
        for (let k = 0; k <= maxK; k++) {
            const rpmVal = k * 1000;
            if (rpmVal > top + 1) break;
            const x = barX + (rpmVal / top) * barW;
            const hot = rpmVal >= redlineRpm;
            ctx.fillStyle = hot ? '#ff4d57' : 'rgba(220, 230, 242, 0.72)';
            ctx.fillRect(x - 1, barY + barH, 2, 7);
            ctx.fillText(String(k), x, barY + barH + 9);
        }

        // three lower pod panels
        const podY = 128;
        const podH = height - 150;
        const sideW = Math.round(width * 0.28);
        for (const [x, w] of [
            [24, sideW],
            [width - 24 - sideW, sideW],
        ] as const) {
            roundedRect(ctx, x, podY, w, podH, 10);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.03)';
            ctx.fill();
            ctx.strokeStyle = 'rgba(255, 255, 255, 0.09)';
            ctx.lineWidth = 1;
            ctx.stroke();
        }

        ctx.font = font(700, 13);
        ctx.fillStyle = 'rgba(225, 234, 246, 0.58)';
        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.fillText(theme.brand, width * 0.5, height - 22);
    }

    drawShiftLeds(
        ctx: CanvasRenderingContext2D,
        width: number,
        theme: ClusterTheme,
        lit: number,
        flash: boolean
    ) {
        const span = Math.min(width - 64, 420);
        const startX = (width - span) * 0.5;
        const gap = 5;
        const ledW = (span - gap * (SHIFT_LEDS - 1)) / SHIFT_LEDS;
        const ledH = 12;
        const y = 18;
        for (let i = 0; i < SHIFT_LEDS; i++) {
            const x = startX + i * (ledW + gap);
            const active = i < lit;
            const zone = i / (SHIFT_LEDS - 1);
            const onColor =
                flash
                    ? i % 2 === 0
                        ? '#ff2a38'
                        : '#38e8ff'
                    : zone < 0.45
                      ? theme.accent
                      : zone < 0.78
                        ? theme.mid
                        : theme.redline;
            roundedRect(ctx, x, y, ledW, ledH, 4);
            ctx.fillStyle = active ? onColor : 'rgba(255, 255, 255, 0.09)';
            ctx.fill();
            if (active) {
                // lightweight halo glow without slow canvas shadowBlur
                roundedRect(ctx, x - 2, y - 2, ledW + 4, ledH + 4, 6);
                ctx.fillStyle = onColor;
                ctx.globalAlpha = 0.24;
                ctx.fill();
                ctx.globalAlpha = 1;
            }
        }
    }

    drawLeftPod(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        w: number,
        h: number,
        theme: ClusterTheme,
        t: ClusterTelemetry
    ) {
        const pad = 12;
        const innerW = w - pad * 2;
        // throttle & brake bar graphs
        const barH = 11;
        const drawBar = (label: string, pct: number, color: string, by: number) => {
            ctx.font = font(700, theme.label ? 13 : 11);
            ctx.fillStyle = theme.label ?? 'rgba(205, 218, 234, 0.68)';
            ctx.textAlign = 'left';
            ctx.textBaseline = 'alphabetic';
            ctx.fillText(label, x + pad, by - 4);
            ctx.textAlign = 'right';
            ctx.fillStyle = pct > 2 ? '#ffffff' : (theme.label ?? 'rgba(205, 218, 234, 0.5)');
            ctx.fillText(`${pct}%`, x + w - pad, by - 4);

            roundedRect(ctx, x + pad, by, innerW, barH, 4);
            ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
            ctx.fill();
            if (pct > 0) {
                const fillW = Math.max(6, (innerW * pct) / 100);
                roundedRect(ctx, x + pad, by, fillW, barH, 4);
                ctx.fillStyle = color;
                ctx.fill();
            }
        };

        drawBar('THR', t.throttlePct, theme.accent, y + 28);
        drawBar('BRK', t.brakePct, '#ff3b30', y + 66);

        // divider hairline
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fillRect(x + pad, y + 96, innerW, 1);

        // Drive Mode Pill
        const modeY = y + 108;
        pill(
            ctx,
            x + pad,
            modeY,
            innerW,
            30,
            t.modeLabel,
            theme.accentSoft,
            theme.accent,
            '#ffffff',
            theme.label ? 15 : 13
        );

        // TC & ABS indicator pills
        const chipY = Math.min(y + h - 38, modeY + 42);
        const chipGap = 8;
        const chipW = (innerW - chipGap) / 2;
        pill(
            ctx,
            x + pad,
            chipY,
            chipW,
            26,
            'TC',
            t.tcHot
                ? 'rgba(255, 176, 32, 0.35)'
                : t.tcOn
                  ? 'rgba(255, 255, 255, 0.11)'
                  : 'rgba(255, 255, 255, 0.03)',
            t.tcHot ? '#ffb020' : t.tcOn ? 'rgba(255, 255, 255, 0.38)' : 'rgba(255, 255, 255, 0.1)',
            t.tcHot ? '#ffd27a' : t.tcOn ? '#ffffff' : 'rgba(255, 255, 255, 0.32)',
            12
        );
        pill(
            ctx,
            x + pad + chipW + chipGap,
            chipY,
            chipW,
            26,
            'ABS',
            t.absHot
                ? 'rgba(255, 59, 48, 0.35)'
                : t.absOn
                  ? 'rgba(255, 255, 255, 0.11)'
                  : 'rgba(255, 255, 255, 0.03)',
            t.absHot ? '#ff3b30' : t.absOn ? 'rgba(255, 255, 255, 0.38)' : 'rgba(255, 255, 255, 0.1)',
            t.absHot ? '#ff8e88' : t.absOn ? '#ffffff' : 'rgba(255, 255, 255, 0.32)',
            12
        );
    }

    drawRightPod(
        ctx: CanvasRenderingContext2D,
        x: number,
        y: number,
        w: number,
        h: number,
        theme: ClusterTheme,
        t: ClusterTelemetry
    ) {
        const pad = 12;
        const innerW = w - pad * 2;
        const small = theme.label ? 13 : 11;
        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(700, small);
        ctx.fillStyle = theme.accent;
        ctx.fillText(t.rightTitle, x + pad, y + 24);

        ctx.font = font(700, w > 180 ? (theme.label ? 27 : 24) : 20);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(t.rightPrimary, x + pad, y + 52);

        ctx.font = font(600, small);
        ctx.fillStyle = theme.label ?? 'rgba(200, 214, 232, 0.58)';
        ctx.fillText(t.rightSubLabel, x + pad, y + 76);
        ctx.textAlign = 'right';
        ctx.fillStyle = theme.label ? '#ffffff' : 'rgba(235, 242, 252, 0.88)';
        ctx.font = font(700, theme.label ? 15 : 13);
        ctx.fillText(t.rightSecondary, x + w - pad, y + 76);

        // divider hairline
        ctx.fillStyle = 'rgba(255, 255, 255, 0.08)';
        ctx.fillRect(x + pad, y + 92, innerW, 1);

        // ERS / Boost power bar
        const ersY = y + 116;
        ctx.textAlign = 'left';
        ctx.font = font(700, small);
        ctx.fillStyle = theme.label ?? 'rgba(205, 218, 234, 0.68)';
        ctx.fillText('POWER', x + pad, ersY - 5);
        ctx.textAlign = 'right';
        ctx.fillStyle = theme.accent;
        ctx.fillText(`${t.ersPct}%`, x + w - pad, ersY - 5);

        roundedRect(ctx, x + pad, ersY, innerW, 11, 4);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.09)';
        ctx.fill();
        if (t.ersPct > 0) {
            roundedRect(ctx, x + pad, ersY, Math.max(6, (innerW * t.ersPct) / 100), 11, 4);
            ctx.fillStyle = t.ersPct > 82 ? theme.mid : theme.accent;
            ctx.fill();
        }

        // Engine / Tire thermal indicator pill
        const tempY = Math.min(y + h - 38, ersY + 32);
        const hot = t.tempC >= 100;
        roundedRect(ctx, x + pad, tempY, innerW, 26, 6);
        ctx.fillStyle = 'rgba(255, 255, 255, 0.05)';
        ctx.fill();
        ctx.strokeStyle = hot ? 'rgba(255, 149, 0, 0.5)' : 'rgba(255, 255, 255, 0.1)';
        ctx.lineWidth = 1;
        ctx.stroke();

        ctx.textAlign = 'left';
        ctx.textBaseline = 'middle';
        ctx.font = font(700, small);
        ctx.fillStyle = theme.label ?? 'rgba(200, 214, 232, 0.65)';
        ctx.fillText('TEMP', x + pad + 8, tempY + 13.5);
        ctx.textAlign = 'right';
        ctx.font = font(700, theme.label ? 15 : 13);
        ctx.fillStyle = hot ? '#ffb020' : '#d8f3ee';
        ctx.fillText(`${t.tempC}°C`, x + w - pad - 8, tempY + 13.5);
    }

    update(state: ClusterState) {
        const carId = state.carId || this.carId;
        const t = clusterTelemetry(state);
        // a running lap's hundredths change on every frame, and alone they
        // aren't worth drawing and uploading the screen again
        const primary = state.track === 'drift' ? t.rightPrimary : t.rightPrimary.slice(0, -1);
        const key = `${carId}|${t.speed}|${t.gear}|${Math.round(t.rpmNorm * 120)}|${t.shiftLit}|${t.shiftFlash ? 1 : 0}|${t.throttlePct >> 2}|${t.brakePct >> 2}|${t.modeLabel}|${t.absOn ? 1 : 0}${t.tcOn ? 1 : 0}${t.absHot ? 1 : 0}${t.tcHot ? 1 : 0}|${primary}|${t.rightSecondary}|${t.ersPct >> 2}|${t.tempC}`;
        const now = performance.now();
        if (key === this.shown || (this.shown && now - this.drawnAt < REDRAW_MS)) return;
        this.shown = key;
        this.drawnAt = now;

        const { width, height } = this.canvas;
        if (!width || !height) return;
        this.ensureBackground(carId, state.redlineRpm, state.maxRpm);

        const ctx = this.canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) return;
        const theme = clusterTheme(carId);

        // blit cached static bezel, carbon texture & dial scale in one fast copy
        ctx.drawImage(this.bgCanvas, 0, 0);

        // progressive top shift-light LEDs
        this.drawShiftLeds(ctx, width, theme, t.shiftLit, t.shiftFlash);

        const strip = width / height >= STRIP_ASPECT;
        if (strip) {
            this.drawStripDynamic(ctx, width, height, theme, t);
        } else {
            this.drawArcDynamic(ctx, width, height, theme, t);
        }
        this.texture.needsUpdate = true;
    }

    drawArcDynamic(
        ctx: CanvasRenderingContext2D,
        width: number,
        height: number,
        theme: ClusterTheme,
        t: ClusterTelemetry
    ) {
        const { cx, cy, r, startA, endA } = dialShape(width, height, theme);
        const sweep = endA - startA;
        const curA = startA + sweep * t.rpmNorm;
        const midA = startA + sweep * Math.min(t.redNorm, 0.78);
        const redA = startA + sweep * t.redNorm;

        // smooth color-ramping glowing tachometer sweep
        if (t.rpmNorm > 0.005) {
            const drawArcSeg = (a0: number, a1: number, color: string) => {
                if (a1 <= a0) return;
                ctx.beginPath();
                ctx.arc(cx, cy, r, a0, a1);
                ctx.strokeStyle = color;
                ctx.globalAlpha = 0.24;
                ctx.lineWidth = 26;
                ctx.stroke();

                ctx.beginPath();
                ctx.arc(cx, cy, r, a0, a1);
                ctx.strokeStyle = color;
                ctx.globalAlpha = 1;
                ctx.lineWidth = 14;
                ctx.stroke();
            };
            drawArcSeg(startA, Math.min(curA, midA), theme.accent);
            if (curA > midA) drawArcSeg(midA, Math.min(curA, redA), theme.mid);
            if (curA > redA) drawArcSeg(redA, curA, theme.redline);

            // crisp luminous needle tip marker
            ctx.beginPath();
            ctx.moveTo(cx + Math.cos(curA) * (r - 12), cy + Math.sin(curA) * (r - 12));
            ctx.lineTo(cx + Math.cos(curA) * (r + 12), cy + Math.sin(curA) * (r + 12));
            ctx.strokeStyle = '#ffffff';
            ctx.lineWidth = 3.5;
            ctx.stroke();
        }

        // central motorsport gear badge
        const badgeY = cy - (theme.ring ? 38 : 42);
        const hot = t.rpmNorm >= t.redNorm * 0.96;
        if (theme.hexBadge) {
            hexBadgePath(ctx, cx, badgeY, 34, 30, 10);
        } else if (theme.ring) {
            roundedRect(ctx, cx - 23, badgeY - 21, 46, 42, 9);
        } else {
            roundedRect(ctx, cx - 32, badgeY - 29, 64, 58, 10);
        }
        ctx.fillStyle = hot ? 'rgba(255, 43, 58, 0.26)' : 'rgba(255, 255, 255, 0.06)';
        ctx.fill();
        ctx.strokeStyle = hot ? theme.redline : theme.accent;
        ctx.lineWidth = 2;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = font(800, theme.ring ? 34 : 44);
        ctx.fillStyle = hot ? theme.redline : '#ffffff';
        ctx.fillText(t.gear, cx, badgeY + 2);

        // large crisp digital speed + KM/H unit
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(800, theme.ring ? 54 : 64);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(t.speed, cx, cy + (theme.ring ? 32 : 52));

        ctx.fillStyle = theme.label ?? 'rgba(202, 218, 236, 0.86)';
        if (theme.ring) {
            ctx.font = font(700, 14);
            ctx.fillText('KM/H', cx, cy + 49);
            ctx.fillText(t.rpm.toLocaleString('en-US'), cx, cy + 66);
        } else {
            ctx.font = font(700, 15);
            ctx.fillText(`KM/H · ${t.rpm.toLocaleString('en-US')} RPM`, cx, cy + 74);
        }

        // live left & right telemetry pods
        const podW = podWidth(width, height);
        if (!podW) return;
        const podY = 56;
        const podH = height - 76;
        this.drawLeftPod(ctx, 18, podY, podW, podH, theme, t);
        this.drawRightPod(ctx, width - 18 - podW, podY, podW, podH, theme, t);
    }

    drawStripDynamic(
        ctx: CanvasRenderingContext2D,
        width: number,
        height: number,
        theme: ClusterTheme,
        t: ClusterTelemetry
    ) {
        const barX = 28;
        const barW = width - 56;
        const barY = 54;
        const barH = 38;
        const segs = 48;
        const gap = 3;
        const segW = (barW - gap * (segs - 1)) / segs;
        const lit = Math.round(t.rpmNorm * segs);
        const midSeg = Math.floor(Math.min(t.redNorm, 0.78) * segs);
        const redSeg = Math.floor(t.redNorm * segs);
        for (let i = 0; i < lit; i++) {
            const col = i >= redSeg ? theme.redline : i >= midSeg ? theme.mid : theme.accent;
            ctx.fillStyle = col;
            ctx.fillRect(barX + i * (segW + gap), barY + 3, segW, barH - 6);
        }

        const podY = 128;
        const podH = height - 150;
        const sideW = Math.round(width * 0.28);
        this.drawLeftPod(ctx, 24, podY, sideW, podH, theme, t);
        this.drawRightPod(ctx, width - 24 - sideW, podY, sideW, podH, theme, t);

        // center hero gear + speed
        const cx = width * 0.5;
        const cy = podY + podH * 0.48;
        const hot = t.rpmNorm >= t.redNorm * 0.96;
        roundedRect(ctx, cx - 168, cy - 48, 86, 92, 12);
        ctx.fillStyle = hot ? 'rgba(255, 43, 58, 0.28)' : 'rgba(255, 255, 255, 0.07)';
        ctx.fill();
        ctx.strokeStyle = hot ? theme.redline : theme.accent;
        ctx.lineWidth = 2.5;
        ctx.stroke();

        ctx.textAlign = 'center';
        ctx.textBaseline = 'middle';
        ctx.font = font(800, 64);
        ctx.fillStyle = hot ? theme.redline : '#ffffff';
        ctx.fillText(t.gear, cx - 125, cy + 2);

        ctx.textAlign = 'left';
        ctx.textBaseline = 'alphabetic';
        ctx.font = font(800, 92);
        ctx.fillStyle = '#ffffff';
        ctx.fillText(t.speed, cx - 58, cy + 26);

        ctx.font = font(700, 16);
        ctx.fillStyle = 'rgba(178, 195, 214, 0.78)';
        ctx.fillText(`KM/H · ${t.rpm.toLocaleString('en-US')} RPM`, cx - 56, cy + 52);
    }
}

