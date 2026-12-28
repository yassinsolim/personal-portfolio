import * as THREE from 'three';
import { TREE_SHADOW_LAYER } from './RaceForest';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { useCarShadow } from '../Vehicle/carShadow';
import { compileForMap, SCENE_CUBE_SIZE, warmPmrem } from '../../Utils/warmPmrem';
import type TimeOfDay from './TimeOfDay';

// the eifel's sky and light through the day (TimeOfDay has the numbers). the
// sky is three's preetham sky with a night of its own, and the late afternoon
// one baked into a pmrem map lights and reflects on everything, so the cars
// pick up the sky instead of the room. the map is baked once: it dims with
// the dark, and the sun, the moon and the fill carry the color
const SUN_ELEVATION_DEG = 22;
const CLOUD_COVERAGE = 0.4;
const SUN_AZIMUTH_DEG = 212;
const SKY_SCALE = 18000;
const SHADOW_EXTENT = 70;
const SHADOW_DISTANCE = 220;
// how far the car gets from the point its shadow texels are counted from.
// from the world's origin, kilometers off, the least turn of the light would
// slide all of them
const SHADOW_ANCHOR_METERS = 120;
const FOG_COLOR = new THREE.Color(0xa9b7c6);
const FOG_DENSITY = 0.00042;

// the sun disc is tens of thousands bright, which floods the bloom over the
// whole frame, and the haze around it reflects off the car and the road as
// glare. the sky stays under a cap and only the disc itself runs hot
const capSky = (material: THREE.ShaderMaterial, max: string) => {
    material.fragmentShader = material.fragmentShader.replace(
        'gl_FragColor = vec4( texColor, 1.0 );',
        'gl_FragColor = vec4( min( texColor, vec3( SKY_MAX + sundisc * 10.0 ) ), 1.0 );'
    );
    material.defines = { ...material.defines, SKY_MAX: max };
};

// what the visible sky has that the baked one doesn't: the red band along the
// horizon at dusk, and the night: indigo, stars that twinkle, a moon with its
// glow, all of it behind the clouds. by day it costs two branches
const NIGHT_DECLARE = /* glsl */ `
uniform float uNight;
uniform float uDusk;
uniform vec3 uMoon;
uniform float uTwinkle;

vec3 starHash( vec3 p ) {
    p = fract( p * vec3( 0.1031, 0.1030, 0.0973 ) );
    p += dot( p, p.yxz + 33.33 );
    return fract( ( p.xxy + p.yxx ) * p.zyx );
}
// one star at most in each cell of a grid the sky's sphere cuts through
vec3 stars( vec3 direction, float cells, float share, float size ) {
    vec3 cell = floor( direction * cells );
    vec3 h = starHash( cell );
    vec3 k = starHash( cell + 71.7 );
    vec3 star = cell + 0.32 + 0.36 * h;
    if ( k.x > share || abs( length( star ) - cells ) > 0.3 ) return vec3( 0.0 );
    float away = length( cross( direction, normalize( star ) ) ) / size;
    // a few bright ones among many faint
    float bright = 0.1 + 0.9 * k.y * k.y * k.y * k.y * k.y;
    float twinkle = 0.78 + 0.22 * sin( uTwinkle * ( 1.7 + 4.0 * h.x ) + h.y * 40.0 );
    vec3 tint = mix( vec3( 1.0, 0.86, 0.72 ), vec3( 0.72, 0.84, 1.0 ), k.z );
    return tint * ( exp( - away * away ) * bright * twinkle );
}
vec3 nightSky( vec3 direction, float cover ) {
    float up = clamp( direction.y, 0.0, 1.0 );
    vec3 sky = mix( vec3( 0.0085, 0.0125, 0.027 ), vec3( 0.0022, 0.0036, 0.0125 ), smoothstep( 0.0, 0.55, up ) );
    // the milky way, a soft band of haze across it
    float band = dot( direction, normalize( vec3( 0.55, 0.42, -0.72 ) ) );
    sky += vec3( 0.0042, 0.0045, 0.0072 ) * exp( - band * band * 22.0 ) * smoothstep( 0.02, 0.4, up );
    float open = 1.0 - cover;
    if ( up > 0.0 && open > 0.02 ) {
        vec3 field = stars( direction, 64.0, 0.1, 0.00105 ) * 1.5 + stars( direction, 150.0, 0.1, 0.0007 ) * 0.6;
        sky += field * open * smoothstep( 0.01, 0.16, up );
    }
    float moonward = dot( direction, uMoon );
    float glow = pow( max( moonward, 0.0 ), 900.0 ) * 0.12 + pow( max( moonward, 0.0 ), 60.0 ) * 0.022;
    vec3 cloud = vec3( 0.0075, 0.0095, 0.0165 ) + vec3( 0.05, 0.06, 0.08 ) * pow( max( moonward, 0.0 ), 24.0 );
    sky = mix( sky + vec3( 0.7, 0.82, 1.0 ) * glow, cloud, cover * 0.85 );
    // the disc is twice the real one's size, with its dark seas
    if ( moonward > 0.999 ) {
        vec3 across = normalize( cross( vec3( 0.0, 1.0, 0.0 ), uMoon ) );
        vec2 face = vec2( dot( direction, across ), dot( direction, cross( uMoon, across ) ) ) / 0.0105;
        float r = length( face );
        float seas = noise( face * 1.7 + 3.1 ) * 0.5 + noise( face * 3.9 + 9.7 ) * 0.25;
        vec3 disc = vec3( 1.7, 1.72, 1.66 ) * ( 0.86 + 0.5 * seas ) * sqrt( max( 0.0, 1.0 - 0.45 * r * r ) );
        sky = mix( sky, disc, ( 1.0 - smoothstep( 0.92, 1.0, r ) ) * mix( 1.0, 0.16, cover ) );
    }
    return sky;
}
`;

const NIGHT_MIX = /* glsl */ `
if ( uDusk > 0.0 ) {
    // amber where the sun goes, crimson round from there, plum opposite
    float low = exp( - max( direction.y, 0.0 ) * 7.0 );
    float sunward = dot( normalize( direction.xz + 1e-5 ), normalize( vSunDirection.xz ) ) * 0.5 + 0.5;
    vec3 band = mix( vec3( 0.12, 0.075, 0.15 ), vec3( 0.85, 0.2, 0.1 ), smoothstep( 0.25, 0.85, sunward ) );
    band = mix( band, vec3( 1.25, 0.5, 0.12 ), pow( sunward, 9.0 ) * exp( - max( direction.y, 0.0 ) * 9.0 ) );
    float day = smoothstep( - 0.1, 0.16, vSunDirection.y );
    texColor = mix( texColor, band * mix( 0.32, 0.85, day ), low * uDusk * 0.72 );
    texColor += vec3( 0.03, 0.022, 0.07 ) * uDusk * ( 1.0 - low );
    // the haze round a low sun is gold, where the plain cap would leave it white.
    // mixed in, as capping the blue alone turns the sky green on the way
    float near = max( dot( direction, vSunDirection ), 0.0 );
    vec3 gold = mix( vec3( 0.98, 0.42, 0.2 ), vec3( 2.1, 1.05, 0.34 ), pow( near, 48.0 ) );
    gold = gold * min( dot( texColor, vec3( 0.3, 0.5, 0.2 ) ), 1.0 ) + sundisc * 10.0;
    texColor = mix( texColor, gold, smoothstep( 0.35, 0.93, near ) * smoothstep( 0.0, 0.8, uDusk ) );
}
// the stars wait for the last of the sunset
if ( uNight > 0.0 ) texColor += nightSky( direction, cloudCover ) * uNight * ( 1.0 - 0.65 * uDusk );
`;

const addNight = (material: THREE.ShaderMaterial) => {
    const swap = (from: string, to: string) => {
        material.fragmentShader = material.fragmentShader.replace(from, () => to);
    };
    swap('void main() {', `${NIGHT_DECLARE}\nvoid main() {\nfloat cloudCover = 0.0;`);
    swap(
        'texColor = mix( texColor, cloudAerial, alpha );',
        'texColor = mix( texColor, cloudAerial, alpha );\ncloudCover = alpha;'
    );
    swap('gl_FragColor = vec4( texColor, 1.0 );', `${NIGHT_MIX}\ngl_FragColor = vec4( texColor, 1.0 );`);
    Object.assign(material.uniforms, {
        uNight: { value: 0 },
        uDusk: { value: 0 },
        uMoon: { value: new THREE.Vector3(0, 1, 0) },
        uTwinkle: { value: 0 },
    });
};

export default class RaceAtmosphere {
    root: THREE.Group;
    sky: Sky;
    sun: THREE.DirectionalLight;
    hemi: THREE.HemisphereLight;
    sunDirection: THREE.Vector3;
    environment: THREE.Texture | null;
    private skyScene: THREE.Scene | null = null;
    fog: THREE.FogExp2;
    shadowSize: number;
    private snap: THREE.Vector3;
    private anchor: THREE.Vector3;
    // what hides a short draw distance, over the hour's own haze
    private distanceFog = 0;
    private haze = 1;
    // the shadow camera's own right and up, what its texels line up with
    private lightRight: THREE.Vector3;
    private lightUp: THREE.Vector3;

    constructor(parent: THREE.Object3D) {
        this.root = new THREE.Group();
        this.root.name = 'race-atmosphere';
        parent.add(this.root);

        this.sunDirection = this.afternoonSun();

        this.sky = new Sky();
        this.sky.name = 'race-sky';
        this.sky.scale.setScalar(SKY_SCALE);
        this.sky.frustumCulled = false;
        this.sky.renderOrder = -10;
        addNight(this.sky.material);
        capSky(this.sky.material, '1.5');
        const uniforms = this.sky.material.uniforms;
        uniforms.turbidity.value = 6.5;
        uniforms.rayleigh.value = 1.6;
        uniforms.mieCoefficient.value = 0.003;
        uniforms.mieDirectionalG.value = 0.8;
        uniforms.sunPosition.value.copy(this.sunDirection);
        this.root.add(this.sky);

        // warm, low sun. physical units. it has to outshine the sky's fill by
        // a good margin or the shadows it casts barely darken the road
        this.sun = new THREE.DirectionalLight(0xffdcb8, 5);
        this.sun.name = 'race-sun';
        this.sun.castShadow = true;
        // the forest's shadow only casters live on their own layer
        this.sun.shadow.camera.layers.enable(TREE_SHADOW_LAYER);
        this.shadowSize = 2048;
        this.configureShadow(this.shadowSize);
        useCarShadow(this.sun);
        this.root.add(this.sun);
        this.root.add(this.sun.target);

        this.hemi = new THREE.HemisphereLight(0xa8c0dc, 0x4a5236, 0.2);
        this.hemi.name = 'race-hemi';
        this.root.add(this.hemi);

        this.fog = new THREE.FogExp2(FOG_COLOR.getHex(), FOG_DENSITY);
        this.environment = null;
        this.snap = new THREE.Vector3();
        this.anchor = new THREE.Vector3(Infinity, 0, 0);
        this.lightRight = new THREE.Vector3();
        this.lightUp = new THREE.Vector3();
        this.aim();
    }

    // where the sun stands in the baked map, and when a race opens
    private afternoonSun() {
        return new THREE.Vector3().setFromSphericalCoords(
            1,
            THREE.MathUtils.degToRad(90 - SUN_ELEVATION_DEG),
            THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG)
        );
    }

    private aim() {
        this.lightRight.set(0, 1, 0).cross(this.sunDirection).normalize();
        this.lightUp.crossVectors(this.sunDirection, this.lightRight);
    }

    private applyHaze() {
        this.fog.density = Math.max(FOG_DENSITY * this.haze, this.distanceFog);
    }

    // the sky, the lights and the haze at the clock's time
    setTime(time: TimeOfDay, elapsedSeconds: number) {
        const uniforms = this.sky.material.uniforms;
        uniforms.sunPosition.value.copy(time.sunDirection);
        uniforms.uNight.value = time.night;
        uniforms.uDusk.value = time.dusk;
        uniforms.uMoon.value.copy(time.moonDirection);
        uniforms.uTwinkle.value = elapsedSeconds;
        this.sun.color.copy(time.lightColor);
        this.sun.intensity = time.lightIntensity;
        this.sunDirection.copy(time.lightDirection);
        this.aim();
        this.hemi.color.copy(time.skyFill);
        this.hemi.groundColor.copy(time.groundFill);
        this.hemi.intensity = time.fill;
        this.fog.color.copy(time.fog);
        this.haze = time.haze;
        this.applyHaze();
    }

    configureShadow(size: number) {
        const shadow = this.sun.shadow;
        shadow.mapSize.set(size, size);
        shadow.camera.left = -SHADOW_EXTENT;
        shadow.camera.right = SHADOW_EXTENT;
        shadow.camera.top = SHADOW_EXTENT;
        shadow.camera.bottom = -SHADOW_EXTENT;
        shadow.camera.near = 1;
        shadow.camera.far = SHADOW_DISTANCE * 2;
        shadow.bias = -0.0004;
        shadow.normalBias = 0.04;
        shadow.camera.updateProjectionMatrix();
        if (shadow.map) {
            shadow.map.dispose();
            shadow.map = null;
        }
        this.shadowSize = size;
    }

    // a short draw distance pulls the fog in so the far plane is hidden in
    // it (95% fog there), otherwise the normal haze. off: the sky mesh is
    // replaced by the fog color, which on a software rasterizer is most of
    // the frame's cost
    setDistance(drawDistance: number, sky: boolean, scene: THREE.Scene) {
        this.distanceFog = drawDistance > 0 ? 1.75 / drawDistance : 0;
        this.applyHaze();
        this.sky.visible = sky;
        // the box has to sit inside the far plane, corners included (the
        // shader only uses the view direction, so size doesn't show)
        this.sky.scale.setScalar(
            drawDistance > 0
                ? Math.min(SKY_SCALE, drawDistance * 1.1)
                : SKY_SCALE
        );
        scene.background = sky ? null : this.fog.color;
    }

    // the per pixel cloud noise is the priciest part of the sky
    setClouds(on: boolean) {
        this.sky.material.uniforms.cloudCoverage.value = on
            ? CLOUD_COVERAGE
            : 0;
    }

    setShadowSize(size: number) {
        if (size !== this.shadowSize) this.configureShadow(size);
    }

    // the sky and a dark ground, what the environment map is a picture of
    private environmentScene() {
        if (this.skyScene) return this.skyScene;
        const skyScene = new THREE.Scene();
        const sky = new Sky();
        sky.scale.setScalar(1000);
        // a little more than the visible sky, it's most of the fill light
        capSky(sky.material, '3.0');
        Object.entries(this.sky.material.uniforms).forEach(([key, uniform]) => {
            const target = sky.material.uniforms[key];
            if (!target) return;
            if (uniform.value?.clone) target.value = uniform.value.clone();
            else target.value = uniform.value;
        });
        // whatever the clock says, the map is of the afternoon
        sky.material.uniforms.sunPosition.value.copy(this.afternoonSun());
        // the sun disc itself would blow out every reflection
        if (sky.material.uniforms.showSunDisc) {
            sky.material.uniforms.showSunDisc.value = false;
        }
        skyScene.add(sky);
        // a dark ground so reflections have a horizon under them
        const ground = new THREE.Mesh(
            new THREE.CircleGeometry(900, 24),
            new THREE.MeshBasicMaterial({ color: 0x2c3322 })
        );
        ground.rotation.x = -Math.PI / 2;
        ground.position.y = -20;
        skyScene.add(ground);
        this.skyScene = skyScene;
        return skyScene;
    }

    // the programs the map needs, linked in the background
    async compileEnvironment(renderer: THREE.WebGLRenderer) {
        if (this.environment) return;
        await warmPmrem(renderer, SCENE_CUBE_SIZE);
        await compileForMap(renderer, this.environmentScene());
    }

    // bakes the sky into a prefiltered environment map, once
    buildEnvironment(renderer: THREE.WebGLRenderer) {
        if (this.environment) return this.environment;
        const skyScene = this.environmentScene();
        const pmrem = new THREE.PMREMGenerator(renderer);
        this.environment = pmrem.fromScene(skyScene, 0.02, 0.1, 2000).texture;
        pmrem.dispose();
        skyScene.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            mesh.geometry.dispose();
            (mesh.material as THREE.Material).dispose();
        });
        this.skyScene = null;
        return this.environment;
    }

    // keeps the shadow camera around the car, snapped to whole shadow texels
    // so the edges don't crawl as it moves. snapped across the light's view:
    // a world grid step lands between its texels
    follow(focus: THREE.Vector3) {
        const texel = (SHADOW_EXTENT * 2) / this.shadowSize;
        if (!(this.anchor.distanceToSquared(focus) < SHADOW_ANCHOR_METERS ** 2)) {
            this.anchor.copy(focus);
        }
        const right =
            focus.dot(this.lightRight) - this.anchor.dot(this.lightRight);
        const up = focus.dot(this.lightUp) - this.anchor.dot(this.lightUp);
        this.snap
            .copy(focus)
            .addScaledVector(this.lightRight, Math.round(right / texel) * texel - right)
            .addScaledVector(this.lightUp, Math.round(up / texel) * texel - up);
        this.sun.target.position.copy(this.snap);
        this.sun.position
            .copy(this.snap)
            .addScaledVector(this.sunDirection, SHADOW_DISTANCE);
        this.sun.target.updateMatrixWorld();
        this.sky.position.copy(focus);
    }
}
