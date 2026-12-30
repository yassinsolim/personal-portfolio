# the open ayn thor on the desk: the white one, a dual screen clamshell handheld.
# usage: blender -b -P scripts/blender/build-ayn-thor.py -- --out models-src/models/Props/ayn_thor.glb [--preview C:/some/dir]
#
# built in millimetres in blender's frame (z up): x is right, -y faces whoever plays,
# z = 0 is the underside. the positions were measured on ayn's own product photos, the
# colours come from photos of the white model: its deck is white glass around a black
# panel, the sticks are light grey over cyan rings and the ayn key is grey metal.
# the two displays are their own meshes, thor_screen_top (16:9) and thor_screen_bottom
# (1240 by 1080), with uvs. World/Thor.ts paints them.
import math
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
out_path = argv[argv.index("--out") + 1] if "--out" in argv else "models-src/models/Props/ayn_thor.glb"
preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None

MM = 0.001
FRONT, REAR = -45.5, 48.5
HALF = 75.0
TOP = 16.0
AXIS_Y, AXIS_Z = 42.4, 18.9
OPEN = 148          # the hinge's far detent
LEAN = 3.1          # the grips hold the rear up
SEAM = 53.2         # x where the hinge barrel is split
PORT_Z = 8.7
STICKS = ((-56.3, 14.2), (55.6, -14.7))
DPAD = (-55.4, -15.0)
FACE = (56.2, 15.5)
SMALL = {"select": (-46.3, 31.9), "start": (46.3, 31.9), "home": (-45.8, -35.8), "back": (45.8, -35.8)}

# material: base color, roughness, metalness, emission strength
MATERIALS = {
    "thor-shell": ((0.80, 0.795, 0.78), 0.42, 0.0, 0),
    "thor-face": ((0.82, 0.815, 0.80), 0.14, 0.0, 0),
    "thor-button": ((0.76, 0.755, 0.745), 0.34, 0.0, 0),
    "thor-part": ((0.70, 0.695, 0.685), 0.38, 0.0, 0),
    "thor-stick": ((0.36, 0.36, 0.365), 0.55, 0.0, 0),
    "thor-well": ((0.52, 0.74, 0.78), 0.30, 0.0, 0),
    "thor-glass": ((0.004, 0.004, 0.006), 0.07, 0.0, 0),
    "thor-dark": ((0.012, 0.012, 0.014), 0.7, 0.0, 0),
    "thor-mark": ((0.30, 0.30, 0.31), 0.5, 0.0, 0),
    "thor-metal": ((0.44, 0.44, 0.45), 0.32, 0.85, 0),
    "thor-led": ((0.05, 0.80, 0.95), 0.4, 0.0, 1.0),
}

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
parts = []


def material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    color, roughness, metalness, glow = MATERIALS[name]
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


def add(name, bm, mat, matrix=None, hard=35, closed=True):
    if matrix is not None:
        bm.transform(matrix)
        if matrix.determinant() < 0:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
    if closed:
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        face.smooth = True
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(material(mat))
    mesh.set_sharp_from_angle(angle=math.radians(hard))
    parts.append(obj)
    return obj


def loft(name, rows, mat, matrix=None, hard=35, caps=(True, True)):
    """rows of points, each a closed outline, skinned one to the next"""
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in row] for row in rows]
    count = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for i in range(count):
            j = (i + 1) % count
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if caps[0]:
        bm.faces.new(rings[0][::-1])
    if caps[1]:
        bm.faces.new(rings[-1])
    return add(name, bm, mat, matrix, hard, closed=all(caps))


def lathe(name, profile, mat, matrix=None, segments=48, hard=35, caps=(True, True), shape=None):
    """(radius, z) rows turned about z"""
    rows = []
    for index, (r, z) in enumerate(profile):
        row = []
        for k in range(segments):
            a = k * math.tau / segments
            radius = shape(index, k, r) if shape else r
            row.append((radius * math.cos(a), radius * math.sin(a), z))
        rows.append(row)
    return loft(name, rows, mat, matrix, hard, caps)


def from_curve(name, curve, mat, matrix, hard=35):
    obj = bpy.data.objects.new(name, curve)
    scene.collection.objects.link(obj)
    bpy.context.view_layer.update()
    mesh = bpy.data.meshes.new_from_object(obj.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(obj)
    bm = bmesh.new()
    bm.from_mesh(mesh)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-4)
    return add(name, bm, mat, matrix, hard)


def plate(name, outlines, z0, z1, bevel, mat, matrix=None, steps=1, hard=35):
    """an outline with holes, from z0 to z1, its rims rounded by bevel"""
    curve = bpy.data.curves.new(name, "CURVE")
    curve.dimensions = "2D"
    curve.fill_mode = "BOTH"
    curve.extrude = max(1e-4, (z1 - z0) / 2 - bevel)
    curve.bevel_depth = bevel
    curve.bevel_resolution = steps - 1
    curve.offset = -bevel
    for points in outlines:
        spline = curve.splines.new("POLY")
        spline.points.add(len(points) - 1)
        for p, (x, y) in zip(spline.points, points):
            p.co = (x, y, 0, 1)
        spline.use_cyclic_u = True
    middle = Matrix.Translation((0, 0, (z0 + z1) / 2))
    return from_curve(name, curve, mat, middle if matrix is None else matrix @ middle, hard)


def text(name, body, size, mat, matrix, depth=0.03, spacing=1.0):
    curve = bpy.data.curves.new(name, "FONT")
    curve.body = body
    curve.size = size
    curve.extrude = depth
    curve.resolution_u = 2
    curve.space_character = spacing
    curve.align_x = "CENTER"
    curve.align_y = "CENTER"
    return from_curve(name, curve, mat, matrix)


def rounded(points, n=6):
    """(x, y, radius) corners to an outline"""
    out = []
    count = len(points)
    for i, (x, y, r) in enumerate(points):
        p = Vector((x, y))
        a = Vector(points[i - 1][:2]) - p
        b = Vector(points[(i + 1) % count][:2]) - p
        half = a.angle(b) / 2
        cut = min(r / math.tan(half), a.length * 0.49, b.length * 0.49)
        r = cut * math.tan(half)
        start, end = p + a.normalized() * cut, p + b.normalized() * cut
        center = p + (a.normalized() + b.normalized()).normalized() * (r / math.sin(half))
        u, v = start - center, end - center
        sweep = u.angle(v) if r > 1e-6 else 0
        turn = 1 if u.x * v.y - u.y * v.x > 0 else -1
        for k in range(n + 1):
            t = turn * sweep * k / n
            out.append((center.x + u.x * math.cos(t) - u.y * math.sin(t), center.y + u.x * math.sin(t) + u.y * math.cos(t)))
    return out


def rrect(w, h, r, cx=0.0, cy=0.0, n=4):
    return rounded([(cx - w / 2, cy - h / 2, r), (cx + w / 2, cy - h / 2, r), (cx + w / 2, cy + h / 2, r), (cx - w / 2, cy + h / 2, r)], n)


def pill(w, h, cx=0.0, cy=0.0, n=8):
    return rrect(w, h, h / 2 - 0.001, cx, cy, n)


def circle(r, cx=0.0, cy=0.0, n=32):
    return [(cx + r * math.cos(i * math.tau / n), cy + r * math.sin(i * math.tau / n)) for i in range(n)]


def arc(count, start, end):
    return [math.radians(start + (end - start) * k / (count - 1)) for k in range(count)]


def at(x, y, z=0.0):
    return Matrix.Translation((x, y, z))


def rows_of(outline, levels):
    return [[(x, y, z) for x, y in outline(inset)] for z, inset in levels]


# local xy to the front edge, looking at it from the front, and the same for the back
LOOK_FRONT = at(0, FRONT) @ Matrix(((1, 0, 0, 0), (0, 0, -1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
LOOK_BACK = at(0, REAR) @ Matrix(((-1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
ACROSS = Matrix(((0, 0, 1, 0), (1, 0, 0, 0), (0, 1, 0, 0), (0, 0, 0, 1)))  # local xy to world yz

# ---- the deck's shell: a round lower edge, a rim around the glass
def deck_outline(inset):
    r = lambda v: max(v - inset, 0.4)
    return rounded([(-HALF + inset, FRONT + inset, r(9)), (HALF - inset, FRONT + inset, r(9)),
                    (HALF - inset, REAR - inset, r(4)), (-HALF + inset, REAR - inset, r(4))], 8)


levels = [(6.5 - 6.5 * math.sin(a), 6.5 - 6.5 * math.cos(a)) for a in arc(8, 90, 0)]
levels += [(TOP - 1.0 + math.sin(a), 1.0 - math.cos(a)) for a in arc(5, 0, 90)]
levels += [(TOP, 1.25), (TOP - 0.15, 1.35), (TOP - 1.6, 1.35)]
loft("deck", rows_of(deck_outline, levels), "thor-shell", caps=(True, False))

# the white glass, notched for the chin and cut for every control
k, chin = 1.42, 26.4
glass = rounded([(-HALF + k, FRONT + k, 7.6), (-chin, FRONT + k, 0.5), (-chin, -37.3, 1.4), (chin, -37.3, 1.4), (chin, FRONT + k, 0.5),
                 (HALF - k, FRONT + k, 7.6), (HALF - k, 36.4, 0.6), (-HALF + k, 36.4, 0.6)], 7)
holes = [circle(12.0, *p, n=48) for p in STICKS] + [circle(11.0, *DPAD, n=48), circle(13.8, *FACE, n=48)]
holes += [circle(2.45, *p, n=24) for p in SMALL.values()]
holes += [pill(11, 1.5, x, -35.8) for x in (-58.6, 58.6)] + [circle(0.5, -46.4, 0.2, 12)]
panel = rrect(78.6, 68.6, 1.6)
plate("deck-glass", [glass, *holes, rrect(78.9, 68.9, 1.7)], TOP - 0.85, TOP, 0.12, "thor-face")
plate("panel", [panel], TOP - 0.85, TOP - 0.01, 0.08, "thor-glass")
plate("under-glass", [rrect(130, 3, 0.2, 0, -35.8)], TOP - 1.1, TOP - 0.9, 0, "thor-dark")
plate("mic", [circle(0.7, -46.4, 0.2, 12)], TOP - 0.7, TOP - 0.5, 0, "thor-dark")

# the trough the barrel turns in
trough = [(36.2, TOP - 0.2)] + [(AXIS_Y + 6.6 * math.cos(a), AXIS_Z + 6.6 * math.sin(a)) for a in arc(13, 206, 334)] + [(REAR - 0.6, TOP - 0.2)]
bm = bmesh.new()
rails = [[bm.verts.new((x, y, z)) for y, z in trough] for x in (-SEAM - 0.2, SEAM + 0.2)]
for i in range(len(trough) - 1):
    bm.faces.new((rails[0][i], rails[1][i], rails[1][i + 1], rails[0][i + 1]))
bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
if bm.faces[0].normal.z < 0:
    bmesh.ops.reverse_faces(bm, faces=bm.faces)
add("trough", bm, "thor-part", closed=False)

# ---- the chin with the ayn key between two pads
ramp = rounded([(-26.2, 14.0, 0.2), (26.2, 14.0, 0.2), (26.2, 15.9, 0.6), (24.0, 17.7, 0.9), (-24.0, 17.7, 0.9), (-26.2, 15.9, 0.6)], 4)
plate("chin", [ramp], -8.1, -0.05, 0.4, "thor-shell", LOOK_FRONT, 2)
key_y = FRONT + 4.0
plate("key-gap", [rrect(10.3, 5.0, 1.0, 0, key_y)], 17.6, 17.74, 0, "thor-dark")
plate("ayn-key", [rrect(9.6, 4.3, 0.8, 0, key_y)], 16.5, 17.95, 0.18, "thor-metal")
text("ayn-logo", "\u039bYN", 3.0, "thor-dark", at(0, key_y, 17.97), spacing=1.12)
for x in (-20, 20):
    lathe("pad", [(1.95, 17.4), (1.95, 18.25), (1.6, 18.5), (0.4, 18.55)], "thor-button", at(x, key_y), 24)

# ---- the front edge: volume, power, usb-c, the headphone jack and the card slot
for name, w, x in (("volume", 19.8, -39.5), ("power", 9.8, -18.8)):
    plate(f"{name}-gap", [pill(w + 1.3, 5.9, x, PORT_Z)], -0.1, 0.03, 0, "thor-mark", LOOK_FRONT)
    plate(name, [pill(w, 4.6, x, PORT_Z)], -0.4, 0.55, 0.3, "thor-button", LOOK_FRONT, 2)
for w, h, x in ((2.4, 0.4, -46.6), (2.4, 0.4, -32.6), (0.4, 2.4, -32.6)):
    plate("volume-mark", [rrect(w, h, 0.05, x, PORT_Z)], 0.5, 0.6, 0, "thor-mark", LOOK_FRONT)
ring = [(-18.8 + 1.05 * math.cos(a), PORT_Z - 0.1 + 1.05 * math.sin(a)) for a in arc(15, 125, 415)]
ring += [(-18.8 + 0.8 * math.cos(a), PORT_Z - 0.1 + 0.8 * math.sin(a)) for a in arc(15, 415, 125)]
plate("power-mark", [ring], 0.5, 0.6, 0, "thor-mark", LOOK_FRONT)
plate("power-mark", [rrect(0.25, 1.2, 0.05, -18.8, PORT_Z + 0.7)], 0.5, 0.6, 0, "thor-mark", LOOK_FRONT)
plate("usb-hole", [pill(9.2, 3.4, 7.8, PORT_Z - 0.3)], -0.1, 0.03, 0, "thor-dark", LOOK_FRONT)
plate("usb-shell", [pill(9.2, 3.4, 7.8, PORT_Z - 0.3), pill(8.4, 2.6, 7.8, PORT_Z - 0.3)], -0.05, 0.12, 0, "thor-metal", LOOK_FRONT)
plate("usb-tongue", [rrect(6.4, 0.8, 0.2, 7.8, PORT_Z - 0.3)], 0, 0.07, 0, "thor-mark", LOOK_FRONT)
plate("jack-hole", [circle(1.9, 23, PORT_Z - 0.8, 24)], -0.1, 0.05, 0, "thor-dark", LOOK_FRONT)
plate("jack-ring", [circle(2.9, 23, PORT_Z - 0.8, 24), circle(1.9, 23, PORT_Z - 0.8, 24)], -0.05, 0.12, 0, "thor-part", LOOK_FRONT)
plate("card-gap", [pill(20.6, 5.7, 40, PORT_Z)], -0.1, 0.03, 0, "thor-mark", LOOK_FRONT)
plate("card-cover", [pill(20.0, 5.1, 40, PORT_Z)], -0.2, 0.10, 0.06, "thor-shell", LOOK_FRONT)
text("card-text", "TF CARD", 2.5, "thor-mark", LOOK_FRONT @ at(40, PORT_Z, 0.11), 0.02, 1.05)
for x in (-69.2, 69.2):
    # the corner has begun to turn here, the slot is set a little back
    plate("lanyard", [rrect(2.0, 3.6, 0.5, x, 11)], -0.55, -0.2, 0, "thor-dark", LOOK_FRONT)
for x in (-24, 0, 24):
    plate("vent", [pill(19, 2.4, x, 8.2)], -0.1, 0.04, 0, "thor-dark", LOOK_BACK)

# ---- sticks: a lit ring at the foot of a white bowl, a knurled cap with a hollow top
def knurl(row, k, r):
    return r + (0.22 if (row + k) % 2 else -0.06) if 3 <= row <= 7 else r


for x, y in STICKS:
    here = at(x, y)
    bowl = [(12.35, 15.0), (12.35, 16.05), (12.1, 16.3), (11.75, 16.3), (11.4, 16.0), (11.0, 15.2), (10.4, 13.7), (9.8, 12.7), (9.4, 12.4), (3.0, 12.4)]
    lathe("bowl-rim", bowl[:5], "thor-face", here, 56, caps=(False, False))
    lathe("bowl", bowl[4:], "thor-well", here, 56, caps=(False, False))
    plate("led", [circle(9.3, n=48), circle(3.9, n=24)], 12.4, 12.62, 0, "thor-led", here)
    lathe("stick-post", [(4.6, 12.0), (3.4, 13.4), (3.4, 15.2)], "thor-dark", here, 24)
    cap = [(3.0, 14.2), (5.8, 14.25), (6.8, 14.5), (7.1, 14.9), (7.3, 15.6), (7.35, 16.3), (7.3, 17.0), (7.1, 17.7), (6.85, 18.15),
           (6.4, 18.42), (6.0, 18.42), (5.7, 18.25), (5.3, 17.98), (3.8, 17.76), (1.6, 17.64)]
    lathe("stick", cap, "thor-stick", here, 64, 50, shape=knurl)

# ---- the d-pad: one white cross on a disc
x, y = DPAD
here = at(x, y)
lathe("dpad-disc", [(10.8, 14.0), (10.8, 15.55), (10.6, 15.75), (0.5, 15.75)], "thor-face", here, 56)
arm, w, r = 9.7, 3.35, 0.9
cross = rounded([(-arm, -w, r), (-w, -w, 0.5), (-w, -arm, r), (w, -arm, r), (w, -w, 0.5), (arm, -w, r),
                 (arm, w, r), (w, w, 0.5), (w, arm, r), (-w, arm, r), (-w, w, 0.5), (-arm, w, r)], 4)
grown = [(px * 1.045, py * 1.045) for px, py in cross]
plate("dpad-gap", [grown], 15.7, 15.8, 0, "thor-mark", here)
plate("dpad", [cross], 15.2, 18.0, 0.45, "thor-button", here, 3)
glyph = [(-0.8, -1.0), (0.95, 0), (-0.8, 1.0)]
for quarter in range(4):
    turn = here @ Matrix.Rotation(math.pi / 2 * quarter, 4, "Z")
    plate("dpad-arrow", [glyph], 17.97, 18.03, 0, "thor-mark", turn @ at(7.0, 0))
    plate("dpad-crease", [rrect(3.4, 0.16, 0.02)], 17.97, 18.02, 0, "thor-mark", turn @ Matrix.Rotation(math.pi / 4, 4, "Z") @ at(2.3, 0))

# ---- face buttons
x, y = FACE
lathe("face-disc", [(13.6, 14.0), (13.6, 15.7), (13.4, 15.9), (0.5, 15.9)], "thor-face", at(x, y), 64)
for letter, dx, dy in (("X", 0, 8.2), ("A", 8.2, 0), ("B", 0, -8.2), ("Y", -8.2, 0)):
    here = at(x + dx, y + dy)
    plate("key-gap", [circle(4.62, n=36)], 15.85, 15.95, 0, "thor-mark", here)
    lathe("key", [(4.35, 15.0), (4.35, 17.4), (4.25, 17.75), (4.0, 18.0), (3.6, 18.14), (3.0, 18.2), (0.4, 18.24)], "thor-button", here, 36, 50)
    text("key-letter", letter, 4.6, "thor-mark", here @ at(0, 0, 18.25))
for name, (x, y) in SMALL.items():
    here = at(x, y)
    lathe(name, [(2.15, 14.8), (2.15, 16.75), (2.05, 16.95), (1.85, 17.05), (0.2, 17.05)], "thor-button", here, 24, 40)
    lathe(f"{name}-gap", [(2.5, 15.2), (2.5, 15.5), (0.2, 15.5)], "thor-mark", here, 24)
    lathe(f"{name}-mark", [(0.95, 17.0), (0.95, 17.1), (0.65, 17.1), (0.65, 17.0)], "thor-mark", here, 20)

# ---- shoulders: bumper over trigger, with the grip swelling under each
for side in (-1, 1):
    flip = Matrix.Diagonal((side, 1, 1, 1))
    curve = [(4 + 38 * t, 7.6 - 12.0 * (t * t * (3 - 2 * t))) for t in (k / 12 for k in range(13))]
    plate("swell", [curve + [(45.6, -4.4), (47.4, -2.6), (47.8, 1.0), (47.8, 9.0), (4, 9.0)]], 50.4, 74.6, 2.0, "thor-shell", flip @ ACROSS, 3)

    # the hinge's fixed ends, round on top and square below
    def section(x, inset):
        r = 6.15 - inset
        over = [(x, AXIS_Y + r * math.cos(a), AXIS_Z + r * math.sin(a)) for a in arc(15, 0, 180)]
        return over + [(x, AXIS_Y - r, 13.0), (x, AXIS_Y + r, 13.0)]
    ends = [section(SEAM + 0.15, 0.35), section(SEAM + 0.5, 0)]
    ends += [section(74.7 - 3.6 * (1 - math.sin(a)), 3.6 * (1 - math.cos(a))) for a in arc(6, 0, 90)]
    loft("hinge-end", ends, "thor-shell", flip, 40)

    back = flip @ at(0, REAR) @ Matrix(((1, 0, 0, 0), (0, 0, 1, 0), (0, 1, 0, 0), (0, 0, 0, 1)))
    plate("bumper", [rounded([(50.3, 7.5, 1.0), (75.9, 7.5, 1.6), (75.9, 12.9, 1.6), (50.3, 12.9, 1.0)], 4)], -8.5, 2.3, 0.7, "thor-part", back, 3)
    lip = [(63.1 + 11.4 * math.copysign(abs(math.cos(a)) ** 0.82, math.cos(a)), 6.9 - 10.9 * abs(math.sin(a)) ** 0.9) for a in arc(25, 0, 180)]
    plate("trigger", [lip], -7.5, 3.1, 0.9, "thor-part", back, 3)
    for body, z, out in (("1", 10.2, 2.31), ("2", 2.4, 3.11)):
        text("shoulder-mark", ("L" if side < 0 else "R") + body, 3.0, "thor-mark", LOOK_BACK @ at(-side * 63, z, out))

# ---- the lid. its frame: y runs up the lid from the hinge, z = 0 is the glass
LID = at(0, AXIS_Y, AXIS_Z) @ Matrix.Rotation(math.radians(180 - OPEN), 4, "X")
low, high = 6.0, 88.4


def lid_outline(inset):
    r = lambda v: max(v - inset, 0.3)
    return rounded([(-74.5 + inset, low + inset, r(1.2)), (74.5 - inset, low + inset, r(1.2)),
                    (74.5 - inset, high - inset, r(8.8)), (-74.5 + inset, high - inset, r(8.8))], 8)


levels = [(-3.2 - 3.2 * math.sin(a), 3.2 - 3.2 * math.cos(a)) for a in arc(7, 90, 0)]
levels += [(-0.8 + 0.8 * math.sin(a), 0.8 - 0.8 * math.cos(a)) for a in arc(4, 0, 90)]
levels += [(0, 1.0), (-0.1, 1.08), (-0.9, 1.08)]
loft("lid", rows_of(lid_outline, levels), "thor-shell", LID, caps=(True, False))
plate("lid-glass", [lid_outline(1.14)], -0.85, -0.05, 0.1, "thor-glass", LID)
TURN = Matrix.Rotation(math.pi / 2, 4, "Y")
lathe("barrel", [(5.3, -SEAM), (5.85, -SEAM + 0.45), (5.85, SEAM - 0.45), (5.3, SEAM)], "thor-shell", LID @ TURN, 40)
plate("barrel-web", [rrect(2 * SEAM - 0.4, 5.5, 0.2, 0, 4.6)], -5.6, -1.0, 0.2, "thor-shell", LID)


# ---- the displays
def screen(name, w, h, matrix, cy=0.0):
    mesh = bpy.data.meshes.new(name)
    corners = [(-w / 2, cy - h / 2, 0), (w / 2, cy - h / 2, 0), (w / 2, cy + h / 2, 0), (-w / 2, cy + h / 2, 0)]
    mesh.from_pydata([matrix @ Vector(c) for c in corners], [], [(0, 1, 2, 3)])
    layer = mesh.uv_layers.new(name="uv")
    for loop, uv in zip(layer.data, ((0, 0), (1, 0), (1, 1), (0, 1))):
        loop.uv = uv
    mat = bpy.data.materials.new(name.replace("_", "-"))
    mat.use_nodes = True
    # a texture that isn't one flat color, or the optimizer drops the uvs
    image = bpy.data.images.new(name, 4, 4)
    image.pixels = [0.02, 0.02, 0.03, 1.0, 0.0, 0.0, 0.0, 1.0] * 8
    image.pack()
    node = mat.node_tree.nodes.new("ShaderNodeTexImage")
    node.image = image
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    mat.node_tree.links.new(node.outputs["Color"], bsdf.inputs["Base Color"])
    bsdf.inputs["Roughness"].default_value = 0.1
    mesh.materials.append(mat)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    return obj


screens = [
    screen("thor_screen_top", 132.8, 74.7, LID @ at(0, 0, 0.04), 47.1),
    screen("thor_screen_bottom", 75.3, 65.6, at(0, 0, TOP + 0.08)),
]

# ---- one mesh, in metres, standing on z = 0
bpy.ops.object.select_all(action="DESELECT")
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
body = bpy.context.view_layer.objects.active
body.name = body.data.name = "ayn-thor"
turn = Matrix.Rotation(math.radians(LEAN), 4, "X")
floor_z = min((turn @ v.co).z for v in body.data.vertices)
stand = Matrix.Scale(MM, 4) @ at(0, 0, -floor_z) @ turn
for obj in [body, *screens]:
    obj.data.transform(stand)
bpy.context.view_layer.update()

# ---- occlusion, baked into the vertex colours over a desk
bm = bmesh.new()
bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=1)
desk_mesh = bpy.data.meshes.new("desk")
bm.to_mesh(desk_mesh)
bm.free()
desk = bpy.data.objects.new("desk", desk_mesh)
desk_mesh.materials.append(material("thor-dark"))
scene.collection.objects.link(desk)
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 128
scene.world = bpy.data.worlds.new("world")
scene.world.light_settings.distance = 0.03
body.data.color_attributes.new("ao", "FLOAT_COLOR", "CORNER")
body.data.color_attributes.active_color_index = 0
body.data.color_attributes.render_color_index = 0
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")
colors = body.data.color_attributes["ao"].data
shared = {}
for loop in body.data.loops:
    normal = body.data.corner_normals[loop.index].vector
    shared.setdefault((loop.vertex_index, *(round(n, 2) for n in normal)), []).append(loop.index)
for corners in shared.values():
    value = sum(colors[i].color[0] for i in corners) / len(corners)
    value = round(0.42 + 0.58 * min(1.0, value), 3)
    for i in corners:
        colors[i].color = (value, value, value, 1.0)

if preview:
    sun = bpy.data.lights.new("sun", type="SUN")
    sun.energy = 2
    sun.angle = 0.4
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (math.radians(35), math.radians(-25), 0)
    scene.collection.objects.link(sun_obj)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.7, 0.72, 0.75, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.6
    lens = bpy.data.cameras.new("preview")
    eye = bpy.data.objects.new("preview", lens)
    scene.collection.objects.link(eye)
    scene.camera = eye
    lens.clip_start = 0.005
    scene.cycles.samples = 48
    scene.render.resolution_x, scene.render.resolution_y = 960, 720
    for name, position, focal, fov in (
        ("play", (0, -0.13, 0.33), (0, 0.022, 0.02), 36),
        ("hero", (-0.20, -0.24, 0.22), (0, 0.02, 0.022), 38),
        ("right", (0.10, -0.12, 0.10), (0.055, 0.0, 0.017), 40),
        ("front", (0.02, -0.21, 0.06), (0, -0.045, 0.008), 36),
        ("left", (-0.10, -0.10, 0.10), (-0.055, 0.0, 0.017), 40),
        ("back", (0.22, 0.30, 0.10), (0.02, 0.05, 0.02), 36),
    ):
        eye.location = position
        eye.rotation_euler = (Vector(focal) - Vector(position)).to_track_quat("-Z", "Y").to_euler()
        lens.angle = math.radians(fov)
        scene.render.filepath = f"{preview}/thor-{name}.png"
        bpy.ops.render.render(write_still=True)

bpy.ops.object.select_all(action="DESELECT")
for obj in [body, *screens]:
    obj.select_set(True)
triangles = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in [body, *screens])
corners = [Vector(c) for c in body.bound_box]
size = [(round(min(c[i] for c in corners), 4), round(max(c[i] for c in corners), 4)) for i in range(3)]
print(f"[ayn thor] {triangles} triangles, x {size[0]}, y {size[1]}, z {size[2]}")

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
print(f"[ayn thor] wrote {out_path}")
