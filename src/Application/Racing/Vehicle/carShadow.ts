import * as THREE from 'three';

// one plain mesh standing in for a car's body in the sun's shadow: a car is
// some 40 meshes, and each was drawn again into the shadow map. the depth is
// the same triangles in two or three draws. what turns on its own (wheels, the
// steering wheel) keeps casting for itself
//
// castShadow stays as it was on the body's meshes, since a clone of the car (a
// ghost, another player) copies it. each mesh is kept out of a pass by its own
// frustum test instead, which a clone doesn't copy

// the frustums of the shadow passes the stand in is for. any other light (the
// garage's) gets the car itself
const passes = new WeakSet<object>();
export const useCarShadow = (light: THREE.DirectionalLight) => {
    passes.add(light.shadow.getFrustum());
};

type FrustumTest = THREE.Mesh['intersectsFrustum'];
const bodyTest: FrustumTest = function (this: THREE.Mesh, frustum) {
    return !passes.has(frustum) && frustum.intersectsObject(this);
};
const shadowTest: FrustumTest = function (this: THREE.Mesh, frustum) {
    return passes.has(frustum) && frustum.intersectsObject(this);
};

// never drawn, only its side counts
const materials = new Map<THREE.Side, THREE.MeshBasicMaterial>();
const materialFor = (side: THREE.Side) => {
    let material = materials.get(side);
    if (!material) {
        material = new THREE.MeshBasicMaterial({ side });
        materials.set(side, material);
    }
    return material;
};

const castsPlainly = (mesh: THREE.Mesh) => {
    const material = mesh.material;
    if (!mesh.castShadow || mesh.customDepthMaterial || Array.isArray(material)) return false;
    if ((mesh as THREE.SkinnedMesh).isSkinnedMesh) return false;
    if ((mesh as THREE.InstancedMesh).isInstancedMesh) return false;
    if (Object.keys(mesh.geometry.morphAttributes).length) return false;
    const { start, count } = mesh.geometry.drawRange;
    if (start !== 0 || count !== Infinity) return false;
    const { alphaMap } = material as THREE.MeshStandardMaterial;
    return material.visible && !material.alphaTest && !material.alphaHash && !alphaMap;
};

export default class CarShadow {
    root = new THREE.Group();
    private body: THREE.Mesh[] = [];

    constructor() {
        this.root.name = 'race-car-shadow';
        this.root.matrixAutoUpdate = false;
    }

    clear() {
        // back to the class's own test
        this.body.forEach((mesh) => delete (mesh as Partial<THREE.Mesh>).intersectsFrustum);
        this.body.length = 0;
        this.root.children.forEach((child) => (child as THREE.Mesh).geometry.dispose());
        this.root.clear();
    }

    // moving: the parts of the model that turn on their own, with all below
    build(model: THREE.Object3D, moving: Set<THREE.Object3D>) {
        this.clear();
        model.updateWorldMatrix(true, true);
        const toModel = new THREE.Matrix4().copy(model.matrixWorld).invert();
        const sides = new Map<THREE.Side, THREE.Mesh[]>();
        const collect = (object: THREE.Object3D) => {
            if (!object.visible || moving.has(object)) return;
            const mesh = object as THREE.Mesh;
            if (mesh.isMesh && castsPlainly(mesh)) {
                const side = (mesh.material as THREE.Material).side;
                sides.set(side, [...(sides.get(side) || []), mesh]);
            }
            object.children.forEach(collect);
        };
        collect(model);

        const point = new THREE.Vector3();
        const matrix = new THREE.Matrix4();
        sides.forEach((meshes, side) => {
            const vertices = meshes.reduce((sum, { geometry }) => sum + geometry.attributes.position.count, 0);
            const corners = meshes.reduce(
                (sum, { geometry }) => sum + (geometry.index || geometry.attributes.position).count,
                0
            );
            const positions = new Float32Array(vertices * 3);
            const index = new Uint32Array(corners);
            let vertex = 0;
            let corner = 0;
            meshes.forEach((mesh) => {
                const { position } = mesh.geometry.attributes;
                const source = mesh.geometry.index;
                matrix.multiplyMatrices(toModel, mesh.matrixWorld);
                const count = (source || position).count;
                // a mirrored part's triangles face the other way once baked
                const flip = matrix.determinant() < 0 ? 1 : 0;
                for (let i = 0; i < count; i++) {
                    const at = flip && i % 3 ? i + (i % 3 === 1 ? 1 : -1) : i;
                    index[corner + i] = vertex + (source ? source.getX(at) : at);
                }
                for (let i = 0; i < position.count; i++) {
                    point
                        .fromBufferAttribute(position as THREE.BufferAttribute, i)
                        .applyMatrix4(matrix)
                        .toArray(positions, (vertex + i) * 3);
                }
                vertex += position.count;
                corner += count;
                mesh.intersectsFrustum = bodyTest;
                this.body.push(mesh);
            });
            const geometry = new THREE.BufferGeometry();
            geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
            geometry.setIndex(new THREE.BufferAttribute(index, 1));
            const stand = new THREE.Mesh(geometry, materialFor(side));
            stand.name = 'race-car-shadow-body';
            stand.castShadow = true;
            stand.matrixAutoUpdate = false;
            stand.intersectsFrustum = shadowTest;
            stand.raycast = () => {};
            this.root.add(stand);
        });
        model.updateMatrix();
        this.root.matrix.copy(model.matrix);
        this.root.matrixWorldNeedsUpdate = true;
    }
}
