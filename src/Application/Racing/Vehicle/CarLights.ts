import * as THREE from 'three';
import { LampMesh, LevelMesh, type LampAnchors } from './carLamps';

// what a car's lamps do to the air and the road right at the car: a faint beam
// ahead of each headlight and the red on the ground behind. one draw, on every
// car. the light that falls on the world ahead is Headlights, yours only

const BEAM_LENGTH = 11;
const BEAM_SIDES = 20;
const BEAM_START = 0.1;
const BEAM_END = 1.25;
const POOL_LENGTH = 4.4;
const POOL_WIDTH = 3.4;
// over the bumps of the road under it, which the car's pose averages out
const POOL_LIFT = 0.035;

// how bright the tail lamps run beside what they do under braking
const RUNNING = 0.38;
// past this the pedal counts
const BRAKE_FROM = 0.05;

const VERTEX = /* glsl */ `
attribute vec3 aGlow;
varying vec3 vGlow;
varying vec3 vNormalView;
varying vec3 vView;
#include <common>
#include <fog_pars_vertex>
void main() {
    vGlow = aGlow;
    vNormalView = normalMatrix * normal;
    vec4 mvPosition = modelViewMatrix * vec4( position, 1.0 );
    vView = - mvPosition.xyz;
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
}
`;

const FRAGMENT = /* glsl */ `
uniform vec3 uLevels;
varying vec3 vGlow;
varying vec3 vNormalView;
varying vec3 vView;
#include <common>
#include <fog_pars_fragment>
void main() {
    vec3 glow;
    if ( vGlow.z < 0.5 ) {
        // the cone's rim melts away, and so does its far end
        float facing = abs( dot( normalize( vNormalView ), normalize( vView ) ) );
        // multisampling reads a little past the edges, and pow() of that is NaN
        float along = clamp( vGlow.y, 0.0, 1.0 );
        float body = facing * facing * pow( 1.0 - along, 2.2 ) * smoothstep( 0.0, 0.03, along );
        glow = vec3( 0.62, 0.78, 1.0 ) * body * 0.085 * uLevels.x;
    } else {
        // brightest right behind the bumper, one pool under each lamp
        vec2 p = vec2( abs( vGlow.x ) - 0.42, vGlow.y * 1.25 );
        float pool = exp( - dot( p, p ) * 4.6 );
        float edge = ( 1.0 - smoothstep( 0.7, 1.0, abs( vGlow.x ) ) ) * ( 1.0 - smoothstep( 0.65, 1.0, abs( vGlow.y ) ) );
        // the road is close to black, braking would paint it
        glow = vec3( 1.0, 0.03, 0.025 ) * pool * edge * 0.042 * pow( uLevels.y, 0.6 );
    }
    gl_FragColor = vec4( glow, 1.0 );
    #ifdef USE_FOG
        gl_FragColor.rgb *= exp( - fogDensity * fogDensity * vFogDepth * vFogDepth );
    #endif
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
}
`;

let shared: THREE.ShaderMaterial | null = null;
const glowMaterial = () => {
    shared ||= new THREE.ShaderMaterial({
        name: 'race-lamp-glow',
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
        polygonOffsetFactor: -2,
        polygonOffsetUnits: -4,
    });
    return shared;
};

const glowGeometry = ({ head, front, rear, ground }: LampAnchors) => {
    const position: number[] = [];
    const normal: number[] = [];
    const glow: number[] = [];
    const index: number[] = [];
    [1, -1].forEach((side) => {
        const first = position.length / 3;
        for (let ring = 0; ring < 2; ring++) {
            const radius = ring ? BEAM_END : BEAM_START;
            for (let i = 0; i <= BEAM_SIDES; i++) {
                const angle = (i / BEAM_SIDES) * Math.PI * 2;
                const x = Math.cos(angle);
                const y = Math.sin(angle);
                // flat like a low beam, dipping a little
                position.push(
                    side * head[0] + x * radius * 1.25,
                    head[1] + y * radius * 0.5 - ring * 0.3,
                    Math.min(front, head[2] + 0.12) + ring * BEAM_LENGTH
                );
                normal.push(x, y, 0);
                glow.push(0, ring, 0);
                if (ring || i === BEAM_SIDES) continue;
                const a = first + i;
                const b = a + BEAM_SIDES + 1;
                index.push(a, b, a + 1, b, b + 1, a + 1);
            }
        }
    });
    const first = position.length / 3;
    [
        [-1, -1],
        [1, -1],
        [-1, 1],
        [1, 1],
    ].forEach(([x, z]) => {
        position.push((x * POOL_WIDTH) / 2, ground + POOL_LIFT, rear + 0.15 + (z * POOL_LENGTH) / 2);
        normal.push(0, 1, 0);
        glow.push(x, z, 1);
    });
    index.push(first, first + 2, first + 1, first + 2, first + 3, first + 1);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(position, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(normal, 3));
    geometry.setAttribute('aGlow', new THREE.Float32BufferAttribute(glow, 3));
    geometry.setIndex(index);
    geometry.computeBoundingSphere();
    return geometry;
};

export default class CarLights {
    readonly glow = new LevelMesh(new THREE.BufferGeometry(), glowMaterial());
    anchors: LampAnchors | null = null;
    private lamps: LampMesh[] = [];
    private brake = 0;

    // holder: what carries the car's pose, the model's frame
    constructor(holder: THREE.Object3D) {
        this.glow.name = 'race-lamp-glow';
        this.glow.visible = false;
        // under the smoke, with the car's own shadow
        this.glow.renderOrder = 3.6;
        holder.add(this.glow);
    }

    // the car that's on now
    fit(model: THREE.Object3D) {
        this.lamps.length = 0;
        model.traverse((child) => {
            if (child instanceof LampMesh) this.lamps.push(child);
        });
        const anchors = (model.userData.raceLamps as LampAnchors | undefined) || null;
        if (anchors === this.anchors) return;
        this.anchors = anchors;
        this.glow.geometry.dispose();
        this.glow.geometry = anchors ? glowGeometry(anchors) : new THREE.BufferGeometry();
    }

    // on: the lamps' switch, 0..1. night: how dark it is, so a glow that
    // daylight would drown isn't drawn. inside: seen from the driver's seat
    update(deltaSeconds: number, on: number, brake: number, night: number, inside: boolean, shown = 1) {
        // a bulb takes a moment, longer to go out
        const wanted = brake > BRAKE_FROM ? 1 : 0;
        const rate = deltaSeconds * (wanted > this.brake ? 22 : 11);
        this.brake += Math.max(-rate, Math.min(rate, wanted - this.brake));
        const tail = Math.max(on * RUNNING, this.brake) * shown;
        this.lamps.forEach((lamp) => {
            if (inside) lamp.setLevels(0, 0, 0);
            else lamp.setLevels(on * shown, tail, this.brake * shown);
        });
        const dark = 0.12 + 0.88 * night;
        if (this.anchors) this.glow.setLevels(inside ? 0 : on * night * shown, tail * dark, 0);
        else this.glow.visible = false;
    }

    dispose() {
        this.glow.removeFromParent();
        this.glow.geometry.dispose();
    }
}
