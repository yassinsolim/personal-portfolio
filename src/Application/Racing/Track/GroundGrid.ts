import * as THREE from 'three';

const MIN_CELL_SIZE = 8;
const MAX_CELLS_PER_SIDE = 1024;
// per triangle: corner a, the edges b-a and c-a, one over the plan area, normal
const STRIDE = 13;
// barycentric slack, so a point on a shared edge is never between triangles
const EDGE_SLACK = 1e-6;

export type GroundHit = { point: THREE.Vector3; normal: THREE.Vector3 };

export const createGroundHit = (): GroundHit => ({
    point: new THREE.Vector3(),
    normal: new THREE.Vector3(0, 1, 0),
});

// straight down ray casts against a static collider. the car asks for the
// ground 5 times a physics step, and a THREE.Raycaster walks every triangle
// of each chunk it meets and allocates as it goes. this looks at the few
// triangles over one cell of a plan view grid. same answer: the first
// triangle facing up below the start height (scripts/test/ground-grid.test.mjs)
export class GroundGrid {
    private triangles: Float64Array;
    private cellStart: Uint32Array;
    private cellTriangles: Uint32Array;
    private minX = 0;
    private minZ = 0;
    private cellSize = MIN_CELL_SIZE;
    private columns = 0;
    private rows = 0;

    constructor(collider: THREE.Object3D) {
        const triangles = this.collectTriangles(collider);
        this.triangles = triangles;
        const count = triangles.length / STRIDE;

        // plan bounds as minX, maxX, minZ, maxZ per triangle
        const bounds = new Float64Array(count * 4);
        let minX = Infinity;
        let maxX = -Infinity;
        let minZ = Infinity;
        let maxZ = -Infinity;
        for (let i = 0; i < count; i++) {
            const o = i * STRIDE;
            const ax = triangles[o];
            const az = triangles[o + 2];
            const bx = ax + triangles[o + 3];
            const bz = az + triangles[o + 5];
            const cx = ax + triangles[o + 6];
            const cz = az + triangles[o + 8];
            const b = i * 4;
            bounds[b] = Math.min(ax, bx, cx);
            bounds[b + 1] = Math.max(ax, bx, cx);
            bounds[b + 2] = Math.min(az, bz, cz);
            bounds[b + 3] = Math.max(az, bz, cz);
            minX = Math.min(minX, bounds[b]);
            maxX = Math.max(maxX, bounds[b + 1]);
            minZ = Math.min(minZ, bounds[b + 2]);
            maxZ = Math.max(maxZ, bounds[b + 3]);
        }
        if (count) {
            this.minX = minX;
            this.minZ = minZ;
            this.cellSize = Math.max(
                MIN_CELL_SIZE,
                Math.max(maxX - minX, maxZ - minZ) / MAX_CELLS_PER_SIDE
            );
            this.columns = Math.floor((maxX - minX) / this.cellSize) + 1;
            this.rows = Math.floor((maxZ - minZ) / this.cellSize) + 1;
        }

        // counted, then filled: each cell's triangles are one run of the list
        const start = new Uint32Array(this.columns * this.rows + 1);
        const eachCell = (triangle: number, visit: (cell: number) => void) => {
            const b = triangle * 4;
            const x0 = Math.floor((bounds[b] - this.minX) / this.cellSize);
            const x1 = Math.floor((bounds[b + 1] - this.minX) / this.cellSize);
            const z0 = Math.floor((bounds[b + 2] - this.minZ) / this.cellSize);
            const z1 = Math.floor((bounds[b + 3] - this.minZ) / this.cellSize);
            for (let z = z0; z <= z1; z++)
                for (let x = x0; x <= x1; x++) visit(z * this.columns + x);
        };
        for (let i = 0; i < count; i++) eachCell(i, (cell) => start[cell + 1]++);
        for (let i = 1; i < start.length; i++) start[i] += start[i - 1];
        const next = start.slice();
        this.cellTriangles = new Uint32Array(start[start.length - 1]);
        for (let i = 0; i < count; i++)
            eachCell(i, (cell) => {
                this.cellTriangles[next[cell]++] = i;
            });
        this.cellStart = start;
    }

    private collectTriangles(collider: THREE.Object3D) {
        const values: number[] = [];
        const a = new THREE.Vector3();
        const b = new THREE.Vector3();
        const c = new THREE.Vector3();
        const normal = new THREE.Vector3();
        collider.updateWorldMatrix(true, true);
        collider.traverse((child) => {
            const mesh = child as THREE.Mesh;
            if (!mesh.isMesh) return;
            const position = mesh.geometry.getAttribute('position');
            const index = mesh.geometry.index;
            const count = index ? index.count : position.count;
            for (let i = 0; i + 2 < count; i += 3) {
                a.fromBufferAttribute(position, index ? index.getX(i) : i);
                b.fromBufferAttribute(position, index ? index.getX(i + 1) : i + 1);
                c.fromBufferAttribute(position, index ? index.getX(i + 2) : i + 2);
                a.applyMatrix4(mesh.matrixWorld);
                b.applyMatrix4(mesh.matrixWorld).sub(a);
                c.applyMatrix4(mesh.matrixWorld).sub(a);
                normal.crossVectors(b, c);
                // edge on or facing down: nothing a ray from above can hit
                if (normal.y <= 1e-10) continue;
                const inverseArea = 1 / normal.y;
                normal.normalize();
                values.push(a.x, a.y, a.z, b.x, b.y, b.z, c.x, c.y, c.z);
                values.push(inverseArea, normal.x, normal.y, normal.z);
            }
        });
        return Float64Array.from(values);
    }

    // the highest ground under (x, fromY, z), at most `reach` down
    cast(x: number, fromY: number, z: number, reach: number, hit: GroundHit) {
        const column = Math.floor((x - this.minX) / this.cellSize);
        const row = Math.floor((z - this.minZ) / this.cellSize);
        // written so that NaN is out too
        if (!(column >= 0 && column < this.columns && row >= 0 && row < this.rows)) return null;
        const cell = row * this.columns + column;
        const t = this.triangles;
        const end = this.cellStart[cell + 1];
        let best = -1;
        let bestY = fromY - reach;
        for (let i = this.cellStart[cell]; i < end; i++) {
            const o = this.cellTriangles[i] * STRIDE;
            const px = x - t[o];
            const pz = z - t[o + 2];
            // weights of b and c: the plan view areas over the whole one's
            const u = (pz * t[o + 6] - px * t[o + 8]) * t[o + 9];
            if (u < -EDGE_SLACK) continue;
            const v = (px * t[o + 5] - pz * t[o + 3]) * t[o + 9];
            if (v < -EDGE_SLACK || u + v > 1 + EDGE_SLACK) continue;
            const y = t[o + 1] + u * t[o + 4] + v * t[o + 7];
            if (y > fromY || y < bestY) continue;
            best = o;
            bestY = y;
        }
        if (best < 0) return null;
        hit.point.set(x, bestY, z);
        hit.normal.set(t[best + 10], t[best + 11], t[best + 12]);
        return hit;
    }
}

const grids = new WeakMap<THREE.Object3D, GroundGrid>();

// a collider's grid, built the first time it's asked for. colliders don't move
export const groundGridOf = (collider: THREE.Object3D) => {
    let grid = grids.get(collider);
    if (!grid) {
        grid = new GroundGrid(collider);
        grids.set(collider, grid);
    }
    return grid;
};
