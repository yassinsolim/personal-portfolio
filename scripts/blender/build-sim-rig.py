# builds the sim rig next to the desk from scratch, from photos of the real one.
#
#   blender -b -P scripts/blender/build-sim-rig.py -- --out models-src/models/SimRig/sim_rig.glb
#
# the t-slot frame on its four plate feet, two leaning posts with the crossbar
# between them, the moza wheelbase and its wheel (the white 12 o'clock stripe,
# lit buttons, the rev lights), two perforated pedals with their dampers, and
# the bucket seat: head wings, harness openings, quilted back, split cushion,
# gloss shell, slotted side brackets and the slider bar under it.
#
# parts, named for SimRig.ts: sim-rig (frame, seat, wheelbase, pedals) and the
# empty SimWheelRim at the wheel's centre with sim-wheel under it: turning the
# empty about its own x turns the wheel. materials are plain colours, lit in the
# room by the car's lights, with the ambient occlusion baked into the vertex
# colours, so there are no textures.
#
# meters. x runs forward (the driver looks at +x), z up from the floor, the
# side toward the room (the driver's right) is -y. --preview renders a few
# views next to the glb instead of only writing it
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
out_path = argv[argv.index("--out") + 1] if "--out" in argv else "models-src/models/SimRig/sim_rig.glb"
preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None


def srgb(hex_value):
    channels = [((hex_value >> shift) & 255) / 255 for shift in (16, 8, 0)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


# colour, roughness, metalness, glow
COLORS = {
    "rig-fabric": (srgb(0x1d1e21), 0.95, 0.0, 0),
    "rig-frame": (srgb(0x1b1c1f), 0.5, 0.35, 0),
    "rig-slot": (srgb(0x050506), 0.8, 0.0, 0),
    "rig-gloss": (srgb(0x101113), 0.2, 0.0, 0),
    "rig-cover": (srgb(0x303236), 0.55, 0.3, 0),
    "rig-rubber": (srgb(0x131315), 0.72, 0.0, 0),
    "rig-silver": (srgb(0xb9bdc3), 0.28, 0.9, 0),
    "rig-white": (srgb(0xe9ebee), 0.5, 0.0, 0),
    "rig-blue": (srgb(0x2f7dff), 0.4, 0.0, 1.6),
}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene


def material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    color, roughness, metalness, glow = COLORS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metalness
    if glow:
        bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = glow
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


def tube(name, points, r, mat, into=rig_parts, sides=8, closed=False):
    """a round bar through points"""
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
        rows.append([bm.verts.new(p + (normal * math.cos(a) + other * math.sin(a)) * r) for a in (k * math.tau / sides for k in range(sides))])
    pairs = list(zip(rows, rows[1:])) + ([(rows[-1], rows[0])] if closed else [])
    for a, b in pairs:
        for k in range(sides):
            j = (k + 1) % sides
            bm.faces.new((a[k], a[j], b[j], b[k]))
    if not closed:
        bm.faces.new(rows[0][::-1])
        bm.faces.new(rows[-1])
    return add(name, bm, mat, into)


def text(name, body, size, depth, mat, into, matrix):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.size = size
    curve.extrude = depth
    curve.resolution_u = 2
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(obj)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    return add(name, bm, mat, into, matrix)


def spline(stations, t):
    """catmull rom through rows of numbers, t from 0 to len - 1"""
    i = min(int(t), len(stations) - 2)
    f = t - i
    p0, p1, p2, p3 = (stations[max(0, min(len(stations) - 1, i + k))] for k in (-1, 0, 1, 2))
    return [
        0.5 * (2 * b + (c - a) * f + (2 * a - 5 * b + 4 * c - d) * f * f + (3 * b - a - 3 * c + d) * f**3)
        for a, b, c, d in zip(p0, p1, p2, p3)
    ]


# ---- frame: 40x80 t-slot rails, two slots in each side and one on top
RAIL_Y, RAIL_Z0, RAIL_Z1 = 0.25, 0.055, 0.135
REAR, FRONT = -0.72, 0.70


def slotted(width, height, side_slots, top_slots):
    """a t-slot profile in yz as an outline, slots cut into sides and top"""
    w, h, half, deep = width / 2, height / 2, 0.0045, 0.007

    def edge(start, end, inward, slots):
        start, end, inward = Vector(start), Vector(end), Vector(inward)
        along = (end - start).normalized()
        out = [start]
        for s in slots:
            c = start.lerp(end, s)
            out += [c - along * half, c - along * half + inward * deep, c + along * half + inward * deep, c + along * half]
        return out

    points = edge((-w, -h), (w, -h), (0, 1), [])
    points += edge((w, -h), (w, h), (-1, 0), side_slots)
    points += edge((w, h), (-w, h), (0, -1), top_slots)
    points += edge((-w, h), (-w, -h), (1, 0), side_slots)
    return [(p.x, p.y) for p in points]


# the outline's xy become the rail's yz
ALONG_X = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
ALONG_Y = Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))


def rail(name, x0, x1, y, z, width, height, side_slots, top_slots):
    # cut into lengths, so the occlusion has somewhere to change
    steps = max(1, round((x1 - x0) / 0.12))
    outline = slotted(width, height, side_slots, top_slots)
    bm = bmesh.new()
    rows = [[bm.verts.new((x0 + (x1 - x0) * i / steps, y + py, z + pz)) for py, pz in outline] for i in range(steps + 1)]
    for a, b in zip(rows, rows[1:]):
        for k in range(len(outline)):
            j = (k + 1) % len(outline)
            bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    add(name, bm, "rig-frame", rig_parts)


for side in (-1, 1):
    y = side * RAIL_Y
    rail("rail", REAR, FRONT, y, (RAIL_Z0 + RAIL_Z1) / 2, 0.04, RAIL_Z1 - RAIL_Z0, (0.25, 0.75), (0.5,))
    for x in (REAR - 0.002, FRONT + 0.002):
        add("cap", box(0.005, 0.042, RAIL_Z1 - RAIL_Z0 + 0.002, 0.0015), "rig-rubber", rig_parts, at(x, y, (RAIL_Z0 + RAIL_Z1) / 2))
    # plate feet, flared out from the rail to the floor
    for x, lean in ((REAR + 0.085, -1), (FRONT - 0.085, 1)):
        foot = [(-0.075, 0.0), (0.075, 0.0), (0.05, 0.085), (-0.05, 0.085)]
        bm = prism([(px + lean * (0.02 - pz * 0.2), pz) for px, pz in foot], -0.004, 0.004)
        add("foot", bm, "rig-frame", rig_parts, Matrix.Translation((x, y + side * 0.034, 0.002)) @ Matrix.Rotation(math.radians(side * 9), 4, "X") @ ALONG_Y)
        add("foot-pad", box(0.15, 0.05, 0.005, 0.001), "rig-rubber", rig_parts, at(x + lean * 0.02, y + side * 0.04, 0.0025))
        for px in (-0.03, 0.03):
            add("foot-bolt", cylinder(0.0065, 0.005, 6), "rig-silver", rig_parts, at(x + px, y + side * 0.027, 0.075, rx=90))

INNER = RAIL_Y * 2 - 0.04
for x in (REAR + 0.03, -0.33, 0.06):
    bar("cross", (x, -INNER / 2, 0.095), (x, INNER / 2, 0.095), 0.04, 0.04, "rig-frame", bevel=0.002)
# the plate across the front, under the pedals
bar("front-plate", (FRONT + 0.012, -RAIL_Y - 0.02, 0.092), (FRONT + 0.012, RAIL_Y + 0.02, 0.092), 0.008, 0.095, "rig-frame", bevel=0.002)

# the flat cover along the outer rail, beside the seat
add("cover", box(0.56, 0.105, 0.004, 0.0012), "rig-cover", rig_parts, at(-0.17, -RAIL_Y + 0.012, 0.172, rx=42))
for x in (-0.38, 0.04):
    add("cover-tab", box(0.03, 0.03, 0.04, 0.002), "rig-frame", rig_parts, at(x, -RAIL_Y + 0.004, 0.145))

# ---- posts, bolted to the outside of the rails, leaning back to the seat
POST_LOW, POST_HIGH = (0.435, 0.060), (0.345, 0.745)
CROSS_AT = 0.86
cross_x = POST_LOW[0] + (POST_HIGH[0] - POST_LOW[0]) * CROSS_AT
cross_z = POST_LOW[1] + (POST_HIGH[1] - POST_LOW[1]) * CROSS_AT
post_along = Vector((POST_HIGH[0] - POST_LOW[0], 0, POST_HIGH[1] - POST_LOW[1])).normalized()
for side in (-1, 1):
    y = side * (RAIL_Y + 0.041)
    bar("post", (POST_LOW[0], y, POST_LOW[1]), (POST_HIGH[0], y, POST_HIGH[1]), 0.04, 0.062, "rig-frame", bevel=0.003)
    top = Vector((POST_HIGH[0], y, POST_HIGH[1]))
    bar("post-cap", top, top + post_along * 0.005, 0.042, 0.064, "rig-rubber", bevel=0.0015)
    for t in (0.05, 0.10, 0.62, 0.70, 0.78, 0.86, 0.94):
        spot = Vector((POST_LOW[0], y + side * 0.0205, POST_LOW[1])).lerp(Vector((POST_HIGH[0], y + side * 0.0205, POST_HIGH[1])), t)
        bolt = t in (0.05, 0.10, 0.86)
        add("post-bolt" if bolt else "post-hole", cylinder(0.008 if bolt else 0.0055, 0.006 if bolt else 0.0014, 6 if bolt else 10), "rig-silver" if bolt else "rig-slot", rig_parts, at(*spot, rx=90))
bar("crossbar", (cross_x, -RAIL_Y - 0.022, cross_z), (cross_x, RAIL_Y + 0.022, cross_z), 0.045, 0.045, "rig-frame", bevel=0.003)

# ---- wheelbase, on its plate over the crossbar, tilted up to the driver
TILT = 14
WHEEL = Vector((0.150, 0, 0.815))
base_turn = Matrix.Rotation(math.radians(TILT), 4, "Y")
BASE = Matrix.Translation(WHEEL) @ base_turn


def on_base(x, y, z, rx=0.0, ry=0.0, rz=0.0):
    """x back from the wheel along its column, z up from the column"""
    return BASE @ at(x, y, z, rx, ry, rz)


add("base-plate", box(0.21, 0.13, 0.008, 0.002), "rig-frame", rig_parts, on_base(0.205, 0, -0.064))
for side in (-1, 1):
    add("base-bracket", box(0.075, 0.008, 0.06, 0.002), "rig-frame", rig_parts, at(cross_x - 0.005, side * 0.05, cross_z + 0.035, ry=6))
add("base", box(0.165, 0.118, 0.108, 0.013, 2), "rig-frame", rig_parts, on_base(0.205, 0, -0.004))
for i in range(9):
    add("base-fin", box(0.0045, 0.092, 0.006), "rig-slot", rig_parts, on_base(0.150 + i * 0.0135, 0, 0.0505))
for side in (-1, 1):
    for i in range(4):
        add("base-side-fin", box(0.11, 0.004, 0.0035), "rig-slot", rig_parts, on_base(0.205, side * 0.0585, -0.045 + i * 0.009))
    text("moza", "MOZA", 0.034, 0.0006, "rig-white", rig_parts, on_base(0.205, side * 0.0592, 0.016, rx=90, rz=0 if side < 0 else 180))
add("base-nose", cylinder(0.036, 0.02, 24), "rig-rubber", rig_parts, on_base(0.114, 0, 0, ry=90))
add("base-led", box(0.003, 0.034, 0.005), "rig-blue", rig_parts, on_base(0.288, 0, 0.032))
for y in (-0.03, 0.0, 0.028):
    add("base-plug", box(0.014, 0.014, 0.012, 0.002), "rig-rubber", rig_parts, on_base(0.292, y, -0.022))
# the cables, down from the back of the base and along the crossbar
for y, end in ((-0.03, 0.10), (0.0, 0.17), (0.028, 0.235)):
    start = on_base(0.298, y, -0.022).translation
    path = [
        start,
        start + Vector((0.025, 0.006, -0.012)),
        start + Vector((0.022, 0.03, -0.06)),
        Vector((cross_x + 0.034, end, cross_z + 0.004)),
        Vector((cross_x + 0.038, 0.25, cross_z - 0.03)),
        Vector((cross_x + 0.052, 0.262, cross_z - 0.20)),
        Vector((0.44, 0.268, 0.16)),
    ]
    tube("cable", [spline(path, i * (len(path) - 1) / 22) for i in range(23)], 0.0032, "rig-rubber", sides=5)

# ---- the wheel, about its own centre: x away from the driver, z up
RIM = 0.140
rim_points = [(0, math.sin(a) * RIM, math.cos(a) * RIM) for a in (i * math.tau / 64 for i in range(64))]
tube("rim", rim_points, 0.0165, "rig-rubber", wheel_parts, 14, True)
# the 12 o'clock stripe, a touch thicker than the rim
stripe = [(0, math.sin(a) * RIM, math.cos(a) * RIM) for a in (math.radians(-4.5 + i * 1.5) for i in range(7))]
tube("stripe", stripe, 0.0171, "rig-white", wheel_parts, 14)


def face_plate(points, x0, x1):
    """an outline as the driver sees it (right, up), as a plate facing them"""
    # the driver's right is -y
    return prism([(-r, u) for r, u in points], x0, x1)


def mirrored(points):
    return points + [(-r, u) for r, u in reversed(points)]


hub = mirrored([(0.030, 0.062), (0.062, 0.056), (0.074, 0.030), (0.070, -0.022), (0.052, -0.050), (0.026, -0.062)])
add("hub", face_plate(hub, -0.012, 0.010), "rig-frame", wheel_parts, ALONG_X)
face = mirrored([(0.026, 0.040), (0.046, 0.030), (0.046, -0.026), (0.022, -0.044)])
add("hub-face", face_plate(face, -0.0155, -0.010), "rig-gloss", wheel_parts, ALONG_X)
for side in (-1, 1):
    spoke = [(side * 0.060, 0.020), (side * 0.132, 0.026), (side * 0.134, -0.004), (side * 0.062, -0.016)]
    add("spoke", face_plate(spoke, -0.006, 0.006), "rig-frame", wheel_parts, ALONG_X)
bottom = mirrored([(0.020, -0.050), (0.015, -0.132)])
add("spoke-low", face_plate(bottom, -0.006, 0.006), "rig-frame", wheel_parts, ALONG_X)
add("quick-release", cylinder(0.034, 0.055, 24), "rig-silver", wheel_parts, at(0.038, 0, 0, ry=90))


def dial(name, r, h, right, up, mat, segments=16, out=0.012):
    add(name, cylinder(r, h, segments), mat, wheel_parts, at(-out - h / 2, -right, up, ry=90))


add("logo-ring", ring(0.0155, 0.0135, 0.0012, 32), "rig-white", wheel_parts, at(-0.0160, 0, 0.002, ry=90))
text("logo", "M", 0.021, 0.0005, "rig-white", wheel_parts, at(-0.0160, 0, 0.002) @ Matrix(((0, 0, -1, 0), (-1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1))))
for side in (-1, 1):
    # the pods, upper corners and lower sides
    for right, up, r in ((0.062, 0.040, 0.0085), (0.080, 0.022, 0.0080), (0.063, 0.014, 0.0070), (0.066, -0.012, 0.0070), (0.050, -0.038, 0.0070)):
        dial("button-ring", r + 0.0022, 0.004, side * right, up, "rig-rubber", 18, 0.0105)
        dial("button", r * 0.72, 0.0062, side * right, up, "rig-white" if (up in (0.040, -0.012)) else "rig-blue", 14, 0.0105)
    dial("knob", 0.0095, 0.013, side * 0.024, -0.043, "rig-rubber", 18, 0.0105)
    add("knob-mark", box(0.0008, 0.0014, 0.0075), "rig-white", wheel_parts, at(-0.0239, -side * 0.024, -0.040))
    # paddles behind the spokes
    paddle = [(side * 0.052, 0.034), (side * 0.098, 0.052), (side * 0.108, 0.030), (side * 0.100, -0.018), (side * 0.056, -0.010)]
    add("paddle", face_plate(paddle, 0.018, 0.021), "rig-silver", wheel_parts, ALONG_X)
# the rev lights, an arc over the hub
for i in range(10):
    a = math.radians(-31.5 + i * 7)
    dial("rev", 0.0027, 0.002, math.sin(a) * 0.066, math.cos(a) * 0.066 - 0.013, "rig-blue", 10, 0.0118)

# ---- pedals, on a slotted deck between the rails
deck_z = RAIL_Z1 + 0.006
for x in (0.47, 0.545, 0.62):
    bar("deck", (x, -INNER / 2, deck_z), (x, INNER / 2, deck_z), 0.045, 0.01, "rig-frame", bevel=0.0015)
    for y in (-0.15, -0.02, 0.15):
        add("deck-slot", box(0.008, 0.07, 0.001), "rig-slot", rig_parts, at(x, y, deck_z + 0.0052))
add("heel", box(0.012, 0.40, 0.055, 0.0015), "rig-frame", rig_parts, at(0.462, 0, deck_z + 0.03, ry=-18))
for i in range(12):
    add("heel-hole", cylinder(0.006, 0.0012, 8), "rig-slot", rig_parts, at(0.4555, -0.165 + i * 0.03, deck_z + 0.031, ry=72))
for y in (-0.10, 0.075):
    for side in (-1, 1):
        add("pedal-cheek", box(0.17, 0.005, 0.045, 0.001), "rig-frame", rig_parts, at(0.565, y + side * 0.024, deck_z + 0.026))
    foot, tip = Vector((0.515, y, deck_z + 0.03)), Vector((0.560, y, deck_z + 0.215))
    lean = (tip - foot).normalized()
    bar("pedal-arm", foot, tip - lean * 0.03, 0.016, 0.014, "rig-frame", bevel=0.0015)
    pitch = math.degrees(math.atan2(lean.x, lean.z))
    pad = foot.lerp(tip, 0.74) + Vector((-0.012, 0, 0))
    PAD = at(*pad, ry=pitch)
    add("pedal-pad", box(0.006, 0.062, 0.115, 0.0022), "rig-frame", rig_parts, PAD)
    for row in range(5):
        for col in range(3):
            add("pedal-hole", cylinder(0.0058, 0.0012, 8), "rig-silver" if row in (0, 4) and col != 1 else "rig-slot", rig_parts, PAD @ at(-0.0032, -0.018 + col * 0.018, -0.040 + row * 0.020, ry=90))
    # the damper, from halfway up the arm down to the front of the deck
    upper, lower = foot.lerp(tip, 0.42) + Vector((0.008, 0, 0)), Vector((0.655, y, deck_z + 0.028))
    middle = upper.lerp(lower, 0.38)
    tube("damper-rod", [upper, middle], 0.006, "rig-frame")
    tube("damper", [middle, upper.lerp(lower, 0.92)], 0.0155, "rig-silver", sides=16)
    tube("damper-end", [upper.lerp(lower, 0.88), lower], 0.0175, "rig-rubber", sides=16)

# ---- seat: one closed section swept from the top of the head rest down the
# back and out along the cushion. each station: x, z, half width, how far the
# bolsters stand up, how thick the middle is
STATIONS = [
    (-0.634, 1.212, 0.150, 0.014, 0.008),
    (-0.630, 1.170, 0.198, 0.135, 0.050),
    (-0.605, 1.080, 0.214, 0.205, 0.058),
    (-0.578, 0.990, 0.190, 0.165, 0.055),
    (-0.548, 0.905, 0.200, 0.115, 0.052),
    (-0.510, 0.800, 0.232, 0.150, 0.052),
    (-0.462, 0.680, 0.232, 0.185, 0.054),
    (-0.405, 0.555, 0.212, 0.165, 0.056),
    (-0.345, 0.440, 0.206, 0.140, 0.060),
    (-0.268, 0.345, 0.206, 0.135, 0.066),
    (-0.160, 0.300, 0.208, 0.140, 0.072),
    (-0.045, 0.308, 0.214, 0.135, 0.080),
    (0.070, 0.338, 0.218, 0.105, 0.085),
    (0.150, 0.354, 0.216, 0.060, 0.080),
    (0.192, 0.338, 0.208, 0.026, 0.060),
    (0.205, 0.306, 0.196, 0.006, 0.030),
]
# half the section, from the middle of the seat round to the middle of the
# shell: across (share of the half width), up (share of the bolster), down
# (share of the thickness)
SECTION = [
    (0.00, 0.00, 0.0),
    (0.30, 0.00, 0.0),
    (0.58, 0.02, 0.0),
    (0.74, 0.22, 0.0),
    (0.84, 0.62, 0.0),
    (0.92, 0.94, 0.0),
    (1.01, 1.00, 0.0),
    (1.09, 0.84, 0.0),
    (1.10, 0.45, 0.0),
    (1.04, 0.05, 0.3),
    (0.88, 0.00, 0.85),
    (0.55, 0.00, 1.0),
    (0.00, 0.00, 1.0),
]
FABRIC_UNTIL = 8  # the section's station where the fabric meets the shell
ALONG, HALF = 60, 26


def seat_frame(t):
    x, z, w, b, d = spline(STATIONS, t)
    before, after = spline(STATIONS, max(0, t - 0.02)), spline(STATIONS, min(len(STATIONS) - 1, t + 0.02))
    along = Vector((after[0] - before[0], 0, after[1] - before[1])).normalized()
    # toward the driver: forward on the back, up on the cushion
    out = Vector((-along.z, 0, along.x))
    return Vector((x, 0, z)), out, w, b, d


def seat_point(t, s, lift=0.0):
    origin, out, w, b, d = seat_frame(t)
    across, up, down = spline(SECTION, s)
    return origin + Vector((0, across * w, 0)) + out * (up * b - down * d + lift)


bm = bmesh.new()
rows, shell = [], []
last = len(SECTION) - 1
for i in range(ALONG + 1):
    t = (len(STATIONS) - 1) * i / ALONG
    half = [seat_point(t, last * k / HALF) for k in range(HALF + 1)]
    other = [Vector((p.x, -p.y, p.z)) for p in half[1:-1]][::-1]
    rows.append([bm.verts.new(p) for p in half + other])
count = len(rows[0])
for a, b in zip(rows, rows[1:]):
    for k in range(count):
        j = (k + 1) % count
        face = bm.faces.new((a[k], a[j], b[j], b[k]))
        spot = min(k, count - 1 - k) * last / HALF
        shell.append(spot >= FABRIC_UNTIL)
for row in (rows[0], rows[-1]):
    bm.faces.new(row)
seat = add("seat", bm, "rig-fabric", rig_parts, None, 80)
seat.data.materials.append(material("rig-gloss"))
for poly, is_shell in zip(seat.data.polygons, shell):
    poly.material_index = 1 if is_shell else 0

# the harness openings, cut through the back under the head wings, with trim
HOLE_T = 3.35
hole_origin, hole_out, _, _, hole_depth = seat_frame(HOLE_T)
hole_turn = Matrix((Vector((0, 1, 0)), hole_out.cross(Vector((0, 1, 0))), hole_out)).transposed().to_4x4()
for side in (-1, 1):
    # taller at the inside, like the real ones
    outline = [(side * r, u) for r, u in ((0.042, -0.040), (0.104, -0.030), (0.118, -0.014), (0.108, 0.034), (0.092, 0.046), (0.050, 0.046), (0.038, 0.032))]
    hole = Matrix.Translation(hole_origin) @ hole_turn
    if (hole.to_3x3() @ Vector((0, 1, 0))).z < 0:
        outline = [(r, -u) for r, u in outline]
    cutter = add("cutter", prism(outline, -0.12, 0.12), "rig-slot", [], hole)
    cut = seat.modifiers.new("hole", "BOOLEAN")
    cut.operation = "DIFFERENCE"
    cut.solver = "EXACT"
    cut.object = cutter
    bpy.context.view_layer.objects.active = seat
    bpy.ops.object.modifier_apply(modifier=cut.name)
    bpy.data.objects.remove(cutter)
    middle = Vector((sum(p[0] for p in outline) / len(outline), sum(p[1] for p in outline) / len(outline)))
    bm = bmesh.new()
    loops = []
    for grow, z in ((0.98, -hole_depth - 0.004), (0.98, 0.006), (1.17, 0.006), (1.22, -0.004)):
        loops.append([bm.verts.new((middle.x + (x - middle.x) * grow, middle.y + (y - middle.y) * grow, z)) for x, y in outline])
    for a, b in zip(loops, loops[1:]):
        for k in range(len(outline)):
            j = (k + 1) % len(outline)
            bm.faces.new((a[k], a[j], b[j], b[k]))
    # an open sleeve: facing into the opening, so not left to recalc alone
    trim = add("hole-trim", bm, "rig-gloss", rig_parts, hole)
    centre = hole @ Vector((middle.x, middle.y, 0))
    first = trim.data.polygons[0]
    if first.normal.dot(centre - first.center) < 0:
        trim.data.flip_normals()
harden(seat, 60)


def pad(t0, t1, s0, s1, rise, name="pad", down=5, across=8):
    """a quilted cushion lying on the seat, s across it (negative: left)"""
    bm = bmesh.new()
    grid = []
    for i in range(down + 1):
        v = i / down
        row = []
        for k in range(across + 1):
            u = k / across
            s = s0 + (s1 - s0) * u
            puff = (1 - (2 * v - 1) ** 4) * (1 - (2 * u - 1) ** 6)
            p = seat_point(t0 + (t1 - t0) * v, abs(s), -0.003 + rise * puff)
            row.append(bm.verts.new((p.x, math.copysign(p.y, s) if s else 0, p.z)))
        grid.append(row)
    for a, b in zip(grid, grid[1:]):
        for k in range(across):
            bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
    obj = add(name, bm, "rig-fabric", rig_parts, None, 80)
    # an open sheet: turned toward the driver
    _, out, *_ = seat_frame((t0 + t1) / 2)
    poly = obj.data.polygons[len(obj.data.polygons) // 2]
    if poly.normal.dot(out) < 0:
        obj.data.flip_normals()


for t0, t1 in ((4.45, 5.18), (5.18, 5.92), (5.92, 6.68), (6.68, 7.46), (7.46, 8.3)):
    pad(t0, t1, -2.25, 2.25, 0.017)
pad(0.9, 2.9, -1.9, 1.9, 0.014)
for s0, s1 in ((-2.3, 0.0), (0.0, 2.3)):
    pad(9.5, 12.0, s0, s1, 0.018, down=8, across=6)
    pad(12.0, 13.4, s0, s1, 0.018, down=6, across=6)

# slotted side brackets, the seat's feet on the rails and the slider bar
for side in (-1, 1):
    y = side * 0.222
    plate = [(-0.30, 0.135), (0.09, 0.135), (0.09, 0.215), (0.05, 0.265), (-0.22, 0.265), (-0.30, 0.225)]
    add("bracket", prism(plate, -0.003, 0.003), "rig-frame", rig_parts, Matrix.Translation((0, y, 0)) @ ALONG_Y)
    for x in (-0.20, 0.0):
        add("bracket-slot", box(0.09, 0.0015, 0.010), "rig-slot", rig_parts, at(x, y + side * 0.0035, 0.225))
        add("bracket-bolt", cylinder(0.008, 0.007, 6), "rig-silver", rig_parts, at(x + 0.02, y + side * 0.005, 0.225, rx=90))
    bar("slider", (-0.34, side * 0.18, 0.128), (0.12, side * 0.18, 0.128), 0.03, 0.022, "rig-frame", bevel=0.002)
bow = [(0.02, -0.17, 0.150), (0.17, -0.17, 0.150), (0.205, -0.155, 0.152), (0.215, -0.12, 0.154), (0.215, 0.12, 0.154), (0.205, 0.155, 0.152), (0.17, 0.17, 0.150), (0.02, 0.17, 0.150)]
tube("slider-bar", bow, 0.0065, "rig-rubber")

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
        ("side", (-0.75, -2.3, 1.5), (-0.02, 0, 0.55), 38),
        ("front", (2.0, -0.95, 1.55), (0, 0, 0.55), 38),
        ("rear", (-1.75, -1.35, 1.6), (0, 0, 0.55), 38),
        ("seated", (-0.36, 0, 1.08), (0.6, 0, 0.80), 75),
        ("wheel", (-0.30, -0.12, 1.0), (0.2, 0, 0.80), 45),
        ("pedals", (0.95, -0.55, 0.75), (0.5, 0, 0.2), 45),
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
    export_texcoords=False,
    export_normals=True,
    export_materials="EXPORT",
    export_vertex_color="ACTIVE",
    export_extras=False,
)
print(f"[sim rig] wrote {out_path}")
