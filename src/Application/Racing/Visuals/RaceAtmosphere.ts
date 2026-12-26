import * as THREE from 'three';
import { TREE_SHADOW_LAYER } from './RaceForest';
import { Sky } from 'three/examples/jsm/objects/Sky.js';
import { useCarShadow } from '../Vehicle/carShadow';
import { compileForMap, SCENE_CUBE_SIZE, warmPmrem } from '../../Utils/warmPmrem';

// late afternoon in the eifel: low warm sun, blue haze, long shadows. the sky
// is three's preetham sky, and the same sky baked into a pmrem map lights and
// reflects on everything, so the cars pick up the sunset instead of the room
const SUN_ELEVATION_DEG = 22;
const CLOUD_COVERAGE = 0.4;
const SUN_AZIMUTH_DEG = 212;
const SKY_SCALE = 18000;
const SHADOW_EXTENT = 70;
const SHADOW_DISTANCE = 220;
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
    // the shadow camera's own right and up, what its texels line up with
    private lightRight: THREE.Vector3;
    private lightUp: THREE.Vector3;

    constructor(parent: THREE.Object3D) {
        this.root = new THREE.Group();
        this.root.name = 'race-atmosphere';
        parent.add(this.root);

        const elevation = THREE.MathUtils.degToRad(SUN_ELEVATION_DEG);
        const azimuth = THREE.MathUtils.degToRad(SUN_AZIMUTH_DEG);
        this.sunDirection = new THREE.Vector3().setFromSphericalCoords(
            1,
            Math.PI / 2 - elevation,
            azimuth
        );

        this.sky = new Sky();
        this.sky.name = 'race-sky';
        this.sky.scale.setScalar(SKY_SCALE);
        this.sky.frustumCulled = false;
        this.sky.renderOrder = -10;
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
        this.lightRight = new THREE.Vector3()
            .crossVectors(new THREE.Vector3(0, 1, 0), this.sunDirection)
            .normalize();
        this.lightUp = new THREE.Vector3().crossVectors(
            this.sunDirection,
            this.lightRight
        );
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
        this.fog.density = Math.max(
            FOG_DENSITY,
            drawDistance > 0 ? 1.75 / drawDistance : 0
        );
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
        const snapped = (axis: THREE.Vector3) =>
            Math.round(focus.dot(axis) / texel) * texel;
        this.snap
            .copy(this.sunDirection)
            .multiplyScalar(focus.dot(this.sunDirection))
            .addScaledVector(this.lightRight, snapped(this.lightRight))
            .addScaledVector(this.lightUp, snapped(this.lightUp));
        this.sun.target.position.copy(this.snap);
        this.sun.position
            .copy(this.snap)
            .addScaledVector(this.sunDirection, SHADOW_DISTANCE);
        this.sun.target.updateMatrixWorld();
        this.sky.position.copy(focus);
    }

    getFogColor() {
        return FOG_COLOR;
    }
}
