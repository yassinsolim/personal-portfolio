// a car's own lamps, lit. the exports have their lamps as ordinary dull
// materials, one atlas for the headlights, the taillights and the markers more
// often than not, so nothing about a material says what should glow. the
// triangles of the lamps are picked out by material and by where they are on
// the car, and drawn again over themselves, adding light where the lamp's own
// texture has a clear or a red lens. the model isn't touched: off, nothing of
// this is drawn
import * as THREE from 'three';

// what a triangle is part of, and which level of LampMesh lights it
const HEAD = 0;
const TAIL = 1;
const THIRD = 2;

export type LampAnchors = {
    // the middle of the left one, the right one mirrors it. car frame, meters
    head: [number, number, number];
    tail: [number, number, number];
    third: [number, number, number] | null;
    // the car's ends, and the ground under it
    front: number;
    rear: number;
    ground: number;
};

type Region = { x?: [number, number]; y?: [number, number]; z?: [number, number] };
// a kind's lamps: materials, and where they count (|x|, y and z in meters).
// glow is how much of it lights evenly, for a lamp with no texture to go by.
// unlit: only the bulbs show on it
type Part = Region & { material: RegExp; glow?: number; unlit?: boolean };
// the middle of a projector on the left, mirrored on the right, and its radius
type Bulb = [number, number, number, number];
type Lamps = { head: Part[]; tail: Part[]; third?: Part[]; bulbs?: Bulb[] };

// a lamp sits in the last stretch of the car. in between are mirrors, side
// markers and the cabin
const HEAD_FROM = 1.25;
const TAIL_TO = -1.3;

const same = (material: RegExp, extra: Partial<Lamps> = {}): Lamps => ({
    head: [{ material }],
    tail: [{ material }],
    ...extra,
});
const withLens = (material: RegExp, lens: RegExp, extra: Partial<Lamps> = {}, glow = 0.16): Lamps => ({
    head: [{ material }],
    tail: [{ material }, { material: lens, glow }],
    ...extra,
});

// tubes the texture has as pale as clear glass: they glow evenly
const PALE_TAIL: Part[] = [{ material: /LightEmissiveA_/i, glow: 0.45 }, { material: /LightA_/i }];

const LAMPS: Record<string, Lamps> = {
    // a line of leds in a dark lens, so the lens glows a little too
    'amg-one': {
        head: [{ material: /AMGMAT_Lights/i }],
        tail: [{ material: /AMGMAT_Lights/i, glow: 0.2 }],
    },
    'bmw-e92-m3': {
        head: [{ material: /e92_(highbeam|runninglight)/i, glow: 0.8 }],
        tail: [{ material: /e92_signal_R_alt/i }],
    },
    'amg-c63-507': withLens(/LightA_/i, /red_glass/i, {
        bulbs: [
            [0.686, 0.338, 1.801, 0.045],
            [0.545, 0.307, 1.871, 0.03],
        ],
    }),
    'amg-c63s-coupe': withLens(/MAT_Lights/i, /light_glass/i, {}, 0.1),
    'amg-c43-coupe': {
        head: [
            { material: /c43MAT_Headlight_DRL/i, glow: 0.78 },
            { material: /c43MAT_Headlight_Beam/i, glow: 0.95 },
            { material: /MAT_Lights/i },
        ],
        tail: [
            { material: /c43MAT_Taillight_Tail/i, glow: 0.85 },
            { material: /c43MAT_Taillight_Lens/i, glow: 0.1 },
            { material: /MAT_Lights/i },
        ],
        third: [
            { material: /c43MAT_Taillight_Stop/i, glow: 0.95 },
        ],
        bulbs: [
            [0.662, 0.305, 1.821, 0.045],
            [0.732, 0.335, 1.777, 0.025],
            [0.769, 0.342, 1.724, 0.025],
        ],
    },
    'bmw-f82-m4': {
        head: [{ material: /ARm4_(highbeam|lowbeam|runninglight)/i, glow: 0.8 }],
        tail: [{ material: /ARm4_(taillight|headsignal_L)_alt/i, glow: 0.8 }],
    },
    'bmw-f90-m5-competition': same(/MAT_Lights/i),
    'bmw-m8-competition-coupe': withLens(/LightA_/i, /red_glass/i, {
        bulbs: [
            [0.78, 0.351, 1.846, 0.04],
            [0.613, 0.324, 1.977, 0.04],
        ],
    }),
    'mercedes-gt63s-edition-one': {
        head: [{ material: /Front.DRL/i, glow: 0.9 }],
        tail: [
            { material: /Tail.lights/i, glow: 0.9 },
            { material: /Tail.glass/i, glow: 0.16 },
        ],
        third: [{ material: /Tail.glass/i, glow: 0.9, y: [0.8, 1.2] }],
    },
    'toyota-crown-platinum': {
        head: [
            { material: /lightt/i, glow: 0.9 },
            { material: /^mirror$/i, unlit: true, x: [0.5, 0.8], y: [0.37, 0.5], z: [1.65, 1.95] },
        ],
        tail: [
            { material: /Red_Light/i, glow: 0.9 },
            { material: /GlassRed/i, glow: 0.16 },
        ],
        bulbs: [
            [0.735, 0.436, 1.765, 0.03],
            [0.682, 0.432, 1.815, 0.03],
            [0.628, 0.425, 1.853, 0.03],
            [0.569, 0.416, 1.887, 0.03],
        ],
    },
    'lamborghini-huracan': same(/Light(Emissive)?A_/i, {
        tail: PALE_TAIL,
        third: [{ material: /LightEmissiveA_/i, glow: 0.45, x: [0, 0.4] }],
    }),
    'lamborghini-aventador-s': withLens(/LightBucket/i, /LightGlassNormal_Red/i),
    'ferrari-laferrari': same(/MAT_Light/i, {
        third: [{ material: /MAT_Light/i, x: [0, 0.3], y: [0.55, 0.8], z: [-1.3, 0] }],
        bulbs: [[0.749, 0.197, 2.132, 0.045]],
    }),
    'ferrari-sf90-stradale': same(/Light(Emissive)?A_/i, {
        tail: PALE_TAIL,
        bulbs: [
            [0.803, 0.256, 2.044, 0.035],
            [0.683, 0.234, 2.15, 0.035],
        ],
    }),
    'porsche-918-spyder': withLens(/LightA_/i, /red_glass/i, {
        bulbs: [
            [0.767, 0.288, 2.025, 0.028],
            [0.668, 0.285, 2.028, 0.028],
            [0.762, 0.21, 2.031, 0.028],
            [0.67, 0.202, 2.029, 0.028],
            [0.716, 0.244, 2.027, 0.035],
        ],
    }),
    'bugatti-chiron-super-sport': withLens(/LightA_/i, /red_glass/i, {
        bulbs: [
            [0.842, 0.275, 2.013, 0.032],
            [0.757, 0.267, 2.059, 0.032],
            [0.665, 0.257, 2.104, 0.032],
            [0.578, 0.25, 2.145, 0.032],
        ],
    }),
    'mclaren-senna': withLens(/LightA_/i, /red_glass/i, {
        bulbs: [
            [0.796, 0.246, 2.143, 0.026],
            [0.756, 0.238, 2.157, 0.026],
            [0.727, 0.246, 2.218, 0.022],
            [0.691, 0.234, 2.231, 0.022],
        ],
    }),
    'mclaren-p1': {
        head: [{ material: /Headlights/i }],
        tail: [{ material: /Taillights/i }],
        bulbs: [[0.8, 0.248, 2.016, 0.04]],
    },
    'koenigsegg-jesko': same(/_lights1/i, {
        bulbs: [
            [0.813, 0.286, 1.933, 0.035],
            [0.781, 0.224, 2.016, 0.035],
        ],
    }),
    'pagani-huayra': {
        head: [
            { material: /pag_runninglight/i, glow: 0.8 },
            { material: /PAG_HUAYRA_MISC/i, unlit: true, x: [0.5, 0.86], y: [0.08, 0.36], z: [1.7, 2.1] },
        ],
        tail: [{ material: /pag_(taillight|lights)/i, glow: 0.6 }],
        third: [{ material: /pag_brakelight/i, glow: 0.9 }],
        bulbs: [
            [0.743, 0.289, 1.838, 0.04],
            [0.601, 0.262, 1.863, 0.04],
            [0.723, 0.191, 1.912, 0.035],
            [0.576, 0.172, 1.934, 0.035],
        ],
    },
    'aston-martin-valkyrie': withLens(/LightA_/i, /red_zad_fara/i, {
        bulbs: [[0.817, 0.192, 2.111, 0.045]],
    }),
    'toyota-supra-mk4': withLens(/LightA/i, /GlassRed/i, {
        bulbs: [
            [0.642, 0.297, 1.831, 0.035],
            [0.536, 0.301, 1.899, 0.035],
        ],
    }),
};
// left and right
const MAX_BULBS = 10;
// a car that isn't listed, or one whose materials were renamed
const ANY: Lamps = same(/(head|tail|brake|rear|front)?_?(lights?|lamps?)(?!.*glass)/i);
// the lamp between the tail lamps, wherever it's high enough
const THIRD_HALF_WIDTH = 0.34;

const VERTEX = /* glsl */ `
attribute vec4 aLamp;
varying vec2 vLampUv;
varying vec4 vLamp;
varying vec3 vNormalView;
varying vec3 vView;
varying vec3 vAt;
#include <common>
#include <fog_pars_vertex>
void main() {
    vAt = position;
    vLampUv = uv;
    vLamp = aLamp;
    vNormalView = normalMatrix * normal;
    vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
    vView = - mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform sampler2D uMap;
uniform vec3 uLevels;
uniform vec4 uBulbs[ ${MAX_BULBS} ];
varying vec2 vLampUv;
varying vec4 vLamp;
varying vec3 vNormalView;
varying vec3 vView;
varying vec3 vAt;
#include <common>
#include <fog_pars_fragment>
void main() {
    // color, and how much of it glows whatever the texture says
    float kind = floor( vLamp.a * 3.999 );
    float even = fract( vLamp.a * 3.999 );
    vec3 tex = texture2D( uMap, vLampUv ).rgb * vLamp.rgb;
    float hi = max( tex.r, max( tex.g, tex.b ) );
    float lo = min( tex.r, min( tex.g, tex.b ) );
    // a normal packed to nothing would be NaN, and the bloom spreads those
    float facing = abs( dot( normalize( vNormalView + 1e-5 ), normalize( vView ) ) );
    vec3 glow;
    if ( kind < 0.5 ) {
        // clear lenses and reflectors. amber markers have no blue, and the
        // black housing nothing
        float lit = max( smoothstep( 0.1, 0.7, lo ), even );
        for ( int i = 0; i < ${MAX_BULBS}; i ++ ) {
            vec3 off = ( vAt - uBulbs[ i ].xyz ) * uBulbs[ i ].w;
            lit = max( lit, exp( - dot( off, off ) ) );
        }
        glow = vec3( 0.86, 0.94, 1.0 ) * ( 0.5 * lit + 4.3 * lit * lit * lit ) * mix( 0.5, 1.0, facing ) * uLevels.x;
    } else {
        float red = clamp( ( tex.r - 0.5 * ( tex.g + tex.b ) ) / max( hi, 0.04 ), 0.0, 1.0 );
        float lit = max( red * smoothstep( 0.03, 0.4, tex.r ) + 0.1 * lo, even );
        float level = kind < 1.5 ? uLevels.y : uLevels.z;
        // the middle of the lens runs hot, its edge stays deep red. the red of
        // an led is outside srgb, hence below zero: agx turns the reddest srgb
        // red salmon at this brightness
        glow = vec3( 1.0, - 0.1, 0.012 ) * ( lit * mix( 0.45, 1.0, facing * facing ) * ( level + 0.45 * level * level * level ) );
    }
    gl_FragColor = vec4( glow, 1.0 );
    #ifdef USE_FOG
        // the lamps shine through haze better than the car around them
        gl_FragColor.rgb *= exp( - fogDensity * fogDensity * vFogDepth * vFogDepth * 0.35 );
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

// a mesh with its own brightness. clones share the material (another player's
// car, a ghost), so it's set as each one is drawn
export class LevelMesh extends THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial> {
    readonly levels = new THREE.Vector3();

    setLevels(x: number, y: number, z: number) {
        this.levels.set(x, y, z);
        this.visible = x + y + z > 0.002;
    }

    onBeforeRender = () => {
        this.material.uniforms.uLevels.value.copy(this.levels);
        this.material.uniformsNeedUpdate = true;
    };
}

export class LampMesh extends LevelMesh {}

let white: THREE.DataTexture | null = null;
const whiteTexture = () => {
    if (!white) {
        white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        white.needsUpdate = true;
    }
    return white;
};

const lampMaterial = (map: THREE.Texture | null, bulbs: THREE.Vector4[]) => {
    const material = new THREE.ShaderMaterial({
        name: 'race-lamps',
        vertexShader: VERTEX,
        fragmentShader: FRAGMENT,
        uniforms: THREE.UniformsUtils.merge([THREE.UniformsLib.fog, { uLevels: { value: new THREE.Vector3() } }]),
        blending: THREE.AdditiveBlending,
        transparent: true,
        depthWrite: false,
        side: THREE.DoubleSide,
        forceSinglePass: true,
        fog: true,
        polygonOffset: true,
        polygonOffsetFactor: -1,
        polygonOffsetUnits: -2,
    });
    // by reference: merge() above would copy it, and the car still uses it
    material.uniforms.uMap = { value: map || whiteTexture() };
    material.uniforms.uBulbs = { value: bulbs };
    return material;
};

const inside = (value: number, range?: [number, number]) => !range || (value >= range[0] && value <= range[1]);

// what one map's lamps add up to
class LampGeometry {
    position: number[] = [];
    normal: number[] = [];
    uv: number[] = [];
    lamp: number[] = [];
    index: number[] = [];

    build() {
        const geometry = new THREE.BufferGeometry();
        geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.position, 3));
        geometry.setAttribute('normal', new THREE.BufferAttribute(new Int8Array(this.normal), 4, true));
        geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.uv, 2));
        geometry.setAttribute('aLamp', new THREE.BufferAttribute(new Uint8Array(this.lamp), 4, true));
        geometry.setIndex(this.index);
        geometry.computeBoundingSphere();
        return geometry;
    }
}

// the middle of a kind's lamps, by area, on one side of the car
class Middle {
    private area = 0;
    private sum = new THREE.Vector3();
    add(center: THREE.Vector3, area: number) {
        this.area += area;
        this.sum.x += Math.abs(center.x) * area;
        this.sum.y += center.y * area;
        this.sum.z += center.z * area;
    }
    get(): [number, number, number] | null {
        if (!this.area) return null;
        return [this.sum.x / this.area, this.sum.y / this.area, this.sum.z / this.area];
    }
}

// reads the lamps off a car standing in the race frame (nose to +z, model
// unparented), before its meshes are merged. the caller adds them to the model
export const collectLamps = (model: THREE.Object3D, carId: string, ground: number) => {
    model.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(model);
    const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
    const groups = new Map<THREE.Texture | null, LampGeometry>();
    const middles = [new Middle(), new Middle(), new Middle()];
    const listed = LAMPS[carId] || ANY;

    const pick = (lamps: Lamps, kinds: boolean[]) => {
        const partsOf = (material: THREE.Material) => {
            const named = (parts: Part[] | undefined) => (parts || []).filter((part) => part.material.test(material.name || ''));
            return [
                kinds[HEAD] ? named(lamps.head) : [],
                kinds[TAIL] ? named(lamps.tail) : [],
                kinds[THIRD] ? named(lamps.third) : [],
            ];
        };
        const corners = [new THREE.Vector3(), new THREE.Vector3(), new THREE.Vector3()];
        const center = new THREE.Vector3();
        const edge = new THREE.Vector3();
        const other = new THREE.Vector3();
        const normal = new THREE.Vector3();
        const uv = new THREE.Vector2();
        const found = [0, 0, 0];

        model.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh || Array.isArray(mesh.material)) return;
            const material = mesh.material as THREE.MeshStandardMaterial;
            const [head, tail, third] = partsOf(material);
            if (!head.length && !tail.length && !third.length) return;
            const { position, normal: normals } = mesh.geometry.attributes;
            if (!position) return;
            const map = material.map || null;
            map?.updateMatrix();
            const uvs = mesh.geometry.attributes[map?.channel ? `uv${map.channel}` : 'uv'];
            const group = groups.get(map) || new LampGeometry();
            groups.set(map, group);
            const local = new THREE.Matrix4().multiplyMatrices(toModel, mesh.matrixWorld);
            const normalMatrix = new THREE.Matrix3().getNormalMatrix(local);
            const color = map ? new THREE.Color(1, 1, 1) : material.color || new THREE.Color(1, 1, 1);
            // both kinds of a material can hold the same corner, so not by part
            const black = [...head, ...tail, ...third].every((part) => part.unlit);
            const index = mesh.geometry.index;
            const count = index ? index.count : position.count;
            // a vertex once for each kind and strength it's used with
            const seen = new Map<number, number>();
            const vertex = (at: number, code: number) => {
                const key = at * 256 + code;
                const known = seen.get(key);
                if (known !== undefined) return known;
                const made = group.position.length / 3;
                seen.set(key, made);
                edge.fromBufferAttribute(position, at).applyMatrix4(local);
                group.position.push(edge.x, edge.y, edge.z);
                normal.set(0, 0, 1);
                if (normals) normal.fromBufferAttribute(normals, at).applyMatrix3(normalMatrix).normalize();
                group.normal.push(Math.round(normal.x * 127), Math.round(normal.y * 127), Math.round(normal.z * 127), 0);
                uv.set(0, 0);
                if (uvs) uv.set(uvs.getX(at), uvs.getY(at));
                if (map) uv.applyMatrix3(map.matrix);
                group.uv.push(uv.x, uv.y);
                group.lamp.push(
                    black ? 0 : Math.round(Math.min(1, color.r) * 255),
                    black ? 0 : Math.round(Math.min(1, color.g) * 255),
                    black ? 0 : Math.round(Math.min(1, color.b) * 255),
                    code
                );
                return made;
            };
            for (let i = 0; i + 2 < count; i += 3) {
                const at = [0, 1, 2].map((k) => (index ? index.getX(i + k) : i + k));
                at.forEach((v, k) => corners[k].fromBufferAttribute(position, v).applyMatrix4(mesh.matrixWorld));
                center.copy(corners[0]).add(corners[1]).add(corners[2]).divideScalar(3);
                const x = Math.abs(center.x);
                const within = (part: Part) => inside(x, part.x) && inside(center.y, part.y) && inside(center.z, part.z);
                let kind = THIRD;
                let part = third.find(within);
                if (!part) {
                    kind = center.z > HEAD_FROM ? HEAD : TAIL;
                    part = kind === HEAD ? head.find(within) : center.z < TAIL_TO ? tail.find(within) : undefined;
                    if (part && kind === TAIL && x < THIRD_HALF_WIDTH && center.y > 0.55) kind = THIRD;
                }
                if (!part) continue;
                edge.subVectors(corners[1], corners[0]);
                other.subVectors(corners[2], corners[0]);
                const area = edge.cross(other).length() / 2;
                if (!(area > 0)) continue;
                // the evenly glowing share rides in the kind's quarter
                const code = Math.min(255, Math.round(((kind + Math.min(0.97, part.glow || 0.012)) / 3.999) * 255));
                group.index.push(...at.map((v) => vertex(v, code)));
                // a trim piece around the lamp isn't where the lamp is
                if (!part.unlit) middles[kind].add(center, area);
                found[kind]++;
            }
        });
        return found;
    };

    const found = pick(listed, [true, true, true]);
    if (listed !== ANY && (!found[HEAD] || !found[TAIL])) pick(ANY, [!found[HEAD], !found[TAIL], false]);

    // in the model's own units, a slot that isn't used far away from it all
    const scale = toModel.getMaxScaleOnAxis();
    const bulbs = Array.from({ length: MAX_BULBS }, (_, i) => {
        const bulb = listed.bulbs?.[i >> 1];
        if (!bulb) return new THREE.Vector4(0, 1e3, 0, 1);
        const at = new THREE.Vector3(i % 2 ? -bulb[0] : bulb[0], bulb[1], bulb[2]).applyMatrix4(toModel);
        return new THREE.Vector4(at.x, at.y, at.z, 1 / (bulb[3] * scale));
    });
    const meshes: LampMesh[] = [];
    groups.forEach((group, map) => {
        if (!group.index.length) return;
        const mesh = new LampMesh(group.build(), lampMaterial(map, bulbs));
        mesh.name = 'race-lamps';
        // over the glass in front of it, which has already been drawn
        mesh.renderOrder = 4;
        mesh.visible = false;
        meshes.push(mesh);
    });
    const width = (box.max.x - box.min.x) / 2;
    const anchors: LampAnchors = {
        head: middles[HEAD].get() || [width * 0.72, ground + 0.62, box.max.z - 0.3],
        tail: middles[TAIL].get() || [width * 0.72, ground + 0.75, box.min.z + 0.15],
        third: middles[THIRD].get(),
        front: box.max.z,
        rear: box.min.z,
        ground,
    };
    return { meshes, anchors };
};
