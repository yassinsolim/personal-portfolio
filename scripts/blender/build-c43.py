# the modified mercedes-amg c43 coupe (c205, facelift), built out of the c63 s coupe's model.
# usage: CUDA_VISIBLE_DEVICES="" blender -b --factory-startup -P scripts/blender/build-c43.py --
#        [--src c63.glb] [--out c43.glb]
#
# the two cars share a body, a cabin and headlamps. this swaps what differs: the
# front bumper with its mesh and slats, a three piece lip, black grille bars, mirror
# horns, skirt extensions, split spoke wheels in thin tires, silver calipers, the
# high kick trunk spoiler, the rear bumper's plate pods, round quad tips, a finned
# diffuser with corner blades, the badges, a plate and red leather front seats.
# measured on photos of the car.
#
# everything here is in meters in blender's frame: -y is the nose, +x the car's left,
# z = 0 the road. the source is a hundred times smaller, S takes it there and back.
import math
import sys

import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree
from mathutils.geometry import delaunay_2d_cdt

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
CARS = "models-src/models/Cars/"


def arg(name, fallback):
    return argv[argv.index(name) + 1] if name in argv else fallback


SRC = arg("--src", CARS + "2019_mercedes-benz_c63_s_amg_coupe/source/2019_mercedes-benz_c63_s_amg_coupe.glb")
OUT = arg("--out", CARS + "2019_mercedes-amg_c43_coupe/source/2019_mercedes-amg_c43_coupe.glb")
S = 100.0
SIDES = (1, -1)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=SRC)
for o in list(bpy.data.objects):
    if o.name.startswith("Icosphere"):      # the importer's bone shape
        bpy.data.objects.remove(o)
bpy.context.view_layer.update()
ROOT = bpy.data.objects["RootNode"]


# ---- triangle soups: positions, normals and uvs per corner ----

class Soup:
    def __init__(self, p, n=None, uv=None):
        self.p = np.asarray(p, float).reshape(-1, 3, 3)
        self.uv = np.zeros((len(self.p), 3, 2)) if uv is None else np.asarray(uv, float).reshape(-1, 3, 2)
        self.n = smooth(self.p) if n is None else np.asarray(n, float).reshape(-1, 3, 3)

    def pick(self, mask):
        return Soup(self.p[mask], self.n[mask], self.uv[mask])

    def add(self, *others):
        every = [self, *others]
        return Soup(*(np.concatenate([getattr(s, k) for s in every]) for k in ("p", "n", "uv")))

    def center(self):
        return self.p.mean(1)

    def mirror(self):
        flip = np.array([-1, 1, 1])
        return Soup((self.p * flip)[:, ::-1], (self.n * flip)[:, ::-1], self.uv[:, ::-1])

    def both(self):
        return self.add(self.mirror())

    def moved(self, matrix):
        m = np.array(matrix)
        turn = np.linalg.inv(m[:3, :3]).T
        n = self.n @ turn.T
        n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-9)
        p, uv = self.p @ m[:3, :3].T + m[:3, 3], self.uv
        return Soup(p[:, ::-1], n[:, ::-1], uv[:, ::-1]) if np.linalg.det(m[:3, :3]) < 0 else Soup(p, n, uv)


def weld(p, grid=1e-5):
    keys = np.round(p.reshape(-1, 3) / grid).astype(np.int64)
    _, first, ids = np.unique(keys, axis=0, return_index=True, return_inverse=True)
    return first, ids.reshape(-1, 3)


def smooth(p, angle=38):
    # corner normals: the faces around the point that turn less than the angle
    if not len(p):
        return np.zeros((0, 3, 3))
    face = np.cross(p[:, 1] - p[:, 0], p[:, 2] - p[:, 0])
    unit = face / np.maximum(np.linalg.norm(face, axis=1, keepdims=True), 1e-12)
    _, ids = weld(p)
    around = {}
    for f, tri in enumerate(ids):
        for v in tri:
            around.setdefault(v, []).append(f)
    limit = math.cos(math.radians(angle))
    out = np.zeros_like(p)
    for v, faces in around.items():
        faces = np.array(faces)
        close = unit[faces] @ unit[faces].T > limit
        mixed = close @ face[faces]
        for row, f in enumerate(faces):
            out[f, np.where(ids[f] == v)[0]] = mixed[row]
    return out / np.maximum(np.linalg.norm(out, axis=2, keepdims=True), 1e-12)


def read(obj):
    mesh = obj.data
    mesh.calc_loop_triangles()
    matrix = np.array(obj.matrix_world)
    loops = np.array([t.loops for t in mesh.loop_triangles])
    verts = np.array([v.co for v in mesh.vertices])
    index = np.array([l.vertex_index for l in mesh.loops])
    normals = np.array([n.vector for n in mesh.corner_normals])
    uv = np.array([d.uv for d in mesh.uv_layers[0].data]) if mesh.uv_layers else np.zeros((len(index), 2))
    turn = np.linalg.inv(matrix[:3, :3]).T
    n = normals @ turn.T
    n /= np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-9)
    p = (verts @ matrix[:3, :3].T + matrix[:3, 3]) * S
    return Soup(p[index[loops]], n[loops], uv[loops])


def to_mesh(name, soup, material, matrix):
    back = np.linalg.inv(np.array(matrix))
    p = soup.p / S @ back[:3, :3].T + back[:3, 3]
    size = max(np.abs(p).max(), 1e-9)
    first, ids = weld(p, size * 1e-7)
    good = (ids[:, 0] != ids[:, 1]) & (ids[:, 1] != ids[:, 2]) & (ids[:, 0] != ids[:, 2])
    n = soup.n[good] @ np.array(matrix)[:3, :3]
    n /= np.maximum(np.linalg.norm(n, axis=2, keepdims=True), 1e-9)
    mesh = bpy.data.meshes.new(name)
    mesh.from_pydata(p.reshape(-1, 3)[first].tolist(), [], ids[good].tolist())
    layer = mesh.uv_layers.new(name="UVMap")
    layer.data.foreach_set("uv", soup.uv[good].ravel())
    mesh.materials.append(material)
    mesh.polygons.foreach_set("use_smooth", [True] * len(mesh.polygons))
    mesh.normals_split_custom_set(n.reshape(-1, 3).tolist())
    return mesh


def write(obj, soup):
    material = obj.data.materials[0]
    if not len(soup.p):
        bpy.data.objects.remove(obj)
        return
    old = obj.data
    name = old.name
    obj.data = to_mesh(name, soup, material, obj.matrix_world)
    bpy.data.meshes.remove(old)
    obj.data.name = name


def place(name, soup, material, parent=ROOT):
    obj = bpy.data.objects.new(name, None)
    obj = bpy.data.objects.new(name, to_mesh(name, soup, MATS[material], parent.matrix_world))
    bpy.context.scene.collection.objects.link(obj)
    obj.parent = parent
    obj.matrix_parent_inverse = Matrix.Identity(4)
    return obj


def parts(soup):
    # loose components: a label per triangle and each one's box
    _, ids = weld(soup.p, 1e-3 * .5)
    root = np.arange(ids.max() + 1)

    def find(i):
        while root[i] != i:
            root[i] = root[root[i]]
            i = root[i]
        return i
    for a, b, c in ids:
        a = find(a)
        root[find(b)] = a
        root[find(c)] = a
    label = np.array([find(t[0]) for t in ids])
    boxes = {l: np.concatenate([soup.p[label == l].min((0, 1)), soup.p[label == l].max((0, 1))]) for l in np.unique(label)}
    return label, boxes


def within(box, low, high, mirrored=True):
    # a part inside a box, on either side of the car
    x0, x1 = (min(abs(box[0]), abs(box[3])), max(abs(box[0]), abs(box[3]))) if mirrored and box[0] * box[3] > 0 else (box[0], box[3])
    return x0 >= low[0] and x1 <= high[0] and all(box[i] >= low[i] and box[i + 3] <= high[i] for i in (1, 2))


def split(soup, *regions):
    # the loose parts inside any of the boxes, and the rest
    label, boxes = parts(soup)
    hit = [l for l, b in boxes.items() if any(within(b, *r) for r in regions)]
    mask = np.isin(label, hit)
    return soup.pick(mask), soup.pick(~mask)


def clip(soup, axis, at, above):
    # cuts at a plane, keeping one side. normals and uvs follow the edges
    sign = 1 if above else -1
    out = ([], [], [])
    whole = []
    for t in range(len(soup.p)):
        d = sign * (soup.p[t, :, axis] - at)
        if (d >= 0).all():
            whole.append(t)
            continue
        if (d < 0).all():
            continue
        poly = []
        for i in range(3):
            j = (i + 1) % 3
            a, b = [(s[t, i], s[t, j]) for s in (soup.p, soup.n, soup.uv)], (d[i], d[j])
            if b[0] >= 0:
                poly.append([v[0] for v in a])
            if (b[0] >= 0) != (b[1] >= 0):
                k = b[0] / (b[0] - b[1])
                poly.append([v[0] + (v[1] - v[0]) * k for v in a])
        for i in range(1, len(poly) - 1):
            for s, channel in enumerate(out):
                channel.append([poly[0][s], poly[i][s], poly[i + 1][s]])
    kept = soup.pick(np.array(whole, int))
    return kept.add(Soup(*map(np.array, out))) if out[0] else kept


class Skin:
    # a surface to cast on: points and smooth normals
    def __init__(self, soup):
        self.soup = soup
        self.tree = BVHTree.FromPolygons([tuple(v) for v in soup.p.reshape(-1, 3)], [(i, i + 1, i + 2) for i in range(0, 3 * len(soup.p), 3)])

    def cast(self, origin, direction):
        point, _, face, _ = self.tree.ray_cast(Vector(origin), Vector(direction))
        if point is None:
            return None
        a, b, c = self.soup.p[face]
        point = np.array(point)
        area = lambda u, v, w: np.linalg.norm(np.cross(v - u, w - u))
        w = np.array([area(point, b, c), area(point, c, a), area(point, a, b)])
        n = (w / max(w.sum(), 1e-12)) @ self.soup.n[face]
        n /= np.linalg.norm(n)
        return point, n if n @ np.array(direction) < 0 else -n


# ---- shapes ----

def rows(grid, closed=False):
    # a sheet over a grid of points. closed joins the last column to the first
    g = np.asarray(grid, float)
    if closed:
        g = np.concatenate([g, g[:, :1]], 1)
    a, b, c, d = g[:-1, :-1], g[1:, :-1], g[1:, 1:], g[:-1, 1:]
    tris = np.concatenate([np.stack([a, b, c], 2).reshape(-1, 3, 3), np.stack([a, c, d], 2).reshape(-1, 3, 3)])
    area = np.linalg.norm(np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]), axis=1)
    return tris[area > 1e-10]


def fan(loop):
    loop = np.asarray(loop, float)
    mid = loop.mean(0)
    return np.stack([np.broadcast_to(mid, loop.shape), loop, np.roll(loop, -1, 0)], 1)


def loft(sections, caps=True):
    s = np.asarray(sections, float)
    tris = [rows(s, True)]
    if caps:
        tris += [fan(s[0]), fan(s[-1])[:, ::-1]]
    return Soup(outward(np.concatenate(tris)))


def outward(tris):
    volume = np.einsum("ij,ij->i", tris[:, 0], np.cross(tris[:, 1], tris[:, 2])).sum()
    return tris[:, ::-1] if volume < 0 else tris


def rounded(points, times=2, closed=True):
    # cuts the corners
    p = np.asarray(points, float)
    for _ in range(times):
        q = np.roll(p, -1, 0)
        cut = np.stack([p * .75 + q * .25, p * .25 + q * .75], 1)
        p = cut.reshape(-1, p.shape[1]) if closed else np.concatenate([p[:1], cut[:-1].reshape(-1, p.shape[1]), p[-1:]])
    return p


def resample(points, step, closed=True):
    p = np.asarray(points, float)
    if closed:
        p = np.concatenate([p, p[:1]])
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(p, axis=0), axis=1))])
    n = max(4, int(round(along[-1] / step)))
    at = np.linspace(0, along[-1], n + 1)
    q = np.stack([np.interp(at, along, p[:, i]) for i in range(p.shape[1])], 1)
    return q[:-1] if closed else q


def inside(points, polygon):
    p, q = np.atleast_2d(points), np.asarray(polygon)
    r = np.roll(q, -1, 0)
    hit = np.zeros(len(p), bool)
    for (x0, y0), (x1, y1) in zip(q, r):
        cross = (y0 > p[:, 1]) != (y1 > p[:, 1])
        hit ^= cross & (p[:, 0] < (x1 - x0) * (p[:, 1] - y0) / ((y1 - y0) or 1e-12) + x0)
    return hit


def edge_distance(points, polygon):
    p, a = np.atleast_2d(points)[:, None], np.asarray(polygon)[None]
    b = np.roll(a, -1, 1)
    k = np.clip(((p - a) * (b - a)).sum(2) / np.maximum(((b - a) ** 2).sum(2), 1e-12), 0, 1)
    return np.linalg.norm(p - a - (b - a) * k[..., None], axis=2).min(1)


def fill(outline, holes, step):
    # triangles over a flat outline with holes in it
    loops = [np.asarray(l, float) for l in (outline, *holes)]
    low, high = loops[0].min(0), loops[0].max(0)
    xs = np.arange(low[0] + step / 2, high[0], step)
    grid = np.array([(x + (step / 2 if row % 2 else 0), y) for row, y in enumerate(np.arange(low[1] + step / 2, high[1], step * .87)) for x in xs])
    if len(grid):
        clear = inside(grid, loops[0]) & (np.min([edge_distance(grid, l) for l in loops], 0) > step * .55)
        for hole in loops[1:]:
            clear &= ~inside(grid, hole)
        grid = grid[clear]
    points, edges = [], []
    for loop in loops:
        n = len(points)
        points += [Vector(v) for v in loop]
        edges += [(n + i, n + (i + 1) % len(loop)) for i in range(len(loop))]
    points += [Vector(v) for v in grid]
    v, _, faces, *_ = delaunay_2d_cdt(points, edges, [], 0, 1e-7)
    v = np.array([tuple(q) for q in v])
    f = np.array([t for t in faces if len(t) == 3])
    mid = v[f].mean(1)
    keep = inside(mid, loops[0])
    for hole in loops[1:]:
        keep &= ~inside(mid, hole)
    return v, f[keep]


def tube(path, radius, sides=6, closed=False, normal=None, flat=1.0):
    # a bar along a path. flat squeezes it along the normals
    p = np.asarray(path, float)
    ahead = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    if not closed:
        ahead[0], ahead[-1] = p[1] - p[0], p[-1] - p[-2]
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    up = np.broadcast_to(np.array([0, 0, 1.]) if normal is None else np.asarray(normal), p.shape)
    side = np.cross(ahead, up)
    side /= np.maximum(np.linalg.norm(side, axis=1, keepdims=True), 1e-9)
    up = np.cross(side, ahead)
    turn = np.arange(sides) / sides * 2 * math.pi + math.pi / sides
    ring = p[:, None] + radius * (np.cos(turn)[None, :, None] * side[:, None] + flat * np.sin(turn)[None, :, None] * up[:, None])
    if closed:
        return Soup(outward(rows(np.concatenate([ring, ring[:1]]), True)))
    return loft(ring)


def slab(polygon, axis, at, thickness, taper=0.0):
    # a flat plate: a polygon in the two other axes, given a thickness
    q = np.asarray(polygon, float)
    mid = q.mean(0)
    rings = []
    for offset, scale in ((-.5, 1 - taper), (.5, 1 - taper)):
        flat = mid + (q - mid) * scale
        rings.append(np.insert(flat, axis, at + offset * thickness, 1))
    bottom, top = rings
    v, f = fill(q, [], 1)
    faces = [np.insert(v[f], axis, at + o * thickness, 2) for o in (-.5, .5)]
    return Soup(outward(np.concatenate([rows([bottom, top], True), faces[0][:, ::-1], faces[1]])))


def words(text, height, font=None, stretch=1.0, slant=0.0, depth=.001, spacing=1.0):
    # flat letters in x, y with their base at 0, centered, rising along z
    curve = bpy.data.curves.new("words", "FONT")
    curve.body = text
    curve.size = 1
    curve.resolution_u = 2
    curve.space_character = spacing
    curve.shear = slant
    obj = bpy.data.objects.new("words", curve)
    bpy.context.scene.collection.objects.link(obj)
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    mesh.calc_loop_triangles()
    v = np.array([q.co for q in mesh.vertices])
    f = np.array([t.vertices for t in mesh.loop_triangles])
    edges = {}
    for t in f:
        for i in range(3):
            e = (t[i], t[(i + 1) % 3])
            edges[e] = edges.get(e, 0) + 1
    rim = [e for e in edges if (e[1], e[0]) not in edges]
    bpy.data.objects.remove(obj)
    size = height / v[:, 1].max()
    v = (v - [(v[:, 0].min() + v[:, 0].max()) / 2, 0, 0]) * [size * stretch, size, 0]
    if v[f][:, :, 0].size and np.cross(v[f][:, 1] - v[f][:, 0], v[f][:, 2] - v[f][:, 0])[:, 2].sum() < 0:
        f = f[:, ::-1]
        rim = [(b, a) for a, b in rim]
    lift = np.array([0, 0, depth])
    walls = [t for a, b in rim for t in ([v[a], v[b], v[b] + lift], [v[a], v[b] + lift, v[a] + lift])] if depth else []
    return Soup(np.concatenate([v[f] + lift, np.array(walls)]) if walls else v[f])


def basis(origin, right, up):
    right, up = np.array(right, float), np.array(up, float)
    right /= np.linalg.norm(right)
    out = np.cross(right, up)
    out /= np.linalg.norm(out)
    m = np.eye(4)
    m[:3, 0], m[:3, 1], m[:3, 2], m[:3, 3] = right, np.cross(out, right), out, origin
    return m


def ease(x, xs, ys):
    # a smooth line through some points that never overshoots them
    xs, ys = np.asarray(xs, float), np.asarray(ys, float)
    steps = np.diff(xs)
    slopes = np.diff(ys) / steps
    tilt = np.concatenate([slopes[:1], np.zeros(len(xs) - 2), slopes[-1:]])
    for i in range(1, len(xs) - 1):
        a, b = slopes[i - 1], slopes[i]
        if a * b > 0:
            tilt[i] = 2 * a * b / (a + b)
    x = np.clip(x, xs[0], xs[-1])
    i = np.clip(np.searchsorted(xs, x, "right") - 1, 0, len(xs) - 2)
    h, t = steps[i], (x - xs[i]) / steps[i]
    return ((1 + 2 * t) * (1 - t) ** 2 * ys[i] + t * (1 - t) ** 2 * h * tilt[i]
            + t * t * (3 - 2 * t) * ys[i + 1] + t * t * (t - 1) * h * tilt[i + 1])


# ---- materials ----

# the small parts share one: cells of a palette, picked with the uv
PALETTE = {
    # name: color (srgb), roughness, metalness
    "chrome": ((.80, .81, .83), .12, 1.0),
    "satin": ((.52, .53, .55), .30, 1.0),
    "dark": ((.045, .045, .05), .62, 0.0),
    "mesh": ((.075, .075, .08), .42, .2),
    "smoke": ((.26, .26, .28), .20, 1.0),
    "white": ((.90, .90, .89), .38, 0.0),
    "red": ((.72, .06, .08), .40, 0.0),
    "blue": ((.10, .20, .45), .40, 0.0),
    "amber": ((1.0, .42, .03), .22, 0.0),
    "cap": ((.36, .37, .39), .16, 1.0),
    "sensor": ((.12, .12, .13), .35, .3),
    "tailbar": ((.95, .06, .06), .25, 0.0),
    "void": ((.018, .018, .02), .95, 0.0),
    "barrel": ((.20, .20, .21), .55, .85),
}
CELL, ACROSS = 32, 4
MATS = {}


def shader(name, color, rough, metal, coat=0.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Coat Roughness"].default_value = .04
    material.use_backface_culling = False
    return material, bsdf


def palette():
    size = CELL * ACROSS
    color, orm = np.ones((size, size, 4), np.float32), np.ones((size, size, 4), np.float32)
    for i, (rgb, rough, metal) in enumerate(PALETTE.values()):
        x, y = i % ACROSS * CELL, i // ACROSS * CELL
        color[y:y + CELL, x:x + CELL, :3] = rgb
        orm[y:y + CELL, x:x + CELL, :3] = (1, rough, metal)
    images = []
    for name, data, space in (("c43_trim_color", color, "sRGB"), ("c43_trim_orm", orm, "Non-Color")):
        image = bpy.data.images.new(name, size, size)
        image.colorspace_settings.name = space
        image.pixels.foreach_set(data.ravel())
        image.pack()
        images.append(image)
    material, bsdf = shader("c43MAT_Trim", (1, 1, 1), 1, 1)
    tree = material.node_tree
    nodes = []
    for image in images:
        node = tree.nodes.new("ShaderNodeTexImage")
        node.image = image
        nodes.append(node)
    tree.links.new(nodes[0].outputs[0], bsdf.inputs["Base Color"])
    parted = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(nodes[1].outputs[0], parted.inputs[0])
    tree.links.new(parted.outputs[1], bsdf.inputs["Roughness"])
    tree.links.new(parted.outputs[2], bsdf.inputs["Metallic"])
    return material


def cell(soup, name):
    i = list(PALETTE).index(name)
    soup.uv[:] = ((i % ACROSS + .5) / ACROSS, (i // ACROSS + .5) / ACROSS)
    return soup


MATS["trim"] = palette()
MATS["black"] = shader("c43MAT_Gloss_Black", (.006, .006, .007), .10, 0.0, 1.0)[0]
MATS["spoiler"] = shader("c43MAT_Spoiler_Black", (.006, .006, .007), .10, 0.0, 1.0)[0]
MATS["rim"] = shader("c43MAT_Rim_Silver", (.74, .75, .77), .16, 1.0, .6)[0]
MATS["seat"] = shader("c43MAT_Seat_Leather", (.205, .032, .024), .50, 0.0)[0]
trim, black = [], []


def mesh(kit, material):
    return next(o for o in bpy.data.objects if o.type == "MESH" and kit in o.name and material in o.data.materials[0].name)


# ---- front bumper ----

paint_obj = mesh("SM_FrontKit", "C63_Base_004")
paint = read(paint_obj)
nose = Skin(paint)
BACK, TOP, LOW = -1.955, .462, .198     # where the old bumper is cut, and the new one's bottom
HUB = -1.45                             # the bumper is a drum around this y: an angle and a radius
STEP = .02

behind = clip(paint, 1, BACK, True)
front = clip(clip(paint, 1, BACK, False), 2, TOP, True)
paint = behind.add(front)


def drum(angle, z, radius):
    angle, z, radius = np.broadcast_arrays(angle, z, radius)
    return np.stack([radius * np.sin(angle), HUB - radius * np.cos(angle), z], -1)


def polar(p):
    return math.atan2(p[0], HUB - p[1]), math.hypot(p[0], p[1] - HUB)


def seen(angle, z):
    # the old skin, from outside toward the drum's axis
    far = np.array([math.sin(angle), -math.cos(angle), 0])
    hit = nose.cast(np.array([0, HUB, z]) + far * 3, -far)
    return hit and (math.hypot(hit[0][0], hit[0][1] - HUB), hit[1])


side = nose.cast((3, BACK, .35), (-1, 0, 0))[0]
END = polar(side)[0]
ANGLES = np.linspace(0, END, 58)
LEVELS = np.arange(LOW, TOP + .0301, .012)
LEVELS[np.argmin(np.abs(LEVELS - TOP))] = TOP
rim_row = int(np.argmin(np.abs(LEVELS - TOP)))


def solve():
    # a plate spring from the skin above and behind to the bottom edge
    na, nz = len(ANGLES) + 3, len(LEVELS)
    da = ANGLES[1]
    fixed = np.full((na, nz), np.nan)
    for i in range(na):
        for j, z in enumerate(LEVELS):
            angle = i * da
            if j >= rim_row or angle >= END - 1e-6:
                hit = seen(angle, z)
                if hit and (angle >= END - 1e-6 or abs(hit[0] - (seen(angle, TOP + .001) or hit)[0]) < .03):
                    fixed[i, j] = hit[0]
    for i in range(na):
        if np.isnan(fixed[i, rim_row]):
            fixed[i, rim_row] = np.nanmean(fixed[i])
    for i in range(na):
        if i * da < END - 1e-6:
            side_drop = .018 * (1 - (i * da / END) ** 4)
            fixed[i, 0] = fixed[i, rim_row] - side_drop
    last = na - 1
    for i in range(len(ANGLES) - 1, na):
        good = ~np.isnan(fixed[i])
        fixed[i] = np.interp(LEVELS, LEVELS[good], fixed[i][good])
    index = lambda i, j: abs(i) * nz + j
    lap = np.zeros((na * nz, na * nz))
    stretch = (.95 * da / .012) ** 2
    for i in range(na):
        for j in range(nz):
            k = index(i, j)
            if i < last:
                for n in (index(i - 1, j), index(i + 1, j)):
                    lap[k, n] += 1 / stretch
                    lap[k, k] -= 1 / stretch
            if 0 < j < nz - 1:
                for n in (index(i, j - 1), index(i, j + 1)):
                    lap[k, n] += 1
                    lap[k, k] -= 1
    flat = fixed.ravel()
    known = ~np.isnan(flat)
    system = lap.T @ lap
    x = flat.copy()
    x[~known] = np.linalg.solve(system[np.ix_(~known, ~known)], -system[np.ix_(~known, known)] @ flat[known])
    return x.reshape(na, nz)


RADII = solve()
GRID_A = np.arange(len(RADII)) * ANGLES[1]


def radius_at(angle, z):
    a = np.clip(np.abs(angle), 0, GRID_A[-1] - 1e-9)
    z = np.clip(z, LEVELS[0], LEVELS[-1] - 1e-9)
    i = np.clip(np.searchsorted(GRID_A, a, "right") - 1, 0, len(GRID_A) - 2)
    j = np.clip(np.searchsorted(LEVELS, z, "right") - 1, 0, len(LEVELS) - 2)
    u, v = (a - GRID_A[i]) / (GRID_A[i + 1] - GRID_A[i]), (z - LEVELS[j]) / (LEVELS[j + 1] - LEVELS[j])
    return (RADII[i, j] * (1 - u) + RADII[i + 1, j] * u) * (1 - v) + (RADII[i, j + 1] * (1 - u) + RADII[i + 1, j + 1] * u) * v


def bumper(angle, z, out=0.0):
    # a point on the new bumper, and how it faces
    angle, z = np.broadcast_arrays(np.asarray(angle, float), np.asarray(z, float))
    h = .012
    p = drum(angle, z, radius_at(angle, z))
    da = drum(angle + h, z, radius_at(angle + h, z)) - drum(angle - h, z, radius_at(angle - h, z))
    dz = drum(angle, z + h, radius_at(angle, z + h)) - drum(angle, z - h, radius_at(angle, z - h))
    n = np.cross(da, dz)
    n /= np.linalg.norm(n, axis=-1, keepdims=True)
    return p + n * np.asarray(out)[..., None], n


def angle_of(x, z):
    # the angle that lands on this x
    low, high = np.zeros_like(x, dtype=float), np.full_like(x, END * 1.02, dtype=float)
    for _ in range(40):
        mid = (low + high) / 2
        less = radius_at(mid, z) * np.sin(mid) < x
        low, high = np.where(less, mid, low), np.where(less, high, mid)
    return (low + high) / 2


SCALE = .95     # angles times this are about meters, to triangulate evenly


def flat(points):
    p = np.asarray(points, float)
    return np.stack([np.sign(p[:, 0]) * angle_of(np.abs(p[:, 0]), p[:, 1]) * SCALE, p[:, 1]], 1)


# the openings, on the car's left. x across, z up, and how far the vent's edge rolls in:
# the paint runs down into it on the inside, and just folds under the trim elsewhere
VENT = [(.505, .428, .080), (.56, .445, .025), (.635, .459, .007), (.71, .466, .005), (.765, .463, .005), (.81, .446, .005), (.838, .412, .005), (.848, .365, .005),
        (.848, .31, .005), (.838, .272, .006), (.815, .251, .012), (.775, .243, .020), (.70, .244, .030), (.62, .248, .042), (.55, .262, .070), (.505, .30, .105),
        (.488, .355, .115), (.492, .40, .105)]
MOUTH = [(0, .404), (.24, .404), (.325, .399), (.365, .384), (.425, .330), (.472, .290), (.466, .280), (0, .278)]
VENT_LINE = flat([v[:2] for v in VENT])
vent = resample(rounded(VENT_LINE, 2), .013)
half = rounded(np.array(MOUTH), 0)
mouth = resample(rounded(flat(np.concatenate([half, (half * [-1, 1])[::-1][1:-1]])), 2), .014)
vents = [vent, (vent * [-1, 1])[::-1]]


def rolls(loop):
    # the roll at each point of a vent's edge, from the nearest bit of its outline
    a, b = VENT_LINE, np.roll(VENT_LINE, -1, 0)
    wide = np.array([v[2] for v in VENT])
    out = []
    for p in loop * [np.sign(loop[0, 0]), 1]:
        k = np.clip(((p - a) * (b - a)).sum(1) / ((b - a) ** 2).sum(1), 0, 1)
        i = np.argmin(np.linalg.norm(a + (b - a) * k[:, None] - p, axis=1))
        out.append(wide[i] * (1 - k[i]) + np.roll(wide, -1)[i] * k[i])
    out = np.array(out)
    for _ in range(3):
        out = (np.roll(out, 1) + 2 * out + np.roll(out, -1)) / 4
    return out


def skin_points():
    # the edge of the panel: along the cut, down the sides and across the bottom
    across = np.linspace(-END, END, 130)
    cut = []
    for tri in front.p.reshape(-1, 3):
        if abs(tri[2] - TOP) < 1e-6:
            a, r = polar(tri)
            hit = seen(a, TOP + 1e-4)
            if hit and abs(hit[0] - r) < .002 and abs(a) < END:
                cut.append(a)
    top = np.unique(np.round(np.concatenate([across, cut]), 4))
    down = np.linspace(TOP, LOW, 15)[1:-1]
    right = [(END, z) for z in down]
    bottom = [(a, LOW) for a in across[::-1]]
    left = [(-END, z) for z in down[::-1]]
    return np.array([(a, TOP) for a in top] + right + bottom + left) * [SCALE, 1]


edge = skin_points()
v, f = fill(edge, [mouth, *vents], STEP)
points, facing = bumper(v[:, 0] / SCALE, v[:, 1])
for i, (a, z) in enumerate(v / [SCALE, 1]):
    # meet the old skin exactly, and take its light for the last few centimeters
    if z > TOP - .035 or abs(a) > END - .05:
        near = seen(a, max(z, TOP + .001)) if z > TOP - .035 else None
        if abs(a) > END - .05:
            hit = nose.cast((3 * np.sign(a), BACK + 1e-4, z), (-np.sign(a), 0, 0))
            if hit:
                k = np.clip((abs(a) - END + .05) / .05, 0, 1) ** 2
                facing[i] = facing[i] * (1 - k) + hit[1] * k
                if abs(a) > END - 1e-6:
                    points[i] = hit[0]
        if near:
            k = np.clip((z - TOP + .035) / .035, 0, 1) ** 2
            facing[i] = facing[i] * (1 - k) + near[1] * k
            if z > TOP - 1e-6:
                points[i] = drum(a, z, near[0])
        facing[i] /= np.linalg.norm(facing[i])
tris = points[f]
lights = facing[f]
wrong = np.einsum("ij,ij->i", np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]), lights[:, 0]) < 0
tris[wrong], lights[wrong] = tris[wrong][:, ::-1], lights[wrong][:, ::-1]
panel = Soup(tris, lights)


def lip(loop, depth, turn, steps=4):
    # the skin rolling into an opening, and the wall behind it
    p, n = bumper(loop[:, 0] / SCALE, loop[:, 1])
    ahead = np.roll(p, -1, 0) - np.roll(p, 1, 0)
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    into = np.cross(n, ahead)
    mid = p.mean(0)
    into *= np.sign(((mid - p) * into).sum())
    wide = np.broadcast_to(turn, len(p))[:, None]
    down = .045 * (1 - np.exp(-wide / .045))
    rings, turned = [], []
    for k in np.linspace(0, math.pi / 2, steps):
        rings.append(p + into * wide * math.sin(k) - n * down * (1 - math.cos(k)))
        light = n * wide * math.cos(k) + into * down * math.sin(k)
        turned.append(light / np.linalg.norm(light, axis=1, keepdims=True))
    rings.append(rings[-1] - n * (depth - down))
    turned.append(turned[-1])
    a, b = np.array(rings), np.array(turned)
    a, b = np.concatenate([a, a[:, :1]], 1), np.concatenate([b, b[:, :1]], 1)
    quads = lambda g: np.concatenate([np.stack([g[:-1, :-1], g[1:, :-1], g[1:, 1:]], 2).reshape(-1, 3, 3), np.stack([g[:-1, :-1], g[1:, 1:], g[:-1, 1:]], 2).reshape(-1, 3, 3)])
    t, l = quads(a), quads(b)
    bad = np.einsum("ij,ij->i", np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0]), l.mean(1)) < 0
    t[bad], l[bad] = t[bad][:, ::-1], l[bad][:, ::-1]
    return Soup(t, l)


paint = paint.add(panel, lip(mouth, .030, .006), *(lip(l, .066, rolls(l), 8) for l in vents))
fresh = Skin(paint)


def sheet(polygon, out, step=.04):
    v, f = fill(polygon, [], step)
    return Soup(bumper(v[:, 0] / SCALE, v[:, 1], out)[0][f])


def grown(loop, by):
    # a flat outline, larger
    ahead = np.roll(loop, -1, 0) - np.roll(loop, 1, 0)
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    side = np.stack([ahead[:, 1], -ahead[:, 0]], 1)
    area = (loop[:, 0] * np.roll(loop[:, 1], -1) - np.roll(loop[:, 0], -1) * loop[:, 1]).sum()
    return loop + side * by * np.sign(area)


# the mesh in the mouth: rows of overlapping scales, each a flat topped arch with a lean
def scales(polygon, wide=.037, tall=.0148, wall=.0034, out=-.018, deep=.016):
    tris = []
    arch = np.array([(-.5, -1), (-.27, 0), (.27, 0), (.5, -1)]) * [wide, tall]
    inner = arch + [(wall * .8, -wall * .5), (wall * .5, -wall), (-wall * .5, -wall), (-wall * .8, -wall * .5)]
    low, high = polygon.min(0), polygon.max(0)
    area = grown(polygon, .012)
    for j in range(int((high[1] - low[1]) / tall) + 3):
        for i in range(-20, 21):
            mid = np.array([(i + j % 2 / 2) * wide, low[1] + j * tall])
            if inside(mid[None], area)[0]:
                grid = [bumper((mid + l)[:, 0] / SCALE, (mid + l)[:, 1] + up, o)[0]
                        for l, o, up in ((arch, out - deep, .004), (arch, out, 0), (inner, out - .001, 0), (inner, out - deep, .004))]
                tris.append(rows(grid))
    return Soup(np.concatenate(tris))


trim.append(cell(scales(mouth), "mesh"))
trim.append(cell(sheet(grown(mouth, .015), -.055), "void"))
for loop in vents:
    trim.append(cell(sheet(grown(loop, .012), -.062), "void"))


def on_front(x, z, side=1):
    # the finished front, seen from ahead
    return fresh.cast((side * x, -5, z), (0, 1, 0))


for s in SIDES:
    # the trim over each vent: a sharp tip by the mouth, up and over, down the outside and hooked in
    arch = resample(rounded(np.array([(.415, .403), (.49, .426), (.56, .445), (.635, .459), (.71, .466), (.765, .463), (.81, .446), (.838, .412), (.848, .365), (.848, .31), (.838, .272), (.815, .251), (.775, .243)]), 2, False), .012, False)
    line = flat(arch)
    p, n = bumper(s * line[:, 0] / SCALE, line[:, 1])
    width = ease(np.linspace(0, 1, len(p)), [0, .12, .35, .65, .85, .95, 1], [.0008, .0050, .0110, .0150, .0125, .0070, .0010])
    ahead = np.gradient(p, axis=0)
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    up = np.cross(n, ahead)
    up *= np.sign(((p - bumper(s * flat([(.68, .34)])[:, 0] / SCALE, .34)[0]) * up).sum())
    section = [p + up * (width * w)[:, None] + n * d for w, d in ((1, -.004), (1, .0012), (.75, .0034), (0, .0030), (-.70, -.0005), (-1, -.0060), (-1, -.040), (.2, -.040))]
    black.append(loft(np.stack(section, 1)))
    # two thin blades, from a point on the paint out to the trim
    for level, inner, start in ((.396, .503, -.003), (.331, .546, -.009)):
        x = np.concatenate([inner + (.62 - inner) * np.linspace(0, 1, 9) ** 1.5, np.linspace(.65, .846, 8)])
        at = flat(np.stack([x, np.full(len(x), level)], 1))
        thick = ease(x, [inner, inner + .05, .85], [.15, 1, 1.15])
        front_out = ease(x, [inner, inner + .07, .85], [start, -.005, -.005])
        cut = []
        for back_by, up_by in ((0, -.0020), (0, .0024), (.004, .0040), (1, .0110), (1, -.0060), (.004, -.0036)):
            out = np.where(back_by == 1, -.062, front_out - back_by)
            cut.append(bumper(s * at[:, 0] / SCALE, at[:, 1] + up_by * thick, out)[0])
        black.append(loft(np.stack(cut, 1)))
    # the parking sensors: under the grille's corner, in the vent's paint and by the wheel arch
    outer = drum(END * .93, .520, 3)
    for hit in (on_front(.300, .452, s), on_front(.514, .364, s), fresh.cast(outer * [s, 1, 1], (np.array([0, HUB, .520]) - outer) * [s, 1, 1])):
        frame = basis(hit[0] + hit[1] * .0008, np.cross([0, 0, 1], hit[1]), (0, 0, 1))
        turn = np.arange(16) / 16 * 2 * math.pi
        disc = np.stack([np.cos(turn), np.sin(turn), np.zeros(16)], 1)
        round_ = lambda r, d: disc * r + [0, 0, d]
        trim.append(cell(Soup(np.concatenate([fan(round_(.0088, .0010)), rows([round_(.0088, -.004), round_(.0088, .0010)], True)])).moved(frame), "sensor"))
        trim.append(cell(Soup(rows([round_(.0088, .0003), round_(.0122, .0003), round_(.0122, -.004)], True)).moved(frame), "void"))

# the tow eye's cover, on the car's right
cover = resample(rounded(np.array([(.404, .468), (.470, .461), (.480, .522), (.415, .534)]), 2), .008)
cover = [on_front(x, z, -1) for x, z in cover]
trim.append(cell(tube([h[0] for h in cover], .0016, 5, True, [h[1] for h in cover]), "void"))


# ---- the three piece lip ----

SEAM = .470


def along_lip(angle, cut):
    # a section standing on the bumper's lower edge: out from it, and a height
    p, n = bumper(np.array([angle]), np.array([.215]))
    n = n[0] * [1, 1, 0]
    n /= np.linalg.norm(n)
    return np.array([(*(p[0] + n * d)[:2], z) for d, z in cut])


def center_piece():
    # a shelf falling forward from the mouth, and pockets in its face between two struts
    e = .0008
    stations = [*np.linspace(0, .16, 6), .167 - e, .167 + e, .183 - e, .183 + e, *np.linspace(.20, .33, 6), .345, .36, .375, .39, .405, .42, .435, .45, SEAM - .001]
    sections = []
    for x in sorted({*stations, *(-x for x in stations)}):
        ax = abs(x)
        # past the pockets the shelf's edge drops to the blade's, at a slant
        fall = ease(ax, [.335, .43], [0, 1])
        edge_out, edge = .050 + .018 * fall, .238 - .052 * fall
        blade = .075 - .003 * ease(ax, [.3, SEAM], [0, 1])
        root = .276 - .008 * ease(ax, [.40, SEAM], [0, 1])
        deep = 0 if .167 < ax < .183 else ease(ax, [.335, .41], [.017, 0])
        slot = edge - .007
        at = lambda z: edge_out + (blade - edge_out) * np.clip((edge - z) / max(edge - .180, .004), 0, 1)
        cut = [(-.014, root + .003), (-.002, root), (.010, root - .006), (edge_out - .004, edge + .003), (edge_out, edge), (at(slot), slot), (at(slot) - deep, slot - .003 * (deep > .001) - .0005),
               (blade - .002, .1795), (blade + .002, .177), (blade + .003, .171), (blade - .002, .165), (-.03, .165)]
        sections.append(along_lip(angle_of(np.array([ax]), np.array([.215]))[0], cut) * [np.sign(x) or 1, 1, 1])
    return loft(sections)


def corner_piece():
    # a low wide shelf under the vent that turns up into a thin plate at the wheel arch
    first = angle_of(np.array([SEAM + .001]), np.array([.215]))[0]
    last = END * 1.012
    sections = []
    for k in np.concatenate([[0, .02, .05], np.linspace(.09, .60, 9), np.linspace(.65, 1, 13)]):
        root = ease(k, [0, .10, .25, .6, 1], [.267, .262, .252, .247, .247])
        nose_out = ease(k, [0, .05, .5, 1], [.080, .084, .082, .066])
        low = [(-.012, root + .003), (0, root), (.010, root - .006), (.028, root - .4 * (root - .194) - .003), (nose_out - .016, .199), (nose_out - .005, .190), (nose_out, .181), (nose_out - .001, .171), (nose_out - .008, .160), (-.03, .159)]
        plate = [(-.012, .304), (.004, .304), (.0085, .301), (.0105, .286), (.012, .262), (.0135, .235), (.0145, .215), (.0135, .200), (.008, .190), (-.03, .190)]
        up = ease(k, [.62, .74, .88, 1], [0, .16, .84, 1])
        sections.append(along_lip(first + (last - first) * k, np.array(low) * (1 - up) + np.array(plate) * up))
    return loft(sections)


black.append(center_piece())
black.append(corner_piece().both())

# ---- the rest of the old front ----

front_trim = mesh("SM_FrontKit", "Details_MAT1")
soup = read(front_trim)
_, soup = split(
    soup,
    ((-1, -2.40, .20), (1, -1.95, .4365)),              # the old intakes, their bars and lip
    ((-1, -2.36, .14), (1, -2.05, .22)),
    ((.85, -1.15, .69), (.87, -.92, .725)),             # the v8 badges
)
# the grille turns black: the bars and the disc, not the star on it
star_black, soup = split(soup, ((-.101, -2.37, .48), (.101, -2.29, .71), False))
star, star_black = split(star_black, ((-.073, -2.37, .54), (.073, -2.34, .68), False))
bars, soup = split(soup, ((.05, -2.36, .47), (.47, -2.18, .73)))
write(front_trim, soup)
black += [bars, star_black]
trim.append(cell(star, "chrome"))
lens = mesh("SM_FrontKit", "light_glass")
_, soup = split(read(lens), ((-.09, -2.37, .50), (.09, -2.35, .68), False))
write(lens, soup)
badges = mesh("SM_FrontKit", "Details_EXT1")
_, soup = split(read(badges), ((.52, -2.15, .28), (.74, -2.03, .41)))
write(badges, soup)
bpy.data.objects.remove(mesh("SM_FrontKit", "Chassis_0000_002"))

# a thin bright line around the grille, on the paint's edge
border = resample(rounded(np.array([(0, .7055), (.30, .700), (.405, .694), (.452, .684), (.460, .650), (.440, .585), (.385, .530), (.285, .497), (.14, .480), (0, .4745)]), 1, False), .02, False)
ring = np.concatenate([border, (border * [-1, 1])[::-1][1:-1]])
line = []
for x, z in ring:
    hit = nose.cast((x, -4, z), (0, 1, 0))
    line.append(hit[0][1] if hit and hit[0][1] < -2.2 else np.nan)
line = np.array(line)
good = ~np.isnan(line)
spots = np.arange(len(line))
line[~good] = np.interp(spots[~good], spots[good], line[good])
trim.append(cell(tube(np.stack([ring[:, 0], line, ring[:, 1]], 1), .0022, 6, True), "satin"))

# the lamps: an amber reflector in the outer corner
lamps = mesh("SM_FrontKit", "Lights1")
amber, soup = split(read(lamps), ((.76, -2.01, .62), (.82, -1.81, .76)))
write(lamps, soup)
trim.append(cell(amber, "amber"))

# ---- sides ----

body_obj = mesh("SM_RearKit", "C63_Base_004")
body = read(body_obj)
tail = Skin(body)


def spring(points, values):
    # the smoothest height field through some points
    kernel = lambda a, b: (lambda r2: r2 * np.log(r2 + 1e-12))(((a[:, None] - b[None]) ** 2).sum(2))
    n = len(points)
    flat = np.concatenate([np.ones((n, 1)), points], 1)
    system = np.block([[kernel(points, points) + np.eye(n) * 1e-6, flat], [flat.T, np.zeros((3, 3))]])
    weights = np.linalg.solve(system, np.concatenate([values, np.zeros(3)]))
    return lambda q: np.concatenate([kernel(q, points), np.ones((len(q), 1)), q], 1) @ weights


# the c63's fender has a gill behind the wheel, this one is smooth
GILL = (-1.205, -.872, .649, .757)      # y and z
fender = Skin(paint)
spots, depths = [], []
for y in np.arange(-1.26, -.8649, .0125):
    for z in np.arange(.60, .811, .0125):
        if not (GILL[0] - .004 < y < GILL[1] - .003 and GILL[2] - .004 < z < GILL[3] + .004):
            hit = fender.cast((3, y, z), (-1, 0, 0))
            if hit and hit[0][0] > .8:
                spots.append((y, z))
                depths.append(hit[0][0])
over = spring(np.array(spots), np.array(depths))
corners, normals = paint.p.reshape(-1, 3), paint.n.reshape(-1, 3)
near = np.where((np.abs(corners[:, 0]) > .8) & (corners[:, 1] > GILL[0]) & (corners[:, 1] < GILL[1]) & (corners[:, 2] > GILL[2]) & (corners[:, 2] < GILL[3]))[0]
at = corners[near][:, 1:]
smoothed = over(at)
hit = np.abs(smoothed - np.abs(corners[near][:, 0])) < .03
near, at, smoothed = near[hit], at[hit], smoothed[hit]
slopes = [(over(at + d) - over(at - d)) / .008 for d in (np.array([.004, 0]), np.array([0, .004]))]
turned = np.stack([np.ones(len(at)), -slopes[0], -slopes[1]], 1)
turned[:, 0] *= np.sign(corners[near][:, 0])
corners[near, 0] = np.sign(corners[near][:, 0]) * smoothed
normals[near] = turned / np.linalg.norm(turned, axis=1, keepdims=True)
write(paint_obj, paint)

flank = Skin(paint)
for s in SIDES:
    for text, z, height, stretch in (("BITURBO", .690, .0150, 1.75), ("4MATIC", .674, .0085, 1.75)):
        spot = flank.cast((3 * s, -1.03, z), (-s, 0, 0))
        n = spot[1]
        right = np.cross([0, 0, 1], n)
        letters = words(text, height, stretch=stretch, slant=.1, depth=.0022, spacing=1.05).moved(basis(spot[0] + n * .0006, right, np.cross(n, right)))
        trim.append(cell(letters, "chrome"))

rear_trim = mesh("SM_RearKit", "Details_MAT1")
rear_soup = read(rear_trim)
window, rear_soup = split(rear_soup, ((.57, -.80, .95), (.77, 1.27, 1.33)))
black.append(window)


def skirt():
    sections = []
    for y in np.concatenate([[-1.075, -1.06, -1.03], np.linspace(-.95, .60, 14), np.linspace(.65, .815, 7)]):
        k = np.interp(y, [-1.075, -1.0, .30, .815], [0, .55, .62, 1])
        out = .868 + .046 * k
        lift = .030 * max(0, (y - .45) / .365) ** 2
        cut = [(.835, .206), (.862, .200), (out - .008, .176 + lift), (out - .003, .182 + lift + .012 * k), (out, .180 + lift + .012 * k),
               (out + .001, .166 + lift), (out - .008, .158 + lift * .6), (.835, .158)]
        sections.append([(x, y, z) for x, z in cut])
    return loft(sections)


black.append(skirt().both())


def horn():
    # the mirror's back corner drawn up to a point, by the window
    base = np.array([(.905, -.545, 1.0905), (.880, -.470, 1.0885), (.825, -.452, 1.055), (.787, -.470, 1.000), (.786, -.560, .990), (.800, -.625, 1.030), (.845, -.610, 1.076)])
    base = resample(rounded(base, 1), .024)
    middle = base.mean(0)
    tip = np.array([.764, -.452, 1.128])
    sections = []
    for k in np.linspace(0, 1, 9):
        # the sides are hollow: they shrink early and arrive late
        shrink = (1 - k) ** 1.55
        spine = middle + (tip - middle) * k + np.array([.012, 0, .004]) * math.sin(math.pi * k)
        sections.append(spine + (base - middle) * max(shrink, .015))
    return loft(sections)


black.append(horn().both())

# ---- the tail ----

def deck(x, y):
    hit = tail.cast((x, y, 3), (0, 0, -1))
    return hit[0][2] if hit and hit[0][2] > .85 else None


def spoiler():
    # the whole trunk's width: a raised middle, a step down on each side, then thin flat ends
    across, along = np.linspace(-.630, .630, 55), np.linspace(0, 1, 11)
    ax = abs(across)
    lip_y = ease(ax, [-.1, 0, .1, .2, .3, .4, .5, .55, .6, .656], [2.207, 2.212, 2.207, 2.190, 2.160, 2.117, 2.066, 2.042, 2.012, 1.974])
    height = ease(ax, [-.3, 0, .30, .37, .43, .49, .54, .60, .656], [.071, .075, .071, .064, .044, .026, .019, .016, .014])
    reach = ease(ax, [-.3, 0, .3, .45, .6, .656], [.158, .165, .158, .128, .095, .080])
    over = ease(ax, [-.3, 0, .3, .43, .54, .656], [.033, .034, .033, .022, .012, .008])
    # the trunk's height under it, evened out: the skin there is a coarse mesh
    even = lambda y: np.polyval(np.polyfit(across, [deck(*at) for at in zip(across, y)], 8), across)
    edge = even(lip_y - .006)
    slope = (even(lip_y - .03) - edge) / .024
    y = [lip_y - reach + (reach + over) * k for k in along]
    top = [np.stack([across, y, even(np.minimum(y, lip_y - .006)) - np.maximum(0, y - lip_y + .006) * slope + .002 + height * k ** 1.9], 1) for k, y in zip(along, y)]
    end = top[-1]
    under = [end + [0, .0035, -.0035], end + [0, .0030, -.0095]]
    for k in (.72, .42, .15):
        under.append(np.stack([across, lip_y + over * k, edge - .010 + (end[:, 2] - .012 - edge + .010) * k ** 1.4], 1))
    under.append(np.stack([across, lip_y - .004, edge - .014], 1))
    under.append(np.stack([across, lip_y - reach, top[0][:, 2] - .008], 1))
    return loft(np.stack([*top, *under], 1))


place("c43:SM_Spoiler_0000_MAT_Spoiler_0", spoiler(), "spoiler")

# the old tips, the diffuser's corners around them and the c63's number
tips = mesh("SM_RearKit", "Details_EXT1")
_, soup = split(read(tips), ((.38, 2.05, .28), (.67, 2.32, .39)), ((.27, 2.21, .72), (.40, 2.27, .78)))
write(tips, soup)
_, rear_soup = split(rear_soup, ((.46, 1.93, .27), (.63, 2.10, .39)), ((-.36, 2.22, .73), (-.284, 2.26, .775), False))
label, boxes = parts(rear_soup)
low = max((l for l, b in boxes.items() if b[2] < .29 and b[5] < .46 and b[4] > 2.29), key=lambda l: (label == l).sum())
under = np.isin(label, [l for l, b in boxes.items() if l == low or (b[2] > .28 and b[5] < .295)])
old = rear_soup.pick(under)
WALL = .352
write(rear_trim, rear_soup.pick(~under).add(clip(clip(old, 0, WALL, False), 0, -WALL, True)))


def housing(x, z):
    # the black corner around the tips, just under the bumper's skin
    y = np.interp(x, [.34, .45, .55, .62, .68, .72, .76, .80, .83], [2.315, 2.290, 2.252, 2.220, 2.178, 2.140, 2.090, 2.010, 1.930])
    return y - .012 - .9 * np.maximum(0, .285 - z) - .25 * np.maximum(0, z - .40)


def round_loop(x, z, r, n=28):
    turn = np.arange(n) / n * 2 * math.pi
    return np.stack([x + r * np.cos(turn), z + r * np.sin(turn)], 1)


PIPES = ((.505, .322), (.640, .322))
RADIUS = .056
outline = resample(rounded([(.345, .225), (.345, .455), (.60, .455), (.70, .42), (.775, .37), (.822, .30), (.79, .240), (.72, .225)], 1), .025)
v, f = fill(outline, [round_loop(x, z, RADIUS + .006) for x, z in PIPES], .03)
face = np.stack([v[:, 0], housing(v[:, 0], v[:, 1]), v[:, 1]], 1)
rim_line = np.stack([outline[:, 0], housing(outline[:, 0], outline[:, 1]), outline[:, 1]], 1)
black.append(Soup(np.concatenate([face[f], rows([rim_line, rim_line - [0, .16, 0]], True)])).both())
hood = []
for x in np.linspace(.405, .752, 17):
    k = max(0, min(1, (x - .405) / .02, (.752 - x) / .03))
    # clear of the paint, which comes down over the outer tip
    level = np.interp(x, [.40, .60, .70, .752], [0, -.004, -.018, -.036])
    over_it = tail.cast((x, 5, .412 + level), (0, -1, 0))
    y = max(housing(x, .39), over_it[0][1] - .004 if over_it else 0)
    out = .006 + .032 * k ** .6
    hood.append([(x, y + o * out, z + level) for o, z in ((-1.2, .386), (.75, .386), (1, .391), (1, .400), (.85, .412), (.4, .424), (-.8, .432))])
black.append(loft(hood).both())
for x, z in PIPES:
    y = housing(x, z) + .024
    slope = math.atan2(housing(x - .05, z) - housing(x + .05, z), .1) * .55
    profile = [(RADIUS + .004, -.05), (RADIUS + .004, -.006), (RADIUS + .002, 0), (RADIUS - .002, .001), (RADIUS - .006, -.004), (RADIUS - .007, -.02), (RADIUS - .009, -.13)]
    rings = []
    for r, d in profile:
        loop = round_loop(0, 0, r)
        rings.append(np.stack([x + loop[:, 0], np.full(len(loop), y) + d - loop[:, 0] * math.tan(slope), z + loop[:, 1]], 1))
    black.append(Soup(rows(rings[:3], True)).both())
    trim.append(cell(Soup(rows(rings[2:5], True)).both(), "satin"))
    trim.append(cell(Soup(np.concatenate([rows(rings[4:], True), fan(rings[-1])])).both(), "dark"))

# four fins under the bumper
for x in (.105, .262):
    fin = rounded([(2.13, .296), (2.20, .350), (2.300, .405), (2.352, .402), (2.352, .372), (2.350, .300), (2.338, .236), (2.325, .232), (2.29, .262), (2.22, .285)], 1)
    black.append(slab(fin, 0, x, .013).both())


def blade():
    # the corner behind the rear wheel: a flat edge sweeping back to the tips
    path = np.array([(.878, 1.655), (.874, 1.70), (.864, 1.78), (.846, 1.86), (.815, 1.94), (.772, 2.01), (.72, 2.065)])
    path = resample(path, .035, False)
    ahead = np.gradient(path, axis=0)
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    side = np.stack([ahead[:, 1], -ahead[:, 0]], 1)
    sections = []
    for i, (p, n) in enumerate(zip(path, side)):
        k = i / (len(path) - 1)
        out = .058 * (1 - k) ** .8 + .010
        z = .232 + .020 * k
        sections.append([(*(p + n * o), z + h) for o, h in ((-.05, .012), (0, .012), (out - .004, .006), (out, .002), (out - .004, -.003), (-.05, -.004))])
    return loft(sections)


black.append(blade().both())
fin = rounded([(1.652, .226), (1.652, .325), (1.668, .332), (1.745, .285), (1.80, .238), (1.80, .226)], 1)
black.append(slab(fin, 0, .930, .009).both())


def back(x, z, out=0.0):
    hit = tail.cast((x, 5, z), (0, -1, 0))
    return hit[0] + hit[1] * out


def relief(polygon, height, soft):
    # a raised panel over the tail
    loop = resample(rounded(polygon, 1), .009)
    v, f = fill(loop, [], .011)
    k = np.clip(edge_distance(v, loop) / soft, 0, 1)
    rise = height * np.sqrt(1 - (1 - k) ** 2)
    p = np.array([back(x, z, r - .0005) for (x, z), r in zip(v, rise)])
    tris = p[f]
    flip = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])[:, 1] < 0
    tris[flip] = tris[flip][:, ::-1]
    return Soup(tris, smooth(tris, 45))


pods = relief([(.184, .478), (.184, .596), (.292, .594), (.330, .578), (.392, .515), (.386, .482)], .022, .010).both()
write(body_obj, body.add(pods))

# the plate: a made up one in alberta's colors
low_edge, high_edge = back(0, .455), back(0, .603)
tilt = high_edge - low_edge
normal = np.cross([-1, 0, 0], tilt)
normal /= np.linalg.norm(normal)
origin = (low_edge + high_edge) / 2 + normal * .007
frame = basis(origin, (-1, 0, 0), tilt)


def card(w, h, z0, z1, r=.008):
    corners = np.array([(-w, -h), (w, -h), (w, h), (-w, h)]) / 2
    loop = rounded(np.concatenate([[c + (o - c) / np.linalg.norm(o - c) * r for o in (corners[i - 1], corners[(i + 1) % 4])] for i, c in enumerate(corners)]), 1)
    a, b = (np.insert(loop, 2, z, 1) for z in (z0, z1))
    return Soup(np.concatenate([fan(b), rows([a, b], True)]))


trim.append(cell(card(.316, .164, -.012, .001).moved(frame), "dark"))
trim.append(cell(card(.304, .152, 0, .003).moved(frame), "white"))
for text, x, y, height, stretch in (("Alberta", -.030, .045, .019, 1.05), ("Wild Rose Country", 0, -.064, .010, 1.1)):
    trim.append(cell(words(text, height, stretch=stretch, depth=0, slant=.22).moved(frame @ np.array(Matrix.Translation((x, y, .0048)))), "blue"))


def stroke(path, wide):
    # a line with a width and mitred corners, flat in x and y
    p = np.asarray(path, float)
    ahead = np.diff(p, axis=0)
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    p[0] -= ahead[0] * wide / 2
    p[-1] += ahead[-1] * wide / 2
    side = np.stack([-ahead[:, 1], ahead[:, 0]], 1)
    before, after = np.concatenate([side[:1], side]), np.concatenate([side, side[-1:]])
    miter = (before + after) / np.maximum(1 + (before * after).sum(1, keepdims=True), .12)
    return rows([np.insert(p - miter * wide / 2, 2, 0, 1), np.insert(p + miter * wide / 2, 2, 0, 1)])[:, ::-1]


# the plate's own letters: tall, narrow and one weight. each fills a box from 0 to 1
LETTERS = {
    "F": [[(0, 0), (0, 1), (1, 1)], [(0, .53), (.80, .53)]],
    "A": [[(0, 0), (.5, 1), (1, 0)], [(.22, .30), (.78, .30)]],
    "K": [[(0, 0), (0, 1)], [(1, 1), (0, .40)], [(.32, .60), (1, 0)]],
    "E": [[(1, 1), (0, 1), (0, 0), (1, 0)], [(0, .53), (.80, .53)]],
    "M": [[(0, 0), (0, 1), (.5, .34), (1, 1), (1, 0)]],
    "G": [[(1, .76), (.95, .91), (.76, 1), (.24, 1), (.05, .91), (0, .76), (0, .24), (.05, .09), (.24, 0), (.76, 0), (.95, .09), (1, .24), (1, .48), (.58, .48)]],
}
PLATE = "FAKEAMG"
wide, tall, line, pitch = .0280, .0600, .0064, .0360
for i, letter in enumerate(PLATE):
    lines = Soup(np.concatenate([stroke(np.array(path) * [wide - line, tall - line] + line / 2, line) for path in LETTERS[letter]]))
    lines = clip(clip(lines, 1, 0, True), 1, tall, False)
    trim.append(cell(lines.moved(frame @ np.array(Matrix.Translation(((i - (len(PLATE) - 1) / 2) * pitch - wide / 2, -.0345, .0048)))), "red"))
# the wild rose beside the province, and the four bolts
turn = np.arange(10) / 10 * 2 * math.pi
spot = lambda x, y, r, z=.0048: Soup(fan(np.stack([x + np.cos(turn) * r, y + np.sin(turn) * r, np.full(10, z)], 1))).moved(frame)
for i in range(5):
    trim.append(cell(spot(.052 + .0048 * math.sin(i * 1.2566), .053 + .0048 * math.cos(i * 1.2566), .0040), "red"))
trim.append(cell(spot(.052, .053, .0022, .0054), "amber"))
for x in (-.089, .089):
    for y in (-.063, .063):
        trim.append(cell(spot(x, y, .0046), "satin"))

# "C 43": a four in the badge's own block letters, where the six was
four = [(.010, 0), (.017, 0), (.017, .0045), (.021, .0045), (.021, .0095), (.017, .0095), (.017, .021), (.0105, .021), (0, .0095), (0, .0045), (.010, .0045)]
three = [(0, 0), (.019, 0), (.0205, .002), (.0205, .009), (.0185, .0105), (.0205, .012), (.0205, .019), (.019, .021), (0, .021), (0, .0165), (.0135, .0165),
         (.0135, .0128), (.004, .0128), (.004, .0083), (.0135, .0083), (.0135, .0045), (0, .0045)]
for shape, x, hole in ((four, -.279, [(.0055, .0095), (.0105, .0095), (.0105, .0155)]), (three, -.305, None)):
    a = back(x - .010, .752)
    n = np.cross([-1, 0, 0], back(x - .010, .762) - back(x - .010, .744))
    n /= np.linalg.norm(n)
    letter = np.array(shape, float)
    v, f = fill(letter, [np.array(hole)] if hole else [], 1)
    loops = [letter] + ([np.array(hole)] if hole else [])
    walls = [rows([np.insert(l, 2, 0, 1), np.insert(l, 2, .004, 1)], True) for l in loops]
    number = Soup(np.concatenate([np.insert(v[f], 2, .004, 2), *walls]))
    trim.append(cell(number.moved(basis(back(x, .7435) + n * .0005, (-1, 0, 0), back(x, .762) - back(x, .7435))), "chrome"))

# two parking sensors over the diffuser
for x in (.185, .43):
    p = back(x, .468, .0008)
    turn = np.arange(14) / 14 * 2 * math.pi
    disc = np.stack([np.cos(turn) * .0105, np.zeros(14), np.sin(turn) * .0105], 1)
    trim.append(cell(Soup(fan(p + disc + [0, .001, 0])).both(), "sensor"))

# ---- the wheels ----

BEAD = .283     # where the rim starts: a taller wheel in a thinner tire
RING = -.045    # the flat riveted ring, this far in from the rim's edge


def lathe(profile, n=72):
    # rings around x: (radius, how far out)
    turn = np.arange(n) / n * 2 * math.pi
    return np.array([np.stack([np.full(n, d), r * np.cos(turn), r * np.sin(turn)], 1) for r, d in profile])


def arms(hub):
    # five pairs of arms as one forging. each pair runs parallel past a bolt, and near the hub each arm
    # joins its neighbor from the next pair. one arm is a tenth of the wheel, drawn around a bolt's axis:
    # along it, and off it, over the rim's radius. its outer edge ends on the line between two bolts
    outside = np.array([(.888, .222), (.80, .223), (.70, .228), (.60, .234), (.50, .240), (.42, .243), (.36, .233), (.310, .218), (.267, .194), (.230, .1671), (.195, .1417), (.160, .1162), (.125, .0908), (.090, .0654)])
    inside_ = np.array([(.903, .150), (.80, .150), (.70, .151), (.60, .152), (.50, .151), (.42, .146), (.36, .135), (.325, .115), (.300, .082), (.284, .042), (.278, 0), (.225, 0), (.165, 0), (.110, 0)])
    n = len(outside)
    at = np.unique(np.concatenate([np.linspace(0, 5, 9), np.linspace(5, 10, 14), np.linspace(10, n - 1, 7)]))
    line = lambda values: ease(at, np.arange(n), values)
    a, b = (np.stack([line(side[:, i]) for i in (0, 1)], 1) for side in (outside, inside_))
    # from the ridge down to each edge: a broad slant on the inside that becomes the bolt's seat
    seat = line([.002, .003, .008, .009, .009, .009, .010, .012, .013, .013, .013, .013, .013, .013])
    fold = line([.001, .0035, .0035, .0035, .0035, .0035, .0040, .0045, .0050, .0035, .0015, 0, 0, 0])
    ease_in = line([.5, .5, .5, .5, .5, .5, .55, .7, .85, .95, 1, 1, 1, 1])
    thick = line([.010, .016, .020, .021, .021, .021, .023, .025, .028, .030, .032, .032, .032, .032])
    grid = []
    for t, drop in ((0, fold), (.12, 0 * fold), (.36, 0 * fold), (.62, seat * ease_in), (1, seat)):
        p = (a + (b - a) * t) * BEAD
        r = np.hypot(p[:, 0], p[:, 1]) / BEAD
        grid.append(np.concatenate([(hub + (RING + .013 - hub) * np.clip((r - .25) / .61, 0, 1) ** 1.5 - drop)[:, None], p], 1))
    grid = np.array(grid)
    down = lambda edge: edge - np.stack([thick, 0 * thick, 0 * thick], 1)
    meet, open_ = np.searchsorted(at, 8.01), np.searchsorted(at, 10.01)
    tris = [(rows(grid), None, (1, 0, 0))]
    tris.append((rows([grid[0][:meet], down(grid[0])[:meet]]), None, (0, 0, 1)))
    tris.append((rows([grid[-1][:open_], down(grid[-1])[:open_]]), None, (0, .4, -1)))
    tris.append((rows([grid[:, 0], grid[:, 0] - [thick[0], 0, 0]]), None, (0, 1, 0)))
    one = []
    for t, _, way in tris:
        face = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
        wrong = face @ np.array(way) < 0
        t[wrong] = t[wrong][:, ::-1]
        one.append(t)
    one = np.concatenate(one)
    pair = np.concatenate([one, (one * [1, 1, -1])[:, ::-1]])
    every = []
    for i in range(5):
        turn = math.radians(72 * i + 90)
        c, s = math.cos(turn), math.sin(turn)
        every.append(pair @ np.array([(1, 0, 0), (0, c, -s), (0, s, c)]).T)
    every = np.concatenate(every)
    return Soup(every, smooth(every, 24)), float(grid[-1][open_][0])


def wheel(width, hub):
    # facing +x, its outer edge at 0. hub: how deep the middle sits
    # a rolled edge, a polished lip falling to the ring, the ring, and its inner edge
    lip_line = [(.283, -.016), (.283, -.004), (.2815, -.0008), (.2785, 0), (.2755, -.0010), (.2735, -.0040), (.2700, -.0095), (.2650, -.0170), (.2600, -.0250), (.2555, -.0340), (.2525, RING + .0005),
                (.2505, RING), (.2495, RING), (.2215, RING), (.2200, RING - .0015), (.2195, RING - .016)]
    face = rows(lathe(lip_line, 84), True)
    out = np.cross(face[:, 1] - face[:, 0], face[:, 2] - face[:, 0])
    spokes, seat = arms(hub)
    rim = [Soup(face if out[:, 0].sum() > 0 else face[:, ::-1]), spokes]
    barrel = rows(lathe([(.2195, RING - .016), (.246, RING - .024), (.258, -width + .03), (.270, -width), (.283, -width), (.283, -.016)], 48), True)
    detail = [cell(Soup(barrel).add(Soup(barrel[:, ::-1])), "barrel")]

    def ring(y, z, r, d, n):
        turn = np.arange(n) / n * 2 * math.pi
        return np.stack([np.full(n, d), y + r * np.cos(turn), z + r * np.sin(turn)], 1)

    # rivets: two inside each pair of arms, three between the pairs
    for i in range(5):
        for off in (-5.2, 5.2, 26, 36, 46):
            a = math.radians(72 * i + 90 + off)
            y, z = .2365 * math.cos(a), .2365 * math.sin(a)
            detail.append(cell(Soup(outward(np.concatenate([rows([ring(y, z, r, RING + d, 8) for r, d in ((.0050, -.001), (.0050, .0014), (.0036, .0038))], True), fan(ring(y, z, .0036, RING + .0038, 8))]))), "chrome"))
    # a round hole at each bolt, with a soft edge
    for i in range(5):
        a = math.radians(72 * i + 90)
        y, z = .205 * BEAD * math.cos(a), .205 * BEAD * math.sin(a)
        rim.append(Soup(outward(rows([ring(y, z, r, seat + d, 20) for r, d in ((.0168, -.004), (.0164, .0008), (.0152, .0014), (.0140, .0004), (.0138, -.004))], True))))
        detail.append(cell(Soup(fan(ring(y, z, .0141, seat + .0004, 20))), "void"))
    # the valve
    a = math.radians(90 + 31)
    stem = np.array([(RING - .010, .212), (RING + .001, .219), (RING + .006, .231)])
    detail.append(cell(tube([(d, r * math.cos(a), r * math.sin(a)) for d, r in stem], .0032, 7, normal=(1, 0, 0)), "dark"))
    # the cap and its star, polished like the rest
    top = hub + .008
    cup = [ring(0, 0, r, top + d, 36) for r, d in ((.0345, -.026), (.0345, -.002), (.0335, .0003), (.0315, .0005), (.0300, -.0012))]
    detail.append(cell(Soup(outward(np.concatenate([rows(cup, True), fan(cup[-1])]))), "cap"))
    a = np.radians(90 + 60 * np.arange(6))
    r = np.where(np.arange(6) % 2, .0062, .0292)
    points = np.stack([np.full(6, top - .0010), r * np.cos(a), r * np.sin(a)], 1)
    detail.append(cell(Soup(np.stack([np.broadcast_to([top + .0045, 0, 0], points.shape), points, np.roll(points, -1, 0)], 1)), "chrome"))
    return rim[0].add(*rim[1:]), detail[0].add(*detail[1:])


tires = [o for o in bpy.data.objects if o.type == "MESH" and "Wheel1A_3D" in o.data.materials[0].name]
hubs = [o for o in bpy.data.objects if o.type == "MESH" and "Tire_Hub1" in o.data.materials[0].name]
assert len(tires) == 4 and len(hubs) == 4
middle = {}
for tire in tires:
    soup = read(tire)
    p = soup.p
    low, high = p.min((0, 1)), p.max((0, 1))
    mid = (low + high) / 2
    offset = p - mid
    r = np.hypot(offset[..., 1], offset[..., 2])
    grip = r.max()
    bead = r.min()
    # the tread stays, the sidewall gets shorter
    side = grip - .012
    new = np.where(r > side, r, side - (side - r) * (side - BEAD + .003) / (side - bead))
    p[..., 1:] = mid[1:] + offset[..., 1:] * (new / r)[..., None]
    write(tire, Soup(p, soup.n, soup.uv))
    middle[tire.name] = (mid, high[0] - low[0])

for hub in hubs:
    soup = read(hub)
    mid = (soup.p.min((0, 1)) + soup.p.max((0, 1))) / 2
    name, (center, width) = min(middle.items(), key=lambda kv: np.linalg.norm(kv[1][0] - mid))
    s = np.sign(center[0])
    # the front wheels are the deeper ones
    rim, detail = wheel(width - .012, -.060 if center[1] < 0 else -.050)
    move = np.eye(4)
    move[0, 0] = s
    move[:3, 3] = center + [s * (width / 2 - .004), 0, 0]
    base = hub.name.replace("Tire_Hub1", "Rim")
    parent = hub.parent
    bpy.data.objects.remove(hub)
    place(base, rim.moved(move), "rim", parent)
    place(base.replace("Rim", "Rim_Detail"), detail.moved(move), "trim", parent)

# the front calipers move in a little, clear of the deeper wheels
for obj in [o for o in bpy.data.objects if o.type == "MESH" and "Tire_Brake1" in o.data.materials[0].name]:
    soup = read(obj)
    if soup.p[..., 1].mean() < 0:
        soup.p[..., 0] -= np.sign(soup.p[..., 0].mean()) * .018
        write(obj, soup)

# silver calipers: the orange becomes a light grey, the letters stay dark
caliper = next(m for m in bpy.data.materials if "Tire_Brake1" in m.name)
for node in caliper.node_tree.nodes:
    if node.type == "TEX_IMAGE" and any(l.to_socket.name == "Base Color" for l in node.outputs[0].links):
        image = node.image
        pixels = np.empty(len(image.pixels), np.float32)
        image.pixels.foreach_get(pixels)
        pixels = pixels.reshape(-1, 4)
        warm = np.clip((pixels[:, 0] - pixels[:, 2]) / .42, 0, 1)
        # what isn't orange here is the black print over it
        grey = .055 + .66 * warm
        region = pixels[:, 0] - pixels[:, 2] > .02
        pixels[region, :3] = grey[region, None]
        silver = bpy.data.images.new("c43_caliper", *image.size)
        silver.pixels.foreach_set(pixels.ravel())
        silver.pack()
        node.image = silver
for node in caliper.node_tree.nodes:
    if node.type == "BSDF_PRINCIPLED" and not node.inputs["Metallic"].links:
        node.inputs["Metallic"].default_value = .35
        node.inputs["Roughness"].default_value = .38

# ---- the front seats ----

seats = []
for obj in [o for o in bpy.data.objects if o.type == "MESH" and ("D_Body_" in o.name or "SM_Interior" in o.name)]:
    if not any(k in obj.data.materials[0].name for k in ("Details_MAT1", "Details_INT1")):
        continue
    soup = read(obj)
    leather, rest = split(soup, ((.112, -.262, .395), (.592, .50, 1.245)))
    if len(leather.p):
        seats.append(leather)
        write(obj, rest)
place("c43:SM_Interior_0000_MAT_Seat_Leather_0", seats[0].add(*seats[1:]), "seat")

# ---- finish ----

paint_material = next(m for m in bpy.data.materials if "C63_Base_004" in m.name)
bsdf = paint_material.node_tree.nodes["Principled BSDF"]
bsdf.inputs["Base Color"].default_value = (.024, .0252, .029, 1)
bsdf.inputs["Metallic"].default_value = .8
bsdf.inputs["Roughness"].default_value = .30
bsdf.inputs["Coat Weight"].default_value = 1.0
bsdf.inputs["Coat Roughness"].default_value = .03
paint_material.name = "c43MAT_Paint_Graphite"

place("c43:SM_Trim_0000_MAT_Trim_0", trim[0].add(*trim[1:]), "trim")
place("c43:SM_BlackKit_0000_MAT_Gloss_Black_0", black[0].add(*black[1:]), "black")

for data in (bpy.data.objects, bpy.data.materials, bpy.data.meshes):
    for item in data:
        item.name = item.name.replace("c63:", "c43:").replace("c63MAT", "c43MAT").replace("AMG_C63_", "")
for m in list(bpy.data.materials):
    if not m.users:
        bpy.data.materials.remove(m)

import os
os.makedirs(os.path.dirname(OUT), exist_ok=True)
# the wheels hang from a bone posed a little smaller than it rests, so export the pose
bpy.ops.export_scene.gltf(filepath=OUT, export_format="GLB", export_yup=True, export_apply=False, export_animations=False, export_image_format="AUTO", export_rest_position_armature=False)
total = 0
by = {}
for o in bpy.data.objects:
    if o.type == "MESH":
        o.data.calc_loop_triangles()
        n = len(o.data.loop_triangles)
        total += n
        by[o.data.materials[0].name] = by.get(o.data.materials[0].name, 0) + n
print("TRIS", total, by)
