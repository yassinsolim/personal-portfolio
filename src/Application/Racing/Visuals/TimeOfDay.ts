import * as THREE from 'three';
import type { ClockState, TimeMode } from './timeMode';

// the race's clock, and what the sky and every light look like at its time. a
// day takes twelve minutes. it only ever moves numbers (uniforms, colors,
// intensities), so no program links and no map is baked while it runs
export const DAY_SECONDS = 12 * 60;
// a race opens in the late afternoon the ring was lit for
export const START_HOUR = 16.9;
const SUNRISE = 6.25;
const SUNSET = 19.25;
const DAYLIGHT = SUNSET - SUNRISE;
const NOON_ELEVATION_DEG = 41;
const START_AZIMUTH_DEG = 212;
const AZIMUTH_DEG_PER_HOUR = 13.8;
const MOON_LOW_DEG = 14;
const MOON_HIGH_DEG = 48;
const MOON_START_AZIMUTH_DEG = 118;
const MOON_DEG_PER_HOUR = 11;

// the lamps' switch: on from half past six in the evening till the morning
export const LAMPS_ON = 18.5;
export const LAMPS_OFF = 6.5;
const LAMP_FADE_SECONDS = 0.35;

const HELD: Record<Exclude<TimeMode, 'auto'>, number> = {
    day: 15.5,
    sunset: 18.78,
    night: 23,
};
// how long the clock takes to run to a time that was picked
const GLIDE_SECONDS = 1.8;

const wrapHours = (hours: number) => ((hours % 24) + 24) % 24;
const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

export const lampsWanted = (hours: number) => hours >= LAMPS_ON || hours < LAMPS_OFF;

// the sun's height in degrees, below the horizon at night
export const sunElevationAt = (hours: number) => {
    const day = (wrapHours(hours) - SUNRISE) / DAYLIGHT;
    if (day >= 0 && day <= 1) return NOON_ELEVATION_DEG * Math.sin(Math.PI * day);
    // the night's half of the turn, as steep through the horizon as the day's
    const night = wrapHours(hours - SUNSET) / (24 - DAYLIGHT);
    return -NOON_ELEVATION_DEG * ((24 - DAYLIGHT) / DAYLIGHT) * Math.sin(Math.PI * night);
};

type Look = {
    // the sun's height this is the look at
    at: number;
    sun: THREE.Color;
    sunIntensity: number;
    skyFill: THREE.Color;
    groundFill: THREE.Color;
    fill: number;
    environment: number;
    exposure: number;
    fog: THREE.Color;
    // times the clear day's haze
    haze: number;
    // the stars and the moon, and the red band along the horizon
    night: number;
    dusk: number;
};

const look = (
    at: number,
    sun: number,
    sunIntensity: number,
    skyFill: number,
    groundFill: number,
    fill: number,
    environment: number,
    exposure: number,
    fog: number,
    haze: number,
    night: number,
    dusk: number
): Look => ({
    at,
    sun: new THREE.Color(sun),
    sunIntensity,
    skyFill: new THREE.Color(skyFill),
    groundFill: new THREE.Color(groundFill),
    fill,
    environment,
    exposure,
    fog: new THREE.Color(fog),
    haze,
    night,
    dusk,
});

// low to high. 22 degrees is the afternoon everything else was tuned under
// (RaceAtmosphere), and what a race starts in
const LOOKS: Look[] = [
    look(-12, 0xff5a2a, 0, 0x5f79b8, 0x141a24, 0.34, 0.035, 1.18, 0x111a2c, 1.25, 1, 0),
    look(-7, 0xff5a2a, 0, 0x6a7cb4, 0x1a1d27, 0.36, 0.05, 1.15, 0x1d2540, 1.25, 0.8, 0.35),
    look(-2.5, 0xff5a2a, 0, 0x8c86b4, 0x2c2830, 0.4, 0.11, 1.08, 0x4a4560, 1.2, 0.3, 0.9),
    look(0.5, 0xff6a32, 0.6, 0xb69ab0, 0x3c332f, 0.38, 0.18, 1.02, 0x8a6d72, 1.15, 0.06, 1),
    look(4, 0xff8a45, 2.7, 0xc2a6ac, 0x463c30, 0.32, 0.27, 0.99, 0xb99184, 1.1, 0, 0.85),
    look(9, 0xffb072, 4.1, 0xb8b2c4, 0x484634, 0.26, 0.38, 0.96, 0xb8a7a4, 1.04, 0, 0.35),
    look(22, 0xffdcb8, 5, 0xa8c0dc, 0x4a5236, 0.2, 0.5, 0.95, 0xa9b7c6, 1, 0, 0),
    look(41, 0xffeedb, 5.5, 0xa4c2e4, 0x4a5236, 0.22, 0.52, 0.93, 0xa9bccf, 0.95, 0, 0),
];

const MOONLIGHT = new THREE.Color(0xa9c1ff);
const MOON_INTENSITY = 0.62;
// the one light is the sun, then the moon: it changes over at the sun's
// height where neither gives any light
const MOON_FROM_DEG = -2.5;
const MOON_FULL_DEG = -9;

export default class TimeOfDay {
    hours = START_HOUR;
    mode: TimeMode;
    // where the clock is running to after a pick, and from
    private glideFrom = 0;
    private glideBy = 0;
    private glideLeft = 0;
    // the driver's own hand on the switch, till the clock would next flip it
    private override: boolean | null = null;
    private wanted = lampsWanted(START_HOUR);
    // the lamps' switch, 0..1 as they come up
    lamps = 0;
    // the lights along the road come on with the dark
    street = 0;

    sunElevation = 0;
    readonly sunDirection = new THREE.Vector3();
    readonly moonDirection = new THREE.Vector3();
    readonly lightDirection = new THREE.Vector3();
    readonly lightColor = new THREE.Color();
    lightIntensity = 0;
    // the moon's share of the light, 0..1: what else lights the night rises
    // with it, past the change over
    moonlight = 0;
    readonly skyFill = new THREE.Color();
    readonly groundFill = new THREE.Color();
    fill = 0;
    environment = 0;
    exposure = 0;
    readonly fog = new THREE.Color();
    haze = 1;
    night = 0;
    dusk = 0;
    // what smoke in the open is lit by, white and then some in the afternoon
    readonly smokeLight = new THREE.Color();

    constructor(mode: TimeMode) {
        this.mode = mode;
        this.apply();
    }

    // back to the afternoon a race opens in, then on to the time that's held
    restart() {
        this.hours = START_HOUR;
        this.override = null;
        this.wanted = lampsWanted(this.hours);
        this.lamps = 0;
        this.glideLeft = 0;
        this.setMode(this.mode);
        this.apply();
    }

    setMode(mode: TimeMode) {
        this.mode = mode;
        this.override = null;
        // the clock goes on from whatever time it is
        if (mode === 'auto') {
            this.glideLeft = 0;
            return;
        }
        this.glideTo(HELD[mode]);
    }

    // runs the clock to a time the short way round
    private glideTo(hours: number) {
        this.glideFrom = this.hours;
        this.glideBy = wrapHours(hours - this.hours + 12) - 12;
        this.glideLeft = Math.abs(this.glideBy) > 1e-4 ? GLIDE_SECONDS : 0;
    }

    get lampsOn() {
        return this.override ?? lampsWanted(this.hours);
    }

    toggleLamps() {
        this.override = !this.lampsOn;
        return this.override;
    }

    // running: the race's own clock is (not paused, not in the garage)
    update(deltaSeconds: number, running: boolean) {
        if (this.glideLeft > 0) {
            this.glideLeft = Math.max(0, this.glideLeft - deltaSeconds);
            const t = 1 - this.glideLeft / GLIDE_SECONDS;
            this.hours = wrapHours(this.glideFrom + this.glideBy * t * t * (3 - 2 * t));
        } else if (running && this.mode === 'auto') {
            this.hours = wrapHours(this.hours + (deltaSeconds * 24) / DAY_SECONDS);
        }
        const wanted = lampsWanted(this.hours);
        if (wanted !== this.wanted) {
            this.wanted = wanted;
            this.override = null;
        }
        const step = deltaSeconds / LAMP_FADE_SECONDS;
        this.lamps = clamp01(this.lamps + (this.lampsOn ? step : -step));
        this.apply();
    }

    clock(target: ClockState) {
        target.minutes = Math.floor(this.hours * 60) % 1440;
        target.day = this.sunElevation > 0;
        target.lamps = this.lampsOn;
        return target;
    }

    private apply() {
        const elevation = sunElevationAt(this.hours);
        this.sunElevation = elevation;
        const azimuth = START_AZIMUTH_DEG + (this.hours - START_HOUR) * AZIMUTH_DEG_PER_HOUR;
        this.sunDirection.setFromSphericalCoords(
            1,
            THREE.MathUtils.degToRad(90 - elevation),
            THREE.MathUtils.degToRad(azimuth)
        );
        // up in the east as the sun goes, high at half past midnight
        const sinceSunset = wrapHours(this.hours - SUNSET + 1) - 1;
        const across = clamp01(sinceSunset / (24 - DAYLIGHT));
        const moonElevation = MOON_LOW_DEG + (MOON_HIGH_DEG - MOON_LOW_DEG) * Math.sin(Math.PI * across);
        this.moonDirection.setFromSphericalCoords(
            1,
            THREE.MathUtils.degToRad(90 - moonElevation),
            THREE.MathUtils.degToRad(MOON_START_AZIMUTH_DEG + sinceSunset * MOON_DEG_PER_HOUR)
        );

        let index = 1;
        while (index < LOOKS.length - 1 && elevation > LOOKS[index].at) index++;
        const a = LOOKS[index - 1];
        const b = LOOKS[index];
        const t = clamp01((elevation - a.at) / (b.at - a.at));
        const mix = (from: number, to: number) => from + (to - from) * t;

        const risen = clamp01((elevation - MOON_FROM_DEG) / (MOON_FULL_DEG - MOON_FROM_DEG));
        this.moonlight = risen * risen * (3 - 2 * risen);
        if (elevation < MOON_FROM_DEG) {
            this.lightDirection.copy(this.moonDirection);
            this.lightColor.copy(MOONLIGHT);
            this.lightIntensity = MOON_INTENSITY * this.moonlight;
        } else {
            this.lightDirection.copy(this.sunDirection);
            // along the ground at the least: a light from below lights
            // the undersides of everything
            if (elevation < 1) {
                this.lightDirection.y = Math.sin(THREE.MathUtils.degToRad(1));
                this.lightDirection.normalize();
            }
            this.lightColor.lerpColors(a.sun, b.sun, t);
            this.lightIntensity = mix(a.sunIntensity, b.sunIntensity);
        }
        this.skyFill.lerpColors(a.skyFill, b.skyFill, t);
        this.groundFill.lerpColors(a.groundFill, b.groundFill, t);
        this.fill = mix(a.fill, b.fill);
        this.environment = mix(a.environment, b.environment);
        this.exposure = mix(a.exposure, b.exposure);
        this.fog.lerpColors(a.fog, b.fog, t);
        this.haze = mix(a.haze, b.haze);
        this.night = mix(a.night, b.night);
        this.dusk = mix(a.dusk, b.dusk);
        // full by the time the sun is down
        this.street = clamp01((5 - elevation) / 6);
        this.smokeLight.copy(this.lightColor).multiplyScalar(this.lightIntensity * 0.19);
        const fill = this.fill * 0.35 + this.environment * 1.2;
        this.smokeLight.r += this.skyFill.r * fill;
        this.smokeLight.g += this.skyFill.g * fill;
        this.smokeLight.b += this.skyFill.b * fill;
    }
}
