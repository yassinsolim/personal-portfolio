import * as THREE from 'three';
import type { LampAnchors } from './carLamps';

// the light your headlights throw down the road: one spot light with a
// picture of a low beam in it, two lobes under a cutoff. one because each
// light is worked out for every pixel of the world, and no shadow because
// that's the world drawn once more. it's always there, only its brightness
// changes: a light more or less links every program again

// from higher up than the lamps are. at their real height the road is lit so
// flat that anything standing on it burns out before the road shows
const HEIGHT = 2.6;
const REACH = 150;
const HALF_ANGLE = 0.62;
const DIP = 0.05;
const INTENSITY = 260;
const COLOR = 0xeaf1ff;
const COOKIE_SIZE = 512;

// how lit the road should be this far ahead, 1 at the best of it
const onTheRoad = (meters: number) => {
    const near = THREE.MathUtils.smoothstep(meters, 1.5, 11);
    return near * (0.1 + 0.9 * Math.exp(-(Math.max(0, meters - 14) ** 1.25) / 95));
};

// the beam as the light sees it. a point on the road gets less the further
// off and the flatter it's lit, so the picture brightens toward the cutoff
const beamPicture = () => {
    const pixels = new Uint8Array(COOKIE_SIZE * COOKIE_SIZE * 4);
    const wide = Math.tan(HALF_ANGLE);
    let peak = 0;
    const values = new Float32Array(COOKIE_SIZE * COOKIE_SIZE);
    for (let row = 0; row < COOKIE_SIZE; row++) {
        const up = ((row + 0.5) / COOKIE_SIZE) * 2 - 1;
        const drop = DIP - up * wide;
        for (let column = 0; column < COOKIE_SIZE; column++) {
            const across = (((column + 0.5) / COOKIE_SIZE) * 2 - 1) * wide;
            let value = 0;
            const meters = HEIGHT / Math.max(drop, 1e-3);
            if (drop > HEIGHT / REACH) value = onTheRoad(meters) * meters * Math.min(1, 26 / meters + 0.25);
            else {
                // over the cutoff a little spills, on signs and trees
                const over = HEIGHT / REACH - drop;
                value = 1.5 * Math.exp(-over * 9);
            }
            // two lobes, crossing a few meters out
            const lobe = (at: number) => Math.exp(-(((across - at) / 0.27) ** 2));
            value *= Math.min(1, 0.85 * (lobe(-0.13) + lobe(0.13)) + 0.1 * Math.exp(-((across / 0.55) ** 2)));
            values[row * COOKIE_SIZE + column] = value;
            peak = Math.max(peak, value);
        }
    }
    const color = new THREE.Color();
    values.forEach((value, i) => {
        // kept as srgb: eight bits hold the dim far side better that way
        const share = value / peak;
        color.setRGB(share, share, share).convertLinearToSRGB();
        pixels.fill(Math.round(color.r * 255), i * 4, i * 4 + 3);
        pixels[i * 4 + 3] = 255;
    });
    const texture = new THREE.DataTexture(pixels, COOKIE_SIZE, COOKIE_SIZE);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.magFilter = THREE.LinearFilter;
    texture.minFilter = THREE.LinearFilter;
    texture.needsUpdate = true;
    return texture;
};

export default class Headlights {
    readonly light: THREE.SpotLight;
    private ahead = new THREE.Vector3();

    constructor(parent: THREE.Object3D) {
        this.light = new THREE.SpotLight(COLOR, 0, REACH, HALF_ANGLE, 0.35, 1);
        this.light.name = 'race-headlights';
        this.light.map = beamPicture();
        parent.add(this.light, this.light.target);
    }

    // car: what carries its pose. strength: 0 off, 1 on in the dark
    update(car: THREE.Object3D, anchors: LampAnchors | null, strength: number) {
        this.light.intensity = strength * INTENSITY;
        const front = anchors ? anchors.front : 2.2;
        const ground = anchors ? anchors.ground : -0.33;
        this.light.position.set(0, ground + HEIGHT, front - 0.4).applyQuaternion(car.quaternion).add(car.position);
        this.ahead.set(0, -DIP * 40, 40).applyQuaternion(car.quaternion);
        this.light.target.position.copy(this.light.position).add(this.ahead);
        this.light.updateMatrixWorld();
        this.light.target.updateMatrixWorld();
    }
}
