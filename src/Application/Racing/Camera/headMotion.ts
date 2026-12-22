import { Spring } from './spring';

// how a driver's head moves in the car, for the cockpit cam and (less of it)
// the hood and bumper cams. everything goes through a spring, so nothing
// steps, and everything is bounded, so the eyes never leave the seat

// meters the head gives per g, sideways and along the car
const LEAN = 0.025;
const LEAN_MAX_G = 1.5;
// meters down per g of a compression, up over a crest
const BOB = 0.012;
const BOB_MAX_G = 1.2;
// the most the head turns into a slide
const SLIDE_MAX = 0.6;
// the eyes go to where the road does, this many seconds ahead
const LOOK_SECONDS = 1.1;
const LOOK_NEAR = 14;
const LOOK_FAR = 75;
// this share of the way there, and the most of it: enough to open a corner
// up round the pillar, little enough that straight ahead stays the car's nose
const LOOK_SHARE = 0.3;
const LOOK_MAX = 0.16;
// the neck takes this share of the body's quick pitch and roll (bumps, dive,
// a kerb), up to the limit. slow ones, a hill or a bank, pass through whole
const STEADY_SHARE = 0.6;
const STEADY_MAX = 0.03;
const STEADY_OMEGA = 9;

const clamp = (value: number, limit: number) => Math.max(-limit, Math.min(limit, value));
const ramp = (value: number, from: number, to: number) => {
    const t = Math.max(0, Math.min(1, (value - from) / (to - from)));
    return t * t * (3 - 2 * t);
};
export const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));

export type HeadInput = {
    lateralG: number;
    longitudinalG: number;
    // m/s, up
    verticalSpeed: number;
    speed: number;
    // how far the car's travel is off its nose, and the share the head follows
    slip: number;
    slideFollow: number;
    // the road's bearing ahead from the car's nose, from roadAhead()
    road: number;
    // the body's nose up and left side up angles against the horizon
    pitch: number;
    roll: number;
};

// a lap as evenly spaced points round a loop (NordschleifeTrack.framePoints)
export type RoadPoints = { framePoints: ArrayLike<number>; length: number };

// the bearing of the road ahead of sample index against the car's heading,
// from the middle of the road so a car on one side of it still looks straight
export const roadAhead = (road: RoadPoints, index: number, heading: number, speed: number) => {
    const points = road.framePoints;
    const count = points.length / 3;
    const ahead = Math.max(LOOK_NEAR, Math.min(LOOK_FAR, speed * LOOK_SECONDS));
    const from = index * 3;
    const to = ((index + Math.max(1, Math.round((ahead / road.length) * count))) % count) * 3;
    return wrapAngle(
        Math.atan2(points[to] - points[from], points[to + 2] - points[from + 2]) - heading
    );
};

export default class HeadMotion {
    // meters in the car's frame: +x its left, +y up, +z forward
    x = new Spring();
    y = new Spring();
    z = new Spring();
    // into a slide, and to the road ahead
    slide = new Spring();
    look = new Spring();
    // how far the neck holds the view from the body's angles, radians
    pitch = 0;
    roll = 0;
    private slowPitch = new Spring();
    private slowRoll = new Spring();
    private verticalSpeed = 0;

    get yaw() {
        return this.slide.value + this.look.value;
    }

    // at rest where the car is now, so a cut to the view starts still
    reset(input: HeadInput) {
        this.x.set(this.leanX(input));
        this.y.set(0);
        this.z.set(this.leanZ(input));
        this.slide.set(this.slideYaw(input));
        this.look.set(this.lookYaw(input));
        this.slowPitch.set(input.pitch);
        this.slowRoll.set(input.roll);
        this.verticalSpeed = input.verticalSpeed;
        this.pitch = 0;
        this.roll = 0;
    }

    update(input: HeadInput, dt: number, bob = true) {
        if (dt <= 0) return;
        const verticalG = (input.verticalSpeed - this.verticalSpeed) / dt / 9.81;
        this.verticalSpeed = input.verticalSpeed;
        // out of a turn, forward under braking, back on the power
        this.x.step(this.leanX(input), 7, dt);
        this.y.step(bob ? -clamp(verticalG, BOB_MAX_G) * BOB : 0, 10, dt);
        this.z.step(this.leanZ(input), 7, dt);
        this.slide.step(this.slideYaw(input), 4, dt);
        this.look.step(this.lookYaw(input), 3.5, dt);
        this.pitch = clamp(
            (this.slowPitch.step(input.pitch, STEADY_OMEGA, dt) - input.pitch) * STEADY_SHARE,
            STEADY_MAX
        );
        this.roll = clamp(
            (this.slowRoll.step(input.roll, STEADY_OMEGA, dt) - input.roll) * STEADY_SHARE,
            STEADY_MAX
        );
    }

    private leanX(input: HeadInput) {
        return clamp(-input.lateralG, LEAN_MAX_G) * LEAN;
    }

    private leanZ(input: HeadInput) {
        return clamp(-input.longitudinalG, LEAN_MAX_G) * LEAN;
    }

    private slideYaw(input: HeadInput) {
        return clamp(input.slip * input.slideFollow, SLIDE_MAX);
    }

    // not at a crawl, and not when the car points somewhere else than the road
    private lookYaw(input: HeadInput) {
        const share =
            LOOK_SHARE * ramp(input.speed, 6, 18) * (1 - ramp(Math.abs(input.road), 0.7, 1.2));
        return clamp(input.road * share, LOOK_MAX);
    }
}
