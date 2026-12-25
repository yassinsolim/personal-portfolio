# builds Yassin's real PC tower from scratch, from reference photos:
# a white Phanteks NV5 panoramic mid-tower with angled LED PSU shroud,
# 7 white Phanteks RGB fans (3 side intake with rear struts, 1 rear exhaust,
# 3 top AIO), 360 mm white AIO with rounded-square hex-emblem pump block and
# paired white braided tubes, matte-black ATX motherboard with striped VRM
# heatsinks, 2x Corsair Dominator RGB DDR5 sticks, and a horizontal black
# Gigabyte GeForce RTX 5080 Gaming OC with flow-through fin cutout and 12V-2x6 cable.
#
#   CUDA_VISIBLE_DEVICES="" blender -b -P scripts/blender/build-pc-nv5.py -- --out models-src/models/Props/pc_tower.glb
#
# coordinates while building are case-local room metres:
#   x across (-W/2 left glass .. +W/2 right steel panel)
#   y up     (0 floor .. H top panel)
#   z depth  (-D/2 rear panel .. +D/2 front glass)
# rotated +90 deg around X into Blender Z-up before AO bake and glTF export
# (export_yup=True maps it right back to Three.js room metres).
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
out_path = argv[argv.index("--out") + 1] if "--out" in argv else "models-src/models/Props/pc_tower.glb"
preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None


def srgb(hex_value):
    channels = [((hex_value >> shift) & 255) / 255 for shift in (16, 8, 0)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


# (base_color, roughness, metalness, emission_color, emission_strength)
MATERIALS = {
    "pc-white": (srgb(0xdbe0e8), 0.38, 0.04, srgb(0xd0dcf0), 0.015),
    "pc-interior": (srgb(0xd6dce6), 0.36, 0.04, srgb(0xc0d6f6), 0.04),
    "pc-mesh": (srgb(0xc4cbd6), 0.56, 0.08, None, 0.0),
    "pc-dark": (srgb(0x16171b), 0.72, 0.0, None, 0.0),
    "pc-board": (srgb(0x13151a), 0.50, 0.14, None, 0.0),
    "pc-heatsink": (srgb(0x23262d), 0.34, 0.68, None, 0.0),
    "pc-silver": (srgb(0xc8cdd6), 0.24, 0.90, None, 0.0),
    "pc-gpu-body": (srgb(0x16181e), 0.44, 0.18, None, 0.0),
    "pc-gpu-trim": (srgb(0x525965), 0.28, 0.75, None, 0.0),
    "pc-gpu-plate": (srgb(0x5e6572), 0.26, 0.78, None, 0.0),
    "pc-gpu-fins": (srgb(0x585f6c), 0.28, 0.88, None, 0.0),
    "pc-cable": (srgb(0x111216), 0.78, 0.0, None, 0.0),
    "pc-tube": (srgb(0xe8edf5), 0.54, 0.0, srgb(0xd0e2ff), 0.06),
    "pc-fan-frame": (srgb(0xe3e8f0), 0.36, 0.0, srgb(0xc4daf8), 0.05),
    "pc-fan-blade": (srgb(0xdcedff), 0.24, 0.0, srgb(0x9ecaff), 0.68),
    "pc-fan-glow": (srgb(0xd6ecff), 0.18, 0.0, srgb(0xb0daff), 2.15),
    "pc-pump-face": (srgb(0x0b0c10), 0.14, 0.10, None, 0.0),
    "pc-pump-ring": (srgb(0xfff5ea), 0.22, 0.0, srgb(0xffe6cc), 1.35),
    "pc-led": (srgb(0xe2f2ff), 0.20, 0.0, srgb(0xd0e8ff), 2.25),
    "pc-glass": (srgb(0xe6f0fa), 0.05, 0.05, None, 0.0),
    "pc-glass-edge": (srgb(0xd6e8fa), 0.12, 0.10, srgb(0xc0dcff), 0.35),
}

UNBAKED_AO_MATS = {"pc-led", "pc-fan-glow", "pc-pump-ring", "pc-fan-blade", "pc-glass", "pc-glass-edge"}

# exact footprint matching scripts/room/setup.json room_pc
W, H, D = 0.239, 0.477, 0.528
FOOT_H = 0.011
BASE_H = 0.032
TOP_T = 0.020
WALL_T = 0.0055
GLASS_T = 0.004
X_GLASS = -W / 2 + GLASS_T       # -0.1155 inner face of left glass
Z_FRONT = D / 2 - GLASS_T        # +0.2600 inner face of front glass
Z_REAR = -D / 2 + WALL_T         # -0.2585 inner face of rear wall
X_RIGHT = W / 2 - WALL_T         # +0.1140 inner face of right steel panel
X_TRAY = 0.094                   # motherboard tray face
FLOOR_Y = BASE_H + 0.002         # 0.034 interior floor
CEIL_Y = H - TOP_T               # 0.457 underside of top panel

# room (x, y, z) -> Blender Z-up (x, -z, y)
TO_BLENDER = Matrix.Rotation(math.radians(90), 4, "X")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
body_parts = []
glass_parts = []


def material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    color, roughness, metalness, em_color, em_strength = MATERIALS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metalness
    if em_color and em_strength > 0:
        bsdf.inputs["Emission Color"].default_value = (*em_color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = em_strength
    if name == "pc-glass":
        bsdf.inputs["Alpha"].default_value = 0.11
        mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "HASHED"
    return mat


def at(x, y, z, rx=0.0, ry=0.0, rz=0.0):
    turn = (
        Matrix.Rotation(math.radians(rz), 4, "Z")
        @ Matrix.Rotation(math.radians(ry), 4, "Y")
        @ Matrix.Rotation(math.radians(rx), 4, "X")
    )
    return Matrix.Translation((x, y, z)) @ turn


def add(name, bm, mat, into=None, matrix=None, hard=36, closed=True):
    if into is None:
        into = body_parts
    full = TO_BLENDER if matrix is None else (TO_BLENDER @ matrix)
    bm.transform(full)
    if full.determinant() < 0:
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
    into.append(obj)
    return obj


def box(sx, sy, sz, bevel=0.0, segments=1):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments, affect="EDGES", profile=0.5)
    return bm


def cylinder_y(r, h, segments=24, r2=None, caps=True):
    """cylinder along room +Y"""
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=caps,
        segments=segments,
        radius1=r,
        radius2=r if r2 is None else r2,
        depth=h,
    )
    bm.transform(Matrix.Rotation(math.radians(-90), 4, "X"))
    return bm


def cylinder_z(r, h, segments=24, r2=None, caps=True):
    """cylinder along room +Z"""
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=caps,
        segments=segments,
        radius1=r,
        radius2=r if r2 is None else r2,
        depth=h,
    )
    return bm


def prism_x(yz_points, x0, x1):
    """closed (z, y) polygon extruded along room X from x0 to x1"""
    bm = bmesh.new()
    left = [bm.verts.new((x0, py, pz)) for pz, py in yz_points]
    right = [bm.verts.new((x1, py, pz)) for pz, py in yz_points]
    bm.faces.new(left[::-1])
    bm.faces.new(right)
    n = len(yz_points)
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((left[i], left[j], right[j], right[i]))
    return bm


def ring_z(r_out, r_in, depth, segments=32):
    """flat washer / ring centered at origin, axis along room +Z"""
    bm = bmesh.new()
    rows = []
    for r, z in ((r_out, -depth / 2), (r_out, depth / 2), (r_in, depth / 2), (r_in, -depth / 2)):
        rows.append(
            [
                bm.verts.new((r * math.cos(a), r * math.sin(a), z))
                for a in (k * math.tau / segments for k in range(segments))
            ]
        )
    for a, b in zip(rows, rows[1:] + rows[:1]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((a[i], a[j], b[j], b[i]))
    return bm


def hex_ring_x(r_out, r_in, thickness, rot_deg=30.0):
    """hexagonal ring in YZ plane, axis along room X"""
    bm = bmesh.new()
    rows = []
    for r, x in ((r_out, -thickness / 2), (r_out, thickness / 2), (r_in, thickness / 2), (r_in, -thickness / 2)):
        rows.append(
            [
                bm.verts.new((x, r * math.sin(a), r * math.cos(a)))
                for a in (math.radians(rot_deg + k * 60) for k in range(6))
            ]
        )
    for a, b in zip(rows, rows[1:] + rows[:1]):
        for i in range(6):
            j = (i + 1) % 6
            bm.faces.new((a[i], a[j], b[j], b[i]))
    return bm


def rrect_2d(w, h, r, segs=4):
    """2D rounded rectangle points (u, v)"""
    r = min(r, w / 2 - 1e-4, h / 2 - 1e-4)
    pts = []
    corners = (
        (w / 2 - r, h / 2 - r, 0.0, math.pi / 2),
        (-w / 2 + r, h / 2 - r, math.pi / 2, math.pi),
        (-w / 2 + r, -h / 2 + r, math.pi, 1.5 * math.pi),
        (w / 2 - r, -h / 2 + r, 1.5 * math.pi, math.tau),
    )
    for cx, cy, a0, a1 in corners:
        for k in range(segs + 1):
            a = a0 + (a1 - a0) * k / segs
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def rrect_ring_x(w, h, r, stroke, thickness, segs=4):
    """rounded-square frame in YZ plane, axis along room X"""
    outer = rrect_2d(w, h, r, segs)
    inner = rrect_2d(w - 2 * stroke, h - 2 * stroke, max(0.001, r - stroke), segs)
    n = len(outer)
    bm = bmesh.new()
    rows = [
        [bm.verts.new((-thickness / 2, v, u)) for u, v in outer],
        [bm.verts.new((thickness / 2, v, u)) for u, v in outer],
        [bm.verts.new((thickness / 2, v, u)) for u, v in inner],
        [bm.verts.new((-thickness / 2, v, u)) for u, v in inner],
    ]
    for a, b in zip(rows, rows[1:] + rows[:1]):
        for i in range(n):
            j = (i + 1) % n
            bm.faces.new((a[i], a[j], b[j], b[i]))
    return bm


def catmull(points, sub=7):
    pts = [Vector(p) for p in points]
    pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    for i in range(1, len(pts) - 2):
        p0, p1, p2, p3 = pts[i - 1], pts[i], pts[i + 1], pts[i + 2]
        for k in range(sub):
            t = k / sub
            out.append(
                0.5
                * (
                    (2 * p1)
                    + (-p0 + p2) * t
                    + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t
                    + (-p0 + 3 * p1 - 3 * p2 + p3) * t * t * t
                )
            )
    out.append(pts[-2])
    return out


def make_tube(points, radius, sides=14, caps=True):
    pts = [Vector(p) for p in points]
    bm = bmesh.new()
    rings = []
    prev_n = None
    for i, p in enumerate(pts):
        if i == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            tang = (pts[i + 1] - pts[i - 1]).normalized()
        if prev_n is None:
            ref = Vector((0, 1, 0)) if abs(tang.y) < 0.9 else Vector((1, 0, 0))
            n = (ref - tang * ref.dot(tang)).normalized()
        else:
            n = prev_n - tang * prev_n.dot(tang)
            if n.length < 1e-6:
                ref = Vector((1, 0, 0)) if abs(tang.x) < 0.9 else Vector((0, 0, 1))
                n = (ref - tang * ref.dot(tang)).normalized()
            else:
                n.normalize()
        prev_n = n
        b = tang.cross(n).normalized()
        rings.append(
            [
                bm.verts.new(p + (n * math.cos(a) + b * math.sin(a)) * radius)
                for a in (k * math.tau / sides for k in range(sides))
            ]
        )
    for r0, r1 in zip(rings, rings[1:]):
        for i in range(sides):
            j = (i + 1) % sides
            bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    if caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    return bm


def make_strip(points, width, height, up=(0, 1, 0)):
    """sweep a rectangular LED strip along polyline points"""
    pts = [Vector(p) for p in points]
    up_v = Vector(up).normalized()
    bm = bmesh.new()
    rings = []
    hw, hh = width / 2, height / 2
    for i, p in enumerate(pts):
        if i == 0:
            t = (pts[1] - pts[0]).normalized()
        elif i == len(pts) - 1:
            t = (pts[-1] - pts[-2]).normalized()
        else:
            t1 = (pts[i] - pts[i - 1]).normalized()
            t2 = (pts[i + 1] - pts[i]).normalized()
            t = (t1 + t2)
            t = t.normalized() if t.length > 1e-6 else t1
        side = t.cross(up_v)
        if side.length < 1e-6:
            side = t.cross(Vector((1, 0, 0)))
        side.normalize()
        u = side.cross(t).normalized()
        # mitre scale at bends so strip stays uniform thickness
        mitre = 1.0
        if 0 < i < len(pts) - 1:
            t1 = (pts[i] - pts[i - 1]).normalized()
            cos_h = max(0.5, t.dot(t1))
            mitre = min(1.5, 1.0 / cos_h)
        rings.append(
            [
                bm.verts.new(p + side * hw + u * (hh * mitre)),
                bm.verts.new(p - side * hw + u * (hh * mitre)),
                bm.verts.new(p - side * hw - u * (hh * mitre)),
                bm.verts.new(p + side * hw - u * (hh * mitre)),
            ]
        )
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(4):
            j = (k + 1) % 4
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    return bm


def make_fan_blade(r1, r2, a0, depth):
    """solid twisted & swept airfoil fan blade, axis +Z"""
    bm = bmesh.new()
    rs = (r1, r1 + (r2 - r1) * 0.48, r2)
    lead = (0.0, 0.22, 0.48)
    span = (0.44, 0.52, 0.56)
    thick = 0.0014
    front_rows = []
    back_rows = []
    for r, ld, sp in zip(rs, lead, span):
        a_lead = a0 + ld
        a_trail = a0 + ld + sp
        a_mid = (a_lead + a_trail) * 0.5
        p_lead = Vector((r * math.cos(a_lead), r * math.sin(a_lead), depth * 0.48))
        p_mid = Vector((r * math.cos(a_mid), r * math.sin(a_mid), 0.0016))
        p_trail = Vector((r * math.cos(a_trail), r * math.sin(a_trail), -depth * 0.48))
        off = Vector((0, 0, thick))
        front_rows.append([bm.verts.new(p_lead + off * 0.5), bm.verts.new(p_mid + off), bm.verts.new(p_trail + off * 0.5)])
        back_rows.append([bm.verts.new(p_lead - off * 0.5), bm.verts.new(p_mid - off), bm.verts.new(p_trail - off * 0.5)])
    for r_i in range(2):
        for c_i in range(2):
            bm.faces.new((front_rows[r_i][c_i], front_rows[r_i + 1][c_i], front_rows[r_i + 1][c_i + 1], front_rows[r_i][c_i + 1]))
            bm.faces.new((back_rows[r_i][c_i], back_rows[r_i][c_i + 1], back_rows[r_i + 1][c_i + 1], back_rows[r_i + 1][c_i]))
    # leading & trailing edges + tip cap
    for r_i in range(2):
        bm.faces.new((front_rows[r_i][0], back_rows[r_i][0], back_rows[r_i + 1][0], front_rows[r_i + 1][0]))
        bm.faces.new((front_rows[r_i][2], front_rows[r_i + 1][2], back_rows[r_i + 1][2], back_rows[r_i][2]))
    for c_i in range(2):
        bm.faces.new((front_rows[2][c_i], back_rows[2][c_i], back_rows[2][c_i + 1], front_rows[2][c_i + 1]))
    return bm


def add_fan(prefix, matrix, size=0.118, thick=0.025, intake_struts=False, glow_bullseye=False):
    """Phanteks 120mm white RGB fan, local axis +Z facing into the case"""
    ro = size * 0.478
    n = 32
    h = thick / 2
    # outer rounded-square frame with circular bore
    bm = bmesh.new()
    half = size / 2
    cr = size * 0.095
    sq = []
    for k in range(n):
        a = k * math.tau / n
        c, s = math.cos(a), math.sin(a)
        # rounded square radial projection
        m = max(abs(c), abs(s))
        px, py = (c / m) * half, (s / m) * half
        dx = max(0.0, abs(px) - (half - cr))
        dy = max(0.0, abs(py) - (half - cr))
        if dx > 0 and dy > 0:
            dist = math.hypot(dx, dy)
            if dist > cr:
                px = math.copysign(half - cr + dx * cr / dist, px)
                py = math.copysign(half - cr + dy * cr / dist, py)
        sq.append((px, py))
    ci = [(ro * math.cos(k * math.tau / n), ro * math.sin(k * math.tau / n)) for k in range(n)]
    sf = [bm.verts.new((x, y, h)) for x, y in sq]
    cf = [bm.verts.new((x, y, h)) for x, y in ci]
    sb = [bm.verts.new((x, y, -h)) for x, y in sq]
    cb = [bm.verts.new((x, y, -h)) for x, y in ci]
    for i in range(n):
        j = (i + 1) % n
        bm.faces.new((sf[i], sf[j], cf[j], cf[i]))
        bm.faces.new((sb[i], cb[i], cb[j], sb[j]))
        bm.faces.new((cf[i], cf[j], cb[j], cb[i]))
        bm.faces.new((sf[i], sb[i], sb[j], sf[j]))
    add(f"{prefix}-frame", bm, "pc-fan-frame", matrix=matrix, hard=38)

    # 4 corner mounting screws
    sc_off = half - 0.0085
    for sx in (-1, 1):
        for sy in (-1, 1):
            add(f"{prefix}-screw", cylinder_z(0.0028, 0.002, 10), "pc-silver", matrix=matrix @ at(sx * sc_off, sy * sc_off, h + 0.0005))

    # 9 sculpted translucent illuminated white blades
    r_hub = size * 0.175
    bm_blades = bmesh.new()
    for i in range(9):
        bm_b = make_fan_blade(r_hub * 0.92, ro * 0.955, i * math.tau / 9, thick * 0.54)
        vmap = {v: bm_blades.verts.new(v.co) for v in bm_b.verts}
        for f in bm_b.faces:
            bm_blades.faces.new([vmap[v] for v in f.verts])
        bm_b.free()
    add(f"{prefix}-blades", bm_blades, "pc-fan-blade", matrix=matrix, hard=55)

    # bright glowing inner diffuser ring / hub illumination (iconic backlit Phanteks glow)
    add(f"{prefix}-hub-glow", cylinder_z(r_hub * 1.18, thick * 0.62, 24), "pc-fan-glow", matrix=matrix @ at(0, 0, -0.001))
    add(f"{prefix}-inner-ring", ring_z(ro + 0.0024, ro - 0.0006, 0.0016, 32), "pc-fan-glow", matrix=matrix @ at(0, 0, h + 0.0004))

    if intake_struts:
        # side intake fans in Yassin's PC: rear motor-mount struts face INTO the case
        # with 4 curved white spokes + dark circular Phanteks hub sticker
        add(f"{prefix}-hub-cap", cylinder_z(r_hub * 1.05, 0.004, 24), "pc-fan-frame", matrix=matrix @ at(0, 0, h - 0.0015))
        add(f"{prefix}-sticker", cylinder_z(r_hub * 0.78, 0.0012, 24), "pc-dark", matrix=matrix @ at(0, 0, h + 0.0008))
        for k in range(4):
            a = math.radians(38 + k * 90)
            p0 = Vector((r_hub * 0.95 * math.cos(a), r_hub * 0.95 * math.sin(a), h - 0.0008))
            a_mid = a + 0.14
            r_mid = (r_hub + ro) * 0.52
            p1 = Vector((r_mid * math.cos(a_mid), r_mid * math.sin(a_mid), h - 0.0008))
            a_end = a + 0.24
            p2 = Vector((ro * 1.02 * math.cos(a_end), ro * 1.02 * math.sin(a_end), h - 0.0008))
            pts = catmull([p0, p1, p2], 4)
            add(f"{prefix}-strut-{k}", make_strip(pts, 0.0044, 0.0032, up=(0, 0, 1)), "pc-fan-frame", matrix=matrix)
    elif glow_bullseye:
        # rear exhaust fan: bright luminous bullseye halo with small dark center dot (matches IMG_4462)
        add(f"{prefix}-bullseye-halo", cylinder_z(r_hub * 1.48, thick * 0.42, 28), "pc-fan-glow", matrix=matrix @ at(0, 0, 0.002))
        add(f"{prefix}-bullseye", cylinder_z(r_hub * 1.12, 0.0045, 24), "pc-led", matrix=matrix @ at(0, 0, h - 0.0012))
        add(f"{prefix}-center-dot", cylinder_z(r_hub * 0.34, 0.0016, 18), "pc-dark", matrix=matrix @ at(0, 0, h + 0.0010))
    else:
        # top AIO fans facing downward
        add(f"{prefix}-hub-front", cylinder_z(r_hub * 0.98, 0.004, 24), "pc-fan-frame", matrix=matrix @ at(0, 0, h - 0.0015))
        add(f"{prefix}-hub-ring", ring_z(r_hub * 0.95, r_hub * 0.65, 0.0012, 24), "pc-fan-glow", matrix=matrix @ at(0, 0, h + 0.0008))


# ==============================================================================
# 1. PHANTEKS NV5 WHITE CASE SHELL
# ==============================================================================

# 4 wide white NV5 feet with dark rubber anti-vibration pads resting on y = 0
for fx in (-1, 1):
    for fz in (-1, 1):
        cx = fx * (W / 2 - 0.032)
        cz = fz * (D / 2 - 0.056)
        add("foot-pad", box(0.038, 0.003, 0.064, 0.0008), "pc-dark", matrix=at(cx, 0.0015, cz))
        add("foot-body", box(0.044, FOOT_H - 0.0025, 0.072, 0.002), "pc-white", matrix=at(cx, 0.0025 + (FOOT_H - 0.0025) / 2, cz))

# bottom chassis plinth (y = FOOT_H .. BASE_H)
add("base-plinth", box(W, BASE_H - FOOT_H, D, 0.0025, 2), "pc-white", matrix=at(0, FOOT_H + (BASE_H - FOOT_H) / 2, 0))
# interior case floor plate
add("case-floor", box(X_TRAY - X_GLASS, 0.003, Z_FRONT - Z_REAR), "pc-interior", matrix=at((X_TRAY + X_GLASS) / 2, BASE_H + 0.0015, (Z_FRONT + Z_REAR) / 2))

# top white bezel frame around recessed perforated mesh vent panel
top_frame_h = TOP_T
add("top-shell", box(W, top_frame_h - 0.002, D, 0.0025, 2), "pc-white", matrix=at(0, CEIL_Y + (top_frame_h - 0.002) / 2, 0))
# top outer white borders + slightly recessed white fine mesh top panel (matches IMG_4453)
add("top-mesh", box(W - 0.044, 0.002, D - 0.088, 0.0006), "pc-mesh", matrix=at(0, H - 0.0014, -0.012))
# thin white frame borders flush at y = H around top mesh
add("top-rim-l", box(0.022, 0.0025, D - 0.004, 0.0008), "pc-white", matrix=at(-W / 2 + 0.011, H - 0.00125, 0))
add("top-rim-r", box(0.022, 0.0025, D - 0.004, 0.0008), "pc-white", matrix=at(W / 2 - 0.011, H - 0.00125, 0))
add("top-rim-f", box(W - 0.040, 0.0025, 0.056, 0.0008), "pc-white", matrix=at(0, H - 0.00125, D / 2 - 0.028))
add("top-rim-b", box(W - 0.040, 0.0025, 0.032, 0.0008), "pc-white", matrix=at(0, H - 0.00125, -D / 2 + 0.016))
# top-front I/O buttons & ports
add("io-power", box(0.018, 0.002, 0.009, 0.0008), "pc-silver", matrix=at(0.072, H + 0.0004, D / 2 - 0.024))
add("io-rgb", box(0.008, 0.0018, 0.006, 0.0006), "pc-silver", matrix=at(0.050, H + 0.0003, D / 2 - 0.024))
add("io-usbc", box(0.009, 0.0014, 0.004, 0.0004), "pc-dark", matrix=at(0.030, H + 0.0002, D / 2 - 0.024))
add("io-usba", box(0.014, 0.0014, 0.006, 0.0004), "pc-dark", matrix=at(0.010, H + 0.0002, D / 2 - 0.024))

# right steel panel & subtle rear-right side intake vent recess
wall_h = CEIL_Y - BASE_H
add("right-panel", box(WALL_T, wall_h, D - 0.002, 0.0012), "pc-white", matrix=at(W / 2 - WALL_T / 2, BASE_H + wall_h / 2, 0))
add("right-vent", box(0.0012, 0.34, 0.125, 0.0004), "pc-mesh", matrix=at(W / 2 + 0.0002, 0.258, 0.162))

# rear steel panel with recessed exhaust grille, motherboard I/O cutout, PCIe slots & PSU bay
add("rear-panel", box(W - WALL_T, wall_h, WALL_T, 0.0012), "pc-white", matrix=at(-WALL_T / 2, BASE_H + wall_h / 2, -D / 2 + WALL_T / 2))
# recessed dark backing + white slotted grille behind rear 120mm fan (visible in IMG_4462)
rx_fan, ry_fan = -0.034, 0.335
add("rear-grill-bg", box(0.106, 0.106, 0.0014), "pc-dark", matrix=at(rx_fan, ry_fan, Z_REAR + 0.0006))
for k in range(-3, 4):
    add(f"rear-grill-h-{k}", box(0.106, 0.0032, 0.0022), "pc-white", matrix=at(rx_fan, ry_fan + k * 0.0155, Z_REAR + 0.0011))
    add(f"rear-grill-v-{k}", box(0.0032, 0.106, 0.0022), "pc-white", matrix=at(rx_fan + k * 0.0155, ry_fan, Z_REAR + 0.0011))
# rear motherboard I/O cutout & dark port plate
add("rear-io-plate", box(0.044, 0.155, 0.003, 0.0006), "pc-dark", matrix=at(0.064, 0.335, -D / 2 - 0.0005))
# 7 PCIe slot covers below GPU
for k in range(7):
    add(f"pcie-slot-{k}", box(0.102, 0.012, 0.0022, 0.0004), "pc-dark" if k in (2, 3, 4) else "pc-mesh", matrix=at(-0.025, 0.148 + k * 0.018, -D / 2 - 0.0003))
# PSU rear cutout
add("rear-psu-vent", box(0.142, 0.082, 0.0025, 0.0008), "pc-dark", matrix=at(-0.006, 0.080, -D / 2 - 0.0005))

# interior white motherboard tray + cable grommets + 4 signature NV5 bottom-front dimples
add("mb-tray", box(0.003, wall_h, Z_FRONT - Z_REAR), "pc-interior", matrix=at(X_TRAY + 0.0015, BASE_H + wall_h / 2, (Z_FRONT + Z_REAR) / 2))
# vertical white cable-bar lip between motherboard and side fans
add("tray-step", box(0.014, wall_h - 0.012, 0.016, 0.002), "pc-interior", matrix=at(X_TRAY - 0.006, BASE_H + wall_h / 2, 0.068))
# dark rubber cable grommet slots along tray edge
for gy in (0.175, 0.275, 0.365):
    add("grommet", box(0.0025, 0.052, 0.018, 0.0008), "pc-dark", matrix=at(X_TRAY - 0.0006, gy, 0.022))
# 4 subtle mounting holes / dimples on the lower-front white interior wall (IMG_4464)
for dy in (0.056, 0.092):
    for dz in (0.155, 0.222):
        add("front-dimple", cylinder_z(0.0038, 0.0012, 12), "pc-mesh", matrix=at(X_TRAY - 0.0004, dy, dz, ry=90))

# thin white painted border strips on non-corner edges of glass (real Phanteks NV5 ceramic frit)
add("glass-trim-top-l", box(0.002, 0.011, D - WALL_T, 0.0004), "pc-white", matrix=at(X_GLASS + 0.0008, CEIL_Y - 0.0055, WALL_T / 2))
add("glass-trim-top-f", box(W - WALL_T, 0.011, 0.002, 0.0004), "pc-white", matrix=at(-WALL_T / 2, CEIL_Y - 0.0055, Z_FRONT - 0.0008))
add("glass-trim-rear-l", box(0.002, wall_h, 0.012, 0.0004), "pc-white", matrix=at(X_GLASS + 0.0008, BASE_H + wall_h / 2, Z_REAR + 0.006))
add("glass-trim-right-f", box(0.014, wall_h, 0.002, 0.0004), "pc-white", matrix=at(X_RIGHT - 0.007, BASE_H + wall_h / 2, Z_FRONT - 0.0008))


# ==============================================================================
# 2. SIGNATURE ANGLED WHITE PSU SHROUD + GLOWING WHITE LED STRIPS
# ==============================================================================

SHROUD_TOP = 0.135
SHROUD_Z0 = 0.032     # where the flat top begins sloping down
SHROUD_Z1 = 0.128     # where the slope meets the case floor
shroud_prof = [
    (Z_REAR, FLOOR_Y),
    (Z_REAR, SHROUD_TOP),
    (SHROUD_Z0, SHROUD_TOP),
    (SHROUD_Z1, FLOOR_Y),
]
add("psu-shroud", prism_x(shroud_prof, X_GLASS + 0.004, X_TRAY), "pc-interior", hard=35)
# subtle chamfered trim lip along the shroud's top-left and sloped edge
shroud_edge = [
    (X_GLASS + 0.005, SHROUD_TOP + 0.0012, Z_REAR + 0.004),
    (X_GLASS + 0.005, SHROUD_TOP + 0.0012, SHROUD_Z0 + 0.001),
    (X_GLASS + 0.005, FLOOR_Y + 0.0022, SHROUD_Z1 + 0.002),
]
add("led-shroud-slope", make_strip(shroud_edge, 0.0045, 0.0042, up=(1, 0, 0)), "pc-led")

# slotted dark ventilation cutouts on top of PSU shroud (visible in IMG_4464)
for k in range(8):
    add(f"shroud-vent-{k}", box(0.038, 0.0016, 0.010, 0.0004), "pc-dark", matrix=at(-0.028, SHROUD_TOP + 0.0004, -0.220 + k * 0.020))
# GPU power cable pass-through grommet on top of shroud
add("shroud-cable-slot", box(0.032, 0.002, 0.022, 0.0006), "pc-dark", matrix=at(-0.028, SHROUD_TOP + 0.0006, -0.056))

# NV5 front glass glowing white LED border (right vertical + bottom horizontal + top horizontal — matches IMG_4462 & IMG_4464)
lw = 0.0052
z_led_f = Z_FRONT - 0.004
x_led_r = X_TRAY + 0.003
x_led_l = X_GLASS + 0.005
y_led_b = FLOOR_Y + 0.0032
y_led_t = CEIL_Y - 0.012
front_u_led = [
    (x_led_l, y_led_t, z_led_f),
    (x_led_r, y_led_t, z_led_f),
    (x_led_r, y_led_b, z_led_f),
    (x_led_l, y_led_b, z_led_f),
]
add("led-front-frame", make_strip(front_u_led, lw, lw, up=(0, 0, 1)), "pc-led")
# subtle bottom-left inner lip LED continuation under the shroud (seen in IMG_4464)
add("led-bottom-side", box(lw * 0.85, lw * 0.85, Z_FRONT - Z_REAR - 0.014), "pc-led", matrix=at(x_led_l, y_led_b, (Z_FRONT + Z_REAR) / 2))


# ==============================================================================
# 3. MOTHERBOARD, STRIPED VRM HEATSINKS, M.2 SHIELD & CORSAIR DOMINATOR DDR5 RAM
# ==============================================================================

BX = 0.086
MB_TOP = 0.414
MB_H, MB_W = 0.285, 0.244
MB_REAR = -0.254
MB_CY = MB_TOP - MB_H / 2
MB_CZ = MB_REAR + MB_W / 2

# matte-black ATX PCB
add("mb-pcb", box(0.0024, MB_H, MB_W), "pc-board", matrix=at(BX + 0.0012, MB_CY, MB_CZ))

# rear I/O shroud & left VRM heatsink with Gigabyte-style brushed diagonal silver stripes (IMG_4464)
add("mb-io-shroud", box(0.036, 0.145, 0.048, 0.003, 2), "pc-heatsink", matrix=at(BX - 0.018, 0.336, -0.226))
add("mb-vrm-left", box(0.028, 0.105, 0.026, 0.0025), "pc-heatsink", matrix=at(BX - 0.014, 0.336, -0.194))
# 3 diagonal silver accent stripes on rear I/O cover (seen clearly in IMG_4464)
for k in range(3):
    add(f"mb-io-stripe-{k}", box(0.0014, 0.0032, 0.042), "pc-silver", matrix=at(BX - 0.0362, 0.312 + k * 0.011, -0.224, rx=32))

# top VRM heatsink with machined groove fins + silver accent stripes
add("mb-vrm-top", box(0.028, 0.028, 0.120, 0.0025), "pc-heatsink", matrix=at(BX - 0.014, 0.396, -0.132))
for k in range(3):
    add(f"mb-top-stripe-{k}", box(0.0014, 0.0026, 0.024), "pc-silver", matrix=at(BX - 0.0282, 0.396, -0.156 + k * 0.014, rx=38))

# row of metallic VRM chokes & cylindrical capacitors between VRM and CPU socket (IMG_4464)
for k in range(6):
    add(f"mb-choke-{k}", box(0.009, 0.0085, 0.0085, 0.001), "pc-heatsink", matrix=at(BX - 0.0045, 0.376, -0.168 + k * 0.013))
    add(f"mb-cap-{k}", cylinder_z(0.0032, 0.008, 12), "pc-silver", matrix=at(BX - 0.004, 0.365, -0.168 + k * 0.013, ry=90))

# M.2 NVMe heatsink between CPU socket and GPU + chipset heatsink below
add("mb-m2", box(0.009, 0.024, 0.095, 0.0015), "pc-heatsink", matrix=at(BX - 0.0045, 0.278, -0.138))
add("mb-m2-stripe", box(0.001, 0.003, 0.055), "pc-silver", matrix=at(BX - 0.0092, 0.278, -0.138))
add("mb-chipset", box(0.014, 0.058, 0.068, 0.0025), "pc-heatsink", matrix=at(BX - 0.007, 0.168, -0.056))
# reinforced steel PCIe x16 slot
add("mb-pcie-slot", box(0.012, 0.011, 0.092, 0.001), "pc-silver", matrix=at(BX - 0.006, 0.254, -0.145))

# 4 DIMM slots + 2x Corsair Dominator Titanium DDR5 RAM sticks (slots 2 & 4) with bright segmented white light bars
ram_l, ram_h, ram_t = 0.132, 0.054, 0.0082
ram_cy = 0.338
for zs in (-0.072, -0.061, -0.050, -0.039):
    add("dimm-slot", box(0.008, ram_l + 0.012, 0.0055), "pc-dark", matrix=at(BX - 0.004, ram_cy, zs))
for idx, zs in enumerate((-0.061, -0.039)):
    # matte-black angular Dominator aluminum heatspreader
    add(f"ram-body-{idx}", box(ram_h, ram_l, ram_t, 0.0014), "pc-gpu-body", matrix=at(BX - ram_h / 2 - 0.002, ram_cy, zs))
    # dark metallic accent strip along side of stick
    add(f"ram-trim-{idx}", box(0.012, ram_l - 0.010, ram_t + 0.0006, 0.0004), "pc-gpu-trim", matrix=at(BX - ram_h + 0.008, ram_cy, zs))
    # bright glowing white Dominator top light bar
    add(f"ram-led-{idx}", box(0.0042, ram_l - 0.008, ram_t * 0.72, 0.0006), "pc-led", matrix=at(BX - ram_h - 0.0038, ram_cy, zs))
    # fine segmented dark ticks along the light bar (Dominator Titanium signature)
    for tk in range(-4, 5):
        add(f"ram-tick-{idx}-{tk}", box(0.0048, 0.0014, ram_t * 0.78), "pc-dark", matrix=at(BX - ram_h - 0.0039, ram_cy + tk * 0.014, zs))

# 24-pin ATX braided black motherboard power cable bundle (6 parallel strands curving cleanly into grommet)
for k in range(6):
    yk = 0.362 - k * 0.0085
    pts = catmull([
        (BX - 0.018, yk, -0.014),
        (BX - 0.022, yk, 0.002),
        (BX - 0.008, yk - 0.002, 0.016),
        (X_TRAY + 0.002, yk - 0.004, 0.022),
    ], 5)
    add(f"atx-cable-{k}", make_tube(pts, 0.0036, sides=8, caps=False), "pc-cable")
# slim black cable comb on 24-pin ATX bundle
add("atx-comb", box(0.008, 0.054, 0.005, 0.001), "pc-dark", matrix=at(BX - 0.018, 0.341, 0.003))


# ==============================================================================
# 4. 360MM WHITE AIO LIQUID COOLER (RADIATOR, HEX PUMP BLOCK, BRAIDED TUBES)
# ==============================================================================

# 360mm top white radiator (shifted slightly rear so front tank fittings clear the 3 top fans!)
RAD_X, RAD_Z = -0.036, -0.016
RAD_W, RAD_T, RAD_L = 0.120, 0.027, 0.412
RAD_Y = CEIL_Y - RAD_T / 2
RAD_TANK_Z = RAD_Z + RAD_L / 2 - 0.016   # +0.174, cleanly ahead of front top fan (+0.146)
add("rad-core", box(RAD_W, RAD_T, RAD_L - 0.056, 0.002), "pc-interior", matrix=at(RAD_X, RAD_Y, RAD_Z))
# dark recessed fin surface visible from underside
add("rad-fins", box(RAD_W - 0.014, 0.002, RAD_L - 0.068), "pc-gpu-fins", matrix=at(RAD_X, RAD_Y - RAD_T / 2 - 0.0002, RAD_Z))
for dz in (-1, 1):
    add("rad-tank", box(RAD_W + 0.004, RAD_T + 0.004, 0.032, 0.003), "pc-interior", matrix=at(RAD_X, RAD_Y - 0.001, RAD_Z + dz * (RAD_L / 2 - 0.016)))

# CPU pump block: rounded-square white housing, dark recessed center face,
# warm-white rounded-square trim + glowing white double-hexagon emblem (IMG_4464!)
PY, PZ = 0.335, -0.132
PS, PD = 0.070, 0.048
# mounting bracket & 4 chrome thumbscrews
add("pump-bracket", box(0.004, PS + 0.014, PS + 0.014, 0.002), "pc-heatsink", matrix=at(BX - 0.003, PY, PZ))
for sy in (-1, 1):
    for sz in (-1, 1):
        add("pump-screw", cylinder_z(0.0044, 0.010, 12), "pc-silver", matrix=at(BX - 0.008, PY + sy * 0.036, PZ + sz * 0.036, ry=90))
# chunky white rounded-square housing
add("pump-body", box(PD, PS, PS, 0.011, 4), "pc-white", matrix=at(BX - PD / 2 - 0.003, PY, PZ), hard=45)
# recessed glossy dark face
face_x = BX - PD - 0.0032
add("pump-face", box(0.003, PS * 0.72, PS * 0.72, 0.006, 3), "pc-pump-face", matrix=at(face_x, PY, PZ))
# glowing warm-white thin rounded-square border ring
add("pump-border", rrect_ring_x(PS * 0.67, PS * 0.67, 0.010, 0.0022, 0.0018, 4), "pc-pump-ring", matrix=at(face_x - 0.0014, PY, PZ))
# glowing bright white concentric hexagonal emblem (matches Yassin's exact AIO block!)
add("pump-hex-outer", hex_ring_x(0.0155, 0.0118, 0.0020, 30.0), "pc-led", matrix=at(face_x - 0.0018, PY, PZ))
add("pump-hex-inner", hex_ring_x(0.0086, 0.0052, 0.0020, 30.0), "pc-led", matrix=at(face_x - 0.0019, PY, PZ))
add("pump-hex-bar", box(0.0020, 0.0030, 0.0110), "pc-led", matrix=at(face_x - 0.0019, PY, PZ))

# two white right-angle swivel fittings on the front (+Z) side of the pump block
tube_offset = Vector((0.006, 0.0155, -0.0085))
for k in range(2):
    off = tube_offset * k
    add(f"pump-fitting-{k}", cylinder_z(0.0076, 0.014, 14), "pc-white", matrix=at(BX - PD + 0.014 + off.x, PY - 0.013 + off.y, PZ + PS / 2 + 0.003 + off.z))
    add(f"rad-fitting-{k}", cylinder_y(0.0078, 0.016, 14), "pc-white", matrix=at(RAD_X - 0.010 + k * 0.019, RAD_Y - RAD_T / 2 - 0.006, RAD_TANK_Z))

# two smooth paired white braided coolant tubes sweeping from pump -> past RAM/above GPU -> front radiator tank (clearing all 3 top fans!)
tube_path_0 = catmull([
    (BX - PD + 0.014, PY - 0.013, PZ + PS / 2 + 0.008),
    (0.010, 0.296, -0.068),
    (-0.030, 0.290, -0.008),
    (-0.050, 0.314, 0.068),
    (-0.050, 0.366, 0.146),
    (RAD_X - 0.010, RAD_Y - RAD_T / 2 - 0.008, RAD_TANK_Z),
], 7)
tube_path_1 = catmull([
    (BX - PD + 0.014 + tube_offset.x, PY - 0.013 + tube_offset.y, PZ + PS / 2 + 0.008 + tube_offset.z),
    (0.010 + tube_offset.x, 0.296 + tube_offset.y, -0.068 + tube_offset.z),
    (-0.030 + tube_offset.x, 0.290 + tube_offset.y, -0.008 + tube_offset.z),
    (-0.050 + tube_offset.x, 0.314 + tube_offset.y, 0.068 + tube_offset.z),
    (-0.050 + tube_offset.x, 0.366 + tube_offset.y, 0.146 + tube_offset.z),
    (RAD_X + 0.009, RAD_Y - RAD_T / 2 - 0.008, RAD_TANK_Z),
], 7)
add("aio-tube-0", make_tube(tube_path_0, 0.0058, sides=14, caps=True), "pc-tube", hard=60)
add("aio-tube-1", make_tube(tube_path_1, 0.0058, sides=14, caps=True), "pc-tube", hard=60)

# two white dual-tube combs/clips clamping the paired white tubes together (IMG_4464)
for idx_frac in (0.40, 0.72):
    i = int(len(tube_path_0) * idx_frac)
    p0, p1 = tube_path_0[i], tube_path_1[i]
    mid = (p0 + p1) * 0.5
    tang = (tube_path_0[min(i + 1, len(tube_path_0) - 1)] - tube_path_0[max(i - 1, 0)]).normalized()
    across = (p1 - p0).normalized()
    up_v = across.cross(tang).normalized()
    rot = Matrix((across, up_v, tang)).transposed().to_4x4()
    add("aio-tube-clip", box((p1 - p0).length + 0.016, 0.0165, 0.013, 0.0025, 2), "pc-white", matrix=Matrix.Translation(mid) @ rot)


# ==============================================================================
# 5. HORIZONTAL BLACK GIGABYTE GEFORCE RTX 5080 GAMING OC (HERO COMPONENT!)
# ==============================================================================

GPU_L, GPU_W, GPU_T = 0.340, 0.142, 0.068
GX0 = BX - 0.006         # +0.080 motherboard side
GX1 = GX0 - GPU_W        # -0.062 glass-facing side
GY1 = 0.262              # top backplate
GY0 = GY1 - GPU_T        # 0.194 underside fans
GZ0 = -0.256             # rear PCIe bracket
GZ1 = GZ0 + GPU_L        # +0.084 front nose
GCX, GCY, GCZ = (GX0 + GX1) / 2, (GY0 + GY1) / 2, (GZ0 + GZ1) / 2

# main chunky chamfered shroud body with octagonal/bevelled Gigabyte Gaming OC nose
# extruded along Y from GY0 to GY1 - 0.004 using a chamfered (z, x) footprint
nose_chamfer = 0.018
bm_gpu = bmesh.new()
gpu_xz = [
    (GX1 + 0.004, GZ0),
    (GX0, GZ0),
    (GX0, GZ1 - 0.006),
    (GX0 - 0.008, GZ1),
    (GX1 + nose_chamfer, GZ1),
    (GX1, GZ1 - nose_chamfer),
]
bot_v = [bm_gpu.verts.new((px, GY0 + 0.004, pz)) for px, pz in gpu_xz]
top_v = [bm_gpu.verts.new((px, GY1 - 0.006, pz)) for px, pz in gpu_xz]
# inset top/bottom bevel rings for crisp Gigabyte angular shroud
bot_in = [bm_gpu.verts.new((px * 0.96 + GCX * 0.04, GY0, pz * 0.985 + GCZ * 0.015)) for px, pz in gpu_xz]
top_in = [bm_gpu.verts.new((px * 0.96 + GCX * 0.04, GY1 - 0.003, pz * 0.985 + GCZ * 0.015)) for px, pz in gpu_xz]
n_g = len(gpu_xz)
for r0, r1 in ((bot_in, bot_v), (bot_v, top_v), (top_v, top_in)):
    for i in range(n_g):
        j = (i + 1) % n_g
        bm_gpu.faces.new((r0[i], r0[j], r1[j], r1[i]))
bm_gpu.faces.new(bot_in[::-1])
bm_gpu.faces.new(top_in)
add("gpu-shroud", bm_gpu, "pc-gpu-body", hard=35)

# brushed gunmetal top backplate with large "Screen Cooling" flow-through fin cutout (IMG_4464)
CUT_Z0, CUT_Z1 = -0.026, 0.072
plate_t = 0.0032
plate_y = GY1 - plate_t / 2
# rear solid backplate section
rear_l = CUT_Z0 - (GZ0 + 0.004)
add("gpu-plate-rear", box(GPU_W - 0.008, plate_t, rear_l, 0.0008), "pc-gpu-plate", matrix=at(GCX, plate_y, GZ0 + 0.004 + rear_l / 2))
# raised angular armor step across mid-backplate
add("gpu-plate-step", box(GPU_W - 0.016, 0.0024, 0.068, 0.0008), "pc-gpu-trim", matrix=at(GCX, GY1 + 0.0006, -0.068))
# rear GPU die/capacitor bracket cutout (visible on rear backplate in IMG_4464)
add("gpu-die-cutout", box(0.044, 0.0026, 0.044, 0.0006), "pc-board", matrix=at(GCX + 0.006, GY1 + 0.0002, -0.156))
add("gpu-die-xbrace", box(0.032, 0.0018, 0.008), "pc-silver", matrix=at(GCX + 0.006, GY1 + 0.0012, -0.156, ry=45))
add("gpu-die-xbrace2", box(0.032, 0.0018, 0.008), "pc-silver", matrix=at(GCX + 0.006, GY1 + 0.0012, -0.156, ry=-45))
# perimeter rails around front flow-through screen-cooling cutout
cut_l = CUT_Z1 - CUT_Z0
add("gpu-plate-side-l", box(0.015, plate_t, cut_l, 0.0006), "pc-gpu-plate", matrix=at(GX1 + 0.011, plate_y, (CUT_Z0 + CUT_Z1) / 2))
add("gpu-plate-side-r", box(0.015, plate_t, cut_l, 0.0006), "pc-gpu-plate", matrix=at(GX0 - 0.011, plate_y, (CUT_Z0 + CUT_Z1) / 2))
add("gpu-plate-front", box(GPU_W - 0.022, plate_t, 0.014, 0.0006), "pc-gpu-plate", matrix=at(GCX + 0.005, plate_y, GZ1 - 0.008))
# recessed dark bed + 24 dense metallic screen-cooling heatsink fins in front cutout
add("gpu-fin-bed", box(GPU_W - 0.034, 0.002, cut_l - 0.004), "pc-dark", matrix=at(GCX, GY1 - 0.014, (CUT_Z0 + CUT_Z1) / 2))
bm_fins = bmesh.new()
fin_w = GPU_W - 0.034
for k in range(24):
    fz = CUT_Z0 + 0.003 + (k + 0.5) * (cut_l - 0.006) / 24
    bm_f = box(fin_w, 0.011, 0.0012)
    bm_f.transform(at(GCX, GY1 - 0.0075, fz))
    vmap = {v: bm_fins.verts.new(v.co) for v in bm_f.verts}
    for f in bm_f.faces:
        bm_fins.faces.new([vmap[v] for v in f.verts])
    bm_f.free()
add("gpu-top-fins", bm_fins, "pc-gpu-fins")

# glass-facing GPU side: dark recessed fin windows + gunmetal sculpted armor bridge + glowing Gigabyte side badge
add("gpu-side-recess-f", box(0.004, GPU_T * 0.56, 0.095), "pc-dark", matrix=at(GX1 - 0.0002, GCY, 0.012))
add("gpu-side-recess-r", box(0.004, GPU_T * 0.56, 0.145), "pc-dark", matrix=at(GX1 - 0.0002, GCY, -0.158))
# horizontal fin lines visible on glass-facing side
bm_sf = bmesh.new()
for k in range(18):
    fz = -0.225 + k * 0.008
    bm_f = box(0.003, GPU_T * 0.50, 0.0016)
    bm_f.transform(at(GX1 - 0.0012, GCY, fz))
    vmap = {v: bm_sf.verts.new(v.co) for v in bm_f.verts}
    for f in bm_sf.faces:
        bm_sf.faces.new([vmap[v] for v in f.verts])
    bm_f.free()
for k in range(12):
    fz = -0.028 + k * 0.008
    bm_f = box(0.003, GPU_T * 0.50, 0.0016)
    bm_f.transform(at(GX1 - 0.0012, GCY, fz))
    vmap = {v: bm_sf.verts.new(v.co) for v in bm_f.verts}
    for f in bm_sf.faces:
        bm_sf.faces.new([vmap[v] for v in f.verts])
    bm_f.free()
add("gpu-side-fins", bm_sf, "pc-gpu-fins")

# gunmetal diagonal armor bars framing the side cutouts (Gigabyte Gaming OC signature)
add("gpu-side-bridge", box(0.006, GPU_T * 0.88, 0.046, 0.0018), "pc-gpu-trim", matrix=at(GX1 - 0.0022, GCY + 0.001, -0.062))
add("gpu-side-upper", box(0.005, 0.011, GPU_L - 0.036, 0.0012), "pc-gpu-trim", matrix=at(GX1 - 0.0018, GY1 - 0.010, GCZ - 0.006))
add("gpu-side-lower", box(0.005, 0.011, GPU_L - 0.036, 0.0012), "pc-gpu-trim", matrix=at(GX1 - 0.0018, GY0 + 0.010, GCZ - 0.006))
for k in range(3):
    add(f"gpu-strut-{k}", box(0.005, GPU_T * 0.62, 0.010, 0.001), "pc-gpu-body", matrix=at(GX1 - 0.0022, GCY, -0.205 + k * 0.042, rx=18))

# front-side Gigabyte sliding badge plate + crisp glowing white accent edge (IMG_4464)
add("gpu-badge-plate", box(0.005, 0.019, 0.064, 0.0015), "pc-gpu-body", matrix=at(GX1 - 0.0032, GY0 + 0.016, 0.032))
add("gpu-badge-trim", box(0.0015, 0.0032, 0.048, 0.0004), "pc-silver", matrix=at(GX1 - 0.0058, GY0 + 0.016, 0.032))
add("gpu-badge-led", box(0.0022, 0.0034, 0.056, 0.0005), "pc-led", matrix=at(GX1 - 0.0052, GY0 + 0.0265, 0.032))

# triple matte-black axial fans underneath GPU
for i in range(3):
    fzc = GZ0 + 0.064 + i * 0.104
    add(f"gpu-fan-ring-{i}", cylinder_y(0.046, 0.004, 24), "pc-dark", matrix=at(GCX, GY0 - 0.0012, fzc))
    add(f"gpu-fan-hub-{i}", cylinder_y(0.014, 0.005, 16), "pc-gpu-trim", matrix=at(GCX, GY0 - 0.0018, fzc))

# metallic rear PCIe I/O bracket
add("gpu-io-bracket", box(0.118, 0.060, 0.003, 0.0006), "pc-silver", matrix=at(GCX + 0.008, GCY, GZ0 - 0.0015))

# 12V-2x6 power connector + cleanly routed 6-strand braided black power cable curving down into PSU shroud (IMG_4464!)
add("gpu-12v-plug", box(0.014, 0.013, 0.023, 0.0015), "pc-dark", matrix=at(GX1 - 0.004, GCY + 0.004, -0.058))
for k in range(6):
    zk = -0.067 + k * 0.0036
    pts = catmull([
        (GX1 - 0.006, GCY + 0.004, zk),
        (GX1 - 0.020, GCY - 0.008, zk),
        (GX1 - 0.019, GY0 - 0.012, zk + 0.001),
        (GX1 + 0.008, SHROUD_TOP + 0.022, zk + 0.002),
        (GX1 + 0.032, SHROUD_TOP - 0.002, zk + 0.002),
    ], 5)
    add(f"gpu-pwr-cable-{k}", make_tube(pts, 0.0021, sides=8, caps=False), "pc-cable")
# cable comb midway along the 12V-2x6 curve
add("gpu-pwr-comb", box(0.006, 0.007, 0.025, 0.001), "pc-dark", matrix=at(GX1 - 0.0195, GY0 - 0.008, -0.058))


# ==============================================================================
# 6. 7x WHITE PHANTEKS RGB FANS (3 SIDE INTAKE, 1 REAR EXHAUST, 3 TOP AIO)
# ==============================================================================

# 3x vertical side intake fans (rear struts + dark Phanteks hub sticker facing -X into case!)
SIDE_FAN_X = X_TRAY - 0.013
SIDE_FAN_Z = 0.168
for i, fy in enumerate((0.154, 0.270, 0.386)):
    add_fan(f"side-fan-{i}", at(SIDE_FAN_X, fy, SIDE_FAN_Z, ry=-90), size=0.114, thick=0.025, intake_struts=True)

# 1x rear white exhaust fan (glowing bullseye hub facing +Z into case!)
add_fan("rear-fan", at(rx_fan, ry_fan, Z_REAR + 0.0135), size=0.116, thick=0.025, glow_bullseye=True)

# 3x top AIO white fans mounted under the 360mm radiator (facing -Y downward into case, behind the front tank fittings!)
top_fan_y = RAD_Y - RAD_T / 2 - 0.013
for i in range(3):
    fz = -0.145 + i * 0.116
    add_fan(f"top-fan-{i}", at(RAD_X, top_fan_y, fz, rx=90), size=0.114, thick=0.025)


# ==============================================================================
# 7. SEAMLESS WRAP-AROUND TEMPERED GLASS (SEPARATE MESH + PILLARLESS EDGE)
# ==============================================================================

# front glass & left side glass meeting at pillarless corner (-W/2, +D/2)
gy_mid = (BASE_H + CEIL_Y) / 2
add("glass-front", box(W - WALL_T, wall_h, 0.0022), "pc-glass", into=glass_parts, matrix=at(-WALL_T / 2, gy_mid, D / 2 - 0.0011))
add("glass-side", box(0.0022, wall_h, D - WALL_T), "pc-glass", into=glass_parts, matrix=at(-W / 2 + 0.0011, gy_mid, WALL_T / 2))
# crisp chamfered glass-edge seam highlight along the pillarless 90-deg front-left corner
add("glass-corner-seam", box(0.0032, wall_h - 0.004, 0.0032), "pc-glass-edge", into=glass_parts, matrix=at(-W / 2 + 0.0018, gy_mid, D / 2 - 0.0018))


# ==============================================================================
# 8. JOIN & BAKE SOFT CYCLES AO INTO VERTEX COLORS (WITH GLASS HIDDEN!)
# ==============================================================================

bpy.context.view_layer.update()


def join(objects, name):
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = joined.data.name = name
    return joined


body = join(body_parts, "pc-body")
glass = join(glass_parts, "pc-glass")

# hide glass during AO bake so it never darkens the interior!
glass.hide_render = True
glass.hide_viewport = True

# temporary floor for ground contact AO
bm_fl = bmesh.new()
bmesh.ops.create_grid(bm_fl, x_segments=1, y_segments=1, size=2.0)
fl_mesh = bpy.data.meshes.new("floor")
bm_fl.to_mesh(fl_mesh)
bm_fl.free()
floor_obj = bpy.data.objects.new("floor", fl_mesh)
fl_mesh.materials.append(material("pc-dark"))
scene.collection.objects.link(floor_obj)

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 64
scene.world = bpy.data.worlds.new("world")
# short AO distance keeps interior bright white while shading tight crevices
scene.world.light_settings.distance = 0.14

body.data.color_attributes.new("ao", "FLOAT_COLOR", "CORNER")
body.data.color_attributes.active_color_index = 0
body.data.color_attributes.render_color_index = 0
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")

# smooth shared corners & keep interior white luminous, emissives pure 1.0
colors = body.data.color_attributes["ao"].data
mat_names = [m.name if m else "" for m in body.data.materials]
poly_mat = [mat_names[p.material_index] for p in body.data.polygons]
loop_mat = [""] * len(body.data.loops)
for p_idx, poly in enumerate(body.data.polygons):
    mn = poly_mat[p_idx]
    for li in poly.loop_indices:
        loop_mat[li] = mn

shared = {}
for loop in body.data.loops:
    normal = body.data.corner_normals[loop.index].vector
    key = (loop.vertex_index, round(normal.x, 2), round(normal.y, 2), round(normal.z, 2), loop_mat[loop.index])
    shared.setdefault(key, []).append(loop.index)

for key, corners in shared.items():
    mn = key[4]
    if mn in UNBAKED_AO_MATS:
        val = 1.0
    else:
        raw = sum(colors[i].color[0] for i in corners) / len(corners)
        floor_v = 0.56 if mn in ("pc-white", "pc-interior", "pc-fan-frame", "pc-tube", "pc-mesh") else 0.44
        val = round(floor_v + (1.0 - floor_v) * min(1.0, raw), 3)
    for i in corners:
        colors[i].color = (val, val, val, 1.0)

# unhide glass for preview & export
glass.hide_render = False
glass.hide_viewport = False

if preview:
    os.makedirs(preview, exist_ok=True)
    sun = bpy.data.lights.new("sun", type="SUN")
    sun.energy = 2.5
    sun.angle = 0.4
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (math.radians(38), math.radians(-30), math.radians(20))
    scene.collection.objects.link(sun_obj)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.72, 0.75, 0.80, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.7
    lens = bpy.data.cameras.new("preview")
    eye = bpy.data.objects.new("preview", lens)
    scene.collection.objects.link(eye)
    scene.camera = eye
    lens.clip_start = 0.01
    scene.cycles.samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 960, 720
    # remember Blender coords: x right, y = -room_z (front is -Y), z = room_y (up is +Z)
    for name, position, focal, fov in (
        ("corner", (-0.62, -0.78, 0.36), (0.0, 0.02, 0.24), 40),
        ("side", (-0.76, -0.10, 0.28), (0.02, 0.02, 0.24), 42),
        ("front", (-0.18, -0.92, 0.30), (0.0, 0.0, 0.24), 38),
    ):
        eye.location = position
        eye.rotation_euler = (Vector(focal) - Vector(position)).to_track_quat("-Z", "Y").to_euler()
        lens.angle = math.radians(fov)
        scene.render.filepath = os.path.join(preview, f"pc-{name}.png")
        bpy.ops.render.render(write_still=True)

bpy.data.objects.remove(floor_obj, do_unlink=True)

bpy.ops.object.select_all(action="DESELECT")
for obj in (body, glass):
    obj.select_set(True)

triangles = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (body, glass))
corners = [Vector(c) for o in (body, glass) for c in o.bound_box]
size = [(round(min(c[i] for c in corners), 4), round(max(c[i] for c in corners), 4)) for i in range(3)]
print(f"[pc nv5] {triangles} triangles, blender x {size[0]}, y {size[1]}, z {size[2]}")

os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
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
print(f"[pc nv5] wrote {out_path}")
