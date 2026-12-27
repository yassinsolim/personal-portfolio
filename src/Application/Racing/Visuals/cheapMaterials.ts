import * as THREE from 'three';

// on a weak gpu the road, verges, armco and boards don't need pbr: a lambert
// copy keeps the colors and textures and costs a fraction per pixel
const toLambert = (source: THREE.MeshStandardMaterial) => {
    const material = new THREE.MeshLambertMaterial({
        name: source.name,
        color: source.color,
        map: source.map,
        emissive: source.emissive,
        emissiveMap: source.emissiveMap,
        emissiveIntensity: source.emissiveIntensity,
        vertexColors: source.vertexColors,
        side: source.side,
        transparent: source.transparent,
        opacity: source.opacity,
        alphaTest: source.alphaTest,
        depthWrite: source.depthWrite,
        polygonOffset: source.polygonOffset,
        polygonOffsetFactor: source.polygonOffsetFactor,
        polygonOffsetUnits: source.polygonOffsetUnits,
    });
    return material;
};

export const useCheapMaterials = (root: THREE.Object3D) => {
    const swapped = new Map<THREE.Material, THREE.Material>();
    root.traverse((child) => {
        const mesh = child as THREE.Mesh;
        if (!mesh.isMesh || Array.isArray(mesh.material)) return;
        const source = mesh.material as THREE.MeshStandardMaterial;
        if (!source.isMeshStandardMaterial) return;
        let cheap = swapped.get(source);
        if (!cheap) {
            cheap = toLambert(source);
            swapped.set(source, cheap);
        }
        mesh.material = cheap;
    });
};

// the car on a weak gpu: phong with a plain cube reflection instead of pbr,
// clearcoat and the prefiltered sky, which was the biggest single cost on a
// software rasterizer. keeps the paint color, textures and lights
export const toCheapCarMaterial = (
    source: THREE.Material,
    envMap: THREE.Texture | null
) => {
    const m = source as THREE.MeshPhysicalMaterial;
    if (!m.isMeshStandardMaterial) return source;
    const metal = m.metalness ?? 0;
    const rough = m.roughness ?? 1;
    // paint this dark has almost no reflection of its own, and phong has no
    // fresnel: a mixed in sky would turn a black car pale blue
    const { r, g, b } = m.color;
    const depth = m.map ? 1 : Math.min(1, Math.max(r, g, b) / 0.12);
    const phong = new THREE.MeshPhongMaterial({
        name: m.name,
        color: m.color,
        map: m.map,
        emissive: m.emissive,
        emissiveMap: m.emissiveMap,
        emissiveIntensity: m.emissiveIntensity,
        normalMap: m.normalMap,
        alphaMap: m.alphaMap,
        envMap,
        reflectivity:
            Math.min(0.45, 0.05 + (metal * 0.25 + (m.clearcoat ?? 0) * 0.12) * depth) *
            (1 - rough * 0.6),
        combine: THREE.MixOperation,
        specular: new THREE.Color().setScalar(0.25 + metal * 0.35),
        shininess: Math.max(4, (1 - rough) * 90),
        vertexColors: m.vertexColors,
        side: m.side,
        transparent: m.transparent,
        opacity: m.opacity,
        alphaTest: m.alphaTest,
        depthWrite: m.depthWrite,
        polygonOffset: m.polygonOffset,
        polygonOffsetFactor: m.polygonOffsetFactor,
        polygonOffsetUnits: m.polygonOffsetUnits,
    });
    // the garage tells rims apart by it (Garage/carLook.ts)
    phong.userData.garageMetalness = metal;
    // tinted glass, which the cockpit cam clears (Utils/CarFinish.ts)
    if (m.userData.tintZone) {
        phong.userData.tintZone = m.userData.tintZone;
        phong.userData.tintOpacity = m.userData.tintOpacity;
    }
    return phong;
};

// a tiny cube for those reflections, six 16 px faces sampled directly (no
// prefiltering): one color above and one below
const cubeFaces = (above: string, below: string) => {
    const face = (top: string, bottom: string) => {
        const canvas = document.createElement('canvas');
        canvas.width = 16;
        canvas.height = 16;
        const ctx = canvas.getContext('2d');
        if (ctx) {
            const gradient = ctx.createLinearGradient(0, 0, 0, 16);
            gradient.addColorStop(0, top);
            gradient.addColorStop(1, bottom);
            ctx.fillStyle = gradient;
            ctx.fillRect(0, 0, 16, 16);
        }
        return canvas;
    };
    const side = face(above, below);
    return [side, side, face(above, above), face(below, below), side, side];
};

// outside it's the sky over dark green. from the driver's seat it's a dim grey
// cabin, or the sky turns the dash and the carpet blue, and in the garage a
// dark room under its lit ceiling
const CUBES = {
    sky: ['#6f9bd1', '#3f4a33'],
    cabin: ['#666c73', '#303336'],
    garage: ['#8b8f96', '#0b0c0e'],
} as const;
export const showCheapCube = (cube: THREE.CubeTexture, place: keyof typeof CUBES) => {
    const [above, below] = CUBES[place];
    cube.images = cubeFaces(above, below);
    cube.needsUpdate = true;
};

// phong gets no light from the sky, so in the shade of the roof the wheel and
// the printed gauges go black. a plain white light map is a soft light on
// every part, and its strength is only a uniform: no recompile at the seat
const CABIN_LIGHT = 0.8;
const DARKEST = 0.03;
let white: THREE.DataTexture | null = null;
export const addCabinLight = (root: THREE.Object3D) => {
    if (!white) {
        white = new THREE.DataTexture(new Uint8Array([255, 255, 255, 255]), 1, 1);
        white.needsUpdate = true;
    }
    root.traverse((child) => {
        const material = (child as THREE.Mesh).material;
        if (!(material instanceof THREE.MeshPhongMaterial) || material.transparent) return;
        material.lightMap = white;
        material.lightMapIntensity = 0;
        // the crown's plastics are pure black, which no light can show
        const { color } = material;
        if (!material.map) color.setRGB(...(color.toArray().map((c) => Math.max(c, DARKEST)) as [number, number, number]));
    });
};

export const setCabinLight = (material: THREE.Material, on: boolean) => {
    if (material instanceof THREE.MeshPhongMaterial && material.lightMap)
        material.lightMapIntensity = on ? CABIN_LIGHT : 0;
};

export const createCheapCube = () => {
    const cube = new THREE.CubeTexture();
    cube.colorSpace = THREE.SRGBColorSpace;
    showCheapCube(cube, 'sky');
    return cube;
};

let skyCube: THREE.CubeTexture | null = null;
export const getCheapSkyCube = () => (skyCube ??= createCheapCube());
