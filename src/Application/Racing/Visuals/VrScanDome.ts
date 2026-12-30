import * as THREE from 'three';

// Ready Player One holographic 3D world-materialization construct mounted
// inside raceRoot (revealSkip = true, hidden when idle):
// 1. Expanding cyan/ice-blue spatial wireframe hemisphere dome (0 -> 175 m)
// 2. Expanding luminous ground scan-ring + distance-filtered 1m/5m metric grid
// 3. Local cockpit calibration scan-sweep passing over steering wheel & dash
//
// Zero heavy runtime shader compilation: prewarmed with RaceVisuals, updated
// strictly via lightweight uniforms at locked 60 FPS.

const DOME_RADIUS = 165;
const GROUND_SIZE = 380;

const smoothstep = (e0: number, e1: number, x: number) => {
    const t = Math.min(1, Math.max(0, (x - e0) / (e1 - e0)));
    return t * t * (3 - 2 * t);
};

// matches RaceReveal's VR wavefront curve so the glowing 3D scan-ring leads
// the real Nordschleife road, kerbs, barriers & Eifel trees pixel-for-pixel
export const vrScanRadiusAt = (t: number) => {
    const u = Math.min(1, Math.max(0, t));
    // brisk start through cockpit & front straight (0 -> 28 m by 0.35), then
    // exponential sweep across the entire circuit horizon (175 m+ by 0.85)
    return 1.6 + 26 * u + 165 * Math.pow(u, 2.75);
};

export default class VrScanDome {
    root: THREE.Group;
    active = false;
    private dome: THREE.Mesh;
    private ground: THREE.Mesh;
    private cockpitRing: THREE.Mesh;
    private domeMat: THREE.ShaderMaterial;
    private groundMat: THREE.ShaderMaterial;
    private cockpitMat: THREE.ShaderMaterial;
    private uniforms: {
        uCenter: THREE.IUniform<THREE.Vector3>;
        uScanRadius: THREE.IUniform<number>;
        uOpacity: THREE.IUniform<number>;
        uTime: THREE.IUniform<number>;
        uCockpitSweep: THREE.IUniform<number>;
    };

    constructor(parent: THREE.Object3D) {
        this.root = new THREE.Group();
        this.root.name = 'vr-scan-dome';
        this.root.visible = false;
        this.root.userData.revealSkip = true;

        this.uniforms = {
            uCenter: { value: new THREE.Vector3() },
            uScanRadius: { value: 0 },
            uOpacity: { value: 0 },
            uTime: { value: 0 },
            uCockpitSweep: { value: 0 },
        };

        // 1. Expanding spatial wireframe / grid dome enveloping the horizon
        this.domeMat = new THREE.ShaderMaterial({
            name: 'vr-scan-dome-sky',
            uniforms: this.uniforms,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            side: THREE.BackSide,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            vertexShader: /* glsl */ `
                varying vec3 vLocal;
                varying vec3 vWorld;
                void main() {
                    vLocal = position;
                    vec4 world = modelMatrix * vec4(position, 1.0);
                    vWorld = world.xyz;
                    gl_Position = projectionMatrix * viewMatrix * world;
                }
            `,
            fragmentShader: /* glsl */ `
                uniform float uScanRadius;
                uniform float uOpacity;
                uniform float uTime;
                varying vec3 vLocal;
                varying vec3 vWorld;

                float gridLine(float coord, float width) {
                    float f = abs(fract(coord - 0.5) - 0.5);
                    float df = max(fwidth(coord), 0.002);
                    return 1.0 - smoothstep(width * df, (width + 1.4) * df, f);
                }

                void main() {
                    if (uOpacity <= 0.001) discard;
                    vec3 dir = normalize(vLocal);
                    float elev = asin(clamp(dir.y, -1.0, 1.0));
                    float azim = atan(dir.z, dir.x);
                    // hide below horizon
                    float above = smoothstep(-0.04, 0.05, dir.y);
                    if (above <= 0.001) discard;

                    // spherical meridian + latitude spatial grid
                    float lat = gridLine(elev * 14.0 / 3.14159265, 1.05);
                    float lon = gridLine(azim * 24.0 / 6.28318530, 1.05);
                    float fineLat = gridLine(elev * 42.0 / 3.14159265, 0.7) * 0.35;
                    float fineLon = gridLine(azim * 72.0 / 6.28318530, 0.7) * 0.35;
                    float wire = clamp(max(max(lat, lon), max(fineLat, fineLon)), 0.0, 1.0);

                    // elevation scan arc rising smoothly with uScanRadius
                    float normScan = clamp(uScanRadius / 155.0, 0.0, 1.35);
                    float targetElev = normScan * 1.45;
                    float wave = exp(-pow((elev - targetElev) / 0.075, 2.0));
                    float trail = smoothstep(targetElev + 0.16, targetElev - 0.55, elev) *
                        smoothstep(-0.05, 0.18, targetElev - elev + 0.15);

                    // subtle vertical data shimmer along meridians
                    float shimmer = 0.75 + 0.25 * sin(azim * 12.0 - uTime * 7.0 + elev * 8.0);
                    float horizonGlow = exp(-max(0.0, dir.y) * 9.0) * 0.38;

                    vec3 cyan = vec3(0.18, 0.80, 1.0);
                    vec3 ice = vec3(0.74, 0.96, 1.0);
                    vec3 col = cyan * (wire * (0.28 + 0.72 * trail) * shimmer + horizonGlow)
                        + ice * (wave * (0.55 + wire * 0.9));

                    float alpha = clamp((wire * 0.58 + wave * 0.65 + horizonGlow) * above * uOpacity, 0.0, 0.92);
                    gl_FragColor = vec4(col * alpha, alpha);
                }
            `,
        });
        this.dome = new THREE.Mesh(
            new THREE.SphereGeometry(DOME_RADIUS, 48, 28),
            this.domeMat
        );
        this.dome.name = 'vr-scan-hemisphere';
        this.dome.frustumCulled = false;
        this.dome.renderOrder = 8;
        this.root.add(this.dome);

        // 2. Expanding luminous ground scan-ring & 1m / 5m holographic track grid
        this.groundMat = new THREE.ShaderMaterial({
            name: 'vr-scan-ground-grid',
            uniforms: this.uniforms,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            polygonOffset: true,
            polygonOffsetFactor: -2,
            polygonOffsetUnits: -2,
            toneMapped: false,
            vertexShader: /* glsl */ `
                varying vec3 vWorld;
                void main() {
                    vec4 world = modelMatrix * vec4(position, 1.0);
                    vWorld = world.xyz;
                    gl_Position = projectionMatrix * viewMatrix * world;
                }
            `,
            fragmentShader: /* glsl */ `
                uniform vec3 uCenter;
                uniform float uScanRadius;
                uniform float uOpacity;
                uniform float uTime;
                varying vec3 vWorld;

                float grid2d(vec2 p, float stepSize, float width) {
                    vec2 coord = p / stepSize;
                    vec2 f = abs(fract(coord - 0.5) - 0.5);
                    vec2 df = max(fwidth(coord), vec2(0.002));
                    vec2 line = 1.0 - smoothstep(width * df, (width + 1.4) * df, f);
                    return max(line.x, line.y);
                }

                void main() {
                    if (uOpacity <= 0.001) discard;
                    vec2 rel = vWorld.xz - uCenter.xz;
                    float dist = length(rel);
                    if (dist > 185.0) discard;

                    // crisp world-space 1m fine + 5m major holographic grid
                    float majorGrid = grid2d(vWorld.xz, 4.0, 1.35);
                    float minorGrid = grid2d(vWorld.xz, 1.0, 0.95) * (1.0 - smoothstep(18.0, 56.0, dist));
                    float grid = clamp(majorGrid * 0.95 + minorGrid * 0.55, 0.0, 1.0);

                    // razor-sharp luminous leading scan ring + trailing harmonic pulse
                    float ringWidth = 0.75 + 0.065 * uScanRadius;
                    float leadRing = exp(-pow((dist - uScanRadius) / ringWidth, 2.0));
                    float coreRing = exp(-pow((dist - uScanRadius) / (ringWidth * 0.28), 2.0));
                    float trailRing = exp(-pow((dist - uScanRadius * 0.62) / (ringWidth * 1.1), 2.0)) * 0.55;

                    // grid lights brightly around & behind the scan front, fading far behind
                    float wake = smoothstep(uScanRadius + ringWidth * 3.5, uScanRadius, dist) *
                        smoothstep(max(0.0, uScanRadius - 48.0), uScanRadius - 2.0, dist);
                    float outerFade = 1.0 - smoothstep(125.0, 184.0, dist);
                    float pulse = 0.88 + 0.12 * sin(dist * 0.45 - uTime * 9.0);

                    vec3 cyan = vec3(0.14, 0.84, 1.0);
                    vec3 whiteCyan = vec3(0.84, 0.98, 1.0);
                    vec3 col = cyan * (grid * (0.28 + 1.05 * wake) * pulse + leadRing * 1.15 + trailRing * 0.85)
                        + whiteCyan * (coreRing * 1.55 + leadRing * grid * 0.80);

                    float intensity = (grid * (0.22 + 0.85 * wake) + leadRing * 1.0 + coreRing * 0.95 + trailRing) * outerFade * uOpacity;
                    if (intensity <= 0.002) discard;
                    gl_FragColor = vec4(col * intensity, clamp(intensity, 0.0, 0.96));
                }
            `,
        });
        const groundGeo = new THREE.PlaneGeometry(GROUND_SIZE, GROUND_SIZE);
        groundGeo.rotateX(-Math.PI / 2);
        this.ground = new THREE.Mesh(groundGeo, this.groundMat);
        this.ground.name = 'vr-scan-ground';
        this.ground.frustumCulled = false;
        this.ground.renderOrder = 9;
        this.root.add(this.ground);

        // 3. Cockpit calibration scan-wave sweeping across dash & wheel
        this.cockpitMat = new THREE.ShaderMaterial({
            name: 'vr-scan-cockpit',
            uniforms: this.uniforms,
            transparent: true,
            depthWrite: false,
            depthTest: true,
            side: THREE.DoubleSide,
            blending: THREE.AdditiveBlending,
            toneMapped: false,
            vertexShader: /* glsl */ `
                varying vec2 vUv;
                void main() {
                    vUv = uv;
                    gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
                }
            `,
            fragmentShader: /* glsl */ `
                uniform float uCockpitSweep;
                uniform float uOpacity;
                varying vec2 vUv;
                void main() {
                    if (uCockpitSweep <= 0.001 || uOpacity <= 0.001) discard;
                    float band = exp(-pow((vUv.y - uCockpitSweep) / 0.08, 2.0));
                    float fine = abs(sin(vUv.x * 94.247)) * 0.35 + 0.65;
                    float fade = sin(clamp(uCockpitSweep, 0.0, 1.0) * 3.14159265);
                    float a = band * fine * fade * uOpacity * 0.65;
                    if (a <= 0.002) discard;
                    vec3 col = mix(vec3(0.20, 0.85, 1.0), vec3(0.84, 0.98, 1.0), band);
                    gl_FragColor = vec4(col * a, a);
                }
            `,
        });
        const cockpitGeo = new THREE.CylinderGeometry(1.55, 1.75, 2.6, 40, 1, true);
        cockpitGeo.rotateX(Math.PI / 2);
        this.cockpitRing = new THREE.Mesh(cockpitGeo, this.cockpitMat);
        this.cockpitRing.name = 'vr-scan-cockpit-ring';
        this.cockpitRing.frustumCulled = false;
        this.cockpitRing.renderOrder = 10;
        this.root.add(this.cockpitRing);

        parent.add(this.root);
    }

    start(
        center: THREE.Vector3,
        roadBase: number,
        eyePos?: THREE.Vector3,
        lookAt?: THREE.Vector3
    ) {
        this.active = true;
        this.root.visible = true;
        this.uniforms.uCenter.value.set(center.x, roadBase, center.z);
        this.dome.position.set(center.x, roadBase - 1.5, center.z);
        this.ground.position.set(center.x, roadBase + 0.08, center.z);
        if (eyePos && lookAt) {
            this.cockpitRing.position.copy(eyePos);
            this.cockpitRing.lookAt(lookAt);
            this.cockpitRing.visible = true;
        } else {
            this.cockpitRing.visible = false;
        }
        this.update(0);
    }

    // t in 0..1 across Phase 3 (~1.25 s)
    update(t: number, elapsedSeconds = t * 1.25) {
        if (!this.active) return;
        const clamped = Math.min(1, Math.max(0, t));
        this.uniforms.uTime.value = elapsedSeconds;
        this.uniforms.uScanRadius.value = vrScanRadiusAt(clamped);
        // swift luminous rise, sustained grid presence, clean dissolve 0.70..1.00
        const fadeIn = smoothstep(0.0, 0.09, clamped);
        const fadeOut = 1 - smoothstep(0.68, 1.0, clamped);
        this.uniforms.uOpacity.value = fadeIn * fadeOut;
        // cockpit sweep runs over first 38% of Phase 3
        this.uniforms.uCockpitSweep.value = clamped < 0.42 ? clamped / 0.42 : 0;
        if (clamped >= 1) this.hide();
    }

    hide() {
        this.active = false;
        this.root.visible = false;
        this.uniforms.uOpacity.value = 0;
        this.uniforms.uScanRadius.value = 0;
        this.uniforms.uCockpitSweep.value = 0;
    }

    dispose() {
        this.hide();
        this.dome.geometry.dispose();
        this.ground.geometry.dispose();
        this.cockpitRing.geometry.dispose();
        this.domeMat.dispose();
        this.groundMat.dispose();
        this.cockpitMat.dispose();
        this.root.parent?.remove(this.root);
    }
}
