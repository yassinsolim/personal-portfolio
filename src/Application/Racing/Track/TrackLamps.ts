import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import type NordschleifeTrack from './NordschleifeTrack';
import { DRIFT_PARK_NAME } from './driftPark';
import { drain, type Steps } from '../slicing';

// the lights along a lap for when it's dark: bent street lamps down the
// straights and round the outside of the corners people know, floodlight
// towers round the drift park, and what only shines back at your headlights
// (the armco's reflectors, chevron boards). a lap is three draws: the poles
// (instanced), the boards or towers, and one additive mesh with everything
// that glows. the light itself is LampPool, a few real lights that go along
// with the car, and past those the painted pools carry on

const POLE_HEIGHT = 8.2;
const ARM_REACH = 2.7;
// behind the armco, and clear of its posts
const BEHIND_BARRIER = 0.9;
// no pole under a bridge, or through one
const BRIDGE_CLEAR = 14;
// a corner's wide runoff would leave the road dark, the lamps change sides
const OUTER_VERGE_MAX = 12.5;

const WARM = new THREE.Color(0xffb066);
const COOL = new THREE.Color(0xd3e4ff);

type Side = 'outer' | 'swap';
type Run = { from: number; to: number; every: number; side: Side; cool?: boolean };

// lap meters of the ring. negative is before the line
const RING_RUNS: Run[] = [
    { from: -330, to: 236, every: 33, side: 'swap', cool: true }, // hohenrain, the pits, t13
    { from: 262, to: 330, every: 30, side: 'outer', cool: true }, // sabine-schmitz-kurve
    { from: 1000, to: 1420, every: 38, side: 'outer' }, // hatzenbach
    { from: 1535, to: 1690, every: 36, side: 'outer' }, // hocheichen
    { from: 2370, to: 2460, every: 40, side: 'swap' }, // flugplatz
    { from: 3890, to: 4050, every: 36, side: 'outer' }, // aremberg
    { from: 5130, to: 5410, every: 36, side: 'outer' }, // adenauer forst
    { from: 6235, to: 6385, every: 36, side: 'outer' }, // kallenhard
    { from: 6530, to: 6620, every: 36, side: 'outer' },
    { from: 7400, to: 7620, every: 34, side: 'outer' }, // wehrseifen
    { from: 7980, to: 8250, every: 38, side: 'outer' }, // breidscheid, exmühle
    { from: 8960, to: 9080, every: 34, side: 'outer' }, // bergwerk
    { from: 11640, to: 11800, every: 36, side: 'outer' }, // steilstrecke
    { from: 12050, to: 12225, every: 30, side: 'outer', cool: true }, // karussell
    { from: 12620, to: 12690, every: 36, side: 'outer' }, // hohe acht
    { from: 13520, to: 13700, every: 38, side: 'outer' }, // wippermann
    { from: 14080, to: 14140, every: 36, side: 'outer' }, // eschbach
    { from: 14270, to: 14580, every: 34, side: 'outer' }, // brünnchen
    { from: 14770, to: 14860, every: 36, side: 'outer' }, // eiskurve
    { from: 15380, to: 15430, every: 36, side: 'outer' }, // pflanzgarten
    { from: 16770, to: 16840, every: 34, side: 'outer' }, // schwalbenschwanz
    { from: 17005, to: 17080, every: 32, side: 'outer', cool: true }, // mini-karussell
    { from: 17380, to: 17430, every: 36, side: 'outer' }, // galgenkopf
    { from: 18500, to: 20240, every: 86, side: 'swap' }, // döttinger höhe
];
const PARK_POST_EVERY = 46;
const PARK_TOWERS = 8;
const TOWER_HEIGHT = 23;
const TOWER_BEHIND = 7;

const POOL_ALONG = 9;
const POOL_ACROSS = 6;
const POOL_REACH = 14;
const POOL_LIFT = 0.035;

const REFLECTOR_EVERY = 25;
const REFLECTOR_HEIGHT = 0.86;
// boards stand where the road turns tighter than this
const BOARD_RADIUS = 62;
const BOARD_EVERY = 12;
const BOARD_WIDTH = 1.15;
const BOARD_HEIGHT = 0.5;
const BOARD_MIDDLE = 1.28;

// what a corner of the glowing mesh belongs to
const POOL = 0;
const BULB = 1;
const SHAFT = 2;
const REFLECTOR = 3;
const BOARD = 4;

const GLOW_VERTEX = /* glsl */ `
uniform float uStreet;
uniform float uHead;
uniform vec3 uCar;
uniform vec3 uAhead;
attribute vec4 aGlow;
attribute vec3 aColor;
varying vec4 vGlow;
varying vec3 vColor;
varying float vEdge;
#include <common>
#include <fog_pars_vertex>
void main() {
    vGlow = aGlow;
    vEdge = 1.0;
    vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
    float level = uStreet;
    if ( aGlow.x > 2.5 ) {
        // glass beads send the headlights back where they came from
        vec3 toward = ( modelMatrix * vec4( position, 1.0 ) ).xyz - uCar;
        float away = length( toward );
        float hit = smoothstep( 0.86, 0.97, dot( toward / max( away, 0.01 ), uAhead ) );
        level = uHead * hit * smoothstep( 330.0, 40.0, away );
    }
    if ( aGlow.x > 0.5 && aGlow.x < 3.5 && ( aGlow.x < 1.5 || aGlow.x > 2.5 ) ) {
        // faces you, and is never smaller than a pixel or so
        bool bulb = aGlow.x < 1.5;
        float size = bulb ? aGlow.w : 0.05;
        size = max( size, - mvPosition.z * ( bulb ? 0.0032 : 0.0011 ) );
        // in front of the housing it's in
        mvPosition.xyz *= 1.0 - min( 0.4, ( bulb ? 0.5 : 0.08 ) / max( 1.0, - mvPosition.z ) );
        mvPosition.xy += aGlow.yz * size;
    } else if ( aGlow.x > 1.5 && aGlow.x < 2.5 ) {
        vec3 n = normalize( normalMatrix * normal );
        vEdge = abs( dot( n, normalize( mvPosition.xyz ) ) );
    }
    vColor = aColor * level;
    gl_Position = projectionMatrix * mvPosition;
    // nothing to draw by day
    if ( level < 0.002 ) gl_Position = vec4( 2.0, 2.0, 2.0, 1.0 );
    #include <fog_vertex>
}
`;

const GLOW_FRAGMENT = /* glsl */ `
varying vec4 vGlow;
varying vec3 vColor;
varying float vEdge;
#include <common>
#include <fog_pars_fragment>
void main() {
    float glow;
    if ( vGlow.x < 0.5 ) {
        // the light of a lamp this high up on flat ground
        float r2 = dot( vGlow.yz, vGlow.yz );
        glow = 0.055 * pow( 1.0 + r2 * 2.6, -2.0 ) * smoothstep( 1.0, 0.55, r2 );
    } else if ( vGlow.x < 1.5 ) {
        float r = length( vGlow.yz );
        glow = 2.6 * smoothstep( 0.3, 0.16, r ) + 0.16 * pow( max( 0.0, 1.0 - r ), 2.5 );
    } else if ( vGlow.x < 2.5 ) {
        // multisampling reads a little past the edges, and pow() of that is NaN
        glow = 0.03 * vEdge * vEdge * pow( clamp( 1.0 - vGlow.y, 0.0, 1.0 ), 1.7 );
    } else if ( vGlow.x < 3.5 ) {
        glow = 1.5 * smoothstep( 1.0, 0.5, length( vGlow.yz ) );
    } else {
        // the white of the chevrons (boardTexture)
        float across = fract( vGlow.y * 3.0 - abs( vGlow.z - 0.5 ) * 0.9 );
        glow = 0.5 * step( 0.5, across );
    }
    gl_FragColor = vec4( vColor * glow, 1.0 );
    #ifdef USE_FOG
        gl_FragColor.rgb *= exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

type LampSpot = {
    // the glass, and the way over to the road
    head: THREE.Vector3;
    color: THREE.Color;
};

// red and white chevrons that point toward +u
const boardTexture = () => {
    const canvas = document.createElement('canvas');
    canvas.width = 192;
    canvas.height = 80;
    const texture = new THREE.CanvasTexture(canvas);
    texture.colorSpace = THREE.SRGBColorSpace;
    texture.anisotropy = 4;
    const ctx = canvas.getContext('2d');
    if (!ctx) return texture;
    ctx.fillStyle = '#b3141b';
    ctx.fillRect(0, 0, 192, 80);
    ctx.fillStyle = '#e9e9e4';
    for (let k = -1; k < 4; k++) {
        const x = (k + 0.5) * 64;
        ctx.beginPath();
        ctx.moveTo(x + 28.8, 0);
        ctx.lineTo(x, 40);
        ctx.lineTo(x + 28.8, 80);
        ctx.lineTo(x + 60.8, 80);
        ctx.lineTo(x + 32, 40);
        ctx.lineTo(x + 60.8, 0);
        ctx.fill();
    }
    return texture;
};

const paint = (geometry: THREE.BufferGeometry, hex: number) => {
    const color = new THREE.Color(hex);
    const colors = new Float32Array(geometry.attributes.position.count * 3);
    for (let i = 0; i < colors.length; i += 3) color.toArray(colors, i);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));
    return geometry;
};

const joined = (parts: THREE.BufferGeometry[]) => {
    const merged = mergeGeometries(parts, false) as THREE.BufferGeometry;
    parts.forEach((part) => part.dispose());
    return merged;
};

// a pole at the origin whose arm bends out over +x
const poleGeometry = () => {
    const shaft = new THREE.CylinderGeometry(0.07, 0.12, POLE_HEIGHT - 0.4, 8, 1, true);
    shaft.translate(0, (POLE_HEIGHT - 0.4) / 2 - 0.8, 0);
    const arm = new THREE.TubeGeometry(
        new THREE.CubicBezierCurve3(
            new THREE.Vector3(0, POLE_HEIGHT - 1.25, 0),
            new THREE.Vector3(0, POLE_HEIGHT + 0.05, 0),
            new THREE.Vector3(0.7, POLE_HEIGHT + 0.25, 0),
            new THREE.Vector3(ARM_REACH - 0.35, POLE_HEIGHT + 0.14, 0)
        ),
        9,
        0.055,
        6
    );
    const head = new THREE.BoxGeometry(0.95, 0.11, 0.34);
    head.translate(ARM_REACH, POLE_HEIGHT + 0.13, 0);
    const foot = new THREE.CylinderGeometry(0.17, 0.17, 1.4, 8);
    foot.translate(0, -0.3, 0);
    return joined([
        paint(shaft, 0x7d848a),
        paint(arm, 0x7d848a),
        paint(head, 0x3c4247),
        paint(foot, 0x5d6368),
    ]);
};

// a mast with two rows of floods, tipped down at +x
const towerGeometry = () => {
    const mast = new THREE.CylinderGeometry(0.22, 0.46, TOWER_HEIGHT + 1, 10, 1, true);
    mast.translate(0, (TOWER_HEIGHT - 1) / 2, 0);
    const parts = [paint(mast, 0x868d93)];
    [0, 1].forEach((row) => {
        const bar = new THREE.BoxGeometry(0.14, 0.14, 4.6);
        bar.translate(0.25, TOWER_HEIGHT - 1 + row * 1.25, 0);
        parts.push(paint(bar, 0x5d6368));
        for (let i = 0; i < 4; i++) {
            const flood = new THREE.BoxGeometry(0.3, 0.72, 0.86);
            flood.rotateZ(-0.5);
            flood.translate(0.52, TOWER_HEIGHT - 1 + row * 1.25, (i - 1.5) * 1.15);
            parts.push(paint(flood, 0x33383c));
        }
    });
    return joined(parts);
};

// the additive mesh's corners, put down around an origin near the lamps:
// the park is 26 km out, where a float is too coarse
class GlowBuilder {
    readonly origin = new THREE.Vector3();
    private position: number[] = [];
    private normal: number[] = [];
    private glow: number[] = [];
    private color: number[] = [];
    private index: number[] = [];

    vertex(at: THREE.Vector3, normal: THREE.Vector3, kind: number, u: number, v: number, w: number, color: THREE.Color) {
        this.position.push(at.x - this.origin.x, at.y - this.origin.y, at.z - this.origin.z);
        this.normal.push(normal.x, normal.y, normal.z);
        this.glow.push(kind, u, v, w);
        this.color.push(color.r, color.g, color.b);
        return this.position.length / 3 - 1;
    }

    quad(a: number, b: number, c: number, d: number) {
        this.index.push(a, b, c, a, c, d);
    }

    // a point that faces the camera
    point(at: THREE.Vector3, kind: number, size: number, color: THREE.Color) {
        const up = THREE.Object3D.DEFAULT_UP;
        const first = this.vertex(at, up, kind, -1, -1, size, color);
        this.vertex(at, up, kind, 1, -1, size, color);
        this.vertex(at, up, kind, 1, 1, size, color);
        this.vertex(at, up, kind, -1, 1, size, color);
        this.quad(first, first + 1, first + 2, first + 3);
    }

    build() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
        geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normal, 3));
        geometry.setAttribute('aGlow', new THREE.Float32BufferAttribute(this.glow, 4));
        geometry.setAttribute('aColor', new THREE.Float32BufferAttribute(this.color, 3));
        geometry.setIndex(this.index);
        return geometry;
    }
}

export default class TrackLamps {
    readonly root = new THREE.Group();
    // where the light of each street lamp comes from, x y z after x y z
    heads = new Float32Array(0);
    colors = new Float32Array(0);
    // how much the towers light the whole place, beside the moon
    flood = 0;
    // built when constructed, or with defer by running pending
    pending: Steps;

    private uniforms = {
        uStreet: { value: 0 },
        uHead: { value: 0 },
        uCar: { value: new THREE.Vector3() },
        uAhead: { value: new THREE.Vector3(0, 0, 1) },
    };
    private glow: THREE.Mesh | null = null;

    private point = new THREE.Vector3();
    private tangent = new THREE.Vector3();
    private normal = new THREE.Vector3();
    private side = new THREE.Vector3();
    private readonly right = new THREE.Vector3(1, 0, 0);

    constructor(parent: THREE.Object3D, private track: NordschleifeTrack, defer = false) {
        this.root.name = 'race-track-lamps';
        parent.add(this.root);
        this.pending = this.build();
        if (!defer) drain(this.pending);
    }

    get count() {
        return this.heads.length / 3;
    }

    // street: how far the lamps along the road are up. car and ahead: where
    // the headlights are and point, for what shines back at them
    setLevels(street: number, headlights: number, car: THREE.Vector3, ahead: THREE.Vector3) {
        this.uniforms.uStreet.value = street;
        this.uniforms.uHead.value = headlights;
        this.uniforms.uCar.value.copy(car);
        this.uniforms.uAhead.value.copy(ahead);
        if (this.glow) this.glow.visible = street > 0.002 || headlights > 0.002;
    }

    private frameAt(meters: number) {
        const { track } = this;
        const t = ((((meters * track.distanceScale) / track.length) % 1) + 1) % 1;
        track.getRibbonFrame(track.visualCurve, t, this.point, this.tangent, this.normal, this.side, this.right);
        return t;
    }

    // how the road turns here, 1/m, more than 0 to the left
    private bendAt(meters: number) {
        const before = new THREE.Vector3();
        this.frameAt(meters - 14);
        before.copy(this.tangent);
        this.frameAt(meters + 14);
        const { tangent } = this;
        const cross = before.z * tangent.x - before.x * tangent.z;
        return Math.asin(THREE.MathUtils.clamp(cross, -1, 1)) / 28;
    }

    private *build(): Steps {
        const park = this.track.name === DRIFT_PARK_NAME;
        const lap = this.track.length / this.track.distanceScale;
        const builder = new GlowBuilder();
        this.frameAt(0);
        builder.origin.copy(this.point);

        const poles: THREE.Matrix4[] = [];
        const spots: LampSpot[] = [];
        const runs: Run[] = park
            ? [{ from: 12, to: lap - 20, every: PARK_POST_EVERY, side: 'outer', cool: true }]
            : RING_RUNS;
        for (const run of runs) {
            const count = Math.max(1, Math.round((run.to - run.from) / run.every));
            for (let i = 0; i <= count; i++) {
                const meters = run.from + ((run.to - run.from) * i) / count;
                if (this.underBridge(meters)) continue;
                spots.push(this.placeLamp(meters, i, run, poles, builder));
                yield 'lamps:pole';
            }
        }
        this.heads = new Float32Array(spots.flatMap(({ head }) => head.toArray()));
        this.colors = new Float32Array(spots.flatMap(({ color }) => color.toArray()));
        const steel = new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.55, roughness: 0.5 });
        this.addInstances('race-lamp-poles', poleGeometry(), steel, poles);

        if (park) {
            this.flood = 1;
            const towers: THREE.Matrix4[] = [];
            for (let i = 0; i < PARK_TOWERS; i++) this.placeTower(((i + 0.35) * lap) / PARK_TOWERS, towers, builder);
            this.addInstances('race-lamp-towers', towerGeometry(), steel, towers);
        } else {
            yield* this.buildBoards(lap, builder);
        }
        yield 'lamps:boards';
        this.buildReflectors(lap, builder);

        const material = new THREE.ShaderMaterial({
            name: 'race-track-glow',
            vertexShader: GLOW_VERTEX,
            fragmentShader: GLOW_FRAGMENT,
            uniforms: { ...THREE.UniformsUtils.clone(THREE.UniformsLib.fog), ...this.uniforms },
            blending: THREE.AdditiveBlending,
            transparent: true,
            depthWrite: false,
            side: THREE.DoubleSide,
            forceSinglePass: true,
            fog: true,
            polygonOffset: true,
            polygonOffsetFactor: -3,
            polygonOffsetUnits: -6,
        });
        const glow = new THREE.Mesh(builder.build(), material);
        glow.name = 'race-track-glow';
        glow.position.copy(builder.origin);
        // under the cars' shadows, lamps and smoke
        glow.renderOrder = 2;
        glow.visible = false;
        this.root.add(glow);
        this.glow = glow;
        yield 'lamps:glow';
    }

    private underBridge(meters: number) {
        return this.track.bridges.some(({ distance }) => Math.abs(distance - meters) < BRIDGE_CLEAR);
    }

    private addInstances(name: string, geometry: THREE.BufferGeometry, material: THREE.Material, at: THREE.Matrix4[]) {
        const mesh = new THREE.InstancedMesh(geometry, material, at.length);
        mesh.name = name;
        at.forEach((matrix, i) => mesh.setMatrixAt(i, matrix));
        mesh.computeBoundingSphere();
        this.root.add(mesh);
    }

    private placeLamp(meters: number, i: number, run: Run, poles: THREE.Matrix4[], builder: GlowBuilder): LampSpot {
        const { track, point, normal, side } = this;
        const bend = this.bendAt(meters);
        const t = this.frameAt(meters);
        let sign = i % 2 ? 1 : -1;
        if (run.side === 'outer' && Math.abs(bend) > 1 / 400) {
            sign = bend > 0 ? -1 : 1;
            if (track.getVergeHalfWidth(t, sign) > OUTER_VERGE_MAX && track.name !== DRIFT_PARK_NAME) sign = -sign;
        }
        const across = track.getVergeHalfWidth(t, sign) + BEHIND_BARRIER;
        const foot = point.clone().addScaledVector(side, sign * across);
        const inward = side.clone().multiplyScalar(-sign).setY(0).normalize();
        const up = THREE.Object3D.DEFAULT_UP;
        poles.push(
            new THREE.Matrix4()
                .makeBasis(inward, up, new THREE.Vector3().crossVectors(inward, up))
                .setPosition(foot)
        );
        const color = run.cool ? COOL : WARM;
        const glass = foot.clone().addScaledVector(inward, ARM_REACH);
        glass.y += POLE_HEIGHT + 0.05;
        builder.point(glass, BULB, 0.85, color);

        // a faint shaft of lit air under the head
        const rings = [0, 1].map((ring) => {
            const first: number[] = [];
            for (let k = 0; k <= 14; k++) {
                const turn = (k / 14) * Math.PI * 2;
                const out = inward.clone().multiplyScalar(Math.cos(turn));
                out.x += -inward.z * Math.sin(turn);
                out.z += inward.x * Math.sin(turn);
                const at = glass.clone().addScaledVector(out, ring ? 3.1 : 0.2);
                at.y -= ring * (POLE_HEIGHT - 1.2);
                at.addScaledVector(inward, ring * 1.1);
                first.push(builder.vertex(at, out, SHAFT, ring, 0, 0, color));
            }
            return first;
        });
        for (let k = 0; k < 14; k++) builder.quad(rings[0][k], rings[0][k + 1], rings[1][k + 1], rings[1][k]);

        // the head leans over the road, so its light lands out on it
        const middle = Math.max(0, across - ARM_REACH - 3.5);
        this.placePool(meters, sign * middle, POOL_REACH, across - 0.8, color, builder);
        // the real light hangs a little further in than the glass
        const head = glass.clone().addScaledVector(inward, Math.min(3, middle));
        head.y = Math.max(head.y - 0.4, foot.y + 6);
        return { head, color };
    }

    // a sheet on the road and its verges, bent to them
    private placePool(meters: number, middle: number, reach: number, edge: number, color: THREE.Color, builder: GlowBuilder) {
        const at = new THREE.Vector3();
        const rows: number[][] = [];
        for (let i = 0; i <= POOL_ALONG; i++) {
            const along = (i / POOL_ALONG) * 2 - 1;
            this.frameAt(meters + along * reach);
            const row: number[] = [];
            for (let k = 0; k <= POOL_ACROSS; k++) {
                const across = THREE.MathUtils.clamp(middle + ((k / POOL_ACROSS) * 2 - 1) * reach, -edge, edge);
                at.copy(this.point).addScaledVector(this.side, across).addScaledVector(this.normal, POOL_LIFT);
                row.push(builder.vertex(at, this.normal, POOL, along, (across - middle) / reach, 0, color));
            }
            rows.push(row);
        }
        for (let i = 0; i < POOL_ALONG; i++) {
            for (let k = 0; k < POOL_ACROSS; k++) builder.quad(rows[i][k], rows[i][k + 1], rows[i + 1][k + 1], rows[i + 1][k]);
        }
    }

    private placeTower(meters: number, towers: THREE.Matrix4[], builder: GlowBuilder) {
        const { track, point, side } = this;
        const sign = this.bendAt(meters) > 0 ? -1 : 1;
        const t = this.frameAt(meters);
        const across = track.getVergeHalfWidth(t, sign) + TOWER_BEHIND;
        const foot = point.clone().addScaledVector(side, sign * across);
        const inward = side.clone().multiplyScalar(-sign).setY(0).normalize();
        const along = new THREE.Vector3().crossVectors(inward, THREE.Object3D.DEFAULT_UP);
        towers.push(new THREE.Matrix4().makeBasis(inward, THREE.Object3D.DEFAULT_UP, along).setPosition(foot));
        [0, 1].forEach((row) => {
            for (let i = 0; i < 4; i++) {
                const glass = foot
                    .clone()
                    .addScaledVector(inward, 0.7)
                    .addScaledVector(along, (i - 1.5) * 1.15);
                glass.y += TOWER_HEIGHT - 1.05 + row * 1.25;
                builder.point(glass, BULB, 1.5, COOL);
            }
        });
        this.placePool(meters, sign * across * 0.3, 34, across - TOWER_BEHIND - 0.4, COOL, builder);
    }

    // on the armco's top, white on the right of the lap and amber on the left
    private buildReflectors(lap: number, builder: GlowBuilder) {
        const white = new THREE.Color(0xe8f0ff);
        const amber = new THREE.Color(0xff9a2e);
        const at = new THREE.Vector3();
        const count = Math.floor(lap / REFLECTOR_EVERY);
        for (let i = 0; i < count; i++) {
            const t = this.frameAt((i * lap) / count);
            [1, -1].forEach((sign) => {
                at.copy(this.point)
                    .addScaledVector(this.side, sign * (this.track.getVergeHalfWidth(t, sign) + 0.02))
                    .addScaledVector(this.normal, REFLECTOR_HEIGHT);
                builder.point(at, REFLECTOR, 0, sign > 0 ? amber : white);
            });
        }
    }

    private *buildBoards(lap: number, builder: GlowBuilder): Steps {
        const parts: THREE.BufferGeometry[] = [];
        const white = new THREE.Color(0xf4f6ff);
        const matrix = new THREE.Matrix4();
        const count = Math.floor(lap / BOARD_EVERY);
        for (let i = 0; i < count; i++) {
            const meters = i * BOARD_EVERY;
            const bend = this.bendAt(meters);
            if (i % 40 === 0) yield 'lamps:board';
            if (Math.abs(bend) < 1 / BOARD_RADIUS) continue;
            const t = this.frameAt(meters);
            const sign = bend > 0 ? -1 : 1;
            const foot = this.point
                .clone()
                .addScaledVector(this.side, sign * (this.track.getVergeHalfWidth(t, sign) + 0.45));
            // turned to the cars coming up to it
            const facing = this.tangent.clone().negate().addScaledVector(this.side, -sign * 0.75).setY(0).normalize();
            const across = new THREE.Vector3().crossVectors(THREE.Object3D.DEFAULT_UP, facing);
            // +u is to the right of whoever reads it
            const points = bend > 0 ? -1 : 1;
            const board = new THREE.PlaneGeometry(BOARD_WIDTH, BOARD_HEIGHT);
            const uv = board.attributes.uv;
            if (points < 0) for (let k = 0; k < uv.count; k++) uv.setX(k, 1 - uv.getX(k));
            board.translate(0, BOARD_MIDDLE, 0);
            matrix.makeBasis(across, THREE.Object3D.DEFAULT_UP, facing).setPosition(foot);
            const legs = [-1, 1].map((end) => {
                const leg = new THREE.PlaneGeometry(0.06, 1.7);
                // the red corner of the picture
                const legUv = leg.attributes.uv;
                for (let k = 0; k < legUv.count; k++) legUv.setXY(k, 0.01, 0.5);
                leg.translate(end * 0.4, BOARD_MIDDLE - 0.95, -0.02);
                return leg;
            });
            const part = joined([board, ...legs]);
            part.applyMatrix4(matrix);
            parts.push(part);
            const corners = [
                [-1, -1],
                [1, -1],
                [1, 1],
                [-1, 1],
            ].map(([x, y]) => {
                const at = foot
                    .clone()
                    .addScaledVector(across, (x * BOARD_WIDTH) / 2)
                    .addScaledVector(facing, 0.02);
                at.y += BOARD_MIDDLE + (y * BOARD_HEIGHT) / 2;
                return builder.vertex(at, facing, BOARD, (x * points + 1) / 2, (y + 1) / 2, 0, white);
            });
            builder.quad(corners[0], corners[1], corners[2], corners[3]);
        }
        if (!parts.length) return;
        const boards = new THREE.Mesh(
            joined(parts),
            new THREE.MeshStandardMaterial({ map: boardTexture(), roughness: 0.55, side: THREE.DoubleSide })
        );
        boards.name = 'race-chevron-boards';
        this.root.add(boards);
    }
}

const POOL_LIGHTS = 3;
export const POOL_AHEAD = 13;
const LAMP_REACH = 34;
const LAMP_INTENSITY = 150;
const LAMP_DECAY = 1.7;

// the few real lights, moved to the lamps nearest the car. always the same
// number of them: a light more or less links every program again
export class LampPool {
    readonly lights: THREE.PointLight[] = [];
    // nearest first, with one more than there are lights
    readonly nearest = new Int32Array(POOL_LIGHTS + 1).fill(-1);
    private distances = new Float64Array(POOL_LIGHTS + 1);

    constructor(parent: THREE.Object3D) {
        for (let i = 0; i < POOL_LIGHTS; i++) {
            const light = new THREE.PointLight(0xffffff, 0, LAMP_REACH, LAMP_DECAY);
            light.name = 'race-street-light';
            this.lights.push(light);
            parent.add(light);
        }
    }

    // ahead: the way the car points. strength: 0 off, 1 on
    update(lamps: TrackLamps, car: THREE.Vector3, ahead: THREE.Vector3, strength: number) {
        const { nearest, distances, lights } = this;
        const { heads, colors } = lamps;
        nearest.fill(-1);
        distances.fill(Infinity);
        const last = nearest.length - 1;
        const x = car.x + ahead.x * POOL_AHEAD;
        const z = car.z + ahead.z * POOL_AHEAD;
        for (let i = 0; i < heads.length && strength > 0; i += 3) {
            const dx = heads[i] - x;
            const dz = heads[i + 2] - z;
            // not hypot: it allocates for every lamp
            const away = Math.sqrt(dx * dx + dz * dz);
            if (away >= distances[last]) continue;
            let slot = last;
            while (slot > 0 && distances[slot - 1] > away) {
                distances[slot] = distances[slot - 1];
                nearest[slot] = nearest[slot - 1];
                slot--;
            }
            distances[slot] = away;
            nearest[slot] = i / 3;
        }
        // a lamp has faded out by the time the next one takes its light over
        const edge = distances[last];
        for (let i = 0; i < lights.length; i++) {
            const light = lights[i];
            const lamp = nearest[i] * 3;
            if (lamp < 0) {
                light.intensity = 0;
                continue;
            }
            const share = edge === Infinity ? 1 : Math.min(1, (edge - distances[i]) / (edge * 0.35));
            light.intensity = LAMP_INTENSITY * strength * share;
            light.position.fromArray(heads, lamp);
            light.color.fromArray(colors, lamp);
        }
    }
}
