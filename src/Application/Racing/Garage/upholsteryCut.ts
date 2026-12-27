// most models paint the whole cabin with one material: the seats share it with
// the dash, the pillars, the roof lining, the mirror and the vents. so before a
// car is merged its upholstery meshes are cut in two, by where each panel sits
// in the car: seats, door cards and the console between the seats keep taking
// the picked color, the rest is marked as factory trim (cabinStock) and never
// does
import * as THREE from 'three';
import { corner } from '../Vehicle/cockpit';
import { upholsteryOf } from './interior';

// where a car's upholstery is, in meters in the car's frame (z forward, y up,
// both sides alike). measured off side and top views of each model
export type Trim = {
    // the front edge of the seats, behind the dash and the steering wheel
    front: number;
    // the top of the headrests, under the roof lining
    top: number;
    // the top of the door cards, under the windows and the pillars
    sill: number;
    // door cards start this far from the middle of the car, and end here
    // toward the windscreen
    door: number;
    doorFront: number;
    // the carpet and the tub, below the cushions
    floor: number;
    // where the door card's colored part starts, when it's higher than that
    doorFloor?: number;
    // how far back the seats go: bulkheads and parcel shelves are trim
    back?: number;
    // half the width of a hard center stack that never takes the color
    stack?: number;
    // colored leather the factory runs across the dash too, which would clash
    // with any other color: it follows the seats wherever it is
    leather?: RegExp;
};

export const TRIMS: Record<string, Trim> = {
    'amg-one': { front: 0.55, top: 0.66, sill: 0.42, door: 0.55, doorFront: 0.8, floor: -0.12 },
    'bmw-e92-m3': { front: 0.28, top: 0.9, sill: 0.55, door: 0.58, doorFront: 0.5, floor: 0.05 },
    'amg-c63-507': { front: 0.2, top: 0.9, sill: 0.64, door: 0.6, doorFront: 0.3, floor: 0.08, back: -1.5 },
    'amg-c63s-coupe': { front: 0.06, top: 0.92, sill: 0.69, door: 0.62, doorFront: 0.35, floor: 0.09, back: -1.45 },
    'amg-c43-coupe': { front: 0.03, top: 0.92, sill: 0.69, door: 0.62, doorFront: 0.32, floor: 0.09, back: -1.48, leather: /Seat_Leather/ },
    'bmw-f82-m4': { front: 0.25, top: 0.97, sill: 0.7, door: 0.62, doorFront: 0.5, floor: 0.12, leather: /color_interior/ },
    'bmw-f90-m5-competition': { front: 0.2, top: 0.98, sill: 0.72, door: 0.66, doorFront: 0.45, floor: 0.16 },
    'bmw-m8-competition-coupe': { front: 0.15, top: 0.9, sill: 0.65, door: 0.64, doorFront: 0.4, floor: 0.12 },
    'mercedes-gt63s-edition-one': { front: 0.15, top: 0.95, sill: 0.68, door: 0.64, doorFront: 0.35, floor: 0.12 },
    'toyota-crown-platinum': { front: 0.33, top: 1, sill: 0.62, door: 0.66, doorFront: 0.3, floor: 0.2, doorFloor: 0.32 },
    'lamborghini-huracan': { front: 0.7, top: 0.68, sill: 0.46, door: 0.6, doorFront: 0.8, floor: -0.06, back: -0.12, stack: 0.15 },
    'lamborghini-aventador-s': { front: 0.68, top: 0.6, sill: 0.4, door: 0.6, doorFront: 0.75, floor: -0.08, back: -0.08 },
    'ferrari-laferrari': { front: 0.85, top: 0.64, sill: 0.45, door: 0.52, doorFront: 0.9, floor: -0.2, leather: /^Details_INT$/ },
    'mclaren-p1': { front: 0.8, top: 0.68, sill: 0.52, door: 0.5, doorFront: 0.85, floor: -0.06 },
    'porsche-918-spyder': { front: 0.7, top: 0.67, sill: 0.45, door: 0.55, doorFront: 0.75, floor: -0.2 },
    'bugatti-chiron-super-sport': { front: 0.8, top: 0.64, sill: 0.5, door: 0.62, doorFront: 0.85, floor: -0.06, back: -0.04 },
    'koenigsegg-jesko': { front: 0.76, top: 0.68, sill: 0.53, door: 0.6, doorFront: 0.9, floor: -0.2 },
    'pagani-huayra': { front: 0.78, top: 0.65, sill: 0.46, door: 0.5, doorFront: 0.9, floor: -0.2 },
    'mclaren-senna': { front: 0.85, top: 0.7, sill: 0.52, door: 0.55, doorFront: 0.9, floor: -0.1, back: -0.05 },
    'ferrari-sf90-stradale': { front: 0.62, top: 0.68, sill: 0.47, door: 0.58, doorFront: 0.7, floor: -0.06, back: -0.25 },
    'aston-martin-valkyrie': { front: 0.95, top: 0.62, sill: 0.37, door: 0.42, doorFront: 0.95, floor: -0.3 },
    'toyota-supra-mk4': { front: 0.13, top: 0.82, sill: 0.6, door: 0.6, doorFront: 0.3, floor: 0.06, back: -0.75 },
};

// seat backs start this far behind the front of the cushions; anything as high
// further forward is the dash, the wheel or the mirror
const BACKREST = 0.4;
// headrests are this much further in than the door cards, clear of the pillars
const HEADREST = 0.08;
// a cushion dips below the carpet beside it. the front ones reach this far
// back and sit clear of the tunnel, the rear ones start after the footwell
const DIP = 0.13;
const CUSHION = 0.62;
const REAR = 0.8;
const TUNNEL = 0.11;
// a panel this much on one side of the line goes there whole, unless what's
// in the zone is more than a scrap (square meters)
const MOSTLY = 0.75;
const SCRAP = 0.03;
// a panel this small on the console ahead of the seat backs is a knob or a
// button (square meters)
const KNOB = 0.02;
const CONSOLE = 0.1;

export const inTrim = (trim: Trim, x: number, y: number, z: number) => {
    const side = Math.abs(x);
    if (y > trim.top || z < (trim.back ?? -Infinity) || side < (trim.stack ?? 0)) return false;
    if (y > trim.sill) return side < trim.door - HEADREST && z < trim.front - BACKREST;
    if (side > trim.door) return y > (trim.doorFloor ?? trim.floor) && z < trim.doorFront;
    const cushion = side > TUNNEL && (z > trim.front - CUSHION || z < trim.front - REAR);
    return z < trim.front && y > (cushion ? trim.floor - DIP : trim.floor);
};

// the planes the zone above is made of: axis, and where on it
const planesOf = (trim: Trim): Array<readonly [number, number]> => {
    const planes: Array<readonly [number, number]> = [
        [1, trim.top],
        [1, trim.sill],
        [1, trim.floor],
        [1, trim.floor - DIP],
        [2, trim.front],
        [2, trim.front - BACKREST],
        [2, trim.front - CUSHION],
        [2, trim.front - REAR],
        [2, trim.doorFront],
        [0, trim.door],
        [0, -trim.door],
        [0, trim.door - HEADREST],
        [0, HEADREST - trim.door],
        [0, TUNNEL],
        [0, -TUNNEL],
    ];
    if (trim.doorFloor !== undefined) planes.push([1, trim.doorFloor]);
    if (trim.back !== undefined) planes.push([2, trim.back]);
    if (trim.stack !== undefined) planes.push([0, trim.stack], [0, -trim.stack]);
    return planes;
};

// a vertex cut into the edge between two others, t of the way along
type Cut = { a: number; b: number; t: number };

// the vertices of a geometry with the cut ones after them
const withCuts = (attribute: THREE.BufferAttribute, cuts: Cut[]) => {
    const { count, itemSize, normalized } = attribute;
    const Values = attribute.array.constructor as new (length: number) => THREE.TypedArray;
    const grown = new THREE.BufferAttribute(new Values((count + cuts.length) * itemSize), itemSize, normalized);
    for (let k = 0; k < itemSize; k++) {
        for (let i = 0; i < count; i++) grown.setComponent(i, k, attribute.getComponent(i, k));
        // a cut can lie on an edge that was cut before it
        cuts.forEach(({ a, b, t }, i) => {
            const from = grown.getComponent(a, k);
            grown.setComponent(count + i, k, from + (grown.getComponent(b, k) - from) * t);
        });
    }
    return grown;
};

// a mesh's triangles in two lists, upholstery and the rest. panels (triangles
// sharing vertices) go as a whole, so an edge follows the model's own; one
// that runs across the line, like a door made in one piece, is cut along it
const splitPanels = (geometry: THREE.BufferGeometry, toCar: THREE.Matrix4, trim: Trim) => {
    const position = geometry.getAttribute('position');
    const index = geometry.index;
    const triangles = Math.floor((index ? index.count : position.count) / 3);
    // every vertex in the car's frame, the cut ones are added to it
    const points: number[] = new Array(position.count * 3);
    const point = new THREE.Vector3();
    for (let i = 0; i < position.count; i++)
        point.fromBufferAttribute(position, i).applyMatrix4(toCar).toArray(points, i * 3);
    const root = new Int32Array(position.count);
    for (let i = 0; i < root.length; i++) root[i] = i;
    const find = (i: number) => {
        while (root[i] !== i) {
            root[i] = root[root[i]];
            i = root[i];
        }
        return i;
    };
    const middle = (a: number, b: number, c: number, axis: number) =>
        (points[a * 3 + axis] + points[b * 3 + axis] + points[c * 3 + axis]) / 3;
    const upholstered = (a: number, b: number, c: number) =>
        inTrim(trim, middle(a, b, c, 0), middle(a, b, c, 1), middle(a, b, c, 2));
    // a panel's area, all of it and inside the trim, by its root vertex
    const whole = new Float32Array(position.count);
    const within = new Float32Array(position.count);
    const from = new THREE.Vector3();
    const along = new THREE.Vector3();
    const area = (a: number, b: number, c: number) => {
        from.fromArray(points, a * 3);
        along.fromArray(points, b * 3).sub(from);
        return point
            .fromArray(points, c * 3)
            .sub(from)
            .cross(along)
            .length() / 2;
    };
    for (let i = 0; i < triangles; i++) {
        const a = find(corner(index, i * 3));
        const b = find(corner(index, i * 3 + 1));
        root[a] = b;
        root[b] = find(corner(index, i * 3 + 2));
    }
    for (let i = 0; i < triangles; i++) {
        const a = corner(index, i * 3);
        const b = corner(index, i * 3 + 1);
        const c = corner(index, i * 3 + 2);
        const size = area(a, b, c);
        whole[find(a)] += size;
        if (upholstered(a, b, c)) within[find(a)] += size;
    }

    const planes = planesOf(trim);
    const cuts: Cut[] = [];
    // the two triangles beside an edge share its cut
    const made = new Map<string, number>();
    const cutEdge = (a: number, b: number, axis: number, at: number, plane: number) => {
        const key = a < b ? `${a},${b},${plane}` : `${b},${a},${plane}`;
        let vertex = made.get(key);
        if (vertex === undefined) {
            const start = points[a * 3 + axis];
            const t = (at - start) / (points[b * 3 + axis] - start);
            vertex = position.count + cuts.length;
            cuts.push({ a, b, t });
            for (let k = 0; k < 3; k++) points.push(points[a * 3 + k] + (points[b * 3 + k] - points[a * 3 + k]) * t);
            made.set(key, vertex);
        }
        return vertex;
    };
    const seats: number[] = [];
    const rest: number[] = [];
    // from is the first plane still to cut along
    const place = (a: number, b: number, c: number, next: number) => {
        for (let p = next; p < planes.length; p++) {
            const [axis, at] = planes[p];
            const above = [a, b, c].map((v) => points[v * 3 + axis] > at);
            if (above[0] === above[1] && above[1] === above[2]) continue;
            // the corner alone on its side of the plane goes first
            if (above[0] === above[1]) [a, b, c] = [c, a, b];
            else if (above[0] === above[2]) [a, b, c] = [b, c, a];
            const ab = cutEdge(a, b, axis, at, p);
            const ac = cutEdge(a, c, axis, at, p);
            place(a, ab, ac, p + 1);
            place(ab, b, c, p + 1);
            place(ab, c, ac, p + 1);
            return;
        }
        (upholstered(a, b, c) ? seats : rest).push(a, b, c);
    };
    const knob = (panel: number, a: number, b: number, c: number) =>
        whole[panel] < KNOB &&
        Math.abs(middle(a, b, c, 0)) < CONSOLE &&
        middle(a, b, c, 2) > trim.front - BACKREST;
    for (let i = 0; i < triangles; i++) {
        const a = corner(index, i * 3);
        const b = corner(index, i * 3 + 1);
        const c = corner(index, i * 3 + 2);
        const panel = find(a);
        const share = whole[panel] > 0 ? within[panel] / whole[panel] : 0;
        if (knob(panel, a, b, c)) rest.push(a, b, c);
        else if (share >= MOSTLY) seats.push(a, b, c);
        else if (share <= 1 - MOSTLY && within[panel] < SCRAP) rest.push(a, b, c);
        else place(a, b, c, 0);
    }
    const attributes = Object.entries(geometry.attributes).map(
        ([name, attribute]) =>
            [name, cuts.length ? withCuts(attribute as THREE.BufferAttribute, cuts) : attribute] as const
    );
    // the vertices are shared, both halves only list their own triangles
    const half = (list: number[]) => {
        const part = new THREE.BufferGeometry();
        attributes.forEach(([name, attribute]) => part.setAttribute(name, attribute));
        part.setIndex(list);
        return part;
    };
    return { seats: seats.length ? half(seats) : null, rest: rest.length ? half(rest) : null };
};

// toCar takes the model's world to the car's frame; the race prepares its
// models in that frame already. cutting a model again does nothing
export const cutUpholstery = (model: THREE.Object3D, carId: string, toCar = new THREE.Matrix4()) => {
    const trim = TRIMS[carId];
    if (!trim || model.userData.cabinCut) return;
    model.userData.cabinCut = true;
    model.updateMatrixWorld(true);
    const meshes: THREE.Mesh[] = [];
    const visit = (node: THREE.Object3D) => {
        // the steering wheel and its airbag stay as the factory made them
        if (node.name === 'race-steering') {
            node.traverse((child) => {
                child.userData.cabinStock = true;
            });
            return;
        }
        const mesh = node as THREE.Mesh;
        if (mesh.isMesh && !Array.isArray(mesh.material) && upholsteryOf(carId, mesh.material.name || '', mesh.name))
            meshes.push(mesh);
        node.children.forEach(visit);
    };
    visit(model);
    const matrix = new THREE.Matrix4();
    meshes.forEach((mesh) => {
        if (!mesh.geometry.getAttribute('position')) return;
        if (trim.leather?.test((mesh.material as THREE.Material).name)) return;
        const { seats, rest } = splitPanels(mesh.geometry, matrix.multiplyMatrices(toCar, mesh.matrixWorld), trim);
        if (!rest) return;
        if (!seats) {
            mesh.userData.cabinStock = true;
            return;
        }
        const stock = mesh.clone(false);
        stock.name = `${mesh.name}-trim`;
        stock.userData = { ...mesh.userData, cabinStock: true };
        stock.geometry = rest;
        mesh.geometry = seats;
        mesh.parent?.add(stock);
    });
};
