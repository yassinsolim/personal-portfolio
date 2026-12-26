# builds a photorealistic Meta Quest 3 VR headset from scratch:
# - iconic matte-white rounded pill-shaped front visor with subtle convex dome
#   curvature and chamfered perimeter parting seam
# - unmistakable three vertical glossy-black pill-shaped camera & depth-sensor
#   pods evenly spaced across the front face with recessed dark optical lens rings
# - contoured dark-grey fabric facial interface gasket with ergonomic brow/temple
#   curve and nose-bridge light blockers
# - dark optical interior cavity with dual recessed multi-coated pancake lenses
#   (critical for close-up first-person put-on animation)
# - white articulated side speaker arms with silver pivot rings, USB-C port,
#   power button, volume rocker, IPD wheel
# - clean matte-white soft Y-shaped fabric headstrap + top center strap loop
#
#   $env:CUDA_VISIBLE_DEVICES = ''
#   blender -b -P scripts/blender/build-quest3.py -- --out models-src/models/Props/quest3.glb --preview ...
#
# Built in Three.js room-metres (x right, y up from resting base y=0, +z front
# visor facing outward, -z pancake lenses / facial interface / Y-strap), then
# rotated +90 deg about X into Blender Z-up before CPU Cycles AO bake and glTF
# export (export_yup=True maps it cleanly back to Three.js Y-up metres).
import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
out_path = argv[argv.index("--out") + 1] if "--out" in argv else "models-src/models/Props/quest3.glb"
preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None


def srgb(hex_value):
    channels = [((hex_value >> shift) & 255) / 255 for shift in (16, 8, 0)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


# (base_color, roughness, metalness, emission_strength)
MATERIALS = {
    "q3-white": (srgb(0xf0f2f5), 0.36, 0.02, 0.0),
    "q3-seam": (srgb(0x888d96), 0.50, 0.05, 0.0),
    "q3-pod-bezel": (srgb(0x16181e), 0.24, 0.25, 0.0),
    "q3-pod-glass": (srgb(0x07080b), 0.06, 0.16, 0.0),
    "q3-lens-ring": (srgb(0x262b35), 0.30, 0.65, 0.0),
    "q3-lens-glass": (srgb(0x11253a), 0.04, 0.28, 0.0),
    "q3-fabric": (srgb(0x2a2d33), 0.88, 0.0, 0.0),
    "q3-interior": (srgb(0x0b0c0f), 0.80, 0.0, 0.0),
    "q3-rubber": (srgb(0x16171b), 0.74, 0.0, 0.0),
    "q3-silver": (srgb(0xc6cbd3), 0.22, 0.90, 0.0),
    "q3-strap": (srgb(0xe5e7ec), 0.84, 0.0, 0.0),
    "q3-buckle": (srgb(0x23252a), 0.46, 0.08, 0.0),
    "q3-led": (srgb(0x7be0ff), 0.20, 0.0, 2.2),
}

TO_BLENDER = Matrix.Rotation(math.radians(90), 4, "X")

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


def add(name, bm, mat, matrix=None, hard=40):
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
    obj.data.set_sharp_from_angle(angle=math.radians(hard))
    parts.append(obj)
    return obj


def at(x, y, z, rx=0.0, ry=0.0, rz=0.0):
    rot = (
        Matrix.Rotation(math.radians(rz), 4, "Z")
        @ Matrix.Rotation(math.radians(ry), 4, "Y")
        @ Matrix.Rotation(math.radians(rx), 4, "X")
    )
    return Matrix.Translation((x, y, z)) @ rot


def pill_outline(w, h, r, n_arc=12):
    """2D rounded pill/stadium outline centered at (0,0) in xy"""
    hw = max(1e-5, w / 2 - r)
    hh = max(1e-5, h / 2 - r)
    pts = []
    corners = ((hw, hh, 0), (-hw, hh, 90), (-hw, -hh, 180), (hw, -hh, 270))
    for cx, cy, start_deg in corners:
        for k in range(n_arc):
            a = math.radians(start_deg + 90 * k / n_arc)
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def box_bm(sx, sy, sz, bevel=0.0, segments=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments, affect="EDGES", profile=0.5)
    return bm


def cyl_bm(r, depth, segments=24, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm, cap_ends=True, segments=segments, radius1=r, radius2=r if r2 is None else r2, depth=depth
    )
    return bm


def lathe_z(profile, segments=28):
    bm = bmesh.new()
    rows = [
        [bm.verts.new((r * math.cos(a), r * math.sin(a), z)) for a in (i * math.tau / segments for i in range(segments))]
        for r, z in profile
    ]
    for a, b in zip(rows, rows[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((a[i], a[j], b[j], b[i]))
    bm.faces.new(rows[0][::-1])
    bm.faces.new(rows[-1])
    return bm


def ribbon(name, points, widths, thick, mat, up_hint=(0, 1, 0), hard=48):
    """a flat rectangular-section fabric strap swept smoothly through 3D points"""
    pts = [Vector(p) for p in points]
    n = len(pts)
    bm = bmesh.new()
    rings = []
    hint = Vector(up_hint).normalized()
    for i, p in enumerate(pts):
        before = pts[max(0, i - 1)]
        after = pts[min(n - 1, i + 1)]
        tang = (after - before).normalized()
        # strap width axis follows hint (e.g. vertical for side straps, x for top strap)
        side = (hint - tang * tang.dot(hint))
        if side.length < 1e-4:
            side = tang.orthogonal()
        side.normalize()
        norm = tang.cross(side).normalized()
        w = (widths[i] if isinstance(widths, (list, tuple)) else widths) * 0.5
        t = thick * 0.5
        # 8-point rounded-edge ribbon cross section
        sec = (
            (-w, -t * 0.72),
            (-w * 0.86, -t),
            (w * 0.86, -t),
            (w, -t * 0.72),
            (w, t * 0.72),
            (w * 0.86, t),
            (-w * 0.86, t),
            (-w, t * 0.72),
        )
        rings.append([bm.verts.new(p + side * sx + norm * sy) for sx, sy in sec])
    m = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for k in range(m):
            j = (k + 1) % m
            bm.faces.new((a[k], a[j], b[j], b[k]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    return add(name, bm, mat, hard=hard)


def catmull_rom(pts, steps):
    pts = [Vector(p) for p in pts]
    out = []
    for k in range(steps + 1):
        t = k * (len(pts) - 1) / steps
        i = min(int(t), len(pts) - 2)
        f = t - i
        p0 = pts[max(0, i - 1)]
        p1 = pts[i]
        p2 = pts[min(len(pts) - 1, i + 1)]
        p3 = pts[min(len(pts) - 1, i + 2)]
        p = 0.5 * (
            2 * p1
            + (p2 - p0) * f
            + (2 * p0 - 5 * p1 + 4 * p2 - p3) * f * f
            + (3 * p1 - p0 - 3 * p2 + p3) * f**3
        )
        out.append(p)
    return out


# ---- 1. FRONT VISOR SHELL (matte-white rounded pill body with convex front dome)
VISOR_Y = 0.050
VISOR_W = 0.184
VISOR_H = 0.096
VISOR_R = 0.044


def visor_front_z(x, y):
    """smooth convex Quest 3 front visor dome surface"""
    nx = x / (VISOR_W * 0.52)
    ny = (y - VISOR_Y) / (VISOR_H * 0.55)
    dome = max(0.0, 1.0 - 0.68 * nx * nx - 0.42 * ny * ny)
    # horizontal sweep wraps slightly back at temples
    wrap = -0.0085 * nx * nx
    return 0.049 + 0.0085 * dome + wrap


def nose_arch(x, y):
    """subtle bottom-center arch for the nose bridge"""
    if y >= VISOR_Y:
        return 0.0
    t = math.exp(-((x / 0.022) ** 2))
    return 0.0065 * t * max(0.0, (VISOR_Y - y) / (VISOR_H * 0.5))


base_loop = pill_outline(VISOR_W, VISOR_H, VISOR_R, n_arc=14)
# loft stations from back lip (z = 0.000) forward to front dome chamfer
# (scale_x, scale_y, z_base, dome_weight)
visor_stations = [
    (0.955, 0.945, 0.000, 0.00),
    (0.985, 0.980, 0.003, 0.05),
    (1.000, 1.000, 0.009, 0.15),
    (1.002, 1.002, 0.022, 0.30),
    (0.994, 0.994, 0.036, 0.55),
    (0.976, 0.974, 0.045, 0.80),
    (0.942, 0.935, 0.049, 0.96),
    (0.870, 0.855, 0.050, 1.00),
]

bm = bmesh.new()
rows = []
for sx, sy, zb, dw in visor_stations:
    row = []
    for ox, oy in base_loop:
        px = ox * sx
        py = VISOR_Y + oy * sy + nose_arch(ox, VISOR_Y + oy)
        fz = visor_front_z(px, py)
        # side wrap applies progressively along the shell depth
        nx = px / (VISOR_W * 0.52)
        pz = zb * (1.0 - dw) + fz * dw - (1.0 - dw) * 0.0055 * nx * nx
        row.append(bm.verts.new((px, py, pz)))
    rows.append(row)

# front dome center cap rings so specular shading across the convex front is silky
for frac in (0.62, 0.32):
    row = []
    for ox, oy in base_loop:
        px = ox * frac
        py = VISOR_Y + oy * frac + nose_arch(ox * frac, VISOR_Y + oy * frac) * 0.2
        pz = visor_front_z(px, py)
        row.append(bm.verts.new((px, py, pz)))
    rows.append(row)
center_front = bm.verts.new((0.0, VISOR_Y, visor_front_z(0.0, VISOR_Y)))

m = len(base_loop)
for a, b in zip(rows, rows[1:]):
    for k in range(m):
        j = (k + 1) % m
        bm.faces.new((a[k], a[j], b[j], b[k]))
for k in range(m):
    j = (k + 1) % m
    bm.faces.new((rows[-1][k], rows[-1][j], center_front))
# close rear face inside visor (well forward of dark interior bulkhead)
back_center = bm.verts.new((0.0, VISOR_Y, 0.002))
for k in range(m):
    j = (k + 1) % m
    bm.faces.new((rows[0][j], rows[0][k], back_center))
add("visor-shell", bm, "q3-white", hard=55)

# subtle recessed parting seam ring between front faceplate and rear housing
bm_seam = bmesh.new()
seam_rows = []
for z_off, rad_scale in ((-0.0011, 1.003), (0.0011, 1.003)):
    row = []
    for ox, oy in base_loop:
        px = ox * rad_scale
        py = VISOR_Y + oy * rad_scale + nose_arch(ox, VISOR_Y + oy)
        nx = px / (VISOR_W * 0.52)
        pz = 0.036 + z_off - 0.0075 * nx * nx
        row.append(bm_seam.verts.new((px, py, pz)))
    seam_rows.append(row)
for k in range(m):
    j = (k + 1) % m
    bm_seam.faces.new((seam_rows[0][k], seam_rows[0][j], seam_rows[1][j], seam_rows[1][k]))
add("visor-seam", bm_seam, "q3-seam", hard=35)

# ---- 2. THREE ICONIC VERTICAL GLOSSY-BLACK CAMERA / DEPTH SENSOR PILLS
POD_W, POD_H, POD_R = 0.0160, 0.0375, 0.0078
pod_loop = pill_outline(POD_W, POD_H, POD_R, n_arc=10)
pm = len(pod_loop)

for idx, cx in enumerate((-0.050, 0.0, 0.050)):
    cy = VISOR_Y + 0.001
    # dark bevelled bezel collar hugging the visor dome
    bm_bez = bmesh.new()
    bez_rows = []
    for sc, dz in ((1.07, -0.0030), (1.07, 0.0012), (1.00, 0.0022), (0.94, 0.0016)):
        row = []
        for ox, oy in pod_loop:
            px, py = cx + ox * sc, cy + oy * sc
            pz = visor_front_z(px, py) + dz
            row.append(bm_bez.verts.new((px, py, pz)))
        bez_rows.append(row)
    for a, b in zip(bez_rows, bez_rows[1:]):
        for k in range(pm):
            j = (k + 1) % pm
            bm_bez.faces.new((a[k], a[j], b[j], b[k]))
    add(f"pod-bezel-{idx}", bm_bez, "q3-pod-bezel", hard=35)

    # glossy black sensor glass pill surface conforming cleanly to dome
    bm_glass = bmesh.new()
    g_rows = []
    for sc, dz in ((0.96, 0.0005), (0.94, 0.0021), (0.62, 0.0024)):
        row = []
        for ox, oy in pod_loop:
            px, py = cx + ox * sc, cy + oy * sc
            pz = visor_front_z(px, py) + dz
            row.append(bm_glass.verts.new((px, py, pz)))
        g_rows.append(row)
    gc = bm_glass.verts.new((cx, cy, visor_front_z(cx, cy) + 0.0025))
    for a, b in zip(g_rows, g_rows[1:]):
        for k in range(pm):
            j = (k + 1) % pm
            bm_glass.faces.new((a[k], a[j], b[j], b[k]))
    for k in range(pm):
        j = (k + 1) % pm
        bm_glass.faces.new((g_rows[-1][k], g_rows[-1][j], gc))
    add(f"pod-glass-{idx}", bm_glass, "q3-pod-glass", hard=55)

    # subtle internal circular camera / depth lens rings conformed to exact dome normal
    eps = 0.001
    dz_dx = (visor_front_z(cx + eps, cy) - visor_front_z(cx - eps, cy)) / (2 * eps)
    tilt_y = math.degrees(math.atan2(-dz_dx, 1.0))
    lenses = (
        ((0.0085, 0.0052), (-0.0085, 0.0044)) if idx != 1 else ((0.0080, 0.0048), (-0.0085, 0.0042))
    )
    for l_idx, (dy, lr) in enumerate(lenses):
        ly = cy + dy
        dz_dy = (visor_front_z(cx, ly + eps) - visor_front_z(cx, ly - eps)) / (2 * eps)
        tilt_x = math.degrees(math.atan2(dz_dy, 1.0))
        lz = visor_front_z(cx, ly) + 0.0025
        add(
            f"pod-ring-{idx}-{l_idx}",
            lathe_z([(lr, -0.0008), (lr, 0.0004), (lr * 0.72, 0.0005), (lr * 0.72, -0.0008)], 22),
            "q3-lens-ring",
            at(cx, ly, lz, rx=tilt_x, ry=tilt_y),
        )
        add(
            f"pod-lens-{idx}-{l_idx}",
            cyl_bm(lr * 0.68, 0.0008, 22),
            "q3-lens-glass",
            at(cx, ly, lz + 0.0002, rx=tilt_x, ry=tilt_y),
        )

# lower-corner side tracking cameras flush-recessed + subtle power status LED dot
for side in (-1, 1):
    add(
        f"side-cam-{side}",
        cyl_bm(0.0033, 0.0014, 18),
        "q3-pod-glass",
        at(side * 0.0888, 0.029, 0.027, ry=side * 78),
    )
add("status-led", cyl_bm(0.0014, 0.0012, 12), "q3-led", at(0.0915, 0.052, 0.026, ry=82))

# ---- 3. CONTOURED DARK-GREY FABRIC FACIAL INTERFACE GASKET + DARK INTERIOR CAVITY
def gasket_depth(x, y):
    """ergonomic face-contour profile: deeper at temples, swept inward at brow & nose"""
    nx = x / (VISOR_W * 0.5)
    temple = 0.011 * (nx * nx)
    brow = -0.004 * max(0.0, (y - VISOR_Y) / (VISOR_H * 0.5))
    nose = -0.012 * math.exp(-((x / 0.022) ** 2)) * max(0.0, (VISOR_Y - y) / (VISOR_H * 0.5))
    return -0.045 - temple - brow - nose


# build a closed thick pillowed ring (outer fabric wall -> soft rolled face cushion
# -> inner dark optical cavity wall) so looking inside from behind is 100% solid!
bm_gask = bmesh.new()
# cross section loop around the gasket perimeter: (scale_xy, z_mix, z_extra)
# outer shell meets visor cleanly at z = 0.002, sweeps back to gasket_depth, rolls inward
gasket_sec = [
    (0.955, 0.00, 0.004),   # tucked into visor back
    (0.970, 0.18, 0.000),
    (0.968, 0.55, 0.000),
    (0.955, 0.85, 0.000),
    (0.925, 0.98, -0.002),  # soft face-contact cushion crest
    (0.875, 1.00, -0.003),
    (0.825, 0.93, -0.001),  # rolls inside
    (0.795, 0.72, 0.000),
    (0.785, 0.35, 0.000),
    (0.785, 0.05, 0.002),
]
g_rows = []
for sc, zmix, zextra in gasket_sec:
    row = []
    for ox, oy in base_loop:
        px = ox * sc
        py = VISOR_Y + oy * sc + nose_arch(ox, VISOR_Y + oy) * (1.15 if sc > 0.85 else 1.35)
        nx = ox / (VISOR_W * 0.52)
        z_front = -0.002 - 0.0075 * nx * nx
        z_back = gasket_depth(ox, VISOR_Y + oy)
        pz = z_front * (1.0 - zmix) + z_back * zmix + zextra
        row.append(bm_gask.verts.new((px, py, pz)))
    g_rows.append(row)

for a, b in zip(g_rows, g_rows[1:]):
    for k in range(m):
        j = (k + 1) % m
        bm_gask.faces.new((a[k], a[j], b[j], b[k]))
# close inner seam back to visor
for k in range(m):
    j = (k + 1) % m
    bm_gask.faces.new((g_rows[-1][k], g_rows[-1][j], g_rows[0][j], g_rows[0][k]))
gasket_obj = add("facial-interface", bm_gask, "q3-fabric", hard=65)

# assign dark interior material to the inner cavity wall polygons
gasket_obj.data.materials.append(material("q3-interior"))
inner_start = 6 * m
for idx_poly, poly in enumerate(gasket_obj.data.polygons):
    if idx_poly >= inner_start:
        poly.material_index = 1

# dark interior backing bulkhead completely sealing behind the pancake lenses
bm_back = bmesh.new()
b_loop = []
for ox, oy in base_loop:
    nx = ox / (VISOR_W * 0.52)
    b_loop.append(
        bm_back.verts.new(
            (ox * 0.88, VISOR_Y + oy * 0.88 + nose_arch(ox, VISOR_Y + oy), -0.008 - 0.006 * nx * nx)
        )
    )
b_ctr = bm_back.verts.new((0.0, VISOR_Y, -0.011))
for k in range(m):
    j = (k + 1) % m
    bm_back.faces.new((b_loop[j], b_loop[k], b_ctr))
add("interior-bulkhead", bm_back, "q3-interior", hard=45)

# soft rubber nose light-blocker flaps
for side in (-1, 1):
    add(
        f"nose-flap-{side}",
        box_bm(0.015, 0.012, 0.016, 0.002, 2),
        "q3-rubber",
        at(side * 0.010, 0.014, -0.024, rx=-14, rz=side * 22),
    )

# ---- 4. DUAL RECESSED MULTI-COATED PANCAKE LENSES (hero detail during Phase 2!)
for side in (-1, 1):
    lx, ly, lz = side * 0.032, VISOR_Y, -0.012
    yaw = -side * 5.0
    # circular sculpted lens cup bezel
    cup = lathe_z(
        [
            (0.0265, 0.000),
            (0.0265, -0.0085),
            (0.0245, -0.0105),
            (0.0218, -0.0095),
            (0.0218, -0.0035),
        ],
        36,
    )
    add(f"pancake-bezel-{side}", cup, "q3-lens-ring", at(lx, ly, lz, ry=yaw), hard=40)
    # slightly domed glossy optical pancake lens glass
    lens = lathe_z(
        [
            (0.0222, -0.0040),
            (0.0222, -0.0072),
            (0.0160, -0.0088),
            (0.0080, -0.0096),
            (0.0010, -0.0098),
        ],
        36,
    )
    add(f"pancake-lens-{side}", lens, "q3-lens-glass", at(lx, ly, lz, ry=yaw), hard=65)

# proximity sensor between lenses
add("prox-sensor", box_bm(0.014, 0.006, 0.004, 0.001), "q3-pod-glass", at(0.0, VISOR_Y + 0.022, -0.010))

# ---- 5. WHITE ARTICULATED SIDE SPEAKER ARMS, SILVER PIVOT RINGS & HARDWARE
for side in (-1, 1):
    # circular silver pivot ring flush on visor temple
    add(
        f"pivot-ring-{side}",
        lathe_z([(0.0125, 0.0), (0.0125, 0.0042), (0.0098, 0.0048), (0.0098, 0.0)], 28),
        "q3-silver",
        at(side * 0.091, VISOR_Y, 0.010, ry=side * 90),
    )
    add(
        f"pivot-cap-{side}",
        cyl_bm(0.0095, 0.0044, 24),
        "q3-white",
        at(side * 0.0935, VISOR_Y, 0.010, ry=side * 90),
    )
    # rigid sculpted white speaker arm sweeping backward from pivot
    arm_pts = catmull_rom(
        [
            (side * 0.0945, VISOR_Y, 0.010),
            (side * 0.0975, VISOR_Y + 0.001, -0.022),
            (side * 0.0985, VISOR_Y + 0.003, -0.056),
            (side * 0.0955, VISOR_Y + 0.004, -0.088),
        ],
        18,
    )
    arm_widths = [0.0235 - 0.0035 * (i / 18) for i in range(19)]
    ribbon(f"side-arm-{side}", arm_pts, arm_widths, 0.0085, "q3-white", up_hint=(0, 1, 0), hard=42)
    # speaker vent slit on underside of arm
    add(
        f"speaker-vent-{side}",
        box_bm(0.0032, 0.0020, 0.018, 0.0005),
        "q3-interior",
        at(side * 0.0970, VISOR_Y - 0.0108, -0.044),
    )

# USB-C port on left arm + power button + bottom volume rocker & IPD wheel
add("usbc-port", box_bm(0.0022, 0.0036, 0.0092, 0.0008), "q3-silver", at(-0.0995, VISOR_Y, -0.004))
add("usbc-slot", box_bm(0.0024, 0.0018, 0.0068, 0.0004), "q3-interior", at(-0.0998, VISOR_Y, -0.004))
add("power-btn", cyl_bm(0.0034, 0.0022, 16), "q3-seam", at(-0.0928, VISOR_Y - 0.003, 0.023, ry=90))
add("volume-rocker", box_bm(0.024, 0.0035, 0.0065, 0.0010), "q3-white", at(0.042, 0.0038, 0.024))
add("ipd-wheel", cyl_bm(0.0065, 0.0045, 20), "q3-seam", at(-0.044, 0.0045, 0.022, rx=90))

# top-center visor strap anchor bracket
add("top-anchor", box_bm(0.032, 0.006, 0.014, 0.002, 2), "q3-white", at(0.0, VISOR_Y + 0.049, 0.008))
add("top-anchor-slot", box_bm(0.024, 0.0025, 0.006, 0.0006), "q3-interior", at(0.0, VISOR_Y + 0.051, 0.008))

# ---- 6. CLEAN MATTE-WHITE Y-SHAPED FABRIC HEADSTRAP + TOP STRAP LOOP
# relaxed resting oval silhouette behind the visor, zero floating parts
for side in (-1, 1):
    # side fabric strap emerging cleanly from rear of white speaker arm
    side_curve = catmull_rom(
        [
            (side * 0.095, VISOR_Y + 0.004, -0.084),
            (side * 0.090, VISOR_Y + 0.003, -0.118),
            (side * 0.075, VISOR_Y + 0.001, -0.152),
            (side * 0.048, VISOR_Y - 0.002, -0.178),
            (side * 0.018, VISOR_Y - 0.006, -0.190),
        ],
        20,
    )
    ribbon(f"strap-side-{side}", side_curve, 0.022, 0.0036, "q3-strap", up_hint=(0, 1, 0), hard=50)

    # iconic Quest 3 Y-split upper branch curving up to meet the top strap crown
    y_upper = catmull_rom(
        [
            (side * 0.068, VISOR_Y + 0.010, -0.158),
            (side * 0.044, VISOR_Y + 0.032, -0.175),
            (side * 0.018, VISOR_Y + 0.046, -0.184),
            (0.0, VISOR_Y + 0.050, -0.186),
        ],
        14,
    )
    ribbon(f"strap-y-top-{side}", y_upper, 0.016, 0.0034, "q3-strap", up_hint=(0, 1, 0), hard=50)

    # rear plastic adjustment slider buckle on the back band
    add(
        f"strap-buckle-{side}",
        box_bm(0.010, 0.025, 0.0065, 0.0014, 2),
        "q3-buckle",
        at(side * 0.032, VISOR_Y - 0.004, -0.185, ry=-side * 24),
    )

# clean molded white junction patch at the top Y-crown
add("strap-y-hub", box_bm(0.026, 0.022, 0.0052, 0.0018, 2), "q3-strap", at(0.0, VISOR_Y + 0.050, -0.186, rx=-14))

# lower rear cradle bridge connecting left & right side straps cleanly
rear_bridge = catmull_rom(
    [
        (-0.046, VISOR_Y - 0.004, -0.178),
        (-0.020, VISOR_Y - 0.010, -0.191),
        (0.000, VISOR_Y - 0.012, -0.194),
        (0.020, VISOR_Y - 0.010, -0.191),
        (0.046, VISOR_Y - 0.004, -0.178),
    ],
    16,
)
ribbon("strap-rear-bridge", rear_bridge, 0.024, 0.0038, "q3-strap", up_hint=(0, 1, 0), hard=50)

# top center soft white fabric strap arching cleanly from brow anchor to Y-crown
top_curve = catmull_rom(
    [
        (0.0, VISOR_Y + 0.049, 0.008),
        (0.0, VISOR_Y + 0.066, -0.040),
        (0.0, VISOR_Y + 0.070, -0.105),
        (0.0, VISOR_Y + 0.063, -0.156),
        (0.0, VISOR_Y + 0.050, -0.186),
    ],
    22,
)
ribbon("strap-top", top_curve, 0.022, 0.0034, "q3-strap", up_hint=(1, 0, 0), hard=50)
# small top Velcro cinch pad conforming cleanly along the front brow strap
add("strap-velcro", box_bm(0.024, 0.0052, 0.020, 0.0014), "q3-strap", at(0.0, VISOR_Y + 0.058, -0.014, rx=20))

# ---- Join into one clean mesh, normalize bottom flush to y = 0, rotate to Blender Z-up
bpy.context.view_layer.update()
bpy.ops.object.select_all(action="DESELECT")
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
quest3 = bpy.context.view_layer.objects.active
quest3.name = "quest3"
quest3.data.name = "quest3"

# shift y so lowest resting point sits flush at y = 0.000
min_y = min(v.co.y for v in quest3.data.vertices)
for v in quest3.data.vertices:
    v.co.y -= min_y
quest3.data.transform(TO_BLENDER)
quest3.data.update()

# ---- Bake CPU Cycles Ambient Occlusion into COLOR_0 vertex colors over a ground plane
bm_floor = bmesh.new()
bmesh.ops.create_grid(bm_floor, x_segments=1, y_segments=1, size=2.0)
floor_mesh = bpy.data.meshes.new("ao-floor")
bm_floor.to_mesh(floor_mesh)
bm_floor.free()
if floor_mesh.polygons[0].normal.z < 0:
    floor_mesh.flip_normals()
floor_obj = bpy.data.objects.new("ao-floor", floor_mesh)
scene.collection.objects.link(floor_obj)

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 96
scene.world = bpy.data.worlds.new("world")
scene.world.light_settings.distance = 0.14

quest3.data.color_attributes.new("ao", "FLOAT_COLOR", "CORNER")
quest3.data.color_attributes.active_color_index = 0
quest3.data.color_attributes.render_color_index = 0
bpy.ops.object.select_all(action="DESELECT")
quest3.select_set(True)
bpy.context.view_layer.objects.active = quest3
bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")

colors = quest3.data.color_attributes["ao"].data
shared = {}
for loop in quest3.data.loops:
    normal = quest3.data.corner_normals[loop.index].vector
    key = (loop.vertex_index, round(normal.x, 2), round(normal.y, 2), round(normal.z, 2))
    shared.setdefault(key, []).append(loop.index)
for corners in shared.values():
    value = sum(colors[i].color[0] for i in corners) / len(corners)
    # gentle realistic studio AO so white visor stays bright & crisp while interior has rich depth
    value = round(0.46 + 0.54 * min(1.0, value), 3)
    for i in corners:
        colors[i].color = (value, value, value, 1.0)

if preview:
    os.makedirs(preview, exist_ok=True)
    sun = bpy.data.lights.new("sun", type="SUN")
    sun.energy = 3.2
    sun.angle = 0.35
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (math.radians(40), math.radians(25), math.radians(-20))
    scene.collection.objects.link(sun_obj)
    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.72, 0.75, 0.79, 1)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.95
    scene.view_settings.exposure = 0.4
    lens = bpy.data.cameras.new("preview")
    eye = bpy.data.objects.new("preview", lens)
    scene.collection.objects.link(eye)
    scene.camera = eye
    lens.clip_start = 0.01
    scene.cycles.samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 800, 600
    # remember in Blender Z-up: front visor faces -Y, pancake lenses face +Y!
    for name, position, focal, fov in (
        ("front34", (0.22, -0.34, 0.16), (0.0, 0.04, 0.052), 38),
        ("front", (0.0, -0.38, 0.065), (0.0, 0.0, 0.052), 36),
        ("lenses", (0.06, 0.34, 0.12), (0.0, 0.0, 0.050), 40),
        ("side", (0.38, 0.05, 0.10), (0.0, 0.06, 0.055), 38),
    ):
        eye.location = position
        eye.rotation_euler = (Vector(focal) - Vector(position)).to_track_quat("-Z", "Y").to_euler()
        lens.angle = math.radians(fov)
        scene.render.filepath = os.path.join(preview, f"quest3-{name}.png")
        bpy.ops.render.render(write_still=True)

bpy.ops.object.select_all(action="DESELECT")
quest3.select_set(True)
triangles = sum(len(p.vertices) - 2 for p in quest3.data.polygons)
corners = [quest3.matrix_world @ Vector(c) for c in quest3.bound_box]
bounds_b = [(round(min(c[i] for c in corners), 4), round(max(c[i] for c in corners), 4)) for i in range(3)]
print(f"[quest3] {triangles} triangles, blender x {bounds_b[0]}, y {bounds_b[1]}, z {bounds_b[2]}")

os.makedirs(os.path.dirname(os.path.abspath(out_path)), exist_ok=True)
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
print(f"[quest3] wrote {out_path}")
