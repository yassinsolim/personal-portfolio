import * as THREE from 'three';

// some models leave the driver's screen black (or, on the amg one, painted
// with a fixed P). from the seat those cars get a live one over it: speed,
// gear and revs, the same numbers as the hud's

export const CLUSTER = 'race-cluster';

type Screen = {
    // the middle of the model's screen in the car's frame, its height and
    // width in meters, and how far its face leans back from upright (radians)
    center: [number, number, number];
    size: [number, number];
    lean: number;
};

// measured from each model's own screen. the crown has none, so it gets one
// on the plain dash behind its wheel, where the real car's is
export const SCREENS: Record<string, Screen> = {
    'amg-one': { center: [0.332, 0.412, 0.868], size: [0.25, 0.115], lean: 0.16 },
    'bmw-m8-competition-coupe': { center: [0.395, 0.56, 0.38], size: [0.26, 0.095], lean: 0.3 },
    'ferrari-sf90-stradale': { center: [0.342, 0.41, 0.9], size: [0.24, 0.1], lean: 0.25 },
    'lamborghini-aventador-s': { center: [0.37, 0.435, 0.885], size: [0.24, 0.08], lean: 0 },
    'lamborghini-huracan': { center: [0.359, 0.4, 0.944], size: [0.22, 0.075], lean: 0.42 },
    'mclaren-senna': { center: [0.317, 0.441, 1.03], size: [0.12, 0.034], lean: -0.2 },
    'toyota-crown-platinum': { center: [0.401, 0.768, 0.4], size: [0.115, 0.042], lean: 0.25 },
};

export type ClusterState = {
    speedKph: number;
    gear: number;
    rpm: number;
    redlineRpm: number;
    maxRpm: number;
};

const BARS = 40;
const HEIGHT = 160;
// often enough to read as live, and a canvas upload is not free on a phone
const REDRAW_MS = 60;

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

export default class ClusterReadout {
    canvas: HTMLCanvasElement;
    texture: THREE.CanvasTexture;
    material: THREE.MeshBasicMaterial;
    shown = '';
    drawnAt = 0;

    constructor() {
        this.canvas = document.createElement('canvas');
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
        texture.anisotropy = 4;
        return texture;
    }

    // puts a screen on a model that has a place for one, hidden until the
    // driver sits down. the model stands in the car's frame, not yet in a
    // scene
    addTo(model: THREE.Object3D, carId: string) {
        const screen = SCREENS[carId];
        if (!screen) return;
        const mesh = new THREE.Mesh(new THREE.PlaneGeometry(...screen.size), this.material);
        mesh.name = CLUSTER;
        mesh.visible = false;
        mesh.position.fromArray(screen.center);
        // a plane faces +z, the driver is behind it
        mesh.rotation.set(-screen.lean, Math.PI, 0, 'YXZ');
        mesh.updateMatrixWorld(true);
        model.updateMatrixWorld(true);
        model.attach(mesh);
    }

    // the canvas takes the shape of the car's screen. a texture can't change
    // size once it's on the gpu, so it goes and comes back
    fit(carId: string) {
        const screen = SCREENS[carId];
        if (!screen) return;
        const width = Math.round((HEIGHT * screen.size[0]) / screen.size[1]);
        this.shown = '';
        if (this.canvas.width === width && this.canvas.height === HEIGHT) return;
        this.canvas.width = width;
        this.canvas.height = HEIGHT;
        this.texture.dispose();
    }

    update(state: ClusterState) {
        const { speed, gear, lit, red } = clusterText(state);
        const key = `${speed}|${gear}|${lit}|${red}`;
        const now = performance.now();
        if (key === this.shown || (this.shown && now - this.drawnAt < REDRAW_MS)) return;
        this.shown = key;
        this.drawnAt = now;
        const ctx = this.canvas.getContext('2d');
        if (!ctx) return;
        const { width, height } = this.canvas;
        ctx.fillStyle = '#05070a';
        ctx.fillRect(0, 0, width, height);
        const pad = 12;
        const step = (width - pad * 2) / BARS;
        for (let i = 0; i < BARS; i++) {
            const hot = i >= red;
            if (i < lit) ctx.fillStyle = hot ? '#ff3b30' : '#e8edf2';
            else ctx.fillStyle = hot ? '#4a1512' : '#1d232b';
            ctx.fillRect(pad + i * step, pad, step - 2, 20);
        }
        const font = (size: number) => `600 ${size}px "Segoe UI", Roboto, Helvetica, Arial, sans-serif`;
        ctx.textBaseline = 'alphabetic';
        ctx.fillStyle = '#ffffff';
        ctx.textAlign = 'left';
        ctx.font = font(88);
        ctx.fillText(speed, pad + 4, height - 22);
        const wide = ctx.measureText(speed).width;
        ctx.font = font(24);
        ctx.fillStyle = '#8d99a6';
        ctx.fillText('km/h', pad + 14 + wide, height - 22);
        ctx.textAlign = 'right';
        ctx.font = font(104);
        ctx.fillStyle = lit >= red ? '#ff3b30' : '#ffffff';
        ctx.fillText(gear, width - pad - 6, height - 18);
        this.texture.needsUpdate = true;
    }
}
