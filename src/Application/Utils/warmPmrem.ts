import * as THREE from 'three';

type Generator = {
    _setSize(cubeSize: number): void;
    _allocateTargets(): THREE.WebGLRenderTarget;
    _ggxMaterial: THREE.ShaderMaterial;
    _blurMaterial: THREE.ShaderMaterial;
    _lodMeshes: THREE.Mesh[];
};

// PMREMGenerator.fromScene's own cube
export const SCENE_CUBE_SIZE = 256;

const warmed = new Map<number, Promise<unknown>>();

// links what an environment map is made with. what a program looks like
// depends on where it draws, and that's a linear half float target
export const compileForMap = (renderer: THREE.WebGLRenderer, object: THREE.Object3D) => {
    const target = new THREE.WebGLRenderTarget(1, 1, {
        type: THREE.HalfFloatType,
        colorSpace: THREE.LinearSRGBColorSpace,
        depthBuffer: false,
    });
    const previous = renderer.getRenderTarget();
    renderer.setRenderTarget(target);
    const compiling = renderer
        .compileAsync(object, new THREE.OrthographicCamera())
        .catch(() => undefined);
    renderer.setRenderTarget(previous);
    target.dispose();
    return compiling;
};

// PMREMGenerator links its filter program in the middle of the first map it
// makes, 350 ms on direct3d. three shares programs by source, so this one,
// linked in the background and never disposed, is the one it finds there.
// cubeSize is the source cube's face
export const warmPmrem = (renderer: THREE.WebGLRenderer, cubeSize: number) => {
    let warming = warmed.get(cubeSize);
    if (warming) return warming;
    // the material is private to three. the targets that come with it are
    // never drawn to, so they take no gpu memory
    const generator = new THREE.PMREMGenerator(renderer) as unknown as Generator;
    generator._setSize(cubeSize);
    generator._allocateTargets();
    // three keys a program on what attributes the mesh has: one of its own
    const { geometry } = generator._lodMeshes[0];
    const passes = new THREE.Group();
    passes.add(new THREE.Mesh(geometry, generator._ggxMaterial));
    passes.add(new THREE.Mesh(geometry, generator._blurMaterial));
    warming = compileForMap(renderer, passes);
    warmed.set(cubeSize, warming);
    return warming;
};
