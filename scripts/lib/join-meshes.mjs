// some exports split one part into hundreds of meshes of the same material (the
// m8's wheel is 238), and the room draws every one of them on its own. this
// joins them, by the lists below, into one mesh per material
import { joinPrimitives } from '@gltf-transform/functions';
import { Matrix3, Matrix4, Vector3 } from 'three';

// what may become one mesh, by the name of a node or of one above it; the
// first group that matches takes the node. `each` makes every matching node a
// group of its own (each wheel, each door), otherwise they're one together, and
// `apart` keeps what a later group would take as it is.
// a group never mixes what the site tells apart: wheels, calipers, steering
// wheels, doors, wings, the cabin and the outside, and the meshes interior.ts
// lists as upholstery with the ones it doesn't. parts near a wheel that aren't
// the wheel's own stay out, the race finds the hub parts by each mesh's box
// the m4 isn't here: its trim has a gloss layer and a carbon one at the same
// depth, and joining changes which of them is drawn on top
export const JOIN_GROUPS = {
    'bmw-m8-competition-coupe': [
        { nodes: /^3DWheel (Front|Rear) [LR]$/, each: true },
        { nodes: /^Calliper (Front|Rear) [LR]$/, each: true },
    ],
    'bmw-f90-m5-competition': [
        // the tyres stay: the race takes a wheel's radius from its biggest mesh
        { nodes: /^polySurface(213|214|455|456|697|698|939|940)_/, apart: true },
        { nodes: /^3DWheel (Front|Rear) [LR]$/, each: true },
        { nodes: /^b:ANC_Door_L_(0\d|1[0-4])_/ },
        { nodes: /^b:ANC_Door_R_(0\d|1[0-5])_/ },
        // the upholstery stays in its parts, here and in the c63's body: it's
        // cut panel by panel, and draco sews panels that touch into one when
        // they're in the same mesh
        { nodes: /^b:ANC_Door_(L_(3[1-9]|40)|R_(29|3[0-8]))_/, apart: true },
        { nodes: /^b:ANC_Door_L_/ },
        { nodes: /^b:ANC_Door_R_/ },
    ],
    'amg-c63s-coupe': [
        { nodes: /^c63:ANC_Door_L_(0\d|1[0-6])_/ },
        { nodes: /^c63:ANC_Door_R_(0\d|1[0-7])_/ },
        { nodes: /^c63:ANC_Door_L_(1[89]|2\d|3[01])_/ },
        { nodes: /^c63:ANC_Door_R_(19|2\d|3[0-2])_/ },
        { nodes: /^c63:ANC_Door_L_/ },
        { nodes: /^c63:ANC_Door_R_/ },
        { nodes: /^c63:ANC_SteeringWheel_\d/ },
    ],
    'amg-c43-coupe': [
        { nodes: /^c43:ANC_Door_L_(0\d|1[0-6])_/ },
        { nodes: /^c43:ANC_Door_R_(0\d|1[0-7])_/ },
        { nodes: /^c43:ANC_Door_L_(1[89]|2\d|3[01])_/ },
        { nodes: /^c43:ANC_Door_R_(19|2\d|3[0-2])_/ },
        { nodes: /^c43:ANC_Door_L_/ },
        { nodes: /^c43:ANC_Door_R_/ },
        { nodes: /^c43:ANC_SteeringWheel_\d/ },
    ],
    'bmw-e92-m3': [
        { nodes: /^e92_(header|icpipe|intake|engine|radtube|engbaycrap)/ },
        { nodes: /^e92_lettering_trunk/ },
        { nodes: /^e92_(windshield|sideglass_[LR]|backlight)_trim$/ },
        { nodes: /^e92_(windshield|sideglass_[LR]|backlight)_int_trim$/ },
        {
            nodes: /^e92_(dash|rollcage_gts|seat_F[LR]_gts|seatdelete_R|shifter_M3|sunvisor|interior|intmirror|(brake|clutch|gas)pedal)$/,
        },
    ],
    'mclaren-p1': [
        // the lamps and tags of the driver's display, two triangles each
        { nodes: /^(LED|DRS_Tag|IPAS_Tag)_/ },
        { nodes: /^(polymsh|GEO_Seats|CINTURE_O(N|FF)|Cylinder[4-7])$/ },
    ],
    'mercedes-gt63s-edition-one': [
        { nodes: /^((Front|Rear) (Left|Right) Door|Hood|Trunk)$/, each: true },
        // the wheels: the race builds them from these by their boxes
        {
            nodes: /^Mesh\.(0[0-2]\d|03[01]|038|043|070|118|16[5-8]|17[238]|181|190|329|33[0-2]|40[6-9]|41\d|42[0-5])$/,
            apart: true,
        },
        // the cabin's meshes of materials that are outside too
        {
            nodes: /^Mesh\.(18[03678]|19[23]|200|23[1-4]|28[0129]|29[2357]|30[049]|32[1245]|326|366|372|377|39[23])$/,
        },
        { nodes: /^Mesh(\.\d+)?$/ },
    ],
};

const TRIANGLES = 4;

// glass is sorted, tinted and split by each mesh's own box
const joinable = (prim) => {
    const material = prim.getMaterial();
    return (
        material &&
        material.getAlphaMode() !== 'BLEND' &&
        !/glass|window/i.test(material.getName()) &&
        prim.getMode() === TRIANGLES &&
        prim.getIndices() &&
        !prim.listTargets().length
    );
};

const signature = (prim) =>
    prim
        .listSemantics()
        .sort()
        .map((name) => {
            const attribute = prim.getAttribute(name);
            return [
                name,
                attribute.getType(),
                attribute.getComponentType(),
                attribute.getNormalized(),
            ].join();
        })
        .join(';');

const groupOf = (node, groups) => {
    const chain = [];
    for (let at = node; at; at = at.getParentNode()) chain.unshift(at);
    for (const group of groups) {
        const match = chain.find((at) => group.nodes.test(at.getName()));
        if (match) return group.apart ? null : group.each ? match : group;
    }
    return null;
};

// a copy of a primitive with its vertices moved by a matrix. gltf-transform's
// own transformPrimitive gets the tangents of a rotated part wrong
const moved = (prim, matrix) => {
    const copy = prim.clone();
    if (matrix.equals(new Matrix4())) return copy;
    const vector = new Vector3();
    const each = (name, change) => {
        const attribute = prim.getAttribute(name)?.clone();
        if (!attribute) return;
        const element = [];
        for (let i = 0; i < attribute.getCount(); i++) {
            attribute.getElement(i, element);
            change(vector.fromArray(element)).toArray(element);
            attribute.setElement(i, element);
        }
        copy.setAttribute(name, attribute);
    };
    const normals = new Matrix3().getNormalMatrix(matrix);
    each('POSITION', (v) => v.applyMatrix4(matrix));
    each('NORMAL', (v) => v.applyMatrix3(normals).normalize());
    each('TANGENT', (v) => v.transformDirection(matrix));
    return copy;
};

// joins the document's meshes by the car's lists. each joined mesh stays on
// the node of its biggest part, under that part's name; the nodes left with
// nothing in them go. returns a line per car, for the log
export const joinMeshes = (document, carId) => {
    const groups = JOIN_GROUPS[carId];
    if (!groups) return [];
    const root = document.getRoot();
    const sets = new Map();
    const ids = new Map();
    const id = (object) => {
        if (!ids.has(object)) ids.set(object, ids.size);
        return ids.get(object);
    };
    let before = 0;
    for (const node of root.listNodes()) {
        const mesh = node.getMesh();
        if (!mesh) continue;
        before += mesh.listPrimitives().length;
        // a mesh on two nodes, or a skinned one, stays as it is
        if (node.getSkin() || mesh.listParents().filter((at) => at !== root).length > 1) continue;
        const group = groupOf(node, groups);
        if (!group) continue;
        for (const prim of mesh.listPrimitives()) {
            if (!joinable(prim)) continue;
            // a part mirrored against the others would turn inside out
            const mirrored = new Matrix4().fromArray(node.getWorldMatrix()).determinant() < 0;
            const key = [id(group), id(prim.getMaterial()), mirrored, signature(prim)].join('|');
            if (!sets.has(key)) sets.set(key, []);
            sets.get(key).push({ node, mesh, prim });
        }
    }

    let joined = 0;
    const emptied = new Set();
    for (const parts of sets.values()) {
        if (parts.length < 2) continue;
        const size = ({ prim }) => prim.getIndices().getCount();
        const home = parts.reduce((most, part) => (size(part) > size(most) ? part : most));
        const toHome = new Matrix4().fromArray(home.node.getWorldMatrix()).invert();
        const copies = parts.map(({ node, prim }) =>
            node === home.node
                ? prim.clone()
                : moved(prim, new Matrix4().fromArray(node.getWorldMatrix()).premultiply(toHome))
        );
        const whole = joinPrimitives(copies);
        copies.forEach((prim) => prim.dispose());
        // in its place in the list: three names a mesh's parts by their order
        const order = home.mesh.listPrimitives();
        order.forEach((prim) => home.mesh.removePrimitive(prim));
        order.forEach((prim) => home.mesh.addPrimitive(prim === home.prim ? whole : prim));
        for (const { node, mesh, prim } of parts) {
            prim.dispose();
            if (!mesh.listPrimitives().length) emptied.add(node);
        }
        joined += parts.length - 1;
    }

    for (const node of emptied) {
        node.getMesh().dispose();
        for (let at = node; at && !at.getMesh() && !at.listChildren().length; ) {
            const parent = at.getParentNode();
            at.dispose();
            at = parent;
        }
    }
    return [`joined ${before} mesh parts into ${before - joined}`];
};
