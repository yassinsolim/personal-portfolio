// the garage's rear wings, shaped from the lid of the car they go on
// (rearDeck.ts): a ducktail lip along its trailing edge, a one piece sport
// wing, a gt3 wing on swan necks and a time attack one on tall plates. built
// in the car's frame (forward +z, up +y, meters)
import * as THREE from 'three';
import { mergeGeometries, toCreasedNormals } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type { Spoiler } from './garage';
import { footing, type Bed, type RearDeck } from './rearDeck';

let carbon: THREE.MeshPhysicalMaterial | null = null;
let anodized: THREE.MeshStandardMaterial | null = null;

// 2x2 twill: tows of fibre crossing over two and under two, with a bit of
// shading on each so the weave catches the light under the clearcoat
const weave = () => {
    const size = 128;
    const tow = 16;
    const canvas = document.createElement('canvas');
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d')!;
    for (let cy = 0; cy < size / tow; cy++) {
        for (let cx = 0; cx < size / tow; cx++) {
            const across = Math.floor((cx + cy) / 2) % 2 === 0;
            const x = cx * tow;
            const y = cy * tow;
            const g = across
                ? ctx.createLinearGradient(x, y, x, y + tow)
                : ctx.createLinearGradient(x, y, x + tow, y);
            g.addColorStop(0, '#0b0c0e');
            g.addColorStop(0.5, '#2c2f35');
            g.addColorStop(1, '#0b0c0e');
            ctx.fillStyle = g;
            ctx.fillRect(x, y, tow, tow);
            ctx.strokeStyle = 'rgba(0,0,0,0.25)';
            ctx.lineWidth = 1;
            for (let k = 2; k < tow; k += 3) {
                ctx.beginPath();
                if (across) {
                    ctx.moveTo(x, y + k);
                    ctx.lineTo(x + tow, y + k);
                } else {
                    ctx.moveTo(x + k, y);
                    ctx.lineTo(x + k, y + tow);
                }
                ctx.stroke();
            }
        }
    }
    const texture = new THREE.CanvasTexture(canvas);
    texture.wrapS = THREE.RepeatWrapping;
    texture.wrapT = THREE.RepeatWrapping;
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    // uvs are in meters: a tile every 3 cm
    texture.repeat.set(1 / 0.03, 1 / 0.03);
    return texture;
};

export const carbonMaterial = () => {
    if (!carbon) {
        carbon = new THREE.MeshPhysicalMaterial({
            name: 'garage-carbon',
            map: weave(),
            color: 0x9a9fa8,
            roughness: 0.5,
            metalness: 0.15,
            clearcoat: 1,
            clearcoatRoughness: 0.04,
        });
    }
    return carbon;
};

const anodizedMaterial = () => {
    if (!anodized) {
        anodized = new THREE.MeshStandardMaterial({
            name: 'garage-anodized',
            color: 0x1b1c1f,
            roughness: 0.32,
            metalness: 0.85,
        });
    }
    return anodized;
};

const smooth = (t: number) => t * t * (3 - 2 * t);

// a strip of profile rings across the car, closed at both ends
const sweep = (rings: THREE.Vector3[][]) => {
    const m = rings[0].length;
    const positions: number[] = [];
    const uvs: number[] = [];
    const index: number[] = [];
    rings.forEach((ring) => {
        let run = 0;
        ring.forEach((p, j) => {
            if (j) run += p.distanceTo(ring[j - 1]);
            positions.push(p.x, p.y, p.z);
            uvs.push(p.x, run);
        });
    });
    for (let i = 0; i + 1 < rings.length; i++) {
        for (let j = 0; j < m; j++) {
            const a = i * m + j;
            const b = i * m + ((j + 1) % m);
            const c = (i + 1) * m + j;
            const d = (i + 1) * m + ((j + 1) % m);
            index.push(a, c, b, b, c, d);
        }
    }
    // end caps, fanned from each end ring's middle
    [0, rings.length - 1].forEach((i, end) => {
        const ring = rings[i];
        const middle = ring
            .reduce((sum, p) => sum.add(p), new THREE.Vector3())
            .divideScalar(m);
        const centre = positions.length / 3;
        positions.push(middle.x, middle.y, middle.z);
        uvs.push(middle.x, 0);
        for (let j = 0; j < m; j++) {
            const a = i * m + j;
            const b = i * m + ((j + 1) % m);
            if (end) index.push(centre, a, b);
            else index.push(centre, b, a);
        }
    });
    // faces out: the enclosed volume comes out positive
    let volume = 0;
    const a = new THREE.Vector3();
    const b = new THREE.Vector3();
    const c = new THREE.Vector3();
    for (let i = 0; i < index.length; i += 3) {
        a.fromArray(positions, index[i] * 3);
        b.fromArray(positions, index[i + 1] * 3);
        c.fromArray(positions, index[i + 2] * 3);
        volume += a.dot(b.cross(c));
    }
    if (volume < 0) {
        for (let i = 0; i < index.length; i += 3) {
            [index[i + 1], index[i + 2]] = [index[i + 2], index[i + 1]];
        }
    }
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geometry.setIndex(index);
    geometry.computeVertexNormals();
    return geometry;
};

// the lid at (x, z) without the measuring grid's steps, shut lines or grille
// slots: the mean of what's around, and its lowest for an underside
const skin = (deck: RearDeck, x: number, z: number) => {
    const near: number[] = [];
    for (let dx = -0.02; dx < 0.025; dx += 0.01) {
        for (let dz = -0.02; dz < 0.025; dz += 0.01) {
            const y = deck.top(x + dx, z + dz);
            if (y !== null) near.push(y);
        }
    }
    if (!near.length) {
        const edge = deck.edge(x);
        const y = edge.y + (z - edge.z) * deck.slope;
        return { mean: y, low: y };
    }
    const high = Math.max(...near);
    const flat = near.filter((y) => y > high - 0.015);
    // up a flank what's straight below is lower than what's around
    const own = deck.top(x, z) ?? high;
    return {
        mean: flat.reduce((sum, y) => sum + y, 0) / flat.length,
        low: Math.min(...flat, own > high - 0.03 ? own : high),
    };
};

// a lip kicked up off the lid's trailing edge, following the edge across
// the lid and fading into the body at the corners
const ducktail = (deck: RearDeck) => {
    const count = 61;
    const half = Math.min(0.86, deck.half - 0.05);
    const run = Math.min(0.13, deck.room(0.1) - 0.03, deck.room(half * 0.7) - 0.03);
    const steps = 7;
    const rings = Array.from({ length: count }, (_, i) => {
        const x = (i / (count - 1) - 0.5) * 2 * half;
        const { y, z } = deck.edge(x);
        const h = 0.12 + 0.88 * smooth(Math.min(1, (half - Math.abs(x)) / 0.2));
        const top: THREE.Vector3[] = [];
        const under: THREE.Vector3[] = [];
        for (let k = 0; k <= steps; k++) {
            // up the lid from its front, over the edge and into the kick
            const t = k / steps;
            const at = z + run * (1 - t) - 0.028 * h * t;
            const lid = at > z ? skin(deck, x, at) : { mean: y, low: y };
            top.push(new THREE.Vector3(x, lid.mean + 0.003 + 0.052 * h * t * t * t, at));
            // every ring needs the same points: the underside stops at the edge
            if (k < steps) {
                const below = z + 0.004 + (run - 0.004) * (1 - t);
                under.push(new THREE.Vector3(x, skin(deck, x, below).low - 0.004, below));
            }
        }
        const tip = top[steps];
        return [
            ...top,
            new THREE.Vector3(x, tip.y - 0.006, tip.z - 0.003),
            new THREE.Vector3(x, y - 0.008, z + 0.004),
            ...under.reverse(),
        ];
    });
    return sweep(rings);
};

// a cambered airfoil (naca 4412 turned over, so it pulls down), chord 1
const airfoil = (points = 22) => {
    const m = -0.04;
    const p = 0.4;
    const t = 0.12;
    const upper: THREE.Vector2[] = [];
    const lower: THREE.Vector2[] = [];
    for (let i = 0; i <= points; i++) {
        const x = (1 - Math.cos((i / points) * Math.PI)) / 2;
        const yc = x < p ? (m / (p * p)) * (2 * p * x - x * x) : (m / ((1 - p) * (1 - p))) * (1 - 2 * p + 2 * p * x - x * x);
        const dy = x < p ? ((2 * m) / (p * p)) * (p - x) : ((2 * m) / ((1 - p) * (1 - p))) * (p - x);
        const th = Math.atan(dy);
        const yt = 5 * t * (0.2969 * Math.sqrt(x) - 0.126 * x - 0.3516 * x * x + 0.2843 * x ** 3 - 0.1036 * x ** 4);
        upper.push(new THREE.Vector2(x - yt * Math.sin(th), yc + yt * Math.cos(th)));
        lower.push(new THREE.Vector2(x + yt * Math.sin(th), yc - yt * Math.cos(th)));
    }
    return [...upper.reverse(), ...lower.slice(1)];
};

// shape points are (back, up): extruded along +z, then turned so back is -z
// and the extrusion runs across the car (+x)
const across = (shape: THREE.Shape, depth: number) => {
    const geometry = new THREE.ExtrudeGeometry(shape, {
        depth,
        bevelEnabled: false,
        curveSegments: 10,
    });
    geometry.rotateY(Math.PI / 2);
    return geometry;
};

// a wing blade's section: chord long, its tail turned up by the angle of
// attack, as (back from the leading edge, up)
const section = (chord: number, degrees: number) =>
    airfoil().map((v) =>
        v
            .clone()
            .multiplyScalar(chord)
            .rotateAround(new THREE.Vector2(), THREE.MathUtils.degToRad(degrees))
    );

const highest = (points: THREE.Vector2[]) => Math.max(...points.map((v) => v.y));

// the lid's highest point under a blade, which has to clear all of it
const crest = (deck: RearDeck, half: number, from: number, to: number) => {
    let y = deck.y;
    for (let x = -half; x <= half; x += 0.04) {
        for (let z = from; z <= to; z += 0.03) y = Math.max(y, deck.top(x, z) ?? y);
    }
    return y;
};

// how far a flat underside goes into the lid at its shallowest
const SUNK = 0.003;

// a plate bolted down on the lid, following its slope
const foot = (bed: Bed, width: number) => {
    const geometry = new THREE.BoxGeometry(width, 1, bed.length, 2, 1, 6);
    geometry.translate(bed.x, 0, bed.z);
    const position = geometry.getAttribute('position');
    for (let i = 0; i < position.count; i++) {
        const lid = bed.at(position.getX(i), position.getZ(i));
        position.setY(i, position.getY(i) > 0 ? lid + bed.stray + 0.006 : lid - bed.stray - SUNK);
    }
    return geometry;
};

// a sport wing in one piece: a blade held a hand's height over the lid, its
// ends curving down into the corners
const sportWing = (deck: RearDeck) => {
    // in from the corners, where the lid turns down into the flanks
    const widest = Math.min(0.77, deck.half * 0.92);
    const beds = footing(
        deck,
        { x: widest, ahead: 0.09 },
        { width: 0.04, lengths: [0.14, 0.12, 0.1, 0.08] },
        { x: [0.44, widest], ahead: [0.01, 0.2] }
    );
    if (!beds) return null;
    const bed = beds[1];
    const half = bed.x + 0.006;
    const chord = 0.18;
    const bend = 0.075;
    const profile = section(1, 5);
    // the blade follows the tail's sweep and draws in to its feet
    const inward = (x: number) => smooth(Math.max(0, (x / half - 0.5) / 0.5));
    const long = (x: number) => THREE.MathUtils.lerp(chord, bed.length, inward(x));
    const shift = bed.z + bed.length / 2 - (deck.edge(half).z + chord);
    const lead = (x: number) =>
        deck.edge(x).z + chord + THREE.MathUtils.lerp(0.012, shift, inward(x));
    const level = Math.max(
        crest(deck, half * 0.9, deck.z, lead(0)) + 0.075,
        bed.at(bed.x, bed.z) + bend + 0.025
    );
    // the blade's path from one side to the other: position and how far it
    // has turned down
    const path: Array<{ x: number; y: number; turn: number }> = [];
    const flat = half - bend;
    for (let i = 0; i <= 24; i++) path.push({ x: (i / 24) * flat, y: level, turn: 0 });
    for (let i = 1; i <= 10; i++) {
        const turn = (i / 10) * (Math.PI / 2);
        path.push({
            x: flat + bend * Math.sin(turn),
            y: level - bend * (1 - Math.cos(turn)),
            turn,
        });
    }
    const ring = ({ x, y, turn }: { x: number; y: number; turn: number }, side: number) =>
        profile.map(
            (v) =>
                new THREE.Vector3(
                    side * (x + v.y * long(x) * Math.sin(turn)),
                    y + v.y * long(x) * Math.cos(turn),
                    lead(x) - v.x * long(x)
                )
        );
    // the last ring runs down into the lid
    const root = (side: number) => {
        const { at, stray } = beds[side > 0 ? 1 : 0];
        return ring(path[path.length - 1], side).map((point) =>
            point.setY(at(point.x, point.z) - stray - SUNK)
        );
    };
    const right = path.map((at) => ring(at, 1));
    const left = path.slice(1).map((at) => ring(at, -1));
    return sweep([root(-1), ...left.reverse(), ...right, root(1)]);
};

// the race wings' angle of attack at the garage's wing angle 0, and how far
// the angle moves it either way
const WING_AOA = 8;
const WING_AOA_RANGE = 6;

// boxes in the blade's tips: raked at the front, only as deep as it has to be
const endPlate = (front: number, back: number, low: number, high: number) => {
    const plate = new THREE.Shape();
    const r = 0.02;
    plate.moveTo(front + 0.05, low);
    plate.lineTo(back - r, low);
    plate.quadraticCurveTo(back, low, back, low + r);
    plate.lineTo(back, high - r);
    plate.quadraticCurveTo(back, high, back - r, high);
    plate.lineTo(front + 0.07, high);
    plate.quadraticCurveTo(front, high, front, high - 0.03);
    plate.lineTo(front, low + 0.04);
    plate.quadraticCurveTo(front, low, front + 0.05, low);
    return across(plate, 0.008);
};

// a gt3 car's wing: swan necks rise off the lid ahead of the blade and hold it
// from above, which leaves its underside clean
const swanWing = (deck: RearDeck, angle: number) => {
    const beds = footing(
        deck,
        { x: 0.38, ahead: 0.26 },
        { width: 0.044, lengths: [0.12, 0.1] },
        { x: [0.24, 0.56], ahead: [0.03, 0.38] }
    );
    if (!beds) return null;
    const half = Math.min(0.8, deck.half + 0.02);
    const chord = 0.24;
    const base = beds[1].z;
    // over the feet, but never more than a few centimeters past the tail
    const lead = THREE.MathUtils.clamp(base + 0.02, deck.z + chord - 0.05, deck.z + chord - 0.02);
    const height = crest(deck, half, deck.z, lead) + 0.22;
    const profile = section(chord, WING_AOA + WING_AOA_RANGE * angle);
    const blade = across(new THREE.Shape(profile), half * 2);
    blade.translate(-half, height, lead);
    const carbonParts: THREE.BufferGeometry[] = [blade];
    const metalParts: THREE.BufferGeometry[] = [];
    const trailing = profile.reduce((best, v) => (v.x > best.x ? v : best));
    const gurney = new THREE.BoxGeometry(half * 2, 0.014, 0.004);
    gurney.translate(0, height + trailing.y + 0.006, lead - trailing.x + 0.001);
    carbonParts.push(gurney);
    const low = Math.min(...profile.map((v) => v.y)) - 0.05;
    beds.forEach((bed) => {
        const plate = endPlate(-0.02, chord + 0.03, low, highest(profile) + 0.03);
        plate.translate(bed.x > 0 ? half : -half - 0.008, height, lead);
        carbonParts.push(plate);

        const lid = bed.at(bed.x, base) - bed.stray - SUNK;
        // down onto the blade's top a third of the way back
        const grip = 0.34 * chord;
        const skin = highest(profile.filter((v) => Math.abs(v.x - grip) < 0.02));
        const curve = new THREE.CubicBezierCurve(
            new THREE.Vector2(-base, lid),
            new THREE.Vector2(-base - 0.055, lid + (height - lid) * 0.75),
            new THREE.Vector2(-Math.max(lead, base) - 0.075, height + 0.13),
            new THREE.Vector2(-lead + grip, height + skin - 0.004)
        );
        const front: THREE.Vector2[] = [];
        const back: THREE.Vector2[] = [];
        for (let i = 0; i <= 20; i++) {
            const tangent = curve.getTangent(i / 20);
            const normal = new THREE.Vector2(-tangent.y, tangent.x);
            const reach = THREE.MathUtils.lerp(0.06, 0.034, i / 20) / 2;
            front.push(curve.getPoint(i / 20).addScaledVector(normal, reach));
            back.push(curve.getPoint(i / 20).addScaledVector(normal, -reach));
        }
        // cut to the lid's slope where it goes into its foot
        [front[0], back[0]].forEach((v) => (v.y = bed.at(bed.x, -v.x) - bed.stray - SUNK));
        const neck = across(new THREE.Shape([...front, ...back.reverse()]), 0.014);
        neck.translate(bed.x - 0.007, 0, 0);
        metalParts.push(neck, foot(bed, 0.044));
    });
    return { carbon: carbonParts, metal: metalParts };
};

// a time attack car's: two elements up in clean air on plates that stand
// where the chassis is, near the tail
const attackWing = (deck: RearDeck, angle: number) => {
    const beds = footing(
        deck,
        { x: 0.42, ahead: 0.16 },
        { width: 0.05, lengths: [0.24, 0.2, 0.16, 0.12] },
        { x: [0.24, 0.56], ahead: [0.01, 0.34] }
    );
    if (!beds) return null;
    const half = Math.min(0.85, deck.half + 0.03);
    const chord = 0.25;
    const lead = deck.z + chord + 0.05;
    const height = crest(deck, half, deck.z, lead) + 0.33;
    const degrees = WING_AOA + WING_AOA_RANGE * angle;
    const profile = section(chord, degrees);
    const flap = section(0.1, degrees + 24).map((v) =>
        v.add(new THREE.Vector2(chord * 0.97, Math.sin(THREE.MathUtils.degToRad(degrees)) * chord + 0.022))
    );
    const carbonParts = [profile, flap].map((points) => {
        const blade = across(new THREE.Shape(points), half * 2);
        blade.translate(-half, height, lead);
        return blade as THREE.BufferGeometry;
    });
    const metalParts: THREE.BufferGeometry[] = [];
    const back = Math.max(...flap.map((v) => v.x)) + 0.02;
    // where the uprights take hold of the blade's underside
    const top = [0.62, 0.2].map((share) => {
        const at = share * chord;
        const skin = profile.filter((v) => Math.abs(v.x - at) < 0.025);
        const middle = skin.reduce((sum, v) => sum + v.y, 0) / skin.length;
        return new THREE.Vector2(-lead + at, height + middle);
    });
    const head = top[0].clone().add(top[1]).multiplyScalar(0.5);
    beds.forEach((bed) => {
        const plate = endPlate(-0.03, back, -0.13, highest(flap) + 0.03);
        plate.translate(bed.x > 0 ? half : -half - 0.008, height, lead);
        carbonParts.push(plate);

        // the upright, as long as its foot at the bottom
        const bottom = [bed.length / 2, -bed.length / 2].map(
            (off) => new THREE.Vector2(-bed.z - off, bed.at(bed.x, bed.z + off) - bed.stray - SUNK)
        );
        const shape = new THREE.Shape([...bottom, ...top]);
        // lightening holes up its middle
        const middle = bottom[0].clone().add(bottom[1]).multiplyScalar(0.5);
        [0.24, 0.48, 0.7].forEach((share, i) => {
            const at = middle.clone().lerp(head, share);
            const wide = THREE.MathUtils.lerp(bed.length, 0.42 * chord, share);
            const hole = new THREE.Path();
            hole.absarc(at.x, at.y, wide * [0.21, 0.19, 0.17][i], 0, Math.PI * 2, true);
            shape.holes.push(hole);
        });
        const upright = across(shape, 0.01);
        upright.translate(bed.x - 0.005, 0, 0);
        metalParts.push(upright, foot(bed, 0.05));
    });
    return { carbon: carbonParts, metal: metalParts };
};

// flat faces stay flat and curved ones smooth
const merged = (parts: THREE.BufferGeometry[]) =>
    toCreasedNormals(
        mergeGeometries(parts.map((part) => (part.index ? part.toNonIndexed() : part))),
        0.6
    );

// the kit in the car's frame, all of it in carbon fibre and black metal
export const buildKit = (kind: Exclude<Spoiler, 'none'>, deck: RearDeck, wingAngle = 0) => {
    const group = new THREE.Group();
    const add = (name: string, geometry: THREE.BufferGeometry, material: THREE.Material) => {
        const mesh = new THREE.Mesh(geometry, material);
        mesh.name = name;
        mesh.castShadow = true;
        mesh.receiveShadow = true;
        group.add(mesh);
    };
    if (kind === 'ducktail') add('garage-ducktail', ducktail(deck), carbonMaterial());
    else if (kind === 'oem') {
        const wing = sportWing(deck);
        if (!wing) return null;
        add('garage-sport-wing', wing, carbonMaterial());
    } else {
        const wing = (kind === 'wing' ? swanWing : attackWing)(deck, wingAngle);
        if (!wing) return null;
        add('garage-wing', merged(wing.carbon), carbonMaterial());
        add('garage-wing-mounts', merged(wing.metal), anodizedMaterial());
    }
    group.position.x = deck.x;
    return group;
};
