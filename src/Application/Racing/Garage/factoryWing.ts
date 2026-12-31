// the wings some cars leave the factory with. they're part of the bodywork in
// the models, and an aftermarket one can't stand inside them, so they're cut
// free the first time the car gets one and hidden while it's on, as they'd be
// unbolted in a workshop
import * as THREE from 'three';
import { corner, keepTriangles } from '../Vehicle/cockpit';

type Region = {
    material: RegExp;
    // x is either side of the middle. in the car's frame, meters
    x: [number, number];
    y: [number, number];
    z: [number, number];
};

// boxes around each wing's loose parts. a part that reaches out of its box
// is bodywork and stays
export const FACTORY_WINGS: Record<string, Region[]> = {
    'toyota-supra-mk4': [{ material: /^paint$/i, x: [0, 0.7], y: [0.56, 0.93], z: [-2.32, -1.68] }],
    // the trunk spoiler. the race merges it with the other gloss black parts
    'amg-c43-coupe': [{ material: /^c43MAT_(Spoiler|Gloss)_Black$/, x: [0, 0.68], y: [0.55, 0.77], z: [-2.56, -2.17] }],
    'koenigsegg-jesko': [
        { material: /./, x: [0, 1], y: [0.58, 0.95], z: [-2.05, -1.18] },
        // its stays, down to and along the engine cover
        { material: /./, x: [0.14, 0.28], y: [0.44, 0.75], z: [-2, -0.48] },
    ],
    'pagani-huayra': [{ material: /carbon|badges/i, x: [0, 0.8], y: [0.51, 0.8], z: [-1.98, -1.28] }],
    // the lamp on a fin in the middle of the tail
    'aston-martin-valkyrie': [{ material: /grille2a/i, x: [0, 0.05], y: [0.44, 0.54], z: [-1.95, -1.7] }],
    'mclaren-senna': [
        { material: /./, x: [0, 0.94], y: [0.62, 0.95], z: [-1.93, -1.15] },
        { material: /./, x: [0.36, 0.48], y: [0.05, 0.93], z: [-1.93, -1.1] },
    ],
};

const cutFrom = (mesh: THREE.Mesh, toCar: THREE.Matrix4, regions: Region[]) => {
    const { geometry } = mesh;
    const position = geometry.getAttribute('position');
    const index = geometry.index;
    const count = index ? index.count : position.count;
    const matrix = new THREE.Matrix4().multiplyMatrices(toCar, mesh.matrixWorld);
    // vertices in the same place are one: the models split them at every edge
    const welded = new Map<string, number>();
    const vertex = new Int32Array(position.count);
    const inside: boolean[] = [];
    const root: number[] = [];
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++) {
        point.fromBufferAttribute(position, i).applyMatrix4(matrix);
        const key = `${Math.round(point.x * 2000)},${Math.round(point.y * 2000)},${Math.round(point.z * 2000)}`;
        let id = welded.get(key);
        if (id === undefined) {
            id = root.length;
            welded.set(key, id);
            root.push(id);
            const x = Math.abs(point.x);
            inside.push(
                regions.some(
                    (region) =>
                        x >= region.x[0] &&
                        x <= region.x[1] &&
                        point.y >= region.y[0] &&
                        point.y <= region.y[1] &&
                        point.z >= region.z[0] &&
                        point.z <= region.z[1]
                )
            );
        }
        vertex[i] = id;
    }
    const find = (i: number) => {
        while (root[i] !== i) {
            root[i] = root[root[i]];
            i = root[i];
        }
        return i;
    };
    for (let i = 0; i + 2 < count; i += 3) {
        const a = find(vertex[corner(index, i)]);
        root[find(vertex[corner(index, i + 1)])] = a;
        root[find(vertex[corner(index, i + 2)])] = a;
    }
    const whole = root.map(() => true);
    inside.forEach((is, i) => {
        if (!is) whole[find(i)] = false;
    });
    const wing: number[] = [];
    const rest: number[] = [];
    for (let i = 0; i + 2 < count; i += 3) {
        const a = corner(index, i);
        (whole[find(vertex[a])] ? wing : rest).push(a, corner(index, i + 1), corner(index, i + 2));
    }
    if (!wing.length) return;
    if (!rest.length) {
        mesh.userData.factoryWing = true;
        return;
    }
    const piece = new THREE.Mesh(keepTriangles(geometry, wing), mesh.material);
    piece.name = `${mesh.name}-factory-wing`;
    piece.castShadow = mesh.castShadow;
    piece.receiveShadow = mesh.receiveShadow;
    piece.position.copy(mesh.position);
    piece.quaternion.copy(mesh.quaternion);
    piece.scale.copy(mesh.scale);
    piece.userData = { ...mesh.userData, factoryWing: true };
    mesh.geometry = keepTriangles(geometry, rest);
    mesh.parent?.add(piece);
    piece.updateMatrixWorld(true);
};

// shows or hides the car's own wing. toCar takes the model's world into the
// car's frame the boxes are in
export const setFactoryWing = (
    model: THREE.Object3D,
    carId: string,
    shown: boolean,
    toCar: THREE.Matrix4
) => {
    const regions = FACTORY_WINGS[carId];
    if (!regions || (shown && !model.userData.factoryWingCut)) return;
    if (!model.userData.factoryWingCut) {
        model.userData.factoryWingCut = true;
        model.updateMatrixWorld(true);
        const meshes: THREE.Mesh[] = [];
        model.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh || Array.isArray(mesh.material) || !mesh.visible) return;
            if (child.userData.garageKit || !mesh.geometry.getAttribute('position')) return;
            if (regions.some(({ material }) => material.test((mesh.material as THREE.Material).name)))
                meshes.push(mesh);
        });
        meshes.forEach((mesh) => {
            const name = (mesh.material as THREE.Material).name;
            cutFrom(mesh, toCar, regions.filter(({ material }) => material.test(name)));
        });
    }
    model.traverse((child) => {
        if (child.userData.factoryWing) child.visible = shown;
    });
};
