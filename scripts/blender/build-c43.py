# the modified mercedes-amg c43 coupe (c205, facelift), built out of the c63 s coupe's model.
# usage: CUDA_VISIBLE_DEVICES="" blender -b --factory-startup -P scripts/blender/build-c43.py --
#        [--src c63.glb] [--out c43.glb]
#
# the two cars share a body, a cabin and headlamps. this swaps what differs: the
# front bumper with its mesh and slats, a three piece lip, the black grille and trim,
# skirt extensions, split spoke wheels in thin tires, silver calipers, the trunk's
# spoiler, the rear bumper's plate pods, round black tips, a low ribbed diffuser, the
# optics in the lamps, mirror caps with a horn, the badges and a plate. inside: red leather, piano
# black, brushed metal, turbine vents and blue light. measured on photos of the car.
#
# everything here is in meters in blender's frame: -y is the nose, +x the car's left,
# z = 0 the road. the source is a hundred times smaller, S takes it there and back.
import math
import re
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
    # cuts at a plane, keeping one side
    return cut(soup, (1 if above else -1) * (soup.p[..., axis] - at))


def cut(soup, side):
    # keeps what has a positive side, a distance per corner. normals and uvs follow the edges
    out = ([], [], [])
    whole = []
    for t, d in enumerate(side):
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
    # a bar along a path. flat squeezes it along the normals. radius: one, or one for each point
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
    ring = p[:, None] + np.broadcast_to(radius, len(p))[:, None, None] * (np.cos(turn)[None, :, None] * side[:, None] + flat * np.sin(turn)[None, :, None] * up[:, None])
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


def words(text, height, font=None, stretch=1.0, slant=0.0, depth=.001, spacing=1.0, bold=0.0):
    # flat letters in x, y with their base at 0, centered, rising along z
    curve = bpy.data.curves.new("words", "FONT")
    curve.body = text
    curve.size = 1
    curve.resolution_u = 2
    curve.space_character = spacing
    curve.shear = slant
    curve.offset = bold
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


def filleted(points, radii, steps=3):
    # rounds each corner by its own radius
    p, out = np.asarray(points, float), []
    for i, (at, r) in enumerate(zip(p, np.broadcast_to(radii, len(p)))):
        if not r:
            out.append(at)
            continue
        ends = [at + (o - at) / np.linalg.norm(o - at) * min(r, np.linalg.norm(o - at) * .49) for o in (p[i - 1], p[(i + 1) % len(p)])]
        out += [(1 - t) ** 2 * ends[0] + 2 * t * (1 - t) * at + t * t * ends[1] for t in np.linspace(0, 1, steps + 1)]
    return np.array(out)


def emboss(outline, holes, depth, bevel):
    # a raised shape with a crisp bevel, its base at z = 0. outlines run either way round
    area = lambda l: (l[:, 0] * np.roll(l[:, 1], -1) - np.roll(l[:, 0], -1) * l[:, 1]).sum()
    loops = [l if (area(l) > 0) == (i == 0) else l[::-1] for i, l in enumerate([np.asarray(outline, float), *(np.asarray(h, float) for h in holes)])]
    tops, walls = [], []
    for loop in loops:
        ahead = np.roll(loop, -1, 0) - loop
        ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
        side = np.stack([-ahead[:, 1], ahead[:, 0]], 1)
        before = np.roll(side, 1, 0)
        tops.append(loop + (before + side) / (1 + (before * side).sum(1, keepdims=True)) * bevel)
        rings = [np.insert(tops[-1], 2, depth, 1), np.insert(loop, 2, depth - bevel, 1), np.insert(loop, 2, 0, 1)]
        walls.append(rows(rings, True))
    v, f = fill(tops[0], tops[1:], 9)
    face = np.insert(v[f], 2, depth, 2)
    return Soup(np.concatenate([outward_up(face), *walls]))


def outward_up(tris):
    down = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0])[:, 2] < 0
    tris[down] = tris[down][:, ::-1]
    return tris


# the badges' block letters, one unit tall: an outline and its corners' radii, then the holes
V, H = .34, .22         # the upright and the level strokes
BLOCK = {
    "B": ([(0, 0), (1.28, 0), (1.28, 1), (0, 1)], (.05, .30, .30, .05), [[(V, H), (1.28 - V, H), (1.28 - V, .41), (V, .41)], [(V, .60), (1.24 - V, .60), (1.24 - V, 1 - H), (V, 1 - H)]]),
    "I": ([(0, 0), (V, 0), (V, 1), (0, 1)], .05, []),
    "T": ([(0, 1 - H), (.46, 1 - H), (.46, 0), (.46 + V, 0), (.46 + V, 1 - H), (1.26, 1 - H), (1.26, 1), (0, 1)], (.05, 0, .05, .05, 0, .05, .05, .05), []),
    "U": ([(0, 1), (0, 0), (1.30, 0), (1.30, 1), (1.30 - V, 1), (1.30 - V, H), (V, H), (V, 1)], (.05, .34, .34, .05, .05, .12, .12, .05), []),
    "R": ([(0, 0), (V, 0), (V, .36), (.52, .36), (.86, 0), (1.32, 0), (.96, .38), (1.28, .38), (1.28, 1), (0, 1)], (.05, .05, 0, 0, .05, .05, 0, .24, .30, .05), [[(V, .57), (1.28 - V, .57), (1.28 - V, 1 - H), (V, 1 - H)]]),
    "O": ([(0, 0), (1.34, 0), (1.34, 1), (0, 1)], .36, [[(V, H), (1.34 - V, H), (1.34 - V, 1 - H), (V, 1 - H)]]),
    "M": ([(0, 0), (V, 0), (V, .60), (.68, .16), (.87, .16), (1.55 - V, .60), (1.55 - V, 0), (1.55, 0), (1.55, 1), (1.16, 1), (.775, .47), (.39, 1), (0, 1)], (.05, .05, 0, 0, 0, 0, .05, .05, .05, .05, 0, .05, .05), []),
    "A": ([(0, 0), (.40, 0), (.51, H), (1.0, H), (1.0, 0), (1.34, 0), (1.34, 1), (.55, 1)], (.05, .05, 0, 0, .05, .05, .10, .10), [[(.65, .42), (1.0, .42), (1.0, 1 - H), (.85, 1 - H)]]),
    "C": ([(0, 0), (1.04, 0), (1.22, H), (V, H), (V, 1 - H), (1.22, 1 - H), (1.04, 1), (0, 1)], (.28, .12, .03, .12, .12, .03, .12, .28), []),
    "4": ([(.865, 0), (1.29, 0), (1.29, .19), (1.515, .19), (1.515, .37), (1.29, .37), (1.29, 1), (.82, 1), (0, .50), (0, .19), (.865, .19)], (.06, .06, 0, .05, .05, 0, .10, .10, .08, .06, 0), [[(.40, .37), (.92, .37), (.92, .70)]]),
}


def block(text, height, depth, bevel, slant=0.0, gap=.13, steps=3):
    # a word of them from x = 0, and how wide it is
    out, at = [], 0
    for letter in text:
        outline, radii, holes = BLOCK[letter]
        lean = lambda l: np.stack([l[:, 0] + at + slant * l[:, 1], l[:, 1]], 1) * height
        out.append(emboss(lean(filleted(outline, radii, steps)), [lean(filleted(h, .07, max(1, steps - 1))) for h in holes], depth, bevel))
        at += max(q[0] for q in outline) + gap
    return out[0].add(*out[1:]), (at - gap) * height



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
    "chrome": ((.86, .87, .89), .10, 1.0),
    "satin": ((.56, .57, .59), .30, 1.0),
    "dark": ((.045, .045, .05), .62, 0.0),
    "mesh": ((.047, .051, .063), .30, 0.0),
    "smoke": ((.26, .26, .28), .20, 1.0),
    "white": ((.965, .965, .955), .30, 0.0),
    "red": ((.80, .02, .04), .35, 0.0),
    "blue": ((.10, .20, .45), .40, 0.0),
    "amber": ((1.0, .42, .03), .22, 0.0),
    "cap": ((.33, .34, .36), .28, .55),
    "sensor": ((.12, .12, .13), .35, .3),
    "void": ((.018, .018, .02), .95, 0.0),
    "barrel": ((.20, .20, .21), .55, .85),
    "tip": ((.071, .071, .086), .18, .85),
    "brushed": ((.72, .73, .75), .36, .60),
    "leather": ((.150, .150, .157), .56, 0.0),
    "suede": ((.185, .185, .195), 1.0, 0.0),
    "shell": ((.115, .115, .125), .66, 0.0),
    "stitch": ((.66, .67, .69), .70, 0.0),
}
CELL, ACROSS, DOWN = 32, 8, 4
# the light sources: a row of brightness for each color
GLOW = {
    "blue": (.231, .267, 1.0),
    "violet": (.294, .239, 1.0),
    "white": (.93, .96, 1.0),
    "red": (1.0, .035, .02),
    "amber": (1.0, .42, .03),
    "ice": (.62, .88, 1.0),
}
POOL = (.38, .25, 1.0)      # the middle of a pool of light
LINE = .62      # how bright the thin blue lines are
MATS = {}


def shader(name, color, rough, metal, coat=0.0):
    material = bpy.data.materials.new(name)
    material.use_nodes = True
    bsdf = material.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Coat Roughness"].default_value = .03
    material.use_backface_culling = False
    return material, bsdf


def texture(material, name, pixels, space="sRGB"):
    # an image node. pixels: rows from the bottom up, rgb
    high, wide = pixels.shape[:2]
    image = bpy.data.images.new(name, wide, high)
    image.colorspace_settings.name = space
    image.pixels.foreach_set(np.concatenate([pixels, np.ones((high, wide, 1))], 2).astype(np.float32).ravel())
    image.pack()
    node = material.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    return node


def palette():
    color, orm = np.ones((CELL * DOWN, CELL * ACROSS, 3)), np.ones((CELL * DOWN, CELL * ACROSS, 3))
    for i, (rgb, rough, metal) in enumerate(PALETTE.values()):
        x, y = i % ACROSS * CELL, i // ACROSS * CELL
        color[y:y + CELL, x:x + CELL] = rgb
        orm[y:y + CELL, x:x + CELL] = (1, rough, metal)
    # the brushed cell has fine lines across it
    i = list(PALETTE).index("brushed")
    x, y = i % ACROSS * CELL, i // ACROSS * CELL
    color[y:y + CELL, x:x + CELL] *= 1 + np.random.default_rng(4).uniform(-.09, .09, (CELL, 1, 1))
    material, bsdf = shader("c43MAT_Trim", (1, 1, 1), 1, 1)
    tree = material.node_tree
    tree.links.new(texture(material, "c43_trim_color", color).outputs[0], bsdf.inputs["Base Color"])
    parted = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(texture(material, "c43_trim_orm", orm, "Non-Color").outputs[0], parted.inputs[0])
    tree.links.new(parted.outputs[1], bsdf.inputs["Roughness"])
    tree.links.new(parted.outputs[2], bsdf.inputs["Metallic"])
    return material


def cell(soup, name):
    i = list(PALETTE).index(name)
    soup.uv[:] = ((i % ACROSS + .5) / ACROSS, (i // ACROSS + .5) / DOWN)
    return soup


def brush(soup, axis=2):
    # brushed metal, its lines running square to an axis
    cell(soup, "brushed")
    at = soup.p[..., axis]
    soup.uv[..., 1] += ((at - at.min()) / max(np.ptp(at), 1e-6) - .5) * .8 / DOWN
    return soup


def lights():
    image = np.zeros((64, 64, 3))
    level = np.linspace(0, 1, 64) ** (1 / 2.2)
    for i, rgb in enumerate(GLOW.values()):
        image[i * 8:i * 8 + 8] = level[None, :, None] * np.array(rgb)
    # the last row is what a hidden lamp throws on the trim: violet beside it, then blue, then nothing.
    # across it goes the distance and not the brightness, so big faces fade as smoothly as small ones
    near = np.linspace(0, 1, 64)[:, None]
    image[-8:] = .84 * near ** 2 * (3 - 2 * near) * (np.array(GLOW["blue"]) * (1 - near) + np.array(POOL) * near)
    material, bsdf = shader("c43MAT_Ambient", (.012, .012, .014), .70, 0.0)
    material.node_tree.links.new(texture(material, "c43_glow", image).outputs[0], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 1.6
    return material


def lit(soup, name, level=1.0):
    # level: how bright, or a function of the points that says so
    soup.uv[..., 0] = .01 + .98 * np.clip(level(soup.p) if callable(level) else level, 0, 1)
    soup.uv[..., 1] = (list(GLOW).index(name) + .5) / 8
    return soup


def pool(soup, *lamps, reach):
    # lamps: the two ends of each. reach: where their light ends
    far = []
    for a, b in np.array(lamps, float):
        t = np.clip((soup.p - a) @ (b - a) / ((b - a) @ (b - a)), 0, 1)
        far.append(np.linalg.norm(soup.p - a - t[..., None] * (b - a), axis=-1))
    soup.uv[..., 0] = .008 + .984 * np.clip(1 - np.min(far, 0) / reach, 0, 1)
    soup.uv[..., 1] = 7.5 / 8
    return soup


PORE = .013     # the leather's holes repeat this often


def red_leather():
    # its texture is white with two small holes, so the color stays one value
    y, x = np.mgrid[:32, :32] / 32
    holes = np.min([np.hypot((x - u + .5) % 1 - .5, (y - v + .5) % 1 - .5) for u, v in ((.25, .25), (.75, .75))], 0)
    image = np.repeat(np.clip(.34 + (holes - .085) / .05, .34, 1)[..., None], 3, 2)
    material, bsdf = shader("c43MAT_Seat_Leather", (1, 1, 1), .46, 0.0)
    tree = material.node_tree
    mix = tree.nodes.new("ShaderNodeMix")
    mix.data_type, mix.blend_type = "RGBA", "MULTIPLY"
    color = lambda sockets, name: next(s for s in sockets if s.name == name and s.type == "RGBA")
    mix.inputs[0].default_value = 1
    tree.links.new(texture(material, "c43_leather", image).outputs[0], color(mix.inputs, "A"))
    color(mix.inputs, "B").default_value = (.159, .016, .018, 1)
    tree.links.new(color(mix.outputs, "Result"), bsdf.inputs["Base Color"])
    return material


def find_material(name):
    return next(m for m in bpy.data.materials if name in m.name)


def picture(material):
    return next(n for n in material.node_tree.nodes if n.type == "TEX_IMAGE" and any(l.to_socket.name == "Base Color" for l in n.outputs[0].links))


def pixels_of(image):
    data = np.empty(len(image.pixels), np.float32)
    image.pixels.foreach_get(data)
    return data.reshape(image.size[1], image.size[0], -1)


def face_color(soup, material):
    # each face's color in its material's picture
    image = pixels_of(picture(material).image)
    at = (soup.uv.mean(1) % 1 * [image.shape[1], image.shape[0]]).astype(int)
    return image[at[:, 1], at[:, 0], :3]


def repaint(material, name, change, size=None):
    # a changed copy of the base color picture
    node = picture(material)
    old = node.image
    if size:
        old.scale(size, size)
    data = pixels_of(old)
    change(data)
    image = bpy.data.images.new(name, *old.size, alpha=True)
    image.pixels.foreach_set(data.ravel())
    image.pack()
    node.image = image


def plain(material, rough, metal=0.0):
    # one roughness and metalness in place of their picture
    tree = material.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    for socket, value in (("Roughness", rough), ("Metallic", metal)):
        for link in list(bsdf.inputs[socket].links):
            tree.links.remove(link)
        bsdf.inputs[socket].default_value = value


MATS["trim"] = palette()
MATS["glow"] = lights()
MATS["black"] = shader("c43MAT_Gloss_Black", (.0027, .0030, .0037), .09, 0.0, 1.0)[0]
MATS["spoiler"] = shader("c43MAT_Spoiler_Black", (.0024, .0027, .0033), .08, 0.0, 1.0)[0]
MATS["piano"] = shader("c43MAT_Piano_Black", (.0018, .0021, .0030), .06, 0.0, 1.0)[0]
# the wheels: dark silver arms, a chrome lip. their light and dark comes from what they mirror
MATS["rim"] = shader("c43MAT_Rim_Silver", (.133, .147, .178), .18, .92)[0]
MATS["lip"] = shader("c43MAT_Rim_Lip", (.687, .730, .776), .06, 1.0)[0]
MATS["seat"] = red_leather()


def lamp(name, color, rough, metal, coat=1.0, light=None, level=1.0, alpha=1.0):
    # a part of a lamp. light: its color, for the parts that glow on a parked car, and level: how bright
    material, bsdf = shader(name, color, rough, metal, coat)
    if light:
        bsdf.inputs["Emission Color"].default_value = (*light, 1)
        bsdf.inputs["Emission Strength"].default_value = level
    bsdf.inputs["Alpha"].default_value = alpha
    return material


# each light source has a material of its own, so whatever switches the lamps can find it by name.
# the headlamps' beams and the reversing light are off on a parked car: dark glass and smoked silver, no glow
MATS["clear"] = lamp("c43MAT_Lamp_Lens_Clear", (.02, .022, .025), .02, 0.0, alpha=.10)
MATS["bezel"] = lamp("c43MAT_Headlight_Chrome", (.40, .42, .45), .14, 1.0, 0.0)
MATS["drl"] = lamp("c43MAT_Headlight_DRL", (.93, .95, .97), .08, 0.0, light=(.96, .98, 1.0), level=1.0)
MATS["beam"] = lamp("c43MAT_Headlight_Beam", (.0060, .0091, .0160), .03, 0.0)
MATS["ruby"] = lamp("c43MAT_Taillight_Lens", (.050, .0002, .0022), .02, 0.0, alpha=.58)
MATS["cavity"] = lamp("c43MAT_Taillight_Chrome", (.016, .0016, .0028), .24, .80, 0.0)
MATS["tail"] = lamp("c43MAT_Taillight_Tail", (.42, .003, .008), .12, 0.0, light=(1.0, .018, .034), level=.80)
MATS["stop"] = lamp("c43MAT_Taillight_Stop", (.34, .003, .008), .14, .30, light=(1.0, .010, .022), level=.04)
MATS["reverse"] = lamp("c43MAT_Taillight_Reverse", (.34, .35, .37), .22, .55)
# the badges mirror the room: bright chrome, #eef2f6
MATS["badge"] = lamp("c43MAT_Badge_Chrome", (.855, .888, .922), .08, 1.0, 0.0)
LAMPS = ("badge", "clear", "bezel", "drl", "beam", "ruby", "cavity", "tail", "stop", "reverse")
own = {name: [] for name in LAMPS}
trim, black, splitter, glow, beams = [], [], [], [], []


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


paint = paint.add(panel, lip(mouth, .030, .006))
for loop in vents:
    # the skin's first turn is paint, then the opening is black
    rolled = lip(loop, .066, rolls(loop), 8)
    painted = np.arange(len(rolled.p)) % (len(rolled.p) // 2) < 3 * len(loop)
    paint = paint.add(rolled.pick(painted))
    black.append(rolled.pick(~painted))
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
    black.append(sheet(grown(loop, .012), -.062))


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
        section = []
        for back_by, up_by in ((0, -.0020), (0, .0024), (.004, .0040), (1, .0110), (1, -.0060), (.004, -.0036)):
            out = np.where(back_by == 1, -.062, front_out - back_by)
            section.append(bumper(s * at[:, 0] / SCALE, at[:, 1] + up_by * thick, out)[0])
        black.append(loft(np.stack(section, 1)))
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
    # a shelf over deep slots, and under them a thin blade that stands out in front
    stations = [*np.linspace(0, .32, 12), .335, .345, .36, .375, .39, .405, .42, .435, .45, SEAM - .001]
    sections = []
    for x in sorted({*stations, *(-x for x in stations)}):
        ax = abs(x)
        # past the slots the shelf's edge drops to the blade's, at a slant
        fall = ease(ax, [.335, .43], [0, 1])
        edge_out, edge = .046 + .022 * fall, .240 - .046 * fall
        root = .276 - .008 * ease(ax, [.40, SEAM], [0, 1])
        deep = ease(ax, [.335, .41], [.040, 0])
        slot = edge - .006 + .003 * fall
        top = min(.1925, slot - .002)
        cut = [(-.014, root + .003), (-.002, root), (.010, root - .006), (edge_out - .004, edge + .003), (edge_out, edge), (edge_out - .001, slot),
               (edge_out - .001 - deep, slot - .0005), (edge_out - .001 - deep, min(.196, slot - .001)), (.077, top), (.080, top - .003), (.080, .170), (.076, .165), (-.03, .165)]
        sections.append(along_lip(angle_of(np.array([ax]), np.array([.215]))[0], cut) * [np.sign(x) or 1, 1, 1])
    return loft(sections)


def strut():
    # stands in the slot, leaning outward on its way down to the blade
    sections = []
    for x, z, front_out in ((.156, .236, .047), (.178, .212, .058), (.200, .190, .071)):
        inner, outer = (along_lip(angle_of(np.array([x + side]), np.array([.215]))[0], [(0, z), (front_out - .002, z), (front_out, z)]) for side in (-.006, .006))
        sections.append([inner[0], inner[1], inner[2] * .75 + outer[2] * .25, inner[2] * .25 + outer[2] * .75, outer[1], outer[0]])
    return loft(sections)


def corner_piece():
    # a low wide shelf under the vent, whose end climbs the bumper as a sharp triangle ahead of the wheel arch
    first = angle_of(np.array([SEAM + .001]), np.array([.215]))[0]
    last = END * 1.012
    sections = []
    for k in np.concatenate([[0, .02, .05], np.linspace(.09, .60, 9), np.linspace(.65, 1, 13)]):
        angle = first + (last - first) * k
        root = ease(k, [0, .10, .25, .6, 1], [.267, .262, .252, .247, .247])
        nose_out = ease(k, [0, .05, .5, 1], [.080, .084, .082, .070])
        low = [(-.012, root + .003), (0, root), (.010, root - .006), (.028, root - .4 * (root - .194) - .003), (nose_out - .016, .199), (nose_out - .005, .190), (nose_out, .181), (nose_out - .001, .171), (nose_out - .008, .160), (-.03, .159)]
        # the bumper bulges over its lower edge: the plate follows it
        p, n = bumper(np.full(6, angle), np.array([.215, .338, .315, .285, .250, .222]))
        ahead = n[0] * [1, 1, 0] / np.linalg.norm(n[0, :2])
        bulge = np.maximum((p - p[0]) @ ahead, 0)
        plate = [(bulge[1] - .012, .338), (bulge[1] + .004, .338), (bulge[1] + .007, .335), (bulge[2] + .008, .315), (bulge[3] + .009, .285), (bulge[4] + .012, .250), (bulge[5] + .017, .222), (.018, .200), (.010, .190), (-.03, .190)]
        up = np.clip((k - .68) / .32, 0, 1) ** 1.15
        sections.append(along_lip(angle, np.array(low) * (1 - up) + np.array(plate) * up))
    return loft(sections)


splitter += [center_piece(), strut().both(), corner_piece().both()]

# ---- the rest of the old front ----

front_trim = mesh("SM_FrontKit", "Details_MAT1")
soup = read(front_trim)
_, soup = split(
    soup,
    ((-1, -2.40, .20), (1, -1.95, .4365)),              # the old intakes, their bars and lip
    ((-1, -2.36, .14), (1, -2.05, .22)),
    ((.85, -1.15, .69), (.87, -.92, .725)),             # the v8 badges
)
# the grille turns black: the frame, the bars and the disc, not the star on it
star_black, soup = split(soup, ((-.101, -2.37, .48), (.101, -2.29, .71), False))
star, star_black = split(star_black, ((-.073, -2.37, .54), (.073, -2.34, .68), False))
bars, soup = split(soup, ((-.47, -2.37, .46), (.47, -2.15, .74), False), ((.05, -2.36, .47), (.47, -2.18, .73)))
write(front_trim, soup)
# what lies behind the bars faces the garage's lights: matte, or it shines through them
behind = (bars.n.mean(1)[:, 2] > .45) & (bars.center()[:, 1] > -2.32)
trim.append(cell(bars.pick(behind), "void"))
black += [bars.pick(~behind), star_black]
own["badge"].append(star)
# the plaque across two bars, low on the car's left, says "AMG" in chrome: the trunk's letters, smaller
badges = mesh("SM_FrontKit", "Details_EXT1")
_, soup = split(read(badges), ((.52, -2.15, .28), (.74, -2.03, .41)))
plaque, soup = split(soup, ((.25, -2.34, .555), (.335, -2.31, .578), False))
write(badges, soup)
plaque = plaque.p.reshape(-1, 3)
spot = (plaque.min(0) + plaque.max(0)) / 2
lean = np.polyfit(plaque[:, 0], plaque[:, 1], 1)
spot[1] = np.polyval(lean, spot[0])
frame = basis(spot, (1, lean[0], 0), (0, 0, 1))
letters, _ = split(read(mesh("SM_RearKit", "Details_MAT1")), ((.21, 2.2, .73), (.34, 2.27, .765), False))
label, boxes = parts(letters)
ends = sorted((letters.p[label == l].mean((0, 1)) for l in boxes), key=lambda c: -c[0])
face = np.cross(letters.p[:, 1] - letters.p[:, 0], letters.p[:, 2] - letters.p[:, 0])
face = face[face[:, 1] > .7 * np.linalg.norm(face, axis=1)].sum(0)
right = ends[-1] - ends[0]
local = letters.moved(np.linalg.inv(basis((ends[0] + ends[-1]) / 2, right, np.cross(face, right))))
low, high = local.p.min((0, 1)), local.p.max((0, 1))
local.p = (local.p - [(low[0] + high[0]) / 2, (low[1] + high[1]) / 2, low[2]]) * .066 / (high[0] - low[0])
own["badge"].append(local.moved(frame @ np.array(Matrix.Translation((0, 0, .0002)))))
lens = mesh("SM_FrontKit", "light_glass")
_, soup = split(read(lens), ((-.09, -2.37, .50), (.09, -2.35, .68), False))
own["clear"].append(soup)
bpy.data.objects.remove(lens)
bpy.data.objects.remove(mesh("SM_FrontKit", "Chassis_0000_002"))

# a thin black line around the grille, on the paint's edge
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
black.append(tube(np.stack([ring[:, 0], line, ring[:, 1]], 1), .0022, 6, True))

# the lamps, seen through a clear lens: dark chrome optics, a white guide of light over them,
# a glass dome in the projector and an amber marker in the outer corner
lamps = mesh("SM_FrontKit", "Lights1")
soup = read(lamps)
color = face_color(soup, lamps.data.materials[0])
left = soup.center()[:, 0] > 0
soup, color = soup.pick(left), color[left]
label, boxes = parts(soup)
guide = np.isin(label, [l for l, b in boxes.items() if within(b, (.48, -2.21, .56), (.77, -1.92, .76)) and b[3] - b[0] > .25 and b[5] - b[2] > .17]) & (color.mean(1) > .85)
shape = soup.p[guide] + smooth(soup.p[guide], 50) * .0006
own["drl"].append(Soup(shape, smooth(shape, 50)).both())
# the glass in the two upright modules: whatever a look through their frames meets
seen = Skin(soup)
glass = np.zeros(len(soup.p), bool)
for x, z in ((.729, .667), (.768, .676)):
    for dx in np.arange(-.0072, .0073, .0018):
        for dz in np.arange(-.034, .0341, .002):
            face = seen.tree.ray_cast(Vector((x + dx, -4, z + dz)), Vector((0, 1, 0)))[2]
            glass[face] |= color[face].mean() > .6
own["beam"].append(soup.pick(glass).both())
# the projector's bowl is a crude fan: a dome sits in it instead
APEX = np.array([.6497, -2.0812, .6361])
bowl = (np.linalg.norm(soup.p - APEX, axis=2) < .001).any(1)
rim = soup.p[bowl].reshape(-1, 3)
rim = rim[np.linalg.norm(rim - APEX, axis=1) > .002]
middle = (rim.min(0) + rim.max(0)) / 2
out = np.linalg.svd(rim - rim.mean(0))[2][2]
out *= -np.sign(out[1])
reach = np.median(np.linalg.norm(rim - middle, axis=1))
dome = basis(middle, np.cross([0, 0, 1], out), (0, 0, 1))
dome = dome if dome[:3, 2] @ out > 0 else basis(middle, -np.cross([0, 0, 1], out), (0, 0, 1))
turn = np.arange(32) / 32 * 2 * math.pi
ring = lambda r, h: np.stack([np.cos(turn) * r * reach, np.sin(turn) * r * reach, np.full(32, h * reach)], 1)
shape = rows([*(ring(.76 * math.cos(a), .05 + .34 * math.sin(a)) for a in np.linspace(0, 1.45, 7)), np.zeros((32, 3)) + [0, 0, .39 * reach]], True)
own["beam"].append(Soup(shape, smooth(shape, 60)).moved(dome).both())
shape = rows([ring(r, h) for r, h in ((1.12, -.10), (1.09, .06), (1.03, .11), (.97, .09), (.94, .01), (.88, .05), (.85, -.01), (.79, .07), (.74, .04))], True)
own["bezel"].append(Soup(shape, smooth(shape, 40)).moved(dome).both())
# the side marker: a ribbed amber lens in the lamp's outer wall, standing proud along its middle. it glows
# there and falls off to both edges
sideways = np.array([math.sqrt(.5), math.sqrt(.5), 0])
inward = np.array([-sideways[1], sideways[0], 0])
strip = []
for i, (u, z) in enumerate(resample(np.array([(-.752, .725), (-.757, .705), (-.775, .683), (-.796, .667)]), .004, False)):
    strip.append([])
    for k, proud in ((-.0056, .0036), (-.0030, .0054), (0, .0060), (.0030, .0042), (.0056, .0008)):
        hit = seen.cast(sideways * (u + k * .8) + [0, 0, z - k * .6] - inward * 5, inward)
        strip[-1].append(hit[0] + hit[1] * (proud - (.0008 if i % 2 and abs(k) < .005 else 0)))
for columns, level in ((slice(0, 2), .12), (slice(1, 4), .50), (slice(3, 5), .12)):
    shape = rows([line[columns] for line in strip])
    beams.append(lit(Soup(shape, smooth(shape, 25)), "amber", level).both())
bright = ~guide & ~glass & ~bowl & (color.mean(1) > .37) & (np.ptp(color, axis=1) < .05)
own["bezel"].append(soup.pick(bright).both())
write(lamps, soup.pick(~guide & ~glass & ~bowl & ~bright).both())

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


def on_fender(soup, s):
    # a flat badge laid on the fender: x runs along it, rearwards on the car's left
    p = soup.p.copy()
    for point in p.reshape(-1, 3):
        at, n = flank.cast((3 * s, FENDER[0] + s * point[0], FENDER[1] + point[1]), (-s, 0, 0))
        point[:] = at + n * (point[2] - .0003)
    return Soup(p)


# "BITURBO" on a thin bar, with "4MATIC" framed under its rear end
FENDER, TALL = (-1.03, .6865), .0145
word, wide = block("BITURBO", TALL, .0024, .0008, .12)
bar = emboss(filleted([(0, -.0048), (wide, -.0048), (wide + .0004, -.0024), (0, -.0024)], .0008, 1), [], .0018, .0005)
small, narrow = block("4MATIC", .0054, .0014, .0003, .10, .16, 1)
HALF = .0275
plate = emboss(filleted([(-HALF, -.0040), (HALF, -.0040), (HALF - .0045, -.0145), (-HALF + .0045, -.0145)], (0, 0, .003, .003), 2),
               [filleted([(-HALF + .0024, -.0052), (HALF - .0024, -.0052), (HALF - .0057, -.0132), (-HALF + .0057, -.0132)], (0, 0, .002, .002), 2)], .0018, .0004)
for s in SIDES:
    end = wide / 2 - HALF if s > 0 else -wide / 2 + HALF
    for part, dx, dy in ((word, -wide / 2, 0), (bar, -wide / 2, 0), (small, end - narrow / 2, -.0119), (plate, end, 0)):
        own["badge"].append(on_fender(part.moved(Matrix.Translation((dx, dy, 0))), s))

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


# the doors' black parts turn glossy. the mirrors get a wing: their caps end in a horn by the window
def horn():
    # one blade over the cap's upper edge. it starts in the shell near the outer end, grows inward and
    # reaches past the shell towards the pillar. points: along the mirror (from the car), ahead of its glass, up
    skin = Skin(shells[1][0].add(*shells[1][1:]))
    along, ahead = np.array([.936, .353, 0]), np.array([.353, -.936, 0])
    def top(u, w):
        hit = skin.cast(along * u + ahead * w + [0, 0, 2], (0, 0, -1))
        return hit[0][2] if hit and hit[0][2] > 1.0 else np.nan
    stations = np.array([.728, .720, .708, .694, .678, .660, .640, .620, .600, .580, .564, .550, .537, .525, .514, .503, .493, .485, .481])
    # the shell under it, evened out along the mirror; past its inner end the blade carries on level
    width = np.linspace(.768, .846, 14)
    known = np.linspace(.555, .728, 24)
    grid = np.array([[top(u, w) for u in known] for w in width])
    under = np.array([np.polyval(np.polyfit(known[ok] - .64, line[ok], 4), np.maximum(stations, .56) - .64) for line, ok in zip(grid, np.isfinite(grid))])
    front = ease(-stations, [-.728, -.68, -.64, -.60, -.57, -.53, -.481], [.800, .815, .838, .847, .846, .838, .818])
    floor = ease(-stations, [-.58, -.55, -.535, -.52, -.505, -.481], [1.062, 1.050, 1.058, 1.070, 1.079, 1.087])
    # low over the shell's inner half, then up to a pointed end: a saddle between the dome and the horn
    rise = ease(-stations, [-.728, -.708, -.66, -.60, -.56, -.52, -.495, -.481], [-.002, .0018, .0036, .0046, .0066, .0142, .0238, .0302])
    sections = []
    for u, h, f, low, line in zip(stations, rise, front, floor, under.T):
        skin_at = lambda w: np.interp(w, width, line)
        r = .770
        crest = r + (f - r) * .24
        over = max(0, min(1, (.565 - u) / .05))
        # its front edge clears the ridge along the shell's own
        loop = [(f + .0012, skin_at(f) - .003), (f, skin_at(f) + min(h, .0026)), (f - .004, skin_at(f - .004) + min(h, .0036))]
        for k in (.25, .5, .75, 1):
            w = f - .004 + (crest - f + .004) * k
            loop.append((w, skin_at(w) + min(h, .0036) + (h - min(h, .0036)) * k ** 1.6))
        z = loop[-1][1]
        loop += [(crest - (crest - r) * .6, z - .0006), (r - .006, z - .0022), (r - .0085, z - .0050)]
        base = min(low, z - .008) if u < .58 else skin_at(r) - .005
        # behind, it stays clear of the glass
        back = max(base, skin_at(r) - .008)
        loop += [(r - .0080, back), (r + .012, back), ((r + f) / 2, base - .001), (f - .008, base), (f + .0012 * (1 - over), base * over + (skin_at(f) - .005) * (1 - over) + .002 * over)]
        sections.append([along * u + ahead * w + [0, 0, z] for w, z in loop])
    sections = np.array(sections)
    # a small bevel closes the horn
    middle = sections[-1].mean(0)
    end = middle + (sections[-1] - middle) * .82 - along * .0022
    tris = loft([*sections, end]).p
    return Soup(tris, smooth(tris, 44))


shells = {1: [], -1: []}
for obj in [o for o in bpy.data.objects if o.type == "MESH" and re.search(r"ANC_Door_(L_(0\d|1[0-6])|R_(0\d|1[0-7]))_", o.name) and "Details_MAT1" in o.data.materials[0].name]:
    soup = read(obj)
    dark = np.abs(face_color(soup, obj.data.materials[0]) - .13).max(1) < .03
    if dark.any():
        write(obj, soup.pick(~dark))
        piece = soup.pick(dark)
        low, high = piece.p.min((0, 1)), piece.p.max((0, 1))
        if len(piece.p) > 200 and within([*low, *high], (.78, -.66, .94), (.99, -.43, 1.10)):
            shells[1 if low[0] > 0 else -1].append(piece)
        else:
            black.append(piece)
black += [*shells[1], *shells[-1], horn().both()]
# their indicators: a clear strip over a bright one. the right one is a part of the base, not of its door
for obj in [o for o in bpy.data.objects if o.type == "MESH" and re.search("ANC_Door|SM_Base", o.name) and "light_glass" in o.data.materials[0].name]:
    soup = read(obj)
    bpy.data.objects.remove(obj)
    own["clear"].append(soup)
    inner = Soup(soup.p - soup.n * .0022, soup.n, soup.uv)
    trim.append(cell(inner.pick(inner.n.mean(1)[:, 1] < -.2), "chrome"))

# ---- the tail ----

def deck(x, y):
    hit = tail.cast((x, y, 3), (0, 0, -1))
    return hit[0][2] if hit and hit[0][2] > .85 else None


def spoiler():
    # a high kick lip, the trunk lid's width and the same on both sides: a broad low crown that is a
    # little lower over the trunk in the middle, then one sweep down to low bevelled tips
    across, along = .606 * np.sin(np.linspace(-1, 1, 73) * 1.42) / math.sin(1.42), np.linspace(0, 1, 13)
    across = (across - across[::-1]) / 2
    ax = abs(across)
    # ahead of where the lid drops off, also at the ends
    lip_y = ease(ax, [-.1, 0, .1, .2, .3, .4, .5, .55, .606], [2.207, 2.212, 2.207, 2.190, 2.160, 2.117, 2.062, 2.030, 1.984])
    # how far its rear edge stands over the trunk
    kick = ease(ax, [-.33, 0, .20, .33, .40, .46, .51, .56, .606], [.0495, .0438, .0457, .0495, .0440, .0320, .0212, .0130, .0090])
    reach = ease(ax, [-.3, 0, .3, .45, .53, .58, .606], [.158, .165, .158, .130, .100, .070, .052])
    over = ease(ax, [-.3, 0, .3, .43, .54, .606], [.030, .031, .030, .021, .010, .004])
    # the trunk's height under it, evened out over both sides: the skin there is a coarse mesh
    def even(y):
        real = np.array([deck(*at) for at in zip(across, y)])
        return np.polyval(np.polyfit(across ** 2, (real + real[::-1]) / 2, 4), across ** 2)
    # the trunk ends in a drop under the overhang: what counts is its height before that
    edge, crest = even(lip_y - .006), lip_y - over
    y = [lip_y - reach + (reach + over) * k for k in along]
    # its front edge stands 3.4 mm proud: the skin waves by up to 2 mm around the evened height, and would break the line
    top = [np.stack([across, y, even(np.minimum(y, crest)) + .0034 * (1 - k ** 1.8) + kick * k ** 1.8], 1) for k, y in zip(along, y)]
    end = top[-1]
    under = [end + [0, .0022, -.0016], end + [0, .0022, -.0052]]
    for k in (.72, .42, .15):
        under.append(np.stack([across, lip_y + over * k, edge - .010 + (end[:, 2] - .008 - edge + .010) * k ** 1.4], 1))
    under.append(np.stack([across, lip_y - .004, edge - .014], 1))
    under.append(np.stack([across, lip_y - reach, top[0][:, 2] - .008], 1))
    sections = np.stack([*top, *under], 1)
    # a small bevel closes each tip
    ends = [sections[i].mean(0) + (sections[i] - sections[i].mean(0)) * [1, .97, .72] + [.004 * s, 0, -.001] for i, s in ((0, -1), (-1, 1))]
    return loft(np.concatenate([ends[:1], sections, ends[1:]]))


place("c43:SM_Spoiler_0000_MAT_Spoiler_0", spoiler(), "spoiler")

# the old tips, the diffuser's corners around them and the c63's number
tips = mesh("SM_RearKit", "Details_EXT1")
_, soup = split(read(tips), ((.38, 2.05, .28), (.67, 2.32, .39)), ((.27, 2.21, .72), (.40, 2.27, .78)))
write(tips, soup)
_, rear_soup = split(rear_soup, ((.46, 1.93, .27), (.63, 2.10, .39)), ((-.3185, 2.22, .73), (-.284, 2.26, .775), False))
corner, rear_soup = split(rear_soup, ((.76, 1.94, .39), (.83, 2.06, .60)))
label, boxes = parts(rear_soup)
low = max((l for l, b in boxes.items() if b[2] < .29 and b[5] < .46 and b[4] > 2.29), key=lambda l: (label == l).sum())
under = np.isin(label, [l for l, b in boxes.items() if l == low or (b[2] > .27 and b[5] < .295)])
old = rear_soup.pick(under)
WALL = .352
rear_soup = rear_soup.pick(~under)
metal = np.abs(face_color(rear_soup, rear_trim.data.materials[0]) - .784).max(1) < .03
own["badge"].append(rear_soup.pick(metal))
write(rear_trim, rear_soup.pick(~metal))
black += [corner, clip(clip(old, 0, WALL, False), 0, -WALL, True)]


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
    trim.append(cell(Soup(rows(rings[:3], True)).both(), "tip"))
    trim.append(cell(Soup(rows(rings[2:5], True)).both(), "tip"))
    trim.append(cell(Soup(np.concatenate([rows(rings[4:], True), fan(rings[-1])])).both(), "void"))

# four short rounded ribs, tucked in under the bumper
under_skin = Skin(old)
for x in (.105, .262):
    face = []
    for z in np.linspace(.276, .372, 9):
        hit = under_skin.cast((x, 5, z), (0, -1, 0))
        if hit:
            face.append((hit[0][1], z))
    face = np.array(face)
    face[:, 0] = np.polyval(np.polyfit(face[:, 1], face[:, 0], 1), face[:, 1])
    k = np.linspace(0, 1, len(face))
    sections = []
    for across, height in ((-.0085, .15), (-.0060, .72), (-.0020, 1), (.0020, 1), (.0060, .72), (.0085, .15)):
        front = face + np.stack([.030 * np.sin(math.pi * np.clip(k * .92 + .04, 0, 1)) ** .7 * height, 0 * k], 1)
        sections.append([(x + across, y, z) for y, z in [*front, *(face[::-1] - [.02, 0])]])
    black.append(loft(sections).both())


def apron():
    # the lower corner behind the rear wheel: a low edge, flush with the bumper, back to the tips
    path = resample(np.array([(.878, 1.655), (.874, 1.70), (.864, 1.78), (.846, 1.86), (.815, 1.94), (.772, 2.01), (.72, 2.065)]), .035, False)
    ahead = np.gradient(path, axis=0)
    ahead /= np.linalg.norm(ahead, axis=1, keepdims=True)
    side = np.stack([ahead[:, 1], -ahead[:, 0]], 1)
    sections = []
    for i, (p, n) in enumerate(zip(path, side)):
        z = .232 + .020 * i / (len(path) - 1)
        sections.append([(*(p + n * o), z + h) for o, h in ((-.05, .014), (.001, .016), (.006, .008), (.006, -.004), (.001, -.010), (-.05, -.010))])
    return loft(sections)


black.append(apron().both())

# the tail lamps, laid out on a photo of one: its pixels, and where those are on the car's
# left lamp as it looks from 25 degrees off dead behind (sideways and up)
LOOK = np.array([-math.sin(math.radians(25)), -math.cos(math.radians(25)), 0])
ASIDE = np.array([LOOK[1], -LOOK[0], 0])
ONTO = np.array([[-.32486, .03445, .33684], [-.06904, -.01051, .82632], [-.09814, .07794, 1]]) @ np.array([[1 / 535, 0, -875 / 535], [0, 1 / 150, -587 / 150], [0, 0, 1]])
tail_glass = mesh("SM_RearKit", "light_glass")
soup = read(tail_glass)
bpy.data.objects.remove(tail_glass)
soup = soup.pick(soup.center()[:, 0] > 0)
lens = Skin(soup)
SHUT = [(885, 452), (627, 745)]         # the trunk's edge crosses the lamp here
RIM = resample(filleted([(510, 433), (890, 452), (1300, 487), (1400, 545), (1410, 580), (1380, 675), (1240, 708), (630, 740), (560, 710), (400, 660), (345, 610), (340, 580), (400, 510)], 40, 4), 24)


def in_lamp(points, depth):
    # photo points to the car: this far behind the lens. also which way the lens faces
    out = []
    for q, d in zip(np.atleast_2d(points), np.broadcast_to(depth, len(points))):
        for k in np.linspace(1, .8, 21):
            a, z, w = ONTO @ [*(np.array([875, 587]) + (q - [875, 587]) * k), 1]
            hit = lens.cast(a / w * ASIDE + [0, 0, z / w] - LOOK * 5, LOOK)
            if hit:
                break
        out.append((hit[0] - hit[1] * d, hit[1]))
    return np.array(out).transpose(1, 0, 2)


def tray(loop, shallow, deep, inset, step):
    # a dish behind the lens: a wall around it and a floor
    # its edge follows the lens: no straight run is longer than a step
    loop = np.asarray(loop, float)
    loop = np.concatenate([np.linspace(a, b, max(1, round(np.linalg.norm(b - a) / step)), endpoint=False) for a, b in zip(loop, np.roll(loop, -1, 0))])
    middle = (loop.min(0) + loop.max(0)) / 2
    size = np.ptp(loop, axis=0) / 2
    floor = middle + (loop - middle) * (1 - inset / size)
    v, f = fill(floor, [], step)
    tris = np.concatenate([rows([in_lamp(loop, shallow)[0], in_lamp(floor, deep)[0]], True), in_lamp(v, deep)[0][f]])
    away = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]) @ LOOK > 0
    tris[away] = tris[away][:, ::-1]
    return Soup(tris, smooth(tris, 40))


def bead(x, y, wide, tall, deep, rise):
    # an oval lens in a tray
    turn = np.arange(14) / 14 * 2 * math.pi
    ring = lambda r, h: in_lamp(np.stack([x + np.cos(turn) * wide * r, y + np.sin(turn) * tall * r], 1), deep - rise * h)[0]
    tris = rows([ring(1, 0), ring(.80, .62), ring(.42, .94), ring(.01, 1)], True)
    away = np.cross(tris[:, 1] - tris[:, 0], tris[:, 2] - tris[:, 0]) @ LOOK > 0
    tris[away] = tris[away][:, ::-1]
    return Soup(tris, smooth(tris, 70))


# the old housing makes way for a dark chrome one
lamps = mesh("SM_RearKit", "Lights1")
old = read(lamps)
write(lamps, old.pick(old.center()[:, 2] < .74))
# what is left of the old lamps' texture is plain: no bump map
for material in {o.data.materials[0] for o in bpy.data.objects if o.type == "MESH" and "Lights1" in o.data.materials[0].name}:
    bump = next(n for n in material.node_tree.nodes if n.type == "BSDF_PRINCIPLED").inputs["Normal"]
    for link in list(bump.links):
        material.node_tree.links.remove(link)
own["cavity"].append(tray(RIM * [.985, .97] + [875 * .015, 587 * .03], .0015, .042, np.array([26, 17]), 40))
from_car = np.linalg.inv(ONTO)
split_at = np.cross([*SHUT[0], 1], [*SHUT[1], 1]) @ from_car
split_at /= np.linalg.norm(split_at[:2])


def beside(points):
    # how far photo points are from the trunk's edge, in meters. the lid's side counts up
    a, z, w = ONTO @ np.insert(np.asarray(points, float), 2, 1, 1).T
    return split_at @ np.stack([a / w, z / w, np.ones(len(a))])

split_at *= np.sign(beside([(500, 580)])[0])

# the lens stops on both sides of that edge, over a dark groove
GROOVE = .0021
off = soup.p @ ASIDE * split_at[0] + soup.p[..., 2] * split_at[1] + split_at[2]
own["ruby"].append(cut(soup, off - GROOVE).add(cut(soup, -off - GROOVE)))
seam = resample(SHUT, 12, False)
across = np.array([SHUT[1][1] - SHUT[0][1], SHUT[0][0] - SHUT[1][0]], float)
across *= GROOVE / beside([np.mean(SHUT, 0) + across])[0]
groove = rows(np.stack([in_lamp(seam + across * k, d)[0] for k, d in ((-1.15, .0002), (-1, .0046), (1, .0046), (1.15, .0002))]))
away = np.cross(groove[:, 1] - groove[:, 0], groove[:, 2] - groove[:, 0]) @ LOOK > 0
groove[away] = groove[away][:, ::-1]
trim.append(cell(Soup(groove).both(), "void"))

# four bars of light: the upper two and the lower two each meet in a hairpin at the lid's inner end.
# they stop at the same distance on both sides of the trunk's edge, as seen from the middle of the car
GUIDES = [
    [(1298, 532), (1090, 516), (855, 498), (700, 491), (610, 490), (552, 497), (507, 515), (478, 538), (464, 556), (474, 571), (520, 573), (779, 576), (1070, 577), (1340, 572)],
    [(1342, 607), (1050, 616), (743, 615), (520, 607), (478, 605), (461, 613), (466, 630), (492, 651), (540, 671), (670, 702), (1000, 684), (1320, 658)],
]
BAR = .0034
for line in GUIDES:
    path = resample(rounded(line, 4, False), 1, False)
    kept = np.where(np.abs(beside(path) - .0016) > .0070)[0]
    for run in np.split(kept, np.where(np.diff(kept) > 1)[0] + 1):
        bends = path[run][:, 0].min() < 600
        run = resample(path[run], 9 if bends else 45, False)
        p, n = in_lamp(run, .0092)
        # its ends are round
        first, last = (BAR * (a - b) / np.linalg.norm(a - b) for a, b in ((p[0], p[1]), (p[-1], p[-2])))
        p = np.concatenate([[p[0] + first * .85, p[0] + first * .5], p, [p[-1] + last * .5, p[-1] + last * .85]])
        n = np.concatenate([n[:1], n[:1], n, n[-1:], n[-1:]])
        size = np.full(len(p), BAR)
        size[[0, 1, -2, -1]] *= [.45, .86, .86, .45]
        light = tube(p, size, 9, False, n).p
        own["tail"].append(Soup(light, smooth(light, 70)))
        # each lies in a channel of the housing
        p, n = in_lamp(run[::2] if bends else run, .0165)
        own["cavity"].append(tube(p, .0064, 4, False, n, .6))
# what brakes: the reflectors between the upper two bars
own["stop"] += [tray(q, .0110, .0190, np.array([10, 7]), 45) for q in (
    filleted([(819, 509), (620, 502), (560, 511), (514, 534), (502, 556), (771, 562)], 8, 1), filleted([(854, 511), (1290, 543), (1322, 561), (808, 563)], 8, 1))]
own["stop"] += [bead(x, y, 46, 15, .0188, .0055) for x, y in ((590, 533), (700, 533), (905, 540), (1030, 545), (1155, 548))]
# the reversing light: a slim smoked band over the lowest bar, deep behind the ruby
own["reverse"] += [tray(q, .0110, .0215, np.array([10, 7]), 45) for q in (
    filleted([(506, 632), (600, 640), (693, 650), (663, 683), (590, 667), (522, 648)], 6, 1), filleted([(729, 650), (1000, 641), (1200, 629), (1306, 622), (1318, 632), (1200, 654), (1000, 670), (699, 686)], 6, 1))]
own["reverse"] += [bead(x, y, 44, 9, .0212, .0050) for x, y in ((612, 655), (820, 663), (955, 657), (1090, 650), (1222, 640))]
for name in ("ruby", "cavity", "tail", "stop", "reverse"):
    own[name] = [s.both() for s in own[name]]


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


pods = relief([(.184, .478), (.184, .596), (.292, .594), (.330, .578), (.392, .515), (.386, .482)], .020, .022).both()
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
# white, and lit by the lamps over it
beams.append(lit(card(.304, .152, 0, .003).moved(frame), "white", .42))
for text, x, y, height, stretch, bold in (("Alberta", -.026, .043, .0235, 1.08, .018), ("Wild Rose Country", 0, -.064, .0105, 1.12, .010)):
    trim.append(cell(words(text, height, stretch=stretch, depth=0, slant=.22, bold=bold).moved(frame @ np.array(Matrix.Translation((x, y, .0048)))), "blue"))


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
wide, tall, line, pitch = .0280, .0600, .0082, .0360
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


# "C 43": the c and the three are the c63's, the four between them is cut like those
# it lies flat on the lid, so its face and its bevels mirror cleanly
four, wide = block("4", .0222, .0046, .0020, steps=5)
four.p -= [wide / 2, .0111, 0]
u, z = -.2836 - wide / 2, .7549
own["badge"].append(four.moved(basis(back(u, z, -.0003), back(u - .009, z) - back(u + .009, z), back(u, z + .009) - back(u, z - .009))))

# two parking sensors over the diffuser
for x in (.185, .43):
    p = back(x, .468, .0008)
    turn = np.arange(14) / 14 * 2 * math.pi
    disc = np.stack([np.cos(turn) * .0105, np.zeros(14), np.sin(turn) * .0105], 1)
    trim.append(cell(Soup(fan(p + disc + [0, .001, 0])).both(), "sensor"))

# ---- the wheels ----

BEAD = .283     # where the rim starts: a taller wheel in a thinner tire
RING = -.052    # the flat bolted ring, this far in from the rim's edge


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
    # a rolled edge, a polished lip stepping down to the ring, the ring, and its inner edge
    polished = [(.283, -.016), (.283, -.004), (.2815, -.0008), (.2785, 0), (.2755, -.0010), (.2740, -.0035), (.2725, -.0080), (.2655, -.0105), (.2640, -.0130), (.2560, -.0280), (.2500, -.0420), (.2475, RING)]
    flat = [(.2475, RING), (.2465, RING), (.2215, RING), (.2200, RING - .0015), (.2195, RING - .016)]

    def turned(line):
        t = rows(lathe(line, 84), True)
        return Soup(t if np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])[:, 0].sum() > 0 else t[:, ::-1])

    spokes, seat = arms(hub)
    rim = [turned(flat), spokes]
    barrel = rows(lathe([(.2195, RING - .016), (.246, RING - .024), (.258, -width + .03), (.270, -width), (.283, -width), (.283, -.016)], 48), True)
    detail = [cell(Soup(barrel).add(Soup(barrel[:, ::-1])), "barrel")]
    chrome = [turned(polished)]

    def ring(y, z, r, d, n):
        turn = np.arange(n) / n * 2 * math.pi
        return np.stack([np.full(n, d), y + r * np.cos(turn), z + r * np.sin(turn)], 1)

    # twenty small bolts on the ring: one inside each pair of arms, three between the pairs
    for i in range(5):
        for off in (0, 26, 36, 46):
            a = math.radians(72 * i + 90 + off)
            y, z = .2345 * math.cos(a), .2345 * math.sin(a)
            chrome.append(Soup(outward(np.concatenate([rows([ring(y, z, r, RING + d, 8) for r, d in ((.0048, -.001), (.0048, .0016), (.0034, .0036))], True), fan(ring(y, z, .0034, RING + .0036, 8))]))))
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
    # the cap: a dark dish in a polished ring, with a raised star
    top = hub + .008
    cup = [ring(0, 0, r, top + d, 36) for r, d in ((.0345, -.026), (.0345, -.0010), (.0338, .0008), (.0322, .0010), (.0310, -.0006), (.0290, -.0016))]
    cup = Soup(outward(np.concatenate([rows(cup, True), fan(cup[-1])])))
    inner = np.hypot(*cup.center()[:, 1:].T) < .0308
    chrome.append(cup.pick(~inner))
    detail.append(cell(cup.pick(inner), "cap"))
    a = np.radians(90 + 60 * np.arange(6))
    r = np.where(np.arange(6) % 2, .0060, .0298)
    points = np.stack([np.full(6, top - .0012), r * np.cos(a), r * np.sin(a)], 1)
    chrome.append(Soup(np.stack([np.broadcast_to([top + .0050, 0, 0], points.shape), points, np.roll(points, -1, 0)], 1)))
    return [part[0].add(*part[1:]) for part in (rim, chrome, detail)]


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
    rim, chrome, detail = wheel(width - .012, -.070 if center[1] < 0 else -.060)
    move = np.eye(4)
    move[0, 0] = s
    move[:3, 3] = center + [s * (width / 2 - .004), 0, 0]
    base = hub.name.replace("Tire_Hub1", "Rim")
    parent = hub.parent
    bpy.data.objects.remove(hub)
    place(base, rim.moved(move), "rim", parent)
    place(base.replace("Rim", "Rim_Lip"), chrome.moved(move), "lip", parent)
    place(base.replace("Rim", "Rim_Detail"), detail.moved(move), "trim", parent)

# the calipers move in a little, clear of the deeper wheels
for obj in [o for o in bpy.data.objects if o.type == "MESH" and "Tire_Brake1" in o.data.materials[0].name]:
    soup = read(obj)
    soup.p[..., 0] -= np.sign(soup.p[..., 0].mean()) * (.026 if soup.p[..., 1].mean() < 0 else .008)
    write(obj, soup)


# silver calipers: the orange becomes a light grey, the letters stay dark
def silver(pixels):
    warm = np.clip((pixels[..., 0] - pixels[..., 2]) / .42, 0, 1)
    # what isn't orange here is the black print over it
    region = pixels[..., 0] - pixels[..., 2] > .02
    pixels[region, :3] = (.05 + .70 * warm)[region, None]
    # the front ones say just AMG, straight, in place of their ceramic brakes' print. the rear ones say nothing
    rows_down = pixels[::-1]
    letters = rows_down[86:113, 36:222, :3].copy()
    rows_down[84:182, 14:242, :3] = .75
    rows_down[138:165, 36:222, :3] = letters


caliper = find_material("Tire_Brake1")
repaint(caliper, "c43_caliper", silver)
for node in caliper.node_tree.nodes:
    if node.type == "BSDF_PRINCIPLED" and not node.inputs["Metallic"].links:
        node.inputs["Metallic"].default_value = .60
        node.inputs["Roughness"].default_value = .34


# matte black rubber
def rubber(pixels):
    grey = np.clip(pixels[..., :3].mean(-1) * .54, .035, .17)
    pixels[..., :3] = grey[..., None] * (.97, 1.02, 1.17)


tread = tires[0].data.materials[0]
repaint(tread, "c43_tire", rubber, 256)
plain(tread, .92)

# ---- the cabin ----

DARK, SILVER, ORANGE = (np.array(c) / 255 for c in ((54, 54, 54), (200, 200, 200), (249, 89, 71)))


def around(low, high, mirrored=True):
    # the parts inside a box
    return lambda box: within(box, low, high, mirrored)


def same(*boxes, both=False):
    # the parts that fill exactly these boxes, on both sides of the car if asked
    want = [*boxes, *((-b[3], b[1], b[2], -b[0], b[4], b[5]) for b in boxes if both)]
    return lambda box: any(np.abs(np.subtract(box, w)).max() < .004 for w in want)


class Stock:
    # the cabin's loose parts. what is taken gets a new material, the rest goes back
    def __init__(self):
        self.items = []
        for obj in [o for o in bpy.data.objects if o.type == "MESH" and any(k in o.name for k in ("D_Body_", "SM_Interior", "ANC_Door_", "ANC_SteeringWheel"))]:
            material = obj.data.materials[0]
            if not any(k in material.name for k in ("Details_MAT1", "Details_INT1")):
                continue
            soup = read(obj)
            label, boxes = parts(soup)
            self.items.append((obj, soup, label, boxes, face_color(soup, material), np.zeros(len(soup.p), bool)))

    def take(self, test, tint=None, where=None):
        # test: which parts. tint: only their faces in this color. where: only faces centered there
        out = [Soup(np.zeros((0, 3, 3)))]
        for _, soup, label, boxes, color, gone in self.items:
            mask = np.isin(label, [l for l, b in boxes.items() if test(b)]) & ~gone
            if tint is not None:
                mask &= np.abs(color - tint).max(1) < .05
            if where is not None and mask.any():
                mask &= where(*soup.center().T)
            gone |= mask
            out.append(soup.pick(mask))
        return out[0].add(*out[1:])

    def left(self):
        soups = [soup.pick(~gone) for _, soup, _, _, _, gone in self.items]
        return soups[0].add(*soups[1:])

    def close(self):
        for obj, soup, _, _, _, gone in self.items:
            if gone.any():
                write(obj, soup.pick(~gone))


def refine(soup, size):
    # splits long edges, so light that is stored on the corners can fade across a big face
    while True:
        edge = np.linalg.norm(np.roll(soup.p, -1, 1) - soup.p, axis=2)
        long = edge.max(1) > size
        if not long.any():
            return soup
        i, first = np.arange(long.sum()), edge.argmax(1)[long]
        halves = []
        for channel in (soup.p[long], soup.n[long], soup.uv[long]):
            a, b, c = (channel[i, (first + k) % 3] for k in range(3))
            halves.append(np.concatenate([np.stack([a, (a + b) / 2, c], 1), np.stack([(a + b) / 2, b, c], 1)]))
        soup = soup.pick(~long).add(Soup(*halves))


def flipped(points):
    return np.array(points) * [-1, 1, 1]


stock = Stock()
fit, seats, gloss, wheel_trim, wheel_glow = [], [], [], [], []

# the front seats: red leather with small holes in the middle panels, matte black shells
seat = stock.take(around((.112, -.262, .395), (.592, .50, 1.245)))
mid, way = seat.center(), seat.n.mean(1)
back = (way[:, 1] > .35) & (mid[:, 1] > .28)
fit.append(cell(seat.pick(back), "shell"))
seat = seat.pick(~back)
mid, way = seat.center(), seat.n.mean(1)
panel = np.abs(np.abs(mid[:, 0]) - .349) < .125
cushion = panel & (way[:, 2] > .5) & (mid[:, 2] < .72)
backrest = panel & (way[:, 1] < -.4) & (mid[:, 2] > .6) & (mid[:, 2] < .99)
seat.uv[:] = 0
seat.uv[cushion] = seat.p[cushion][..., :2] / PORE
seat.uv[backrest] = seat.p[backrest][..., ::2] / PORE
seats.append(seat)
fit.append(cell(stock.take(same((.134, .368, .84, .534, .507, 1.214), (.151, .422, .871, .537, .502, 1.03), (.1, -.252, .368, .185, .357, .534), (.112, -.253, .368, .587, .357, .593), (.119, .081, .368, .155, .357, .534), both=True)), "shell"))
# the rear seats
bench = stock.take(lambda box: True, None, lambda x, y, z: (np.abs(x) < .53) & (y > .49) & (y < 1.30) & (z > .38) & (z < 1.16))
bench.uv[:] = 0
seats.append(bench)

# the console: piano black where the carbon was, without the clock (its knob, then its ring and the
# frame's two bows around it), outlined in silver and light
fascia = mesh("SM_Interior", "Carbon1")
gloss.append(read(fascia))
bpy.data.objects.remove(fascia)
stock.take(same((-.018, -.449, .719, .018, -.43, .749), (-.0214, -.4542, .719, .0214, -.4279, .7502), (-.0185, -.437, .7141, .0185, -.4279, .7267), (-.016, -.4492, .741, .016, -.4436, .7502)))
edge = np.array([(.110, -.579, .902), (.134, -.577, .895), (.149, -.571, .887), (.159, -.563, .876), (.163, -.553, .862), (.162, -.540, .846), (.147, -.488, .778), (.126, -.426, .692), (.120, -.405, .674), (.115, -.382, .664), (.110, -.354, .661), (.100, -.278, .663), (.086, -.106, .672)])
for side in (np.array, flipped):
    fit.append(cell(tube(side(edge + [0, .001, .001]), .0022, 6), "satin"))
    glow.append(lit(tube(side(edge[3:] + [.0045, 0, -.001]), .0021, 5), "blue", LINE))
    # and a line along the armrest's foot
    glow.append(lit(tube(side([(.1015, -.095, .692), (.1015, .07, .690), (.1015, .235, .688)]), .0018, 5), "blue", LINE))


# the doors: black above, brushed metal around the speaker, red leather below
def off_speaker(x, y, z):
    return np.hypot(y + .44, z - .858) > .072


def door_middle(x, y, z):
    return (z > .56) & (z < .875) & (np.abs(x) < .72) & (y > -.70) & (y < .36) & off_speaker(x, y, z)


R_CARD = (-.755, -.644, .466, -.631, .377, .966)    # one loose part on this side
fit.append(brush(stock.take(same((.666, -.635, .818, .684, -.214, .95), both=True))))
gloss.append(stock.take(same((.623, -.44, .695, .687, -.317, .799), both=True)))
# the armrest's top holds the window switches
arms = stock.take(around((.60, -.66, .42), (.76, .42, 1.03)), DARK, lambda x, y, z: (np.abs(x) < .688) & (y > -.445) & (y < -.31) & (z > .69) & (z < .80))
level = np.abs(arms.n.mean(1)[:, 2]) > .4
gloss.append(arms.pick(level))
bowls = refine(stock.take(same((.688, -.348, .737, .726, -.166, .798), both=True)), .03)
glow.append(pool(bowls, *(((s * .702, -.262, .800), (s * .702, -.248, .800)) for s in SIDES), reach=.072))
pockets = stock.take(same((.722, -.554, .466, .739, -.114, .611))).add(stock.take(same(R_CARD), None, lambda x, y, z: (x < -.718) & (z < .615) & (y > -.56) & (y < -.10)))
glow.append(pool(refine(pockets, .06), *(((s * .724, -.36, .613), (s * .724, -.29, .613)) for s in SIDES), reach=.17))
for side in (np.array, flipped):
    glow.append(lit(tube(side([(.692, -.335, .797), (.693, -.255, .799), (.692, -.180, .797)]), .0020, 5), "blue", LINE))
    glow.append(lit(tube(side([(.720, -.545, .610), (.720, -.33, .612), (.720, -.12, .610)]), .0024, 5), "blue", LINE))
card = arms.pick(~level).add(stock.take(around((.60, -.66, .42), (.76, .42, 1.03)), DARK, door_middle))
# straight edges: black ahead of the pull, behind the speaker and under the armrest
card, black_card = clip(card, 1, -.47, True), clip(card, 1, -.47, False)
card, under = clip(card, 2, .66, True), clip(card, 2, .66, False)
front, card = clip(card, 1, -.36, False), clip(card, 1, -.36, True)
front, behind = clip(front, 2, .80, False), clip(front, 2, .80, True)
card = card.add(front)
card.uv[:] = 0
seats.append(card)
fit.append(cell(black_card.add(under, behind), "leather"))
fit.append(cell(stock.take(around((.60, -.68, .46), (.76, .39, .97)), ORANGE, off_speaker), "leather"))
fit.append(cell(stock.take(same(R_CARD), ORANGE), "leather"))

# the passenger's dash: a brushed strip
fit.append(brush(stock.take(same((-.507, -.676, .639, .549, -.104, 1.046)), SILVER, lambda x, y, z: x < -.1)))


def turbine(center, normal, radius, depth, stands=False, housed=True):
    # a round vent. looking along its axis: a glowing well, twelve slanted blades and an oval hub
    normal = np.array(normal, float) / np.linalg.norm(normal)
    at = basis(np.array(center) + normal * (depth if stands else 0), np.cross((0, 0, 1), normal), (0, 0, 1))
    circle = np.arange(24) / 24 * 2 * math.pi
    ring = lambda r, d, squash=1.0: np.stack([r * np.cos(circle), r * squash * np.sin(circle), np.full(24, d)], 1)
    facing = lambda t: Soup(np.where((np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])[:, 2] < 0)[:, None, None], t[:, ::-1], t))
    well = facing(np.concatenate([rows([ring(radius, -.001), ring(radius * .97, -depth * .9), ring(radius * .55, -depth)], True), fan(ring(radius * .55, -depth))]))
    glow.append(lit(well, "blue", lambda p: np.where(p[..., 2] > -depth * .5, .16, .08 + .40 * np.clip(np.hypot(p[..., 0], p[..., 1]) / radius, 0, 1) ** 2)).moved(at))
    blades, tips = [], []
    near, far, thin, front, rear = radius * .24, radius * .975, .0011, -.0025, -depth * .75
    for i in range(12):
        spot = lambda r, turn, d: (r * math.cos(i * math.pi / 6 + turn), r * math.sin(i * math.pi / 6 + turn), d)
        blades += [[spot(near, 0, front), spot(far, 0, front), spot(far, .27, rear)], [spot(near, 0, front), spot(far, .27, rear), spot(near, .27, rear)]]
        a, b, c, d = (spot(r, w / r, front + .0003) for r, w in ((near, -thin), (far, -thin), (far, thin), (near, thin)))
        tips += [[a, b, c], [a, c, d]]
    fit.append(cell(facing(np.array(blades)), "leather").moved(at))
    fit.append(cell(facing(np.array(tips)), "smoke").moved(at))
    fit.append(cell(facing(rows([ring(radius * .40, -.004, .74), ring(radius * .40, .0004, .74), ring(radius * .33, .0010, .70)], True)), "chrome").moved(at))
    fit.append(cell(facing(np.concatenate([rows([ring(radius * .33, .0010, .70), ring(radius * .22, .0016, .70)], True), fan(ring(radius * .22, .0016, .70))])), "leather").moved(at))
    if stands:
        fit.append(cell(facing(rows([ring(radius * 1.13, -depth - .004), ring(radius * 1.12, -.0006), ring(radius * 1.06, .0008), ring(radius, -.0005)], True)), "chrome").moved(at))
    if not housed:
        fit.append(cell(Soup(outward(rows([ring(radius * 1.03, -.002), ring(radius * 1.02, -depth), ring(radius * .4, -depth - .001)], True))), "leather").moved(at))


# the old vents' fins go, their chrome rings stay
rings = same((-.044, -.551, .828, .044, -.503, .888), (-.042, -.567, .833, .041, -.499, .906), (-.036, -.535, .84, .036, -.499, .904), (-.038, -.535, .839, .038, -.499, .906),
             (.06, -.552, .827, .146, -.512, .887), (.064, -.572, .83, .146, -.508, .903), (.069, -.544, .838, .141, -.508, .902), (.067, -.545, .836, .143, -.508, .903),
             (.541, -.571, .905, .624, -.558, .945), (.544, -.565, .873, .621, -.552, .943), (-.624, -.571, .864, -.541, -.551, .945), both=True)
places = [around((-.05, -.63, .815), (.05, -.49, .915), False), around((.055, -.63, .815), (.152, -.49, .915)), around((.538, -.63, .86), (.628, -.52, .95))]
stock.take(lambda box: not rings(box) and any(place_(box) for place_ in places))
turbine((0, -.5175, .8720), (0, .88, .47), .0365, .026)
for s in SIDES:
    turbine((s * .105, -.5270, .8690), (s * .08, .874, .478), .0365, .026)
    turbine((s * .5825, -.5580, .9070), (0, .985, .17), .0365, .026, housed=False)

# the rear console: black, two more vents, a small silver socket between them and a line of light
tail_end = stock.take(same((-.097, .251, .423, .097, .318, .65), (0, .254, .65, .097, .318, .717), (-.097, .254, .65, 0, .318, .717)))
gloss.append(tail_end)
tail_skin = Skin(tail_end)
for s in SIDES:
    turbine(*tail_skin.cast((s * .0475, .8, .597), (0, -1, 0)), .034, .013, True)
spot = tail_skin.cast((0, .8, .553), (0, -1, 0))[0]
turn = np.arange(16) / 16 * 2 * math.pi
fit.append(cell(tube(np.stack([spot[0] + .011 * np.cos(turn), np.full(16, spot[1] + .002), spot[2] + .011 * np.sin(turn)], 1), .0022, 5, True, (0, 1, 0)), "satin"))
line = [tail_skin.cast((x, .8, .528), (0, -1, 0)) for x in np.linspace(-.075, .075, 5)]
glow.append(lit(tube([p + n * .001 for p, n in line], .0020, 5), "blue", LINE))

# the front footwells, lit from under the dash
FOOTLIGHTS = [((s * .34, -.68, .66), (s * .42, -.68, .66)) for s in SIDES]


floor = refine(stock.take(same((.091, -.748, .374, .609, .428, .374), both=True)), .10)
ahead = floor.center()[:, 1] < -.2
fit.append(cell(floor.pick(~ahead), "suede"))
wells = refine(stock.take(same((-.735, -.927, .374, .695, 1.304, 1.37), (.146, -.927, .374, .626, -.547, .705), (.09, -.927, .374, .19, .578, .705), both=True), None,
                          lambda x, y, z: (np.abs(x) > .09) & (np.abs(x) < .68) & (y > -.93) & (y < -.32) & (z > .36) & (z < .70)), .10)
glow.append(pool(floor.pick(ahead).add(wells), *FOOTLIGHTS, reach=.40))
# mats with a light grey border, and the footrest left of the brake: brushed steel with rubber studs
outline = rounded([(.170, -.25), (.600, -.25), (.595, -.70), (.175, -.70)], 2)
v, f = fill(outline, [], .08)
carpet = Soup(np.insert(v[f], 2, .3795, 2))
carpet = carpet if carpet.n[..., 2].mean() > 0 else Soup(carpet.p[:, ::-1])
glow.append(pool(carpet.both(), *FOOTLIGHTS, reach=.40))
fit.append(cell(tube(np.insert(outline, 2, .3800, 1), .0045, 5, True).both(), "stitch"))
rest = basis((.548, -.790, .505), (-1, 0, 0), (0, -.080, .155))
fit.append(brush(slab(rounded([(-.036, -.082), (.036, -.082), (.036, .082), (-.036, .082)], 2), 2, 0, .008), 0).moved(rest))
for y in np.linspace(-.060, .036, 5):
    for x in (-.0165, .0165):
        fit.append(cell(slab(rounded([(x - .012, y - .004), (x + .012, y - .004), (x + .012, y + .004), (x - .012, y + .004)], 1), 2, .005, .005), "dark").moved(rest))
fit.append(cell(words("AMG", .011, stretch=1.7, slant=.2, depth=.0008), "dark").moved(rest @ np.array(Matrix.Translation((0, .058, .004)))))

# the steering wheel: black leather above and below, suede where the hands go, brushed metal spokes
grip = stock.take(same((.156, -.486, .774, .337, -.36, 1.059), (.351, -.486, .774, .532, -.36, 1.059), (.158, -.402, .726, .295, -.344, .866), (.393, -.399, .726, .526, -.344, .866)))
wheel_trim.append(cell(clip(grip, 2, .965, True).add(clip(grip, 2, .805, False)), "leather"))
wheel_trim.append(cell(clip(clip(grip, 2, .805, True), 2, .965, False), "suede"))
# the red mark at the top becomes plain leather
wheel_trim.append(cell(stock.take(around((.335, -.50, 1.02), (.355, -.44, 1.065), False)), "leather"))
wheel_trim.append(cell(stock.take(around((.18, -.46, .72), (.51, -.34, .95), False), SILVER), "satin"))
fit.append(cell(stock.take(same((.159, -.524, .839, .294, -.45, .918), (.394, -.524, .839, .529, -.45, .918), (.159, -.524, .839, .289, -.45, .911), (.399, -.524, .839, .529, -.45, .911))), "satin"))
# the amg drive unit: a round dial on the right, two small screens on the left
AWAY, UP = np.array([0, .957, .29]), np.array([0, -.29, .957])
dial = basis(np.array([.2630, -.3795, .8265]) + AWAY * .003, (-1, 0, 0), UP)
turn = np.arange(24) / 24 * 2 * math.pi
disc = lambda r, d: np.stack([r * np.cos(turn), r * np.sin(turn), np.full(24, d)], 1)
wheel_trim.append(cell(Soup(outward(rows([disc(.0185, -.010), disc(.0185, .002), disc(.0172, .0032), disc(.0158, .0024), disc(.0158, -.010)], True))), "satin").moved(dial))
wheel_trim.append(cell(Soup(fan(disc(.0159, .0020))), "void").moved(dial))
wheel_glow.append(lit(words("S+", .0125, stretch=.95, depth=0), "red", .9).moved(dial @ np.array(Matrix.Translation((0, -.0062, .0026)))))
wheel_glow.append(lit(tube(disc(.0146, .0024), .0005, 4, True), "ice", .55).moved(dial))
for lift, sign in ((.0095, "M"), (-.0095, "ESP")):
    key = basis(np.array([.4310, -.3835, .8230]) + AWAY * .004 + UP * lift, (-1, 0, 0), UP)
    frame = rounded([(-.0155, -.0085), (.0155, -.0085), (.0155, .0085), (-.0155, .0085)], 2)
    wheel_trim.append(cell(slab(frame, 2, -.003, .010), "satin").moved(key))
    wheel_trim.append(cell(slab(frame * [.90, .82], 2, .0018, .0012), "void").moved(key))
    wheel_glow.append(lit(words(sign, .0062, stretch=1.2, depth=0), "ice", .8).moved(key @ np.array(Matrix.Translation((0, -.0010, .0028)))))
    wheel_glow.append(lit(slab([(-.009, -.0046), (.009, -.0046), (.009, -.0038), (-.009, -.0038)], 2, .0026, .0004), "ice", .5).moved(key))

# light grey seams: along the dash's edge, the tops of the doors and the armrest's two lids
cabin = Skin(stock.left())


def seam(path, toward):
    # a row of stitches on what lies beyond a path
    hits = [cabin.cast(p, toward) for p in resample(path, .012, False)]
    tris = []
    for start, end in zip(hits, hits[1:]):
        if start is None or end is None or np.linalg.norm(end[0] - start[0]) > .02:
            continue
        along = end[0] - start[0]
        wide = np.cross(start[1], along)
        wide *= .0007 / np.linalg.norm(wide)
        a, b = start[0] + along * .15 + start[1] * .0007, end[0] - along * .15 + end[1] * .0007
        tris += [[a - wide, b - wide, b + wide], [a - wide, b + wide, a + wide]]
    return cell(Soup(np.array(tris)), "stitch")


BELOW = (0, 0, -1)
for start, end in ((-.572, -.19), (.19, .572)):
    edge = []
    for x in np.linspace(start, end, 30):
        # the first flat spot, coming from the seats
        tops = (cabin.cast((x, y, 1.15), BELOW) for y in np.arange(-.45, -.80, -.004))
        edge += [top[0] for top in tops if top and top[1][2] > .8 and top[0][2] > .93][:1]
    fit.append(seam([(x, y - .014, 1.15) for x, y, _ in edge], BELOW))
for s in SIDES:
    fit.append(seam([(s * .5, -.44, .966), (s * .5, -.1, .976), (s * .5, .34, .986)], (s, 0, 0)))
    fit.append(seam([(s * .078, -.09, .85), (s * .078, .27, .85)], BELOW))

stock.close()
place("c43:SM_Cabin_0000_MAT_Trim_0", fit[0].add(*fit[1:]), "trim")
place("c43:SM_Cabin_0000_MAT_Piano_0", gloss[0].add(*gloss[1:]), "piano")
place("c43:SM_Cabin_0000_MAT_Ambient_0", glow[0].add(*glow[1:]), "glow")
place("c43:SM_Interior_0000_MAT_Seat_Leather_0", seats[0].add(*seats[1:]), "seat")
hub = next(o for o in bpy.data.objects if o.type == "EMPTY" and "ANC_SteeringWheel_05" in o.name)
place("c43:ANC_SteeringWheel_05_MAT_Trim_0", wheel_trim[0].add(*wheel_trim[1:]), "trim", hub)
place("c43:ANC_SteeringWheel_05_MAT_Ambient_0", wheel_glow[0].add(*wheel_glow[1:]), "glow", hub)


def stitching(pixels):
    # light grey where it was red: the seams are the picture's top rows
    top = pixels[-32:]
    warm = (top[..., 0] > .25) & (top[..., 0] > 1.5 * top[..., 1])
    top[~warm, :3] *= .5
    top[warm, :3] = np.clip(top[warm, 0] * .72 + .15, 0, .80)[:, None]


repaint(find_material("Details_INT1"), "c43_cabin", stitching)


def cabin_surface(material, name):
    # the pictures' greys are silver, the rest black leather and plastic. as mirrors both would only show the dark room
    node = picture(material)
    color = pixels_of(node.image)[::4, ::4, :3]
    silver = (color.min(-1) > .42) & (np.ptp(color, -1) < .12)
    orm = np.where(silver[..., None], (1, .30, .5), (1, .58, 0))
    plain(material, 1, 1)
    tree = material.node_tree
    bsdf = next(n for n in tree.nodes if n.type == "BSDF_PRINCIPLED")
    parted = tree.nodes.new("ShaderNodeSeparateColor")
    tree.links.new(texture(material, name, orm, "Non-Color").outputs[0], parted.inputs[0])
    tree.links.new(parted.outputs[1], bsdf.inputs["Roughness"])
    tree.links.new(parted.outputs[2], bsdf.inputs["Metallic"])


def darker(pixels):
    # the leather's dark grey, a shade blacker
    grey = np.abs(pixels[..., :3] - DARK).max(-1) < .05
    pixels[grey, :3] *= .55


repaint(find_material("Details_MAT1"), "c43_black", darker)
cabin_surface(find_material("Details_MAT1"), "c43_black_orm")
cabin_surface(find_material("Details_INT1"), "c43_cabin_orm")

# ---- finish ----

paint_material = next(m for m in bpy.data.materials if "C63_Base_004" in m.name)
bsdf = paint_material.node_tree.nodes["Principled BSDF"]
# graphite: nearly black, with just enough metal in it to catch the light
bsdf.inputs["Base Color"].default_value = (.0194, .0222, .0273, 1)
bsdf.inputs["Metallic"].default_value = .78
bsdf.inputs["Roughness"].default_value = .28
bsdf.inputs["Coat Weight"].default_value = 1.0
bsdf.inputs["Coat Roughness"].default_value = .03
paint_material.name = "c43MAT_Paint_Graphite"

place("c43:SM_Trim_0000_MAT_Trim_0", trim[0].add(*trim[1:]), "trim")
place("c43:SM_BlackKit_0000_MAT_Gloss_Black_0", black[0].add(*black[1:]), "black")
place("c43:SM_FrontLip_0000_MAT_Spoiler_0", splitter[0].add(*splitter[1:]), "spoiler")
place("c43:SM_Lamps_0000_MAT_Ambient_0", beams[0].add(*beams[1:]), "glow")
for name in LAMPS:
    place(f"c43:SM_{MATS[name].name[7:]}_0000_MAT_0", own[name][0].add(*own[name][1:]), name)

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
