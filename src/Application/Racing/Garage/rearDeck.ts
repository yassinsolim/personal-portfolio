// where a rear wing stands: the boot lid or engine deck measured off the car's
// own body. its trailing edge across the car, how wide it stays level, how
// steep it is and how far forward it is clear. in the car's frame (forward
// +z, up +y, meters)

// the top of something straight down at (x, z), null where there is nothing
export type Surface = (x: number, z: number) => number | null;

export type RearDeck = {
    // the trailing edge in the middle of the car
    y: number;
    z: number;
    // the car's middle, and half the width the lid keeps its height over
    x: number;
    half: number;
    // rise per meter going forward from the edge
    slope: number;
    // the trailing edge at an x (from the middle), smoothed
    edge: (x: number) => { y: number; z: number };
    // the lid straight down there, null past it or under glass
    top: Surface;
    // meters of clear lid ahead of the edge at an x: up to the rear window or
    // to where the body steps up
    room: (x: number) => number;
};

const STEP = 0.02;
// a lid's edge drops this much at most toward its corners before it counts as
// the rear wing, and sweeps this far forward
const DROP = 0.09;
const SWEEP = 0.25;
// the least step up across the car that ends the lid
const RIDGE = 0.05;
// steeper than this the body is the tail's face, no longer the lid
const FALLS = 0.55;
const REACH = 0.75;

const median = (values: number[]) => {
    const sorted = [...values].sort((a, b) => a - b);
    return sorted[Math.floor(sorted.length / 2)];
};

// the lid's trailing edge at x: the first point from behind the car within
// 2.5 cm of the highest of the lid's last 35 cm, and with sloping from there
// back down the tail to where it falls away
const edgeAt = (body: Surface, x: number, tail: number, sloping: boolean) => {
    const samples: Array<[number, number]> = [];
    for (let z = tail - 0.4; z < tail + 1.2; z += 0.01) {
        const y = body(x, z);
        if (y !== null) samples.push([z, y]);
    }
    if (!samples.length) return null;
    const lid = samples.filter(([z]) => z < samples[0][0] + 0.35);
    const top = Math.max(...lid.map(([, y]) => y));
    let at = lid.findIndex(([, height]) => height > top - 0.025);
    while (
        sloping &&
        at > 1 &&
        lid[at][0] - lid[at - 2][0] < 0.025 &&
        Math.abs(lid[at][1] - lid[at - 2][1]) < FALLS * 0.02
    ) {
        at--;
    }
    const [z, y] = lid[at];
    return { y, z };
};

export const measureDeck = (
    body: Surface,
    glass: Surface,
    middle: number,
    halfWidth: number,
    tail: number
): RearDeck | null => {
    // both sides at once, so a kit is level and even on every car
    const count = Math.floor(halfWidth / STEP);
    const measured = [true, false].map((sloping) => {
        const pairs = Array.from({ length: count + 1 }, (_, i) => {
            const sides = [-1, 1].map((side) => edgeAt(body, middle + side * i * STEP, tail, sloping));
            if (!sides[0] || !sides[1]) return null;
            return { y: (sides[0].y + sides[1].y) / 2, z: (sides[0].z + sides[1].z) / 2 };
        });
        const inner = pairs.slice(0, Math.ceil(0.36 / STEP)).filter((pair) => pair !== null);
        if (inner.length < 5) return null;
        const y = median(inner.map((pair) => pair.y));
        const z = median(inner.map((pair) => pair.z));
        return { pairs, y, z, bend: median(inner.map((pair) => Math.abs(pair.z - z))) };
    });
    const [sloping, high] = measured;
    if (!sloping || !high) return null;
    // a sloping tail ends in a line across the car. where only parts of it go
    // on down, that's another panel below the lid
    const { pairs, y, z } = sloping.bend < Math.max(0.03, high.bend + 0.01) ? sloping : high;
    const level = pairs.map(
        (pair) => pair && Math.abs(pair.y - y) < DROP && Math.abs(pair.z - z) < SWEEP
    );
    // the body just ahead of the edge: where it steps up from one place to the
    // next, the lid has met the wing's own ridge
    const ahead = pairs.map((pair, i) => {
        if (!pair) return null;
        const sides = [-1, 1].map((side) => body(middle + side * i * STEP, pair.z + 0.12));
        return sides[0] === null || sides[1] === null ? null : (sides[0] + sides[1]) / 2;
    });
    // outward to the first gap wider than a shut line. a fin down the middle
    // is no end to the lid
    let last = 0;
    for (let i = 0; i <= count; i++) {
        const [height, before] = [ahead[i], ahead[i - 1]];
        const outer = i * STEP > 0.36;
        if (outer && height && before && height > before + RIDGE) break;
        if (level[i]) last = i;
        else if (i - last > 2 && outer) break;
    }
    const kept = pairs
        .slice(0, last + 1)
        .map((pair, i) => ({ i, pair }))
        .filter(({ i }) => level[i]) as Array<{ i: number; pair: { y: number; z: number } }>;
    // a wide running mean takes out the measuring grid's steps
    const smooth = Array.from({ length: last + 1 }, (_, at) => {
        const near = kept.filter(({ i }) => Math.abs(i - at) <= 4);
        const from = near.length ? near : kept;
        return {
            y: from.reduce((sum, { pair }) => sum + pair.y, 0) / from.length,
            z: from.reduce((sum, { pair }) => sum + pair.z, 0) / from.length,
        };
    });
    const edge = (x: number) => {
        const at = Math.min(last, Math.abs(x) / STEP);
        const i = Math.min(last - 1, Math.floor(at));
        const t = at - i;
        return {
            y: smooth[i].y + (smooth[i + 1].y - smooth[i].y) * t,
            z: smooth[i].z + (smooth[i + 1].z - smooth[i].z) * t,
        };
    };
    const glazed = (x: number, at: number) => {
        const window = glass(middle + x, at);
        return window !== null && window > (body(middle + x, at) ?? -Infinity) - 0.01;
    };
    const top: Surface = (x, at) => (glazed(x, at) ? null : body(middle + x, at));
    const room = (x: number) => {
        const from = edge(x).z + 0.02;
        let before = top(x, from) ?? edge(x).y;
        for (let run = STEP; run < REACH; run += STEP) {
            const height = top(x, from + run);
            if (glazed(x, from + run)) return run;
            // a louvre or shut line is a dip and goes on, a step up doesn't
            if (height === null) continue;
            if (height > before + 0.06) return run;
            before = Math.max(height, before - 0.02);
        }
        return REACH;
    };
    const rises: number[] = [];
    for (let i = 5; i * STEP < 0.4; i++) {
        const { y: low, z: at } = edge(i * STEP);
        [-1, 1].forEach((side) => {
            const high = top(side * i * STEP, at + 0.12);
            if (high !== null) rises.push((high - low) / 0.12);
        });
    }
    return {
        x: middle,
        y,
        z,
        half: last * STEP,
        slope: rises.length ? median(rises) : 0,
        edge,
        top,
        room,
    };
};

// the lid under a part's footprint as a plane, and how far the body strays
// from it. null where the lid doesn't fill the footprint
export type Bed = {
    x: number;
    z: number;
    length: number;
    stray: number;
    at: (x: number, z: number) => number;
};

const bedAt = (deck: RearDeck, x: number, z: number, width: number, length: number): Bed | null => {
    const points: number[][] = [];
    // the measured lid can end up to a centimeter late, so it has to go on for
    // one past the footprint
    const reach = [width / 2 + 0.01, length / 2 + 0.01];
    const [across, along] = reach.map((half) => Math.ceil(half / 0.01));
    for (let i = -across; i <= across; i++) {
        for (let j = -along; j <= along; j++) {
            const dx = (i / across) * reach[0];
            const dz = (j / along) * reach[1];
            const y = deck.top(x + dx, z + dz);
            if (y === null) return null;
            points.push([dx, dz, y]);
        }
    }
    // least squares. the footprint is even about its middle, so its axes don't
    // mix
    const mean = points.reduce((sum, [, , y]) => sum + y, 0) / points.length;
    const [tilt, slope] = [0, 1].map(
        (axis) =>
            points.reduce((sum, point) => sum + point[axis] * point[2], 0) /
            points.reduce((sum, point) => sum + point[axis] ** 2, 0)
    );
    const at = (px: number, pz: number) => mean + tilt * (px - x) + slope * (pz - z);
    const stray = Math.max(...points.map(([dx, dz, y]) => Math.abs(y - at(x + dx, z + dz))));
    return { x, z, length, stray, at };
};

// the flattest pair of places on the lid for a part's two feet, close to where
// they'd look best and the longest that lies flat: louvres, creases and shut
// lines are stepped around
export const footing = (
    deck: RearDeck,
    want: { x: number; ahead: number },
    size: { width: number; lengths: number[] },
    reach: { x: [number, number]; ahead: [number, number] }
): [Bed, Bed] | null => {
    let best: [Bed, Bed] | null = null;
    let least = Infinity;
    size.lengths.forEach((length) => {
        const short = 0.4 * (size.lengths[0] - length);
        const first = reach.ahead[0] + length / 2;
        const last = reach.ahead[1] - length / 2;
        for (let x = reach.x[0]; x <= reach.x[1] + 1e-6; x += 0.02) {
            const edge = deck.edge(x);
            for (let ahead = first; ahead <= last + 1e-6; ahead += 0.01) {
                const off = short + 0.3 * Math.abs(x - want.x) + 0.6 * Math.abs(ahead - want.ahead);
                if (off >= least) continue;
                const [left, right] = [-1, 1].map((side) =>
                    bedAt(deck, side * x, edge.z + ahead, size.width, length)
                );
                if (!left || !right || Math.abs(right.at(x, edge.z + ahead) - edge.y) > 0.14) continue;
                const cost = off + 20 * Math.max(0, Math.max(left.stray, right.stray) - 0.003);
                if (cost >= least) continue;
                least = cost;
                best = [left, right];
            }
        }
    });
    return best;
};
