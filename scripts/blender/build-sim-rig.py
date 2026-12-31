# builds the sim rig next to the desk from scratch, from photos of the real one
# (an armoury strix lrs16-bs04 with a moza base, es wheel and sr-p lite pedals).
#
#   blender -b -P scripts/blender/build-sim-rig.py -- --out models-src/models/SimRig/sim_rig.glb
#
# the t-slot frame on four plate feet with round rubber levellers, two leaning
# posts with their gussets and hole rows, the crossbar with the tilting wheel
# plate and a compact flush vr headset tray atop the right upright, the slotted
# pedal deck, the moza direct-drive wheelbase solidly coupled via machined shaft
# and quick-release collar to its upgraded es wheel, two perforated pedals with
# their dampers, and the winged halo bucket seat: sculpted satin composite shell,
# matte alcantara-weave quilted and stitched pads, tall bevelled harness cutouts,
# split thigh cushion, deep side bolsters, slotted brackets, slider rails.
#
# parts, named for SimRig.ts: sim-rig (frame, seat, wheelbase, pedals) and the
# empty SimWheelRim at the wheel's centre with sim-wheel under it: turning the
# empty about its own x turns the wheel. materials are plain colours, lit in the
# room by the car's lights, with the ambient occlusion baked into the vertex
# colours. the seat's fabric is the one with textures, a small tiling weave.
#
# meters. x runs forward (the driver looks at +x), z up from the floor, the
# side toward the room (the driver's right) is -y. --preview renders a few
# views next to the glb instead of only writing it
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
out_path = argv[argv.index("--out") + 1] if "--out" in argv else "models-src/models/SimRig/sim_rig.glb"
preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None


def srgb(hex_value):
    channels = [((hex_value >> shift) & 255) / 255 for shift in (16, 8, 0)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


# colour, roughness, metalness, glow
COLORS = {
    "rig-fabric": (srgb(0x1a1b1f), 0.84, 0.0, 0),
    "rig-frame": (srgb(0x17181c), 0.42, 0.48, 0),
    "rig-slot": (srgb(0x050506), 0.82, 0.0, 0),
    "rig-shell": (srgb(0x141519), 0.38, 0.06, 0),
    "rig-gloss": (srgb(0x0d0e11), 0.18, 0.08, 0),
    "rig-cover": (srgb(0x2d2f34), 0.48, 0.35, 0),
    "rig-rubber": (srgb(0x121315), 0.74, 0.0, 0),
    "rig-leather": (srgb(0x151619), 0.62, 0.0, 0),
    "rig-thread": (srgb(0x4f535b), 0.82, 0.0, 0),
    "rig-bolt": (srgb(0x3a3d43), 0.34, 0.82, 0),
    "rig-silver": (srgb(0xc4c8cf), 0.24, 0.92, 0),
    "rig-qr-red": (srgb(0xc82428), 0.30, 0.65, 0),
    "rig-white": (srgb(0xf2f4f7), 0.42, 0.0, 0),
    "rig-blue": (srgb(0x3ca8ff), 0.32, 0.0, 2.2),
}
# one repeat of the fabric's weave
WEAVE = 0.0085

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def weave_images():
    """matte alcantara-weave sport bucket fabric: fine micro-diamonds + subtle grain"""
    size, repeats = 256, 4
    v, u = np.mgrid[0:size, 0:size] / size * repeats
    a, b = (u + v) % 1 - 0.5, (u - v) % 1 - 0.5
    height = np.clip(1 - 2.15 * np.maximum(abs(a), abs(b)), 0, 1) ** 0.65
    height += 0.14 * np.sin(u * math.tau * 6) * np.sin(v * math.tau * 6)
    rng = np.random.default_rng(42)
    grain = rng.normal(0.0, 0.04, size=(size, size))
    height = np.clip(height + grain, 0.0, 1.0)
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 1.4
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 1.4
    length = np.sqrt(dx * dx + dy * dy + 1)
    normal = np.stack([0.5 - dx / length / 2, 0.5 - dy / length / 2, 0.5 + 0.5 / length, np.ones_like(dx)], -1)
    tone = 0.082 + 0.036 * np.clip(height, 0, 1)
    color = np.stack([tone, tone * 1.01, tone * 1.05, np.ones_like(dx)], -1)
    scratch_dir = os.path.dirname(os.path.abspath(out_path))
    os.makedirs(scratch_dir, exist_ok=True)
    images = []
    for name, pixels, space in (("weave", color, "sRGB"), ("weave-normal", normal, "Non-Color")):
        image = bpy.data.images.new(name, size, size)
        image.colorspace_settings.name = space
        image.pixels = pixels.astype(np.float32).ravel()
        image.filepath_raw = os.path.join(scratch_dir, f".tmp-rig-{name}.png")
        image.file_format = "PNG"
        image.save()
        image.pack()
        if os.path.exists(image.filepath_raw):
            os.remove(image.filepath_raw)
        images.append(image)
    return images


def material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    color, roughness, metalness, glow = COLORS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metalness
    if glow:
        bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = glow
    if name == "rig-fabric":
        weave, bumps = (nodes.new("ShaderNodeTexImage") for _ in range(2))
        weave.image, bumps.image = weave_images()
        links.new(weave.outputs["Color"], bsdf.inputs["Base Color"])
        turn = nodes.new("ShaderNodeNormalMap")
        links.new(bumps.outputs["Color"], turn.inputs["Color"])
        links.new(turn.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


rig_parts = []
wheel_parts = []


def harden(obj, angle):
    """smooth shading, broken where faces meet at more than angle"""
    obj.data.set_sharp_from_angle(angle=math.radians(angle))


def add(name, bm, mat, into, matrix=None, hard=38):
    """a closed bmesh becomes a part: moved into place, faces turned outward"""
    if matrix is not None:
        bm.transform(matrix)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        face.smooth = True
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="uv")
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(material(mat))
    into.append(obj)
    harden(obj, hard)
    return obj


def box(sx, sy, sz, bevel=0.0, segments=1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments, affect="EDGES", profile=0.5)
    return bm


def prism(points, z0, z1):
    """a closed outline in xy extruded from z0 to z1"""
    bm = bmesh.new()
    bottom = [bm.verts.new((x, y, z0)) for x, y in points]
    top = [bm.verts.new((x, y, z1)) for x, y in points]
    bm.faces.new(bottom[::-1])
    bm.faces.new(top)
    for i in range(len(points)):
        j = (i + 1) % len(points)
        bm.faces.new((bottom[i], bottom[j], top[j], top[i]))
    return bm


def cylinder(r, h, segments, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=segments, radius1=r, radius2=r if r2 is None else r2, depth=h)
    return bm


def lathe(profile, segments):
    """(radius, z) rows turned about z, closed over at both ends"""
    bm = bmesh.new()
    rows = [[bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (i * math.tau / segments for i in range(segments))] for r, z in profile]
    for a, b in zip(rows, rows[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    return bm


def ring(r_out, r_in, h, segments):
    """a flat washer about z"""
    bm = bmesh.new()
    rows = []
    for r, z in ((r_out, -h / 2), (r_out, h / 2), (r_in, h / 2), (r_in, -h / 2)):
        rows.append([bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (i * math.tau / segments for i in range(segments))])
    for a, b in zip(rows, rows[1:] + rows[:1]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((a[i], a[j], b[j], b[i]))
    return bm


def at(x, y, z, rx=0.0, ry=0.0, rz=0.0):
    turn = Matrix.Rotation(math.radians(rz), 4, "Z") @ Matrix.Rotation(math.radians(ry), 4, "Y") @ Matrix.Rotation(math.radians(rx), 4, "X")
    return Matrix.Translation((x, y, z)) @ turn


def bar(name, a, b, sy, sz, mat, into=rig_parts, bevel=0.0):
    """a box from a to b in the xz plane or along y, its section sy by sz"""
    a, b = Vector(a), Vector(b)
    along = (b - a).normalized()
    side = Vector((0, 1, 0)) if abs(along.y) < 0.9 else Vector((1, 0, 0))
    up = along.cross(side).normalized()
    side = up.cross(along).normalized()
    turn = Matrix((along, side, up)).transposed().to_4x4()
    return add(name, box((b - a).length, sy, sz, bevel), mat, into, Matrix.Translation((a + b) / 2) @ turn)


def tube(name, points, r, mat, into=rig_parts, sides=8, closed=False, shape=None):
    """a round bar through points. shape(i, angle) scales its section"""
    points = [Vector(p) for p in points]
    bm = bmesh.new()
    rows = []
    n = len(points)
    normal = None
    for i, p in enumerate(points):
        before = points[i - 1] if i or closed else p
        after = points[(i + 1) % n] if i < n - 1 or closed else p
        along = (after - before).normalized()
        if normal is None:
            normal = along.orthogonal().normalized()
        normal = (normal - along * normal.dot(along)).normalized()
        other = along.cross(normal)
        row = []
        for k in range(sides):
            a = k * math.tau / sides
            row.append(bm.verts.new(p + (normal * math.cos(a) + other * math.sin(a)) * r * (shape(i, a) if shape else 1)))
        rows.append(row)
    pairs = list(zip(rows, rows[1:])) + ([(rows[-1], rows[0])] if closed else [])
    for a, b in pairs:
        for k in range(sides):
            j = (k + 1) % sides
            bm.faces.new((a[k], a[j], b[j], b[k]))
    if not closed:
        bm.faces.new(rows[0][::-1])
        bm.faces.new(rows[-1])
    return add(name, bm, mat, into)


def from_curve(name, curve, mat, into, matrix):
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(obj)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    return add(name, bm, mat, into, matrix)


def text(name, body, size, depth, mat, into, matrix):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.size = size
    curve.extrude = depth
    curve.resolution_u = 2
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    return from_curve(name, curve, mat, into, matrix)


def sheet(name, outline, holes, thick, mat, into, matrix, bevel=0.0):
    """sheet metal in xy, cut with real holes, its middle at z = 0"""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.extrude = max(1e-5, thick / 2 - bevel)
    curve.bevel_depth = bevel
    curve.bevel_resolution = 0
    curve.offset = -bevel
    for points in [outline, *holes]:
        spline_ = curve.splines.new("POLY")
        spline_.points.add(len(points) - 1)
        for p, (x, y) in zip(spline_.points, points):
            p.co = (x, y, 0, 1)
        spline_.use_cyclic_u = True
    return from_curve(name, curve, mat, into, matrix)


def rounded(points, r, n=4):
    """an outline with its corners rounded"""
    out = []
    count = len(points)
    for i, p in enumerate(points):
        p = Vector(p)
        a, b = Vector(points[i - 1]) - p, Vector(points[(i + 1) % count]) - p
        cut = min(r, a.length * 0.45, b.length * 0.45)
        start, end = p + a.normalized() * cut, p + b.normalized() * cut
        for k in range(n + 1):
            t = k / n
            out.append(tuple(start * (1 - t) ** 2 + p * 2 * t * (1 - t) + end * t * t))
    return out


def rrect(w, h, r, cx=0.0, cy=0.0, n=4):
    return rounded([(cx - w / 2, cy - h / 2), (cx + w / 2, cy - h / 2), (cx + w / 2, cy + h / 2), (cx - w / 2, cy + h / 2)], r, n)


def circle(r, cx=0.0, cy=0.0, n=10):
    return [(cx + r * math.cos(i * math.tau / n), cy + r * math.sin(i * math.tau / n)) for i in range(n)]


def slot(l, w, cx=0.0, cy=0.0, turned=False):
    """a round ended slot, long in x (or in y when turned)"""
    half, r = l / 2 - w / 2, w / 2
    points = [(half + r * math.cos(a), r * math.sin(a)) for a in (math.radians(-90 + k * 36) for k in range(6))]
    points += [(-x, -y) for x, y in points]
    return [(cx + (-y if turned else x), cy + (x if turned else y)) for x, y in points]


def bolt(matrix, r=0.0065, into=rig_parts, mat="rig-bolt"):
    """a button head with its hex socket, sitting on z = 0"""
    h = r * 0.62
    add("bolt", lathe([(r, 0), (r, h * 0.45), (r * 0.82, h * 0.85), (r * 0.5, h)], 12), mat, into, matrix)
    add("socket", cylinder(r * 0.42, 0.0004, 6), "rig-slot", into, matrix @ Matrix.Translation((0, 0, h + 0.0001)))


def spline(stations, t):
    """catmull rom through rows of numbers, t from 0 to len - 1"""
    i = min(int(t), len(stations) - 2)
    f = t - i
    p0, p1, p2, p3 = (stations[max(0, min(len(stations) - 1, i + k))] for k in (-1, 0, 1, 2))
    return [
        0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f**3)
        for a, b, c, d in zip(p0, p1, p2, p3)
    ]


def through(points, n):
    return [spline(points, i * (len(points) - 1) / n) for i in range(n + 1)]


def window(t, a, b, soft):
    """1 between a and b, easing to 0 over soft"""
    f = max(0.0, min(1.0, (t - a) / soft, (b - t) / soft))
    return f * f * (3 - 2 * f)


# an outline's xy become the part's yz, and its xz
ALONG_X = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
ALONG_Y = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))

# ---- frame: 40x80 t-slot rails, two slots in each side and one on top
RAIL_Y, RAIL_Z0, RAIL_Z1 = 0.25, 0.055, 0.135
RAIL_Z = (RAIL_Z0 + RAIL_Z1) / 2
REAR, FRONT = -0.72, 0.70


def slotted(width, height, side_slots, top_slots):
    """a t-slot profile in yz as an outline: each slot opens out behind its
    lips, and thin grooves run beside it"""
    w, h = width / 2, height / 2

    def edge(start, end, inward, slots):
        start, end, inward = Vector(start), Vector(end), Vector(inward)
        along = (end - start).normalized()
        out = [start]
        for s in slots:
            c = start.lerp(end, s)
            half = [(-0.0085, 0), (-0.0078, 0.0008), (-0.0070, 0), (-0.0042, 0), (-0.0042, 0.0022), (-0.0078, 0.0024), (-0.0050, 0.0085)]
            out += [c + along * a + inward * d for a, d in half]
            out += [c - along * a + inward * d for a, d in reversed(half)]
        return out

    points = edge((-w, -h), (w, -h), (0, 1), [])
    points += edge((w, -h), (w, h), (-1, 0), side_slots)
    points += edge((w, h), (-w, h), (0, -1), top_slots)
    points += edge((-w, h), (-w, -h), (1, 0), side_slots)
    return rounded([tuple(p) for p in points], 0.0004, 1)


def rail(name, x0, x1, width, height, side_slots, top_slots, matrix):
    # cut into lengths, so the occlusion has somewhere to change
    steps = max(1, round((x1 - x0) / 0.09))
    outline = slotted(width, height, side_slots, top_slots)
    bm = bmesh.new()
    rows = [[bm.verts.new((x0 + (x1 - x0) * i / steps, py, pz)) for py, pz in outline] for i in range(steps + 1)]
    for a, b in zip(rows, rows[1:]):
        for k in range(len(outline)):
            j = (k + 1) % len(outline)
            bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    add(name, bm, "rig-frame", rig_parts, matrix)


INNER = RAIL_Y * 2 - 0.04
for side in (-1, 1):
    y = side * RAIL_Y
    rail("rail", REAR, FRONT, 0.04, RAIL_Z1 - RAIL_Z0, (0.25, 0.75), (0.5,), at(0, y, RAIL_Z))
    for x in (REAR - 0.002, FRONT + 0.002):
        add("cap", box(0.006, 0.042, RAIL_Z1 - RAIL_Z0 + 0.002, 0.0018, 2), "rig-rubber", rig_parts, at(x, y, RAIL_Z))
    # plate feet: bolted to the rail, folded out over a round rubber leveller
    for x, lean in ((REAR + 0.095, -1), (FRONT - 0.095, 1)):
        out = y + side * 0.0225
        plate = rounded([(-0.095, 0.026), (0.070, 0.026), (0.070, 0.050), (0.040, 0.112), (-0.050, 0.112), (-0.095, 0.050)], 0.006)
        plate = [(lean * -px, pz) for px, pz in plate]
        sheet("foot", plate, [], 0.005, "rig-frame", rig_parts, Matrix.Translation((x, out, 0)) @ ALONG_Y, 0.0008)
        flange = rounded([(-0.095, 0), (0.070, 0), (0.058, 0.052), (-0.083, 0.052)], 0.006)
        flange = [(lean * -px, side * py) for px, py in flange]
        sheet("foot-flange", flange, [], 0.005, "rig-frame", rig_parts, at(x, out - side * 0.0025, 0.0275), 0.0008)
        for px in (-0.030, 0.022):
            bolt(at(x - lean * px, out + side * 0.0025, 0.092, rx=-side * 90))
        lx, ly = x + lean * 0.012, out + side * 0.027
        add("leveller", lathe([(0.0195, 0.0), (0.0225, 0.003), (0.0225, 0.0095), (0.0195, 0.0125), (0.0110, 0.0145), (0.0095, 0.018)], 24), "rig-rubber", rig_parts, at(lx, ly, 0))
        add("leveller-stem", cylinder(0.0042, 0.034, 10), "rig-silver", rig_parts, at(lx, ly, 0.033))
        for z in (0.0225, 0.0335):
            add("leveller-nut", cylinder(0.0085, 0.006, 6), "rig-bolt", rig_parts, at(lx, ly, z))

# the cross members behind and under the seat, and the end plate in front
for x in (REAR + 0.03, -0.33, 0.06):
    rail("cross", -INNER / 2, INNER / 2, 0.04, 0.04, (0.5,), (0.5,), at(x, 0, 0.095, rz=90))
    for side in (-1, 1):
        add("corner", prism([(0, 0), (0.03, 0), (0, 0.03)], -0.009, 0.009), "rig-frame", rig_parts, Matrix.Translation((x + 0.020, side * INNER / 2, 0.095)) @ Matrix.Diagonal((1, -side, 1, 1)))
        bolt(at(x + 0.012, side * (INNER / 2 - 0.018), 0.1155), 0.005)
add("front-plate", box(0.010, RAIL_Y * 2 + 0.044, 0.098, 0.003, 2), "rig-frame", rig_parts, at(FRONT + 0.010, 0, 0.092))
for side in (-1, 1):
    add("front-corner", box(0.026, 0.004, 0.098, 0.001), "rig-frame", rig_parts, at(FRONT - 0.002, side * (RAIL_Y + 0.0225), 0.092))

# the folded cover along the outer rail, beside the seat
cover = [(-0.015, 0.0), (0.038, 0.0), (0.040, 0.003), (0.004, 0.066), (-0.001, 0.066), (0.033, 0.004), (-0.015, 0.004)]
for side in (-1, 1):
    bm = prism([(side * a, b) for a, b in cover], -0.27, 0.27)
    add("cover", bm, "rig-cover", rig_parts, Matrix.Translation((-0.155, side * 0.25, 0.139)) @ ALONG_X, 25)

# ---- posts, bolted to the outside of the rails, leaning back to the seat
POST_LOW, POST_HIGH = (0.492, 0.050), (0.330, 0.752)
CROSS_AT = 0.80
cross_x = POST_LOW[0] + (POST_HIGH[0] - POST_LOW[0]) * CROSS_AT
cross_z = POST_LOW[1] + (POST_HIGH[1] - POST_LOW[1]) * CROSS_AT
post_along = Vector((POST_HIGH[0] - POST_LOW[0], 0, POST_HIGH[1] - POST_LOW[1])).normalized()
post_across = Vector((post_along.z, 0, -post_along.x))
POST_PITCH = math.degrees(math.atan2(post_along.x, post_along.z))


def on_post(side, along, across, out=0.0):
    p = Vector((POST_LOW[0], 0, POST_LOW[1])) + post_along * along + post_across * across
    return Vector((p.x, side * (RAIL_Y + 0.041 + out), p.z))


POST_LENGTH = (Vector((POST_HIGH[0], 0, POST_HIGH[1])) - Vector((POST_LOW[0], 0, POST_LOW[1]))).length
for side in (-1, 1):
    steps = 8
    for k in range(steps):
        # in lengths for the occlusion, the joints hidden inside
        a, b = on_post(side, POST_LENGTH * k / steps, 0), on_post(side, POST_LENGTH * (k + 1) / steps, 0)
        half_y, half_z = 0.020, 0.031
        if k == 0:
            rows = []
            bm_post = bmesh.new()
        if k == 0:
            rows.append([a + Vector((0, py, 0)) + post_across * pz for py, pz in rrect(half_y * 2, half_z * 2, 0.004, n=3)])
        rows.append([b + Vector((0, py, 0)) + post_across * pz for py, pz in rrect(half_y * 2, half_z * 2, 0.004, n=3)])
    rings = [[bm_post.verts.new(p) for p in row] for row in rows]
    for a, b in zip(rings, rings[1:]):
        for k in range(len(a)):
            j = (k + 1) % len(a)
            bm_post.faces.new((a[k], a[j], b[j], b[k]))
    bm_post.faces.new(rings[0])
    bm_post.faces.new(rings[-1])
    add("post", bm_post, "rig-frame", rig_parts)
    top = on_post(side, POST_LENGTH, 0)
    bar("post-cap", top, top + post_along * 0.006, 0.042, 0.064, "rig-rubber", bevel=0.002)
    # the hole pairs the crossbar can go to, inside and out
    for along in (0.40, 0.445, 0.49, 0.535, 0.625, 0.67):
        for across in (-0.013, 0.013):
            for face in (-1, 1):
                p = on_post(side, along, across, face * 0.0201)
                add("post-hole", cylinder(0.0052, 0.0006, 12), "rig-slot", rig_parts, at(*p, rx=90))
    for across in (-0.013, 0.013):
        bolt(at(*on_post(side, POST_LENGTH * CROSS_AT, across, 0.0205), rx=-side * 90), 0.0085)
    # the gusset at its foot, two bolts in the post and two in the rail
    gusset = rounded([(-0.125, 0.064), (0.075, 0.064), (0.075, 0.126), (0.020, 0.126), (-0.020, 0.205), (-0.074, 0.205), (-0.125, 0.126)], 0.008)
    sheet("gusset", gusset, [slot(0.026, 0.008, -0.098, 0.096)], 0.005, "rig-frame", rig_parts, Matrix.Translation((POST_LOW[0] + 0.018, side * (RAIL_Y + 0.0225), 0)) @ ALONG_Y, 0.0008)
    for px in (0.056, -0.112):
        bolt(at(POST_LOW[0] + 0.018 + px, side * (RAIL_Y + 0.0252), 0.080 if px > 0 else 0.114, rx=-side * 90), 0.006)
    for along in (0.030, 0.075):
        for across in (-0.013, 0.013):
            bolt(at(*on_post(side, along, across, 0.0205), rx=-side * 90), 0.0075)

# the crossbar, its end plates against the posts
bar("crossbar", (cross_x, -RAIL_Y - 0.020, cross_z), (cross_x, RAIL_Y + 0.020, cross_z), 0.045, 0.045, "rig-frame", bevel=0.004)
for side in (-1, 1):
    add("crossbar-end", box(0.062, 0.005, 0.062, 0.0015), "rig-frame", rig_parts, at(cross_x, side * (RAIL_Y + 0.0185), cross_z, ry=POST_PITCH))

# compact low-profile vr headset tray mounted cleanly atop the right upright
# (driver's right = -y in blender, +z in three.js; flush inside post width)
VR_TRAY_X, VR_TRAY_Y, VR_TRAY_Z = 0.352, -0.232, 0.758
sheet("vr-tray", rrect(0.146, 0.132, 0.014), [], 0.005, "rig-frame", rig_parts, at(VR_TRAY_X, VR_TRAY_Y, VR_TRAY_Z), 0.001)
sheet("vr-tray-pad", rrect(0.132, 0.118, 0.010), [], 0.0025, "rig-rubber", rig_parts, at(VR_TRAY_X, VR_TRAY_Y, VR_TRAY_Z + 0.0032), 0.0005)
add("vr-tray-gusset", box(0.044, 0.072, 0.014, 0.002), "rig-frame", rig_parts, at(0.334, -0.266, 0.748))
for bx in (0.320, 0.346):
    bolt(at(bx, -0.286, VR_TRAY_Z + 0.0025), 0.0048)

# ---- wheelbase: a telescoping deck on the crossbar, the tilt bracket with its
# knobs, and the perforated plate the base is bolted to
TILT = 14
WHEEL = Vector((0.150, 0, 0.815))
base_turn = Matrix.Rotation(math.radians(TILT), 4, "Y")
BASE = Matrix.Translation(WHEEL) @ base_turn


def on_base(x, y, z, rx=0.0, ry=0.0, rz=0.0):
    """x back from the wheel along its column, z up from the column"""
    return BASE @ at(x, y, z, rx, ry, rz)


deck_top = cross_z + 0.0225
sheet("deck-plate", rrect(0.150, 0.128, 0.012), [slot(0.070, 0.007, -0.010, y) for y in (-0.042, 0.042)], 0.006, "rig-frame", rig_parts, at(cross_x - 0.022, 0, deck_top + 0.003), 0.0008)
for y in (-0.042, 0.042):
    for x in (-0.028, 0.014):
        bolt(at(cross_x - 0.022 + x, y, deck_top + 0.006), 0.0065)
PLATE_Z = -0.0665
hinge = on_base(0.140, 0, PLATE_Z - 0.018).translation
for side in (-1, 1):
    y = side * 0.052
    # the cheek standing on the deck, with the arc its knob slides in
    foot_z = deck_top + 0.006
    cheek = rounded([(cross_x - 0.095, foot_z), (cross_x + 0.045, foot_z), (cross_x + 0.045, foot_z + 0.014), (hinge.x + 0.032, hinge.z + 0.012), (hinge.x - 0.012, hinge.z + 0.012), (cross_x - 0.095, foot_z + 0.018)], 0.006)
    sheet("tilt-cheek", cheek, [], 0.005, "rig-frame", rig_parts, Matrix.Translation((0, y, 0)) @ ALONG_Y, 0.0008)
    ear = rounded([(0.100, PLATE_Z - 0.003), (0.252, PLATE_Z - 0.003), (0.230, PLATE_Z - 0.030), (0.125, PLATE_Z - 0.034)], 0.007)
    sheet("tilt-ear", ear, [slot(0.032, 0.007, 0.195, PLATE_Z - 0.016)], 0.005, "rig-frame", rig_parts, BASE @ Matrix.Translation((0, side * 0.0465, 0)) @ ALONG_Y, 0.0008)
    # star knobs: a lobed grip on a threaded stud
    for x, z in ((0.140, PLATE_Z - 0.018), (0.195, PLATE_Z - 0.016)):
        lobes = [((0.0135 + 0.0022 * math.cos(6 * a)) * math.cos(a), (0.0135 + 0.0022 * math.cos(6 * a)) * math.sin(a)) for a in (k * math.tau / 36 for k in range(36))]
        sheet("knob-star", lobes, [], 0.012, "rig-rubber", rig_parts, on_base(x, side * 0.069, z, rx=90), 0.0018)
        add("knob-stud", cylinder(0.0045, 0.022, 10), "rig-silver", rig_parts, on_base(x, side * 0.0555, z, rx=90))
        add("knob-cap", cylinder(0.0055, 0.0012, 14), "rig-bolt", rig_parts, on_base(x, side * 0.0755, z, rx=90))

octagon = rounded([(0.095, -0.075), (0.130, -0.118), (0.275, -0.118), (0.305, -0.088), (0.305, 0.088), (0.275, 0.118), (0.130, 0.118), (0.095, 0.075)], 0.008)
holes = []
for side in (-1, 1):
    holes += [slot(0.034, 0.0065, x, side * 0.102) for x in (0.155, 0.205, 0.252)]
    holes += [slot(0.022, 0.0065, 0.292, side * y, True) for y in (0.030, 0.066)]
    holes += [circle(0.0036, x, side * 0.083) for x in (0.135, 0.160, 0.185, 0.235, 0.260)]
sheet("base-plate", octagon, holes, 0.005, "rig-frame", rig_parts, on_base(0, 0, PLATE_Z), 0.0008)

# the moza direct-drive base: chamfered extruded aluminum heatsink, crisp fins,
# bold white MOZA branding, and zero-gap front shaft housing
BODY_X, BODY_L = 0.191, 0.158


def body_outline(w, h, cut, r=0.003):
    w, h = w / 2, h / 2
    return rounded([(-w + cut, -h), (w - cut, -h), (w, -h + cut), (w, h - cut), (w - cut, h), (-w + cut, h), (-w, h - cut), (-w, -h + cut)], r, 2)


body_rows = [(-BODY_L / 2, 0.114, 0.102, 0.015), (-BODY_L / 2 + 0.005, 0.122, 0.110, 0.017), (BODY_L / 2 - 0.005, 0.122, 0.110, 0.017), (BODY_L / 2, 0.114, 0.102, 0.015)]
bm = bmesh.new()
rows = [[bm.verts.new((x, y, z)) for y, z in body_outline(w, h, cut)] for x, w, h, cut in body_rows]
for a, b in zip(rows, rows[1:]):
    for k in range(len(a)):
        j = (k + 1) % len(a)
        bm.faces.new((a[k], a[j], b[j], b[k]))
bm.faces.new(rows[0])
bm.faces.new(rows[-1])
add("base", bm, "rig-frame", rig_parts, on_base(BODY_X, 0, -0.006))
# angled front bezel collar around the motor nose
add("base-front-bezel", ring(0.052, 0.041, 0.0055, 48), "rig-gloss", rig_parts, on_base(BODY_X - BODY_L / 2 - 0.001, 0, 0, ry=90))
for i in range(13):
    y = -0.036 + i * 0.006
    add("base-fin", box(0.132, 0.0024, 0.008, 0.0006), "rig-frame", rig_parts, on_base(BODY_X + 0.003, y, 0.0515))
add("base-fin-bed", box(0.136, 0.084, 0.0012), "rig-slot", rig_parts, on_base(BODY_X + 0.003, 0, 0.0488))
for side in (-1, 1):
    for i in range(6):
        add("base-side-fin", box(0.142, 0.0068, 0.0028, 0.0006), "rig-frame", rig_parts, on_base(BODY_X, side * 0.0622, -0.047 + i * 0.0064))
    text("moza", "MOZA", 0.033, 0.0008, "rig-white", rig_parts, on_base(BODY_X + 0.003, side * 0.0615, 0.013, rx=90, rz=0 if side < 0 else 180))
    # the corner bolts, both ends
    for z in (-0.046, 0.034):
        bolt(on_base(BODY_X + BODY_L / 2, side * 0.044, z, ry=90), 0.0055)
        bolt(on_base(BODY_X - BODY_L / 2, side * 0.044, z, ry=-90), 0.0055)
    for x in (0.140, 0.246):
        bolt(on_base(x, side * 0.0665, PLATE_Z + 0.0025), 0.006)
# stepped front motor nose extending cleanly from x = 0.114 to x = 0.072 to meet
# the quick-release collar with zero air gap
nose = lathe([(0.0460, -0.004), (0.0460, 0.005), (0.0420, 0.008), (0.0405, 0.017), (0.0405, 0.022), (0.0355, 0.024), (0.0355, 0.037), (0.0310, 0.040)], 44)
add("base-nose", nose, "rig-frame", rig_parts, on_base(BODY_X - BODY_L / 2, 0, 0, ry=-90))
add("base-ring", ring(0.0422, 0.0378, 0.0032, 44), "rig-silver", rig_parts, on_base(BODY_X - BODY_L / 2 - 0.018, 0, 0, ry=90))
# stationary motor housing inner collar sleeve reaching inside the quick-release
add("base-shaft-housing", cylinder(0.0285, 0.026, 36), "rig-bolt", rig_parts, on_base(0.078, 0, 0, ry=90))
back = BODY_X + BODY_L / 2
add("base-ports", box(0.0014, 0.078, 0.020, 0.0005), "rig-gloss", rig_parts, on_base(back + 0.0004, 0, -0.016))
add("base-led", box(0.002, 0.010, 0.004), "rig-blue", rig_parts, on_base(back + 0.001, 0.028, 0.004))
add("base-switch", box(0.004, 0.013, 0.008, 0.001), "rig-rubber", rig_parts, on_base(back + 0.002, -0.028, 0.004))
for y in (-0.028, 0.0, 0.026):
    add("base-plug", box(0.018, 0.013, 0.010, 0.0022, 2), "rig-rubber", rig_parts, on_base(back + 0.009, y, -0.016))
    add("base-strain", cylinder(0.0042, 0.012, 10, 0.0032), "rig-rubber", rig_parts, on_base(back + 0.023, y, -0.016, ry=90))
# the cables, down from the back of the base and tied along the crossbar
for lane, (y, end) in enumerate(((-0.028, 0.10), (0.0, 0.17), (0.026, 0.225))):
    start = on_base(back + 0.028, y, -0.016).translation
    lift = lane * 0.0068
    path = [
        start,
        start + Vector((0.022, 0.004, -0.010)),
        start + Vector((0.022, 0.03, -0.07)),
        Vector((cross_x + 0.034, end * 0.75, cross_z + 0.012 - lift)),
        Vector((cross_x + 0.027, 0.215, cross_z + 0.006 - lift)),
        Vector((cross_x + 0.042, 0.262, cross_z - 0.030)),
        Vector((cross_x + 0.066 + lift, 0.268, cross_z - 0.20)),
        Vector((0.515 + lift, 0.268, 0.19)),
        Vector((0.555, 0.262, 0.145)),
    ]
    tube("cable", through(path, 44), 0.0031, "rig-rubber", sides=7)
for y in (0.135, 0.205):
    add("cable-tie", box(0.052, 0.012, 0.052, 0.005), "rig-rubber", rig_parts, at(cross_x + 0.003, y, cross_z))

# ---- the wheel, about its own centre: x away from the driver, z up
# 300 mm ergonomic MOZA ES wheel with thick thumb-contoured perforated leather
# grip, CNC dark-anodized 3-spoke plate, backlit cool-blue/white face buttons,
# top RPM LED bar, magnetic aluminum paddle shifters, and continuous zero-gap
# Quick-Release collar + solid steel motor shaft nested right into base-nose
RIM = 0.146
RIM_STEPS, RIM_SIDES = 120, 22


def grip(i, a):
    """thumb rests swell the rim beside the spokes, and it's a touch oval"""
    turn = i * 360 / RIM_STEPS
    from_top = min(turn, 360 - turn)
    swell = math.exp(-(((from_top - 64) / 14) ** 2)) * 0.16 + math.exp(-(((from_top - 106) / 13) ** 2)) * 0.10
    return (1 + swell) * (1 + 0.055 * math.cos(2 * a))


rim_points = [(0, math.sin(a) * RIM, math.cos(a) * RIM) for a in (i * math.tau / RIM_STEPS for i in range(RIM_STEPS))]
tube("rim", rim_points, 0.0168, "rig-leather", wheel_parts, RIM_SIDES, True, grip)
# the 12 o'clock alignment stripe, crisp white band flush over the leather
stripe = [(0, math.sin(a) * RIM, math.cos(a) * RIM) for a in (math.radians(-4.8 + i * 1.6) for i in range(7))]
tube("stripe", stripe, 0.0174, "rig-white", wheel_parts, RIM_SIDES, shape=lambda i, a: 1 + 0.055 * math.cos(2 * a))
# the leather's inner cross-stitching
for i in range(150):
    a = (i + 0.5) * math.tau / 150
    from_top = min(math.degrees(a), 360 - math.degrees(a))
    if from_top < 7:
        continue
    r = RIM - 0.0168 * (1 - 0.055) * (grip(round(i * RIM_STEPS / 150), math.pi / 2) / 0.945) - 0.0003
    add("rim-stitch", box(0.0052, 0.0011, 0.0009), "rig-thread", wheel_parts, Matrix.Rotation(-a, 4, "X") @ at(0, 0, r, rz=28))


def face_plate(points, x0, x1):
    """an outline as the driver sees it (right, up), as a plate facing them"""
    # the driver's right is -y
    return prism([(-r, u) for r, u in points], x0, x1)


def mirrored(points):
    return points + [(-r, u) for r, u in reversed(points)]


# an outline in (right, up) for the driver, extruded about x
FACING = Matrix(((0, 0, 1, 0), (-1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def panel(name, outline, holes, x, thick, mat, bevel=0.0008):
    return sheet(name, outline, holes, thick, mat, wheel_parts, Matrix.Translation((x, 0, 0)) @ FACING, bevel)


# the housing, its bevelled CNC face, and the dark recessed center plate
housing = rounded(mirrored([(0.036, 0.068), (0.068, 0.068), (0.089, 0.053), (0.093, 0.030), (0.080, 0.008), (0.082, -0.024), (0.064, -0.054), (0.032, -0.066)]), 0.010, 5)
panel("hub", housing, [], 0.000, 0.028, "rig-frame", 0.0032)
recess = rounded(mirrored([(0.031, 0.044), (0.047, 0.037), (0.052, 0.010), (0.048, -0.025), (0.023, -0.042)]), 0.008, 4)
lip = [(r * 1.075, u * 1.075) for r, u in recess]
panel("hub-lip", lip, [recess], -0.0148, 0.0020, "rig-bolt", 0.0005)
panel("hub-face", recess, [], -0.0138, 0.0012, "rig-gloss", 0.0002)
for side in (-1, 1):
    # brushed CNC aluminum spokes with lightening slots bolted flush into the rim
    spoke = rounded([(side * 0.072, 0.023), (side * 0.135, 0.031), (side * 0.141, 0.013), (side * 0.140, -0.013), (side * 0.072, -0.023)], 0.004)
    window_ = rounded([(side * 0.097, 0.013), (side * 0.121, 0.018), (side * 0.123, -0.003), (side * 0.099, -0.008)], 0.004)
    panel("spoke", spoke, [window_], 0.000, 0.010, "rig-frame", 0.0015)
    for up in (0.017, -0.004):
        bolt(at(-0.0052, -side * 0.129, up, ry=-90), 0.0034, wheel_parts, "rig-silver")
low = rounded(mirrored([(0.023, -0.058), (0.019, -0.094), (0.022, -0.139)]), 0.004)
panel("spoke-low", low, [slot(0.036, 0.013, 0, -0.098, True)], 0.000, 0.010, "rig-frame", 0.0015)
for side in (-1, 1):
    bolt(at(-0.0052, side * 0.012, -0.126, ry=-90), 0.0034, wheel_parts, "rig-silver")

# ---- solid, zero-gap mechanical coupling: hub flange -> MOZA quick-release
# collar (knurled anodized black + machined red ring + silver lock collar) ->
# steel motor output shaft penetrating cleanly inside the wheelbase nose
add("hub-qr-flange", cylinder(0.0375, 0.016, 40), "rig-frame", wheel_parts, at(0.015, 0, 0, ry=90))
for k in range(6):
    a = k * math.tau / 6 + math.pi / 6
    bolt(Matrix.Rotation(a, 4, "X") @ at(0.022, 0, 0.030, ry=90), 0.0026, wheel_parts, "rig-silver")

knurl = [(0.0360 + 0.0011 * (k % 2)) for k in range(72)]
bm = bmesh.new()
rows = []
for x, share, rough_edge in (
    (0.020, 0.92, 0),
    (0.024, 0.98, 0),
    (0.025, 1.00, 1),
    (0.054, 1.00, 1),
    (0.055, 0.98, 0),
    (0.060, 0.95, 0),
    (0.062, 0.98, 0),
    (0.075, 0.98, 0),
    (0.077, 0.91, 0),
):
    rows.append([bm.verts.new((x, (knurl[k] if rough_edge else 0.0360) * share * math.cos(k * math.tau / 72), (knurl[k] if rough_edge else 0.0360) * share * math.sin(k * math.tau / 72))) for k in range(72)])
for a, b in zip(rows, rows[1:]):
    for k in range(72):
        j = (k + 1) % 72
        bm.faces.new((a[k], a[j], b[j], b[k]))
bm.faces.new(rows[0])
bm.faces.new(rows[-1])
add("quick-release", bm, "rig-frame", wheel_parts)
# machined anodized red release accent ring + brushed silver collar lip
add("quick-release-red", ring(0.0374, 0.0330, 0.0048, 48), "rig-qr-red", wheel_parts, at(0.0580, 0, 0, ry=90))
add("quick-release-silver", ring(0.0366, 0.0320, 0.0110, 48), "rig-silver", wheel_parts, at(0.0685, 0, 0, ry=90))
for k in range(6):
    a = k * math.tau / 6
    add("quick-release-ball", cylinder(0.0032, 0.0022, 10), "rig-bolt", wheel_parts, Matrix.Rotation(a, 4, "X") @ at(0.0685, 0, 0.0355))
# continuous machined steel motor output shaft bridging solidly from inside QR
# (x = 0.060) deep inside the wheelbase front nose (x = 0.116)
add("motor-shaft", cylinder(0.0245, 0.058, 36), "rig-silver", wheel_parts, at(0.088, 0, 0, ry=90))


def dial(name, r, h, right, up, mat, segments=24, out=0.014, chamfer=0.0008):
    """a round control on the face, out from it toward the driver"""
    add(name, lathe([(r, 0), (r, h - chamfer), (r - chamfer, h)], segments), mat, wheel_parts, at(-out, -right, up, ry=-90))


# crisp MOZA badge inside circular ring on center faceplate
add("logo-ring", ring(0.0205, 0.0192, 0.0010, 48), "rig-white", wheel_parts, at(-0.0147, 0, 0.005, ry=90))
text("logo", "MOZA", 0.0112, 0.0004, "rig-white", wheel_parts, Matrix.Translation((-0.0147, 0, 0.0052)) @ FACING)

for side in (-1, 1):
    # upper button pods: iconic MOZA ES cool-blue/white lit cluster matching IMG_5530.jpg
    pod = rounded([(side * 0.050, 0.062), (side * 0.070, 0.063), (side * 0.087, 0.050), (side * 0.088, 0.028), (side * 0.070, 0.023), (side * 0.054, 0.041)], 0.006)
    panel("pod", pod, [], -0.0152, 0.0032, "rig-gloss", 0.0008)
    for right, up in ((0.0625, 0.0525), (0.0775, 0.0410), (0.0705, 0.0295)):
        dial("button-ring", 0.0068, 0.0036, side * right, up, "rig-rubber", 24, 0.0165)
        dial("button-glow", 0.0056, 0.0042, side * right, up, "rig-blue", 24, 0.0165)
        dial("button", 0.0040, 0.0054, side * right, up, "rig-white", 24, 0.0165, 0.0009)
    # textured rotary thumb encoder with silver accent bezel + lower lit buttons
    ridges = [((0.0104 + 0.0008 * math.cos(16 * a)) * math.cos(a), (0.0104 + 0.0008 * math.cos(16 * a)) * math.sin(a)) for a in (k * math.tau / 64 for k in range(64))]
    dial("rotary-ring", 0.0128, 0.0016, side * 0.0655, -0.0105, "rig-silver", 32)
    panel("rotary", [(side * 0.0655 + a, -0.0105 + b) for a, b in ridges], [], -0.0205, 0.0125, "rig-rubber", 0.0010)
    add("rotary-mark", box(0.0006, 0.0012, 0.0062), "rig-white", wheel_parts, at(-0.0270, -side * 0.0655, -0.0065))
    for right, up, lit in ((0.0550, -0.0345, True), (0.0380, -0.0495, True)):
        dial("button-ring", 0.0070, 0.0032, side * right, up, "rig-rubber", 24)
        if lit:
            dial("button-glow", 0.0056, 0.0038, side * right, up, "rig-blue", 24)
        dial("button", 0.0042, 0.0050, side * right, up, "rig-white" if lit else "rig-bolt", 24, chamfer=0.0010)
    for up in (0.0595, -0.0575):
        bolt(at(-0.014, -side * 0.0355, up, ry=-90), 0.0026, wheel_parts, "rig-silver")
    # anodized aluminum magnetic paddle shifters mounted flush to hub back
    paddle = rounded([(side * 0.056, 0.032), (side * 0.085, 0.053), (side * 0.112, 0.058), (side * 0.118, 0.037), (side * 0.112, -0.015), (side * 0.095, -0.026), (side * 0.060, -0.013)], 0.007)
    bend = Matrix.Translation((0.024, 0, 0)) @ Matrix.Rotation(math.radians(side * 5), 4, "Z") @ FACING
    sheet("paddle", paddle, [slot(0.028, 0.0065, side * 0.087, 0.013, True)], 0.0028, "rig-silver", wheel_parts, bend, 0.0006)
    add("paddle-hinge", box(0.015, 0.020, 0.036, 0.002, 2), "rig-frame", wheel_parts, at(0.0185, -side * 0.055, 0.006))
    for up in (0.016, -0.004):
        bolt(at(0.0265, -side * 0.068, up, ry=90), 0.0030, wheel_parts, "rig-silver")
# the d-pad, a cross in a dish, low in the middle
dial("dpad-dish", 0.0108, 0.0012, 0, -0.0325, "rig-rubber", 32)
cross = [(0.0029, 0.0088), (-0.0029, 0.0088), (-0.0029, 0.0029), (-0.0088, 0.0029), (-0.0088, -0.0029), (-0.0029, -0.0029), (-0.0029, -0.0088), (0.0029, -0.0088), (0.0029, -0.0029), (0.0088, -0.0029), (0.0088, 0.0029), (0.0029, 0.0029)]
panel("dpad", [(a, b - 0.0325) for a, b in rounded(cross, 0.0008, 2)], [], -0.0165, 0.0038, "rig-bolt", 0.0007)
# the rev lights: ten crisp segments in a curved black strip along the top edge
strip = [(math.sin(a) * r, math.cos(a) * r - 0.050) for r, angles in ((0.1115, range(-25, 26, 5)), (0.1005, range(25, -26, -5))) for a in (math.radians(d) for d in angles)]
panel("rev-strip", rounded(strip, 0.002, 2), [], -0.0148, 0.0024, "rig-gloss", 0.0005)
for i in range(10):
    a = math.radians(-20.7 + i * 4.6)
    right, up = math.sin(a) * 0.1060, math.cos(a) * 0.1060 - 0.050
    lamp = rrect(0.0058, 0.0038, 0.0012, n=2)
    sheet("rev", lamp, [], 0.0012, "rig-blue", wheel_parts, Matrix.Translation((-0.0162, 0, 0)) @ FACING @ Matrix.Translation((right, up, 0)) @ Matrix.Rotation(-a, 4, "Z"))

# ---- pedals: two slotted cross plates, the heel plate and two sr-p lites
deck_z = RAIL_Z1 + 0.003
for x, wide in ((0.452, 0.085), (0.632, 0.110)):
    # the sheet's x runs across the rig
    rows = (-0.022, 0.022) if wide < 0.1 else (-0.032, 0.0, 0.032)
    holes = [slot(0.095, 0.0085, y, r) for r in rows for y in (-0.150, -0.030, 0.090)]
    holes += [slot(0.060, 0.0085, 0.178, r) for r in rows]
    sheet("deck", rrect(RAIL_Y * 2 + 0.036, wide, 0.006), holes, 0.005, "rig-frame", rig_parts, at(x, 0, deck_z, rz=90), 0.0008)
    # its folded edge
    bar("deck-fold", (x - wide / 2 + 0.002, -INNER / 2, deck_z - 0.010), (x - wide / 2 + 0.002, INNER / 2, deck_z - 0.010), 0.004, 0.018, "rig-frame", bevel=0.0008)
    for side in (-1, 1):
        for r in (-wide / 2 + 0.014, wide / 2 - 0.014):
            bolt(at(x + r, side * RAIL_Y, deck_z + 0.0025), 0.0070)
for side in (-1, 1):
    # the short slotted plates joining the two, along the rails
    sheet("deck-side", rrect(0.150, 0.030, 0.005), [slot(0.045, 0.007, x, 0) for x in (-0.032, 0.032)], 0.004, "rig-frame", rig_parts, at(0.542, side * (RAIL_Y - 0.008), deck_z - 0.004), 0.0008)

# the pedals' own base: the heel plate, tilted, full of holes
holes = [circle(0.0040, y, z) for y in (-0.150, -0.110, -0.070, -0.030, 0.010, 0.050, 0.090, 0.130) for z in (-0.026, 0.026)]
holes += [circle(0.0055, y, 0) for y in (-0.130, -0.090, -0.050, -0.010, 0.030, 0.070, 0.110)]
sheet("heel", rrect(0.335, 0.085, 0.010), holes, 0.004, "rig-frame", rig_parts, at(0.427, -0.010, deck_z + 0.024, rz=90, ry=0) @ Matrix.Rotation(math.radians(22), 4, "X"), 0.0008)
bar("heel-lip", (0.4645, -0.175, deck_z + 0.024), (0.4645, 0.155, deck_z + 0.024), 0.004, 0.040, "rig-frame", bevel=0.001)
bar("pedal-tie", (0.500, -0.175, deck_z + 0.008), (0.500, 0.155, deck_z + 0.008), 0.055, 0.006, "rig-frame", bevel=0.001)
for y in (-0.115, 0.085):
    for side in (-1, 1):
        cheek = rounded([(0.480, 0.003), (0.678, 0.003), (0.678, 0.040), (0.650, 0.046), (0.560, 0.026), (0.535, 0.052), (0.500, 0.052), (0.480, 0.030)], 0.006)
        sheet("pedal-cheek", cheek, [circle(0.0045, 0.590, 0.014), circle(0.0045, 0.620, 0.016)], 0.004, "rig-frame", rig_parts, Matrix.Translation((0, y + side * 0.0235, deck_z)) @ ALONG_Y, 0.0006)
        bolt(at(0.517, y + side * 0.0255, deck_z + 0.037, rx=-side * 90), 0.0065)
        bolt(at(0.664, y + side * 0.0255, deck_z + 0.026, rx=-side * 90), 0.0055)
    add("pedal-floor", box(0.198, 0.043, 0.004, 0.001), "rig-frame", rig_parts, at(0.579, y, deck_z + 0.0045))
    add("pedal-axle", cylinder(0.0065, 0.044, 16), "rig-silver", rig_parts, at(0.517, y, deck_z + 0.037, rx=90))
    # the arm: two curved cheeks up from the axle to the face
    arm = [(0.517, 0.037), (0.532, 0.085), (0.541, 0.130), (0.538, 0.178), (0.531, 0.212)]
    spine = through(arm, 14)
    outline = []
    for k, (ax, az) in enumerate(spine):
        before, after = spine[max(0, k - 1)], spine[min(len(spine) - 1, k + 1)]
        along = Vector((after[0] - before[0], after[1] - before[1])).normalized()
        wide = 0.0115 - 0.0035 * k / (len(spine) - 1)
        outline.append(((ax - along.y * wide, az + along.x * wide), (ax + along.y * wide, az - along.x * wide)))
    outline = [a for a, _ in outline] + [b for _, b in reversed(outline)]
    for side in (-1, 1):
        sheet("pedal-arm", outline, [], 0.004, "rig-frame", rig_parts, Matrix.Translation((0, y + side * 0.0115, deck_z)) @ ALONG_Y, 0.0008)
    for ax, az in (spine[5], spine[9]):
        add("pedal-spacer", cylinder(0.0045, 0.022, 10), "rig-bolt", rig_parts, at(ax, y, deck_z + az, rx=90))
    # the face: a tall perforated plate bent back at the top
    face_low, face_high = Vector((0.522, y, deck_z + 0.112)), Vector((0.522, y, deck_z + 0.228))
    lean = math.degrees(math.atan2(0.012, 0.116))
    PAD = at(0.5235, y, deck_z + 0.166, ry=-3)
    holes = [circle(0.0046, a, b, 12) for a in (-0.0165, 0.0, 0.0165) for b in (-0.040, -0.020, 0.0, 0.020, 0.040)]
    face_turn = PAD @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    sheet("pedal-pad", rounded([(-0.024, -0.058), (0.024, -0.058), (0.031, -0.046), (0.031, 0.052), (0.026, 0.060), (-0.026, 0.060), (-0.031, 0.052), (-0.031, -0.046)], 0.004), holes, 0.0045, "rig-frame", rig_parts, face_turn, 0.001)
    sheet("pedal-pad-top", rrect(0.050, 0.020, 0.005), [], 0.0045, "rig-frame", rig_parts, PAD @ at(0.0065, 0, 0.0655, ry=42) @ Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))), 0.001)
    for a, b in ((-0.0165, -0.030), (0.0165, -0.030), (-0.0165, 0.030), (0.0165, 0.030)):
        bolt(PAD @ at(-0.0022, a, b, ry=-90), 0.0032, mat="rig-silver")
    # the damper, from halfway up the arm down to the front of the deck
    upper, lower = Vector((0.546, y, deck_z + 0.108)), Vector((0.664, y, deck_z + 0.026))
    axis = (lower - upper).normalized()
    turn = axis.to_track_quat("Z", "Y").to_matrix().to_4x4()
    length = (lower - upper).length
    parts = [
        ("damper-eye", [(0.0065, -0.004), (0.0075, 0.000), (0.0075, 0.012), (0.0045, 0.014)], "rig-bolt"),
        ("damper-rod", [(0.0042, 0.010), (0.0042, 0.050)], "rig-silver"),
        ("damper-collar", [(0.0125, 0.040)] + [(0.0150 + (0.0010 if k % 2 else 0), 0.0415 + k * 0.0016) for k in range(11)] + [(0.0130, 0.0595)], "rig-rubber"),
        ("damper-body", [(0.0130, 0.0585), (0.0142, 0.0600), (0.0142, length - 0.024), (0.0132, length - 0.0225)], "rig-silver"),
        ("damper-end", [(0.0142, length - 0.024), (0.0158, length - 0.0225), (0.0158, length - 0.007), (0.0120, length - 0.003), (0.0085, length + 0.002)], "rig-rubber"),
    ]
    for name, profile, mat in parts:
        add(name, lathe(profile, 24), mat, rig_parts, Matrix.Translation(upper) @ turn)
    add("damper-pin", cylinder(0.0048, 0.034, 12), "rig-bolt", rig_parts, at(*upper, rx=90))
# the pedals' lead, back under the deck to the rail
tube("pedal-lead", through([(0.500, -0.090, deck_z + 0.012), (0.470, -0.130, deck_z + 0.007), (0.500, -0.185, deck_z + 0.006), (0.545, -0.215, deck_z + 0.004), (0.560, -0.228, deck_z - 0.010)], 24), 0.0022, "rig-rubber", sides=6)

# ---- seat: one closed section swept from the top of the winged halo head rest
# down the back and out along the cushion. matching IMG_5530.jpg: deep forward-
# wrapping halo head ears, bold shoulder flare, matte alcantara front + satin
# composite rear shell. each station: x, z, half width, bolster height, thickness
STATIONS = [
    (-0.642, 1.224, 0.178, 0.042, 0.014),
    (-0.635, 1.180, 0.218, 0.195, 0.048),
    (-0.612, 1.095, 0.226, 0.248, 0.056),
    (-0.586, 0.998, 0.186, 0.168, 0.054),
    (-0.556, 0.902, 0.214, 0.128, 0.052),
    (-0.514, 0.798, 0.244, 0.176, 0.052),
    (-0.464, 0.678, 0.228, 0.192, 0.055),
    (-0.406, 0.554, 0.202, 0.146, 0.057),
    (-0.346, 0.440, 0.206, 0.132, 0.060),
    (-0.268, 0.345, 0.218, 0.166, 0.066),
    (-0.160, 0.296, 0.226, 0.216, 0.072),
    (-0.045, 0.300, 0.232, 0.242, 0.080),
    (0.060, 0.326, 0.234, 0.235, 0.085),
    (0.128, 0.340, 0.228, 0.188, 0.082),
    (0.168, 0.330, 0.216, 0.088, 0.064),
    (0.182, 0.302, 0.198, 0.008, 0.032),
]
# half the section, from the middle of the seat round to the middle of the
# shell: across (share of the half width), up (share of the bolster), down
# (share of the thickness)
SECTION = [
    (0.00, 0.00, 0.0),
    (0.30, 0.00, 0.0),
    (0.58, 0.02, 0.0),
    (0.74, 0.20, 0.0),
    (0.83, 0.60, 0.0),
    (0.91, 0.93, 0.0),
    (1.00, 1.00, 0.0),
    (1.08, 0.86, 0.0),
    (1.10, 0.52, 0.0),
    (1.05, 0.10, 0.3),
    (0.89, 0.00, 0.85),
    (0.55, 0.00, 1.0),
    (0.00, 0.00, 1.0),
]
FABRIC_UNTIL = 8  # the section's station where the fabric meets the shell
ALONG, HALF = 100, 32
LAST = len(SECTION) - 1


def seat_frame(t):
    x, z, w, b, d = spline(STATIONS, t)
    before, after = spline(STATIONS, max(0, t - 0.02)), spline(STATIONS, min(len(STATIONS) - 1, t + 0.02))
    along = Vector((after[0] - before[0], 0, after[1] - before[1])).normalized()
    # toward the driver: forward on the back, up on the cushion
    out = Vector((-along.z, 0, along.x))
    return Vector((x, 0, z)), out, w, b, d


def shell_relief(t, s, y):
    """the ribs pressed into the back of the shell: a channel down each side
    of a raised spine, and the step under the head rest"""
    if s <= FABRIC_UNTIL + 1:
        return 0
    into = window(s, FABRIC_UNTIL + 1, 99, 0.8)
    channel = math.exp(-(((y - 0.098 + 0.004 * t) / 0.017) ** 2)) * window(t, 3.9, 9.4, 0.7) * 0.013
    spine = window(y, -1, 0.040, 0.018) * window(t, 4.6, 9.0, 0.8) * 0.006
    step = window(t, 1.6, 4.0, 0.25) * window(y, -1, 0.150, 0.02) * 0.007
    return into * (spine + step - channel)


def seat_point(t, s, lift=0.0):
    origin, out, w, b, d = seat_frame(t)
    across, up, down = spline(SECTION, s)
    return origin + Vector((0, across * w, 0)) + out * (up * b - down * d + lift - shell_relief(t, s, abs(across * w)))


# lengths over the surface, for the weave
S_AT = [0.0]
for k in range(1, HALF + 1):
    S_AT.append(S_AT[-1] + (seat_point(6, LAST * k / HALF) - seat_point(6, LAST * (k - 1) / HALF)).length)
T_AT = [0.0]
for i in range(1, ALONG + 1):
    a, b = (seat_frame((len(STATIONS) - 1) * n / ALONG)[0] for n in (i - 1, i))
    T_AT.append(T_AT[-1] + (b - a).length)

bm = bmesh.new()
uv = bm.loops.layers.uv.new("uv")
rows, shell = [], []
for i in range(ALONG + 1):
    t = (len(STATIONS) - 1) * i / ALONG
    half = [seat_point(t, LAST * k / HALF) for k in range(HALF + 1)]
    other = [Vector((p.x, -p.y, p.z)) for p in half[1:-1]][::-1]
    rows.append([bm.verts.new(p) for p in half + other])
count = len(rows[0])


def across_at(k):
    return S_AT[k] if k <= HALF else -S_AT[count - k]


for i, (a, b) in enumerate(zip(rows, rows[1:])):
    for k in range(count):
        j = (k + 1) % count
        face = bm.faces.new((a[k], a[j], b[j], b[k]))
        start, end = across_at(k), across_at(k) + (S_AT[k + 1] - S_AT[k] if k < HALF else S_AT[count - k] - S_AT[count - k - 1])
        for loop, spot in zip(face.loops, ((start, T_AT[i]), (end, T_AT[i]), (end, T_AT[i + 1]), (start, T_AT[i + 1]))):
            loop[uv].uv = (spot[0] / WEAVE / 4, spot[1] / WEAVE / 4)
        spot = min(k, count - 1 - k) * LAST / HALF
        shell.append(spot >= FABRIC_UNTIL)
for row in (rows[0], rows[-1]):
    bm.faces.new(row)
seat = add("seat", bm, "rig-fabric", rig_parts, None, 80)
seat.data.materials.append(material("rig-shell"))
for poly, is_shell in zip(seat.data.polygons, shell):
    poly.material_index = 1 if is_shell else 0

# the piping where the fabric is tucked round the shell's edge
for side in (-1, 1):
    edge = []
    for i in range(4, 151):
        p = seat_point((len(STATIONS) - 1.15) * i / 150, FABRIC_UNTIL + 0.06)
        edge.append((p.x, side * (p.y + 0.0006), p.z))
    tube("piping", edge, 0.0034, "rig-rubber", sides=6)


def cut_seat(cutter):
    cut = seat.modifiers.new("hole", "BOOLEAN")
    cut.operation = "DIFFERENCE"
    cut.solver = "EXACT"
    cut.object = cutter
    bpy.context.view_layer.objects.active = seat
    bpy.ops.object.modifier_apply(modifier=cut.name)
    bpy.data.objects.remove(cutter)


def sleeve(outline, levels, matrix):
    """an open trim round a hole, facing into the opening"""
    middle = Vector((sum(p[0] for p in outline) / len(outline), sum(p[1] for p in outline) / len(outline)))
    bm = bmesh.new()
    loops = [[bm.verts.new((middle.x + (x - middle.x) * grow, middle.y + (y - middle.y) * grow, z)) for x, y in outline] for grow, z in levels]
    for a, b in zip(loops, loops[1:]):
        for k in range(len(outline)):
            j = (k + 1) % len(outline)
            bm.faces.new((a[k], a[j], b[j], b[k]))
    trim = add("hole-trim", bm, "rig-shell", rig_parts, matrix)
    centre = matrix @ Vector((middle.x, middle.y, (levels[0][1] + levels[1][1]) / 2))
    first = trim.data.polygons[0]
    if first.normal.dot(centre - first.center) < 0:
        trim.data.flip_normals()


# the harness openings, tall bevelled trapezoids under the head wings matching IMG_5530.jpg
HOLE_T = 3.40
hole_origin, hole_out, _, _, hole_depth = seat_frame(HOLE_T)
hole_turn = Matrix((Vector((0, 1, 0)), hole_out.cross(Vector((0, 1, 0))), hole_out)).transposed().to_4x4()
for side in (-1, 1):
    # upright inside, slanted outside, like the real ones
    outline = [(side * r, u) for r, u in ((0.036, -0.056), (0.114, -0.046), (0.118, -0.032), (0.086, 0.058), (0.072, 0.064), (0.046, 0.064), (0.036, 0.052))]
    hole = Matrix.Translation(hole_origin) @ hole_turn
    if (hole.to_3x3() @ Vector((0, 1, 0))).z < 0:
        outline = [(r, -u) for r, u in outline]
    outline = rounded(outline, 0.010, 4)
    cut_seat(add("cutter", prism(outline, -0.12, 0.12), "rig-slot", [], hole))
    sleeve(outline, ((1.16, -hole_depth - 0.004), (0.98, -hole_depth - 0.006), (0.98, 0.006), (1.02, 0.009), (1.16, 0.008), (1.22, -0.004)), hole)

# the openings low in the sides, through both bolsters
SIDE_HOLE = rounded([(-0.205, 0.392), (-0.118, 0.380), (-0.112, 0.425), (-0.200, 0.440)], 0.009)
side_cut = Matrix.Identity(4) @ ALONG_Y
for side in (-1, 1):
    cut_seat(add("cutter", prism(SIDE_HOLE, side * 0.15, side * 0.32), "rig-slot", [], side_cut))
    # the shell's side there, for the trim to sit on
    skin = max((v.co.y * side for v in seat.data.vertices if -0.23 < v.co.x < -0.09 and 0.36 < v.co.z < 0.46), default=0.245)
    trim = Matrix.Translation((0, side * skin, 0)) @ Matrix.Diagonal((1, side, 1, 1)) @ ALONG_Y
    sleeve(SIDE_HOLE, ((0.97, -0.050), (0.97, 0.003), (1.04, 0.006), (1.18, 0.005), (1.24, -0.012)), trim)
harden(seat, 60)


def seat_sheet(name, t0, t1, s0, s1, lift, mat, down, across):
    """a sheet lying on the seat, s across it (negative: left). lift(v, u)"""
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("uv")
    grid, spots = [], {}
    for i in range(down + 1):
        v = i / down
        row = []
        for k in range(across + 1):
            u = k / across
            s = s0 + (s1 - s0) * u
            p = seat_point(t0 + (t1 - t0) * v, abs(s), lift(v, u))
            vert = bm.verts.new((p.x, math.copysign(p.y, s) if s else 0, p.z))
            spots[vert] = (math.copysign(p.y, s), (t0 + (t1 - t0) * v) * 0.115)
            row.append(vert)
        grid.append(row)
    for a, b in zip(grid, grid[1:]):
        for k in range(across):
            face = bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
            for loop in face.loops:
                loop[layer].uv = tuple(c / WEAVE / 4 for c in spots[loop.vert])
    obj = add(name, bm, mat, rig_parts, None, 80)
    # an open sheet: turned toward the driver
    _, out, *_ = seat_frame((t0 + t1) / 2)
    poly = obj.data.polygons[len(obj.data.polygons) // 2]
    if poly.normal.dot(out) < 0:
        obj.data.flip_normals()


def stitches(points, gap=0.0065, long=0.0042):
    """a run of thread along points, each stitch lying on the fabric"""
    points = [Vector(p) for p in points]
    walked, following = 0.0, gap / 2
    for a, b in zip(points, points[1:]):
        step = (b - a).length
        while step and following < walked + step:
            p = a.lerp(b, (following - walked) / step)
            q = (b - a).normalized().to_track_quat("X", "Z").to_matrix().to_4x4()
            add("stitch", box(long, 0.0011, 0.0011), "rig-thread", rig_parts, Matrix.Translation(p) @ q)
            following += gap
        walked += step


def pad(t0, t1, s0, s1, rise, down=12, across=20):
    puff = lambda v, u: -0.003 + rise * (1 - (2 * v - 1) ** 4) * (1 - (2 * u - 1) ** 6)
    seat_sheet("pad", t0, t1, s0, s1, puff, "rig-fabric", down, across)


def seam_across(t, s0, s1, lift, n=28):
    out = []
    for k in range(n + 1):
        s = s0 + (s1 - s0) * k / n
        p = seat_point(t, abs(s), lift)
        out.append((p.x, math.copysign(p.y, s) if s else 0, p.z))
    return out


PANELS = [(4.45, 5.18), (5.18, 5.92), (5.92, 6.68), (6.68, 7.46), (7.46, 8.3)]
for t0, t1 in PANELS:
    pad(t0, t1, -2.25, 2.25, 0.017)
    # a double needle seam under each panel's top edge
    if t0 > 4.5:
        stitches(seam_across(t0 + 0.085, -2.05, 2.05, 0.0112))
pad(0.9, 2.9, -1.9, 1.9, 0.014)
for side in (-1, 1):
    # down the inside of the bolsters, where the panel meets them
    line = [seat_point(4.5 + 3.8 * k / 60, 2.62, 0.0008) for k in range(61)]
    stitches([(p.x, side * p.y, p.z) for p in line])
    line = [seat_point(0.75 + 2.2 * k / 40, 5.35, 0.0008) for k in range(41)]
    stitches([(p.x, side * p.y, p.z) for p in line])

# the cushion: a flat pad behind, then two fat rolls that stand out in front
# past the bolsters and curl under
pad(9.3, 11.6, -2.3, 2.3, 0.016, 16, 24)
ROLL = [(-0.030, 0.012), (0.000, 0.034), (0.050, 0.052), (0.105, 0.064), (0.160, 0.066), (0.205, 0.054), (0.230, 0.024), (0.232, -0.014), (0.212, -0.048), (0.170, -0.066), (0.120, -0.068)]
for side in (-1, 1):
    bm = bmesh.new()
    layer = bm.loops.layers.uv.new("uv")
    rows = []
    curve = through(ROLL, 30)
    for i in range(17):
        u = i / 16
        y = side * (0.0015 + 0.1705 * u)
        # rounded over at both edges
        tuck = 1 - 0.9 * abs(2 * u - 1) ** 7
        rows.append([bm.verts.new((0.090 + (x - 0.090) * (0.90 + 0.10 * tuck), y, 0.330 + z * (0.62 + 0.38 * tuck))) for x, z in curve])
    for i, (a, b) in enumerate(zip(rows, rows[1:])):
        for k in range(len(a) - 1):
            face = bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
            for loop, (n, m) in zip(face.loops, ((i, k), (i, k + 1), (i + 1, k + 1), (i + 1, k))):
                loop[layer].uv = (n * 0.0107 / WEAVE / 4, m * 0.0145 / WEAVE / 4)
    for row in (rows[0], rows[-1]):
        bm.faces.new(row)
    add("cushion", bm, "rig-fabric", rig_parts, None, 70)
    line = through(ROLL, 30)[3:27]
    stitches([(0.090 + (x - 0.090) * 0.985, side * 0.0125, 0.330 + z * 0.975 + (0.0012 if z > 0 else -0.0012)) for x, z in line])

# the maker's oval pressed into the back of the shell
badge_t = 4.7
p, out, _, _, depth = seat_frame(badge_t)
face = Matrix((Vector((0, 1, 0)), out.cross(Vector((0, 1, 0))), out)).transposed().to_4x4()
oval = [(0.030 * math.cos(a), 0.021 * math.sin(a)) for a in (k * math.tau / 36 for k in range(36))]
sheet("badge", oval, [], 0.004, "rig-shell", rig_parts, Matrix.Translation(p - out * (depth + 0.0012)) @ face, 0.0012)

# ---- slotted side brackets, the mounts on the rails and the slider bar
for side in (-1, 1):
    y = side * 0.2465
    plate = rounded([(-0.315, 0.178), (0.075, 0.178), (0.075, 0.292), (0.040, 0.300), (0.015, 0.268), (-0.235, 0.262), (-0.262, 0.318), (-0.315, 0.318)], 0.007)
    holes = [slot(0.018, 0.0085, -0.288, z) for z in (0.236, 0.258, 0.280, 0.302)] + [slot(0.040, 0.0085, 0.052, 0.262, True)]
    sheet("bracket", plate, holes, 0.005, "rig-frame", rig_parts, Matrix.Translation((0, y, 0)) @ ALONG_Y, 0.0008)
    # folded in at the bottom onto the slider
    add("bracket-foot", box(0.390, 0.066, 0.005, 0.001), "rig-frame", rig_parts, at(-0.120, y - side * 0.033, 0.1785))
    for x, z in ((-0.288, 0.258), (0.052, 0.262)):
        bolt(at(x, y + side * 0.0025, z, rx=-side * 90), 0.0085, mat="rig-silver")
        add("bracket-spacer", cylinder(0.011, 0.030, 14), "rig-frame", rig_parts, at(x, y - side * 0.016, z, rx=90))
    # two nested channels: the lower one fixed, the upper one with the seat
    lower = [(-0.021, 0.0), (0.021, 0.0), (0.021, 0.014), (0.017, 0.014), (0.017, 0.004), (-0.017, 0.004), (-0.017, 0.014), (-0.021, 0.014)]
    upper = [(-0.014, 0.008), (-0.010, 0.008), (-0.010, 0.020), (0.010, 0.020), (0.010, 0.008), (0.014, 0.008), (0.014, 0.024), (-0.014, 0.024)]
    add("slider-low", prism(lower, -0.255, 0.255), "rig-frame", rig_parts, Matrix.Translation((-0.115, side * 0.196, 0.137)) @ ALONG_X, 25)
    add("slider-high", prism(upper, -0.215, 0.215), "rig-silver", rig_parts, Matrix.Translation((-0.120, side * 0.196, 0.151)) @ ALONG_X, 25)
    for x in (-0.355, 0.125):
        add("slider-mount", box(0.034, 0.088, 0.005, 0.001), "rig-frame", rig_parts, at(x, side * 0.222, 0.1375))
        bolt(at(x, side * 0.250, 0.140), 0.0065)
bow = [(-0.02, -0.180, 0.160), (0.14, -0.180, 0.158), (0.205, -0.172, 0.150), (0.236, -0.135, 0.146), (0.243, -0.080, 0.145), (0.243, 0.080, 0.145), (0.236, 0.135, 0.146), (0.205, 0.172, 0.150), (0.14, 0.180, 0.158), (-0.02, 0.180, 0.160)]
tube("slider-bar", through(bow, 54), 0.0058, "rig-rubber", sides=10)

# ---- join, with hard edges kept hard
bpy.context.view_layer.update()


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    joined.data.name = name
    return joined


rig = join(rig_parts, "sim-rig")
wheel = join(wheel_parts, "sim-wheel")
wheel.matrix_world = BASE

# ---- occlusion, baked into the vertex colours over a floor
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=4)
floor = add("floor", bm, "rig-cover", [])
floor_up = floor.data.polygons[0].normal.z
if floor_up < 0:
    floor.data.flip_normals()
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 96
scene.world = bpy.data.worlds.new("world")
scene.world.light_settings.distance = 0.35
for obj in (rig, wheel):
    # by corner: a hard edge's two sides are lit apart
    obj.data.color_attributes.new("ao", "FLOAT_COLOR", "CORNER")
    obj.data.color_attributes.active_color_index = 0
    obj.data.color_attributes.render_color_index = 0
    bpy.ops.object.select_all(action="DESELECT")
    obj.select_set(True)
    bpy.context.view_layer.objects.active = obj
    bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
    # never all the way to black, a corner buried in another part would drag
    # its whole face down. corners meeting at a smooth vertex share a value
    colors = obj.data.color_attributes["ao"].data
    shared = {}
    for loop in obj.data.loops:
        normal = obj.data.corner_normals[loop.index].vector
        key = (loop.vertex_index, round(normal.x, 2), round(normal.y, 2), round(normal.z, 2))
        shared.setdefault(key, []).append(loop.index)
    for corners in shared.values():
        value = sum(colors[i].color[0] for i in corners) / len(corners)
        value = round(0.34 + 0.66 * min(1.0, value), 3)
        for i in corners:
            colors[i].color = (value, value, value, 1.0)

if preview:
    sun = bpy.data.lights.new("sun", type="SUN")
    sun.energy = 3
    sun.angle = 0.4
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (math.radians(35), math.radians(20), 0)
    scene.collection.objects.link(sun_obj)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.7, 0.72, 0.75, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.9
    scene.view_settings.exposure = 0.9
    lens = bpy.data.cameras.new("preview")
    eye = bpy.data.objects.new("preview", lens)
    scene.collection.objects.link(eye)
    scene.camera = eye
    lens.clip_start = 0.02
    scene.cycles.samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 960, 720
    for name, position, focal, fov in (
        ("side", (-0.15, -2.25, 1.05), (0.0, 0, 0.56), 36),
        ("rear34", (-1.55, -1.45, 1.45), (-0.05, 0, 0.60), 38),
        ("seated", (-0.33, 0, 1.08), (0.6, 0, 0.88), 62),
        ("wheel-closeup", (0.02, -0.52, 0.94), (0.19, 0, 0.80), 36),
        ("wheel-front", (-0.36, -0.14, 0.96), (0.18, 0, 0.80), 42),
    ):
        eye.location = position
        eye.rotation_euler = (Vector(focal) - Vector(position)).to_track_quat("-Z", "Y").to_euler()
        lens.angle = math.radians(fov)
        scene.render.filepath = f"{preview}/rig-{name}.png"
        bpy.ops.render.render(write_still=True)

# ---- the wheel hangs under its empty, in the empty's own frame
pivot = bpy.data.objects.new("SimWheelRim", None)
scene.collection.objects.link(pivot)
pivot.matrix_world = BASE
wheel.parent = pivot
wheel.matrix_parent_inverse = Matrix.Identity(4)
wheel.matrix_basis = Matrix.Identity(4)
bpy.context.view_layer.update()

bpy.ops.object.select_all(action="DESELECT")
for obj in (rig, pivot, wheel):
    obj.select_set(True)
triangles = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (rig, wheel))
corners = [o.matrix_world @ Vector(c) for o in (rig, wheel) for c in o.bound_box]
size = [(round(min(c[i] for c in corners), 3), round(max(c[i] for c in corners), 3)) for i in range(3)]
print(f"[sim rig] {triangles} triangles, x {size[0]}, y {size[1]}, z {size[2]}, wheel at {tuple(round(v, 3) for v in WHEEL)}")

bpy.ops.export_scene.gltf(
    filepath=out_path,
    export_format="GLB",
    use_selection=True,
    export_apply=True,
    export_yup=True,
    export_texcoords=True,
    export_normals=True,
    export_materials="EXPORT",
    export_vertex_color="ACTIVE",
    export_extras=False,
)
print(f"[sim rig] wrote {out_path}")
