# builds Yassin's real ergonomic mesh office chair from scratch, from reference
# photos (IMG_5530.jpg rear-3/4 at desk, IMG_3271.jpeg front-3/4 profile):
# S-curved sculpted nylon backrest frame with translucent black woven mesh,
# signature curved rear Y/V lumbar exoskeleton and contoured lumbar support pad,
# plush waterfall-edge 3D-mesh seat cushion over a molded under-seat shell pan,
# curved flip-up side brackets with circular outer pivot hubs, open-cutout
# Y-arm struts flipped up (~80 deg) alongside the backrest with rounded oval
# mesh armrest pads, under-seat stamped-steel tilt mechanism with front tension
# knob and right height paddle, pneumatic telescoping gas lift, sculpted 5-star
# arched nylon base, and 5 twin-wheel hooded swivel casters flush on y = 0.
#
#   $env:CUDA_VISIBLE_DEVICES = ''
#   blender -b -P scripts/blender/build-office-chair.py -- --out models-src/models/Props/office_chair.glb --preview ...
#
# coordinates while building are chair-local room metres (matching chair.py):
#   x across (-X sitter's left .. +X sitter's right)
#   y up     (0 floor contact .. ~1.01 top of backrest)
#   z depth  (-Z front of seat facing desk .. +Z rear backrest)
# rotated +90 deg around X into Blender Z-up before AO bake and glTF export
# (export_yup=True maps it right back to Three.js room metres).
import math
import os
import sys

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
out_path = argv[argv.index("--out") + 1] if "--out" in argv else "models-src/models/Props/office_chair.glb"
preview = argv[argv.index("--preview") + 1] if "--preview" in argv else None


def srgb(hex_value):
    channels = [((hex_value >> shift) & 255) / 255 for shift in (16, 8, 0)]
    return tuple(c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4 for c in channels)


# (base_color, roughness, metalness)
MATERIALS = {
    "chair-nylon": (srgb(0x23252b), 0.45, 0.05),
    "chair-nylon-dark": (srgb(0x17181d), 0.56, 0.04),
    "chair-steel": (srgb(0x1b1d23), 0.36, 0.55),
    "chair-chrome": (srgb(0xb8bcc4), 0.24, 0.90),
    "chair-lumbar-pad": (srgb(0x1f2128), 0.68, 0.02),
    "chair-seat-mesh": (srgb(0x24262c), 0.84, 0.0),
    "chair-back-mesh": (srgb(0x1d1f25), 0.72, 0.0),
}

# UV repeat scales (metres per full texture tile)
SEAT_WEAVE_TILE = 0.034
BACK_MESH_TILE = 0.024

# room (x, y, z) -> Blender Z-up (x, -z, y)
TO_BLENDER = Matrix.Rotation(math.radians(90), 4, "X")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
body_parts = []
mesh_parts = []

_tex_cache = {}
_scratch_dir = os.path.dirname(os.path.abspath(out_path))
os.makedirs(_scratch_dir, exist_ok=True)


def pack_image(name, pixels_rgba, space="sRGB"):
    size = pixels_rgba.shape[0]
    image = bpy.data.images.new(name, size, size, alpha=True)
    image.colorspace_settings.name = space
    image.pixels = pixels_rgba.astype(np.float32).ravel()
    tmp_file = os.path.join(_scratch_dir, f".tmp_{name}.png")
    image.filepath_raw = tmp_file
    image.file_format = "PNG"
    image.save()
    image.pack()
    if os.path.exists(tmp_file):
        os.remove(tmp_file)
    return image


def seat_weave_images():
    """breathable 3D black spacer-mesh honeycomb/diamond weave for seat & arm pads"""
    if "seat" in _tex_cache:
        return _tex_cache["seat"]
    size, repeats = 256, 8
    v, u = np.mgrid[0:size, 0:size] / size * repeats
    # staggered elliptical pores inside raised knitted bridges (matches IMG_3271)
    u_shift = (u + 0.5 * (np.floor(v) % 2)) % 1.0 - 0.5
    v_cell = v % 1.0 - 0.5
    pore = np.sqrt((u_shift / 0.28) ** 2 + (v_cell / 0.32) ** 2)
    bridge = np.clip((pore - 0.42) / 0.46, 0.0, 1.0) ** 0.72
    # fine secondary micro-knit fiber texture across the raised bridges
    micro = 0.5 + 0.5 * np.sin(u * math.tau * 4.0) * np.sin(v * math.tau * 4.0)
    height = np.clip(bridge * (0.82 + 0.18 * micro), 0.0, 1.0)

    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * 2.1
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * 2.1
    length = np.sqrt(dx * dx + dy * dy + 1.0)
    normal = np.stack(
        [0.5 - dx / length * 0.5, 0.5 - dy / length * 0.5, 0.5 + 0.5 / length, np.ones_like(dx)],
        axis=-1,
    )
    # sRGB charcoal tone: deep pores (~0.072), crisp raised knit crowns (~0.195)
    tone = 0.072 + 0.123 * height
    color = np.stack([tone, tone * 1.01, tone * 1.06, np.ones_like(dx)], axis=-1)
    imgs = (
        pack_image("chair-seat-weave", color, "sRGB"),
        pack_image("chair-seat-weave-n", normal, "Non-Color"),
    )
    _tex_cache["seat"] = imgs
    return imgs


def back_mesh_images():
    """translucent breathable black woven backrest mesh (RGBA alpha + normal)"""
    if "back" in _tex_cache:
        return _tex_cache["back"]
    size, repeats = 256, 10
    v, u = np.mgrid[0:size, 0:size] / size * repeats
    # clean rectilinear + slightly oval open-pore knitted mesh (IMG_5530 & IMG_3271)
    uc = np.abs((u % 1.0) - 0.5) * 2.0  # 0 at cell center, 1 at vertical thread
    vc = np.abs((v % 1.0) - 0.5) * 2.0  # 0 at cell center, 1 at horizontal thread
    # warp & weft threads around open mesh holes
    thread_u = np.clip((uc - 0.44) / 0.28, 0.0, 1.0)
    thread_v = np.clip((vc - 0.42) / 0.28, 0.0, 1.0)
    # soft diagonal knit tie at intersections
    corner = np.clip((np.sqrt(uc * uc + vc * vc) - 0.78) / 0.35, 0.0, 1.0)
    weave = np.clip(np.maximum(np.maximum(thread_u, thread_v), corner * 0.85), 0.0, 1.0)
    # subtle over/under crown relief on threads
    crown = weave * (0.78 + 0.22 * np.cos((u - v) * math.pi))

    dx = (np.roll(crown, -1, 1) - np.roll(crown, 1, 1)) * 1.9
    dy = (np.roll(crown, -1, 0) - np.roll(crown, 1, 0)) * 1.9
    length = np.sqrt(dx * dx + dy * dy + 1.0)
    normal = np.stack(
        [0.5 - dx / length * 0.5, 0.5 - dy / length * 0.5, 0.5 + 0.5 / length, np.ones_like(dx)],
        axis=-1,
    )
    # threads are rich charcoal-black catching soft light; pores are open (~0.10 alpha)
    # average alpha across tile is ~0.58 so both close-up pores & wide-view translucency read clearly!
    tone = 0.09 + 0.12 * crown
    alpha = 0.10 + 0.88 * (weave ** 0.85)
    color = np.stack([tone, tone * 1.02, tone * 1.07, alpha], axis=-1)
    imgs = (
        pack_image("chair-back-mesh-rgba", color, "sRGB"),
        pack_image("chair-back-mesh-n", normal, "Non-Color"),
    )
    _tex_cache["back"] = imgs
    return imgs


def material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    color, roughness, metalness = MATERIALS[name]
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nodes, links = mat.node_tree.nodes, mat.node_tree.links
    bsdf = nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metalness
    if name == "chair-seat-mesh":
        tex, nrm = (nodes.new("ShaderNodeTexImage") for _ in range(2))
        tex.image, nrm.image = seat_weave_images()
        links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.65
        links.new(nrm.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    elif name == "chair-back-mesh":
        tex, nrm = (nodes.new("ShaderNodeTexImage") for _ in range(2))
        tex.image, nrm.image = back_mesh_images()
        links.new(tex.outputs["Color"], bsdf.inputs["Base Color"])
        links.new(tex.outputs["Alpha"], bsdf.inputs["Alpha"])
        nmap = nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.55
        links.new(nrm.outputs["Color"], nmap.inputs["Color"])
        links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
        if hasattr(mat, "blend_method"):
            mat.blend_method = "BLEND"
    return mat


def at(x, y, z, rx=0.0, ry=0.0, rz=0.0):
    turn = (
        Matrix.Rotation(math.radians(rz), 4, "Z")
        @ Matrix.Rotation(math.radians(ry), 4, "Y")
        @ Matrix.Rotation(math.radians(rx), 4, "X")
    )
    return Matrix.Translation((x, y, z)) @ turn


def add(name, bm, mat, into=None, matrix=None, hard=42, closed=True):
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
    if not mesh.uv_layers:
        mesh.uv_layers.new(name="uv")
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(material(mat))
    mesh.set_sharp_from_angle(angle=math.radians(hard))
    into.append(obj)
    return obj


def box(sx, sy, sz, bevel=0.0, segments=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel > 0:
        bmesh.ops.bevel(bm, geom=bm.edges[:], offset=bevel, segments=segments, affect="EDGES", profile=0.5)
    return bm


def cylinder_y(r, h, segments=28, r2=None, caps=True):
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


def cylinder_x(r, h, segments=28, r2=None, caps=True):
    """cylinder along room +X"""
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=caps,
        segments=segments,
        radius1=r,
        radius2=r if r2 is None else r2,
        depth=h,
    )
    bm.transform(Matrix.Rotation(math.radians(90), 4, "Y"))
    return bm


def cylinder_z(r, h, segments=28, r2=None, caps=True):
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


def lathe_y(profile, segments=32, cap_bottom=True, cap_top=True):
    """revolve (r, y) points around room +Y axis"""
    bm = bmesh.new()
    rows = []
    for r, y in profile:
        if r <= 1e-6:
            rows.append([bm.verts.new((0.0, y, 0.0))])
        else:
            rows.append(
                [
                    bm.verts.new((r * math.cos(a), y, r * math.sin(a)))
                    for a in (k * math.tau / segments for k in range(segments))
                ]
            )
    for r0, r1 in zip(rows, rows[1:]):
        if len(r0) == 1 and len(r1) == 1:
            continue
        for i in range(segments):
            j = (i + 1) % segments
            if len(r0) == 1:
                bm.faces.new((r0[0], r1[j], r1[i]))
            elif len(r1) == 1:
                bm.faces.new((r0[i], r0[j], r1[0]))
            else:
                bm.faces.new((r0[i], r0[j], r1[j], r1[i]))
    if cap_bottom and len(rows[0]) > 1:
        bm.faces.new(rows[0])
    if cap_top and len(rows[-1]) > 1:
        bm.faces.new(rows[-1][::-1])
    return bm


def lathe_x(profile, segments=32, cap0=True, cap1=True):
    """revolve (r, x) points around room +X axis"""
    bm = lathe_y(profile, segments=segments, cap_bottom=cap0, cap_top=cap1)
    bm.transform(Matrix.Rotation(math.radians(-90), 4, "Z"))
    return bm


def catmull(points, sub=8, closed=False):
    pts = [Vector(p) for p in points]
    if closed:
        pts = [pts[-1]] + pts + [pts[0], pts[1]]
    else:
        pts = [pts[0] * 2 - pts[1]] + pts + [pts[-1] * 2 - pts[-2]]
    out = []
    n_seg = len(pts) - 3
    for i in range(1, 1 + n_seg):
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
    if not closed:
        out.append(pts[-2])
    return out


def rounded_rect_2d(w, h, r, segs=3):
    """2D rounded rectangle profile (u, v) centered at origin"""
    r = min(r, w / 2 - 1e-4, h / 2 - 1e-4)
    pts = []
    for cx, cy, a0, a1 in (
        (w / 2 - r, h / 2 - r, 0.0, math.pi / 2),
        (-w / 2 + r, h / 2 - r, math.pi / 2, math.pi),
        (-w / 2 + r, -h / 2 + r, math.pi, 1.5 * math.pi),
        (w / 2 - r, -h / 2 + r, 1.5 * math.pi, math.tau),
    ):
        for k in range(segs + 1):
            a = a0 + (a1 - a0) * k / segs
            pts.append((cx + r * math.cos(a), cy + r * math.sin(a)))
    return pts


def sweep_profile(points, profile_fn, closed=False, caps=True, up=(0, 1, 0)):
    """sweep a varying 2D section profile_fn(t) -> [(u, v), ...] along points.
    u runs along the side axis, v runs along the local up axis."""
    pts = [Vector(p) for p in points]
    up_ref = Vector(up).normalized()
    n_pts = len(pts)
    bm = bmesh.new()
    rings = []
    prev_n = None
    for i, p in enumerate(pts):
        if closed:
            tang = (pts[(i + 1) % n_pts] - pts[(i - 1) % n_pts]).normalized()
        elif i == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif i == n_pts - 1:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            tang = (pts[i + 1] - pts[i - 1]).normalized()
        if prev_n is None:
            ref = up_ref if abs(tang.dot(up_ref)) < 0.92 else Vector((1, 0, 0))
            n = (ref - tang * ref.dot(tang)).normalized()
        else:
            q = prev_t.rotation_difference(tang)
            n = q @ prev_n
            n = (n - tang * n.dot(tang)).normalized()
        prev_t, prev_n = tang, n
        side = tang.cross(n).normalized()
        t_param = i / n_pts if closed else i / max(1, n_pts - 1)
        prof = profile_fn(t_param)
        rings.append([bm.verts.new(p + side * u + n * v) for u, v in prof])

    n_prof = len(rings[0])
    ring_pairs = list(zip(rings, rings[1:] + [rings[0]])) if closed else list(zip(rings, rings[1:]))
    for r0, r1 in ring_pairs:
        for k in range(n_prof):
            j = (k + 1) % n_prof
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    if not closed and caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    return bm


def sweep_oriented(points, normals, profile_fn, closed=False, caps=True):
    """sweep profile_fn(t) along points with explicit per-point normal vectors (v axis)."""
    pts = [Vector(p) for p in points]
    nrms = [Vector(n).normalized() for n in normals]
    n_pts = len(pts)
    bm = bmesh.new()
    rings = []
    for i, (p, n_in) in enumerate(zip(pts, nrms)):
        if closed:
            tang = (pts[(i + 1) % n_pts] - pts[(i - 1) % n_pts]).normalized()
        elif i == 0:
            tang = (pts[1] - pts[0]).normalized()
        elif i == n_pts - 1:
            tang = (pts[-1] - pts[-2]).normalized()
        else:
            tang = (pts[i + 1] - pts[i - 1]).normalized()
        n = (n_in - tang * n_in.dot(tang)).normalized()
        side = tang.cross(n).normalized()
        t_param = i / n_pts if closed else i / max(1, n_pts - 1)
        prof = profile_fn(t_param)
        rings.append([bm.verts.new(p + side * u + n * v) for u, v in prof])

    n_prof = len(rings[0])
    ring_pairs = list(zip(rings, rings[1:] + [rings[0]])) if closed else list(zip(rings, rings[1:]))
    for r0, r1 in ring_pairs:
        for k in range(n_prof):
            j = (k + 1) % n_prof
            bm.faces.new((r0[k], r0[j], r1[j], r1[k]))
    if not closed and caps:
        bm.faces.new(rings[0][::-1])
        bm.faces.new(rings[-1])
    return bm


def smoothstep(edge0, edge1, x):
    t = max(0.0, min(1.0, (x - edge0) / (edge1 - edge0)))
    return t * t * (3.0 - 2.0 * t)


# ==============================================================================
# 1. SCULPTED 5-STAR ARCHED NYLON BASE + 5 TWIN-WHEEL HOODED SWIVEL CASTERS
# ==============================================================================
# Matches scripts/room/setup.json base.r = 0.31 and leg angles 2*pi*i/5 so
# casters land squarely on the baked room floor contact shadows.

BASE_R = 0.304
HUB_Y0 = 0.082
HUB_Y1 = 0.144
WHEEL_R = 0.025  # bottom strictly at y = 0.000!

# central sculpted hub
hub_profile = [
    (0.024, HUB_Y0),
    (0.041, HUB_Y0 + 0.004),
    (0.046, HUB_Y0 + 0.016),
    (0.045, HUB_Y1 - 0.014),
    (0.040, HUB_Y1 - 0.004),
    (0.035, HUB_Y1),
    (0.026, HUB_Y1),
    (0.026, HUB_Y0),
]
add("base-hub", lathe_y(hub_profile, segments=36, cap_bottom=False, cap_top=False), "chair-nylon", hard=40)

# natural per-caster swivel angles (degrees relative to outward radial direction)
CASTER_SWIVELS = (16.0, -22.0, 28.0, -14.0, 10.0)


def leg_section(t):
    """sculpted crowned-ridge tapered nylon leg profile (u = side, v = up)"""
    w = 0.046 * (1.0 - t) + 0.030 * t
    h = 0.044 * (1.0 - t) + 0.024 * t
    hw, hh = w / 2, h / 2
    # crowned top ridge, angled shoulders, gently beveled side walls, arched underside
    return [
        (hw * 0.42, hh),
        (-hw * 0.42, hh),
        (-hw * 0.86, hh * 0.72),
        (-hw, hh * 0.20),
        (-hw * 0.94, -hh * 0.65),
        (-hw * 0.62, -hh),
        (hw * 0.62, -hh),
        (hw * 0.94, -hh * 0.65),
        (hw, hh * 0.20),
        (hw * 0.86, hh * 0.72),
    ]


def build_caster(idx, tip_x, tip_z, radial_ang, swivel_deg):
    """realistic twin-wheel hooded swivel caster resting flush on y = 0.000"""
    yaw = radial_ang + math.radians(swivel_deg)
    # local caster frame: +X = axle direction, +Z = trailing wheel direction, +Y = up
    cmat = Matrix.Translation((tip_x, 0.0, tip_z)) @ Matrix.Rotation(-yaw - math.pi / 2, 4, "Y")

    # chrome stem pin & nylon swivel neck entering leg socket (y = 0.046 .. 0.062)
    add(f"caster-pin-{idx}", cylinder_y(0.0055, 0.018, 12), "chair-chrome", matrix=cmat @ at(0, 0.056, 0))
    neck_prof = [
        (0.0125, 0.044),
        (0.0135, 0.048),
        (0.0120, 0.056),
        (0.0095, 0.059),
    ]
    add(f"caster-neck-{idx}", lathe_y(neck_prof, 18), "chair-nylon", matrix=cmat)

    # twin chamfered wheels (radius 0.025 -> center strictly at y = 0.025, min y = 0.000!)
    trail_z = 0.0135
    wheel_half_w = 0.0068
    wheel_prof = [
        (0.004, -wheel_half_w),
        (0.0185, -wheel_half_w),
        (0.0228, -wheel_half_w * 0.94),
        (WHEEL_R, -wheel_half_w * 0.72),
        (WHEEL_R, wheel_half_w * 0.72),
        (0.0228, wheel_half_w * 0.94),
        (0.0185, wheel_half_w),
        (0.004, wheel_half_w),
    ]
    for s in (-1, 1):
        wx = s * 0.0145
        add(
            f"caster-wheel-{idx}-{s}",
            lathe_x(wheel_prof, 24),
            "chair-nylon-dark",
            matrix=cmat @ at(wx, WHEEL_R, trail_z),
            hard=46,
        )
        # subtle outer hub recess cap
        add(
            f"caster-hub-{idx}-{s}",
            cylinder_x(0.011, 0.0022, 16),
            "chair-nylon",
            matrix=cmat @ at(wx + s * (wheel_half_w - 0.0004), WHEEL_R, trail_z),
        )

    # steel axle + central fork body between the twin wheels
    add(f"caster-axle-{idx}", cylinder_x(0.0042, 0.032, 12), "chair-chrome", matrix=cmat @ at(0, WHEEL_R, trail_z))
    add(
        f"caster-fork-{idx}",
        box(0.013, 0.026, 0.028, 0.003, 1),
        "chair-nylon",
        matrix=cmat @ at(0, WHEEL_R + 0.011, trail_z * 0.58, rx=-18),
    )

    # sculpted hooded fender arching cleanly over top & front-top of the twin wheels
    hood_w = 0.044
    r_in, r_out = WHEEL_R + 0.0018, WHEEL_R + 0.0056
    arc_steps = 12
    # angle around wheel center in YZ plane: 0 = +Z (back), 90 = +Y (top), 180 = -Z (front)
    ang0, ang1 = math.radians(24), math.radians(172)
    bm_h = bmesh.new()
    rings = []
    for k in range(arc_steps + 1):
        t = k / arc_steps
        a = ang0 + (ang1 - ang0) * t
        # slight width taper near leading lip for organic molded look
        hw = hood_w * 0.5 * (0.94 + 0.06 * math.sin(t * math.pi))
        cy_in, cz_in = WHEEL_R + r_in * math.sin(a), trail_z + r_in * math.cos(a)
        cy_out, cz_out = WHEEL_R + r_out * math.sin(a), trail_z + r_out * math.cos(a)
        # gently crown the top outer face
        cy_mid = cy_out + 0.0016 * math.sin(a)
        cz_mid = cz_out + 0.0016 * math.cos(a)
        rings.append(
            [
                bm_h.verts.new((-hw, cy_in, cz_in)),
                bm_h.verts.new((-hw, cy_out, cz_out)),
                bm_h.verts.new((-hw * 0.65, cy_mid, cz_mid)),
                bm_h.verts.new((hw * 0.65, cy_mid, cz_mid)),
                bm_h.verts.new((hw, cy_out, cz_out)),
                bm_h.verts.new((hw, cy_in, cz_in)),
            ]
        )
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(6):
            j = (k + 1) % 6
            bm_h.faces.new((r0[k], r0[j], r1[j], r1[k]))
    bm_h.faces.new(rings[0][::-1])
    bm_h.faces.new(rings[-1])
    add(f"caster-hood-{idx}", bm_h, "chair-nylon", matrix=cmat, hard=45)

    # front stem-boss hood fairing connecting hood top up to swivel neck
    add(
        f"caster-boss-{idx}",
        cylinder_y(0.0155, 0.015, 16, r2=0.0128),
        "chair-nylon",
        matrix=cmat @ at(0, 0.044, 0.002),
    )


for i in range(5):
    ang = i * math.tau / 5.0
    dx, dz = math.cos(ang), math.sin(ang)
    # smoothly arched leg centerline from hub down to caster socket
    leg_ctrl = [
        (dx * 0.036, 0.118, dz * 0.036),
        (dx * 0.115, 0.112, dz * 0.115),
        (dx * 0.215, 0.092, dz * 0.215),
        (dx * (BASE_R - 0.006), 0.071, dz * (BASE_R - 0.006)),
    ]
    leg_pts = catmull(leg_ctrl, sub=5)
    add(f"base-leg-{i}", sweep_profile(leg_pts, leg_section, caps=True, up=(0, 1, 0)), "chair-nylon", hard=38)

    # rounded vertical caster socket boss at outer leg tip
    tip_x, tip_z = dx * BASE_R, dz * BASE_R
    sock_prof = [
        (0.0165, 0.056),
        (0.0178, 0.060),
        (0.0178, 0.078),
        (0.0152, 0.0835),
        (0.0060, 0.0850),
        (0.0, 0.0852),
    ]
    add(f"base-socket-{i}", lathe_y(sock_prof, 20), "chair-nylon", matrix=at(tip_x, 0, tip_z), hard=44)
    build_caster(i, tip_x, tip_z, ang, CASTER_SWIVELS[i])


# ==============================================================================
# 2. PNEUMATIC GAS LIFT CYLINDER & 3-STAGE TELESCOPING SHROUD
# ==============================================================================

# bottom cup protruding slightly beneath central hub
add("gas-bottom", cylinder_y(0.0245, 0.032, 24), "chair-nylon-dark", matrix=at(0, 0.078, 0))
add("gas-clip", cylinder_y(0.011, 0.004, 16), "chair-chrome", matrix=at(0, 0.061, 0))

# 3-stage telescoping matte-black plastic shroud
shroud_prof = [
    (0.034, 0.138),
    (0.033, 0.214),
    (0.0315, 0.217),
    (0.0295, 0.217),
    (0.0285, 0.288),
    (0.0272, 0.291),
    (0.0252, 0.291),
    (0.0245, 0.346),
    (0.0225, 0.349),
    (0.0145, 0.349),
]
add("gas-shroud", lathe_y(shroud_prof, 28, cap_bottom=True, cap_top=True), "chair-nylon-dark", hard=38)
# upper satin/chrome piston rod entering tilt mechanism
add("gas-piston", cylinder_y(0.014, 0.036, 20), "chair-chrome", matrix=at(0, 0.362, 0))


# ==============================================================================
# 3. UNDER-SEAT TILT MECHANISM, FRONT TENSION KNOB, HEIGHT PADDLE & REAR J-SPINE
# ==============================================================================

SEAT_Y = 0.470

# stamped-steel tilt housing bolted beneath seat pan
add("mech-body", box(0.162, 0.050, 0.198, 0.008, 2), "chair-steel", matrix=at(0, 0.382, 0.012, rx=4))
add("mech-flange", box(0.192, 0.010, 0.220, 0.003, 1), "chair-steel", matrix=at(0, 0.405, 0.008))
add("mech-collar", cylinder_y(0.028, 0.028, 24, r2=0.032), "chair-steel", matrix=at(0, 0.354, 0))

# 4 mounting bolts under mechanism flange
for sx in (-1, 1):
    for sz in (-1, 1):
        add("mech-bolt", cylinder_y(0.0055, 0.006, 10), "chair-chrome", matrix=at(sx * 0.078, 0.398, 0.008 + sz * 0.088))

# front cylindrical tilt-tension knob with fluted grip grooves (angled down-forward toward -Z)
knob_mat = at(0, 0.360, -0.108, rx=-62)
knob_prof = [
    (0.016, -0.024),
    (0.021, -0.018),
    (0.023, 0.020),
    (0.019, 0.027),
    (0.011, 0.030),
    (0.0, 0.030),
]
add("mech-tension-knob", lathe_y(knob_prof, 24), "chair-nylon-dark", matrix=knob_mat, hard=45)
for k in range(10):
    ka = k * math.tau / 10.0
    add(
        f"mech-knob-rib-{k}",
        box(0.0038, 0.036, 0.0042, 0.001, 1),
        "chair-nylon",
        matrix=knob_mat @ at(0.022 * math.cos(ka), 0.002, 0.022 * math.sin(ka), ry=-math.degrees(ka)),
    )

# right-side (+X) height / tilt-lock paddle lever
rod_pts = catmull([
    (0.076, 0.376, -0.012),
    (0.145, 0.374, -0.016),
    (0.205, 0.372, -0.022),
], sub=4)
add(
    "mech-lever-rod",
    sweep_profile(rod_pts, lambda t: [(0.0044 * math.cos(a), 0.0044 * math.sin(a)) for a in (k * math.tau / 10 for k in range(10))], caps=True),
    "chair-chrome",
    hard=50,
)
# beveled ergonomic black paddle grip at tip of lever
add("mech-lever-paddle", box(0.068, 0.011, 0.035, 0.004, 2), "chair-nylon-dark", matrix=at(0.236, 0.372, -0.024, ry=6, rz=-4))

# heavy curved rear J-bar spine sweeping from mechanism back & up smoothly into lower backrest shell
spine_pts = catmull([
    (0.0, 0.376, 0.088),
    (0.0, 0.382, 0.175),
    (0.0, 0.402, 0.236),
    (0.0, 0.452, 0.256),
    (0.0, 0.512, 0.244),
    (0.0, 0.562, 0.222),
    (0.0, 0.605, 0.205),
], sub=6)


def spine_section(t):
    # flares cleanly and thins into the lower rear shell so there is no blunt top cutoff
    w = 0.086 + 0.046 * smoothstep(0.2, 0.85, t) - 0.024 * smoothstep(0.78, 1.0, t)
    h = 0.020 * (1.0 - 0.55 * smoothstep(0.65, 1.0, t))
    return rounded_rect_2d(w, h, min(0.006, h * 0.44), 2)


add("back-spine", sweep_profile(spine_pts, spine_section, caps=True, up=(0, 1, 0)), "chair-nylon", hard=42)


# ==============================================================================
# 4. CONTOURED WATERFALL-EDGE MESH SEAT CUSHION & MOLDED UNDER-SEAT PAN
# ==============================================================================
# Built as a smooth parametric solid cushion with crisp world-scale UVs so the
# 3D honeycomb spacer-mesh weave runs seamlessly over the waterfall front lip.


def seat_planform(theta):
    """organic ergonomic trapezoid-superellipse seat outline (x, z) for angle theta"""
    # theta=0 -> +X, theta=pi/2 -> +Z (rear), theta=-pi/2 -> -Z (front waterfall)
    cx, cz = math.cos(theta), math.sin(theta)
    # superellipse squareness: fuller rounded shoulders in front, gently narrower in rear
    p = 3.2 if cz < 0 else 2.9
    r = (abs(cx) ** p + abs(cz) ** p) ** (-1.0 / p)
    nx, nz = cx * r, cz * r  # in [-1, 1]
    # slight trapezoid taper: 0.496 m wide near front thighs, 0.446 m at rear hips
    taper = 1.0 - 0.058 * max(0.0, nz) + 0.012 * max(0.0, -nz) * (1.0 - abs(nz))
    hw = 0.244 * taper
    # front extends to z = -0.244, rear to z = +0.230
    z_val = nz * 0.237 - 0.007
    x_val = nx * hw
    return x_val, z_val, nx, nz


def seat_top_y(x, z, rad):
    """ergonomic contoured top seating surface with thigh bolsters & plush waterfall front"""
    u = x / 0.246
    tz = (z + 0.007) / 0.237
    y = SEAT_Y - 0.002
    # subtle ergonomic rear hip pocket dish
    hip_dish = -0.0075 * math.exp(-((u / 0.62) ** 2)) * math.exp(-(((tz - 0.22) / 0.55) ** 2))
    # plush contoured side thigh bolsters
    bolster = 0.013 * (abs(u) ** 1.8) * (1.0 - 0.35 * max(0.0, tz)) * smoothstep(1.02, 0.72, rad)
    # subtle center front thigh divider crown
    pommel = 0.005 * math.exp(-((u / 0.30) ** 2)) * math.exp(-(((tz + 0.45) / 0.38) ** 2))
    # smooth rear slight kick-up toward backrest
    rear_rise = 0.007 * smoothstep(0.30, 0.95, tz)
    # plush rolled WATERFALL front slope (generous rounded bullnose, never pinched!)
    waterfall = -0.024 * (smoothstep(-0.28, -1.0, tz) ** 1.65)
    # soft pillow rounding near outer rim
    rim_drop = -0.010 * (smoothstep(0.76, 1.0, rad) ** 1.7)
    return y + hip_dish + bolster + pommel + rear_rise + waterfall + rim_drop


def seat_bottom_y(x, z, rad):
    """underside height of the plush thick cushion (~7.5 cm front, ~6.0 cm rear)"""
    tz = (z + 0.007) / 0.237
    base_b = 0.394 + 0.014 * smoothstep(-0.35, 0.9, tz)
    # front underside rolls down slightly with the thick waterfall nose so front thickness stays ~6 cm+
    front_dip = -0.012 * smoothstep(-0.35, -1.0, tz)
    # gentle upward side tuck around outer rim
    rim_lift = 0.010 * (smoothstep(0.76, 1.0, rad) ** 1.6)
    return base_b + front_dip + rim_lift


def build_seat_cushion():
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("uv")
    n_ang = 56
    rings = []

    # 1) top surface rings: rad from 0.08 to 0.95
    top_rads = (0.08, 0.24, 0.44, 0.64, 0.80, 0.90, 0.96)
    for r in top_rads:
        row = []
        for k in range(n_ang):
            th = k * math.tau / n_ang
            ox, oz, _, _ = seat_planform(th)
            px, pz = ox * r, oz * r
            py = seat_top_y(px, pz, r)
            row.append(bm.verts.new((px, py, pz)))
        rings.append(row)

    # 2) thick plush rounded bullnose sidewall (8 smooth steps around a generous cushion roll)
    side_steps = 8
    for s in range(1, side_steps + 1):
        frac = s / side_steps
        ang_s = frac * math.pi  # 0 -> pi around half-circle nose
        row = []
        for k in range(n_ang):
            th = k * math.tau / n_ang
            ox, oz, _, _ = seat_planform(th)
            yt = seat_top_y(ox * 0.96, oz * 0.96, 0.96)
            yb = seat_bottom_y(ox * 0.93, oz * 0.93, 0.93)
            yc = 0.5 * (yt + yb)
            yr = 0.5 * (yt - yb)
            # plump circular side roll bulging cleanly to 1.01 at equator, tucking softly underneath
            r_scale = 0.96 + 0.052 * math.sin(ang_s) - 0.048 * (frac ** 2)
            px, pz = ox * r_scale, oz * r_scale
            py = yc + yr * math.cos(ang_s)
            row.append(bm.verts.new((px, py, pz)))
        rings.append(row)

    # 3) bottom tucked rings closing smoothly under the pan
    for r in (0.76, 0.45, 0.14):
        row = []
        for k in range(n_ang):
            th = k * math.tau / n_ang
            ox, oz, _, _ = seat_planform(th)
            px, pz = ox * r, oz * r
            py = seat_bottom_y(px, pz, r)
            row.append(bm.verts.new((px, py, pz)))
        rings.append(row)

    # connect rings with clean quads & world-scale wrap UVs
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(n_ang):
            j = (k + 1) % n_ang
            f = bm.faces.new((r0[k], r1[k], r1[j], r0[j]))
            for lp in f.loops:
                co = lp.vert.co
                # smooth seamless wrap UVs over top, sides & waterfall front with zero sign seam
                dy = max(0.0, SEAT_Y - co.y)
                u_coord = (co.x + (co.x / (abs(co.x) + 0.05)) * dy * 0.75) / SEAT_WEAVE_TILE
                v_coord = (co.z + (co.z / (abs(co.z) + 0.05)) * dy * 0.75) / SEAT_WEAVE_TILE
                lp[uv_layer].uv = (u_coord, v_coord)

    # center caps top & bottom
    top_center = bm.verts.new((0.0, seat_top_y(0.0, -0.007, 0.0), -0.007))
    bot_center = bm.verts.new((0.0, seat_bottom_y(0.0, -0.007, 0.0), -0.007))
    for k in range(n_ang):
        j = (k + 1) % n_ang
        ft = bm.faces.new((top_center, rings[0][k], rings[0][j]))
        for lp in ft.loops:
            lp[uv_layer].uv = (lp.vert.co.x / SEAT_WEAVE_TILE, lp.vert.co.z / SEAT_WEAVE_TILE)
        fb = bm.faces.new((bot_center, rings[-1][j], rings[-1][k]))
        for lp in fb.loops:
            lp[uv_layer].uv = (lp.vert.co.x / SEAT_WEAVE_TILE, lp.vert.co.z / SEAT_WEAVE_TILE)

    add("seat-cushion", bm, "chair-seat-mesh", hard=68)


def build_seat_pan():
    """molded matte-black nylon under-seat shell pan recessed neatly under the plush cushion"""
    bm = bmesh.new()
    n_ang = 48
    pan_specs = [
        (0.910, 0.006),
        (0.920, -0.002),
        (0.885, -0.009),
        (0.790, -0.011),
        (0.580, -0.010),
        (0.280, -0.008),
    ]
    rings = []
    for r, dy in pan_specs:
        row = []
        for k in range(n_ang):
            th = k * math.tau / n_ang
            ox, oz, _, _ = seat_planform(th)
            px, pz = ox * r, oz * r
            py = seat_bottom_y(px, pz, r) + dy
            row.append(bm.verts.new((px, py, pz)))
        rings.append(row)
    for r0, r1 in zip(rings, rings[1:]):
        for k in range(n_ang):
            j = (k + 1) % n_ang
            bm.faces.new((r0[k], r1[k], r1[j], r0[j]))
    bm.faces.new(rings[0])
    bm.faces.new(rings[-1][::-1])
    add("seat-pan", bm, "chair-nylon", hard=45)


build_seat_cushion()
build_seat_pan()


# ==============================================================================
# 5. S-CURVED SCULPTED ERGONOMIC BACKREST, TRANSLUCENT WOVEN MESH & REAR Y/V FRAME
# ==============================================================================
# One unified parametric surface back_point(u, v) so perimeter frame, woven mesh,
# rear Y/V exoskeleton, and contoured lumbar pad align with millimeter precision!

BACK_Y0 = 0.502
BACK_Y1 = 1.008

# S-curve side profile stations: (v, z_center, half_width, wrap_depth)
# Matches IMG_3271 (pronounced lumbar inward bulge around v=0.28, sweeping back to shoulders)
BACK_STATIONS = [
    (0.00, 0.214, 0.194, 0.032),
    (0.16, 0.190, 0.200, 0.036),
    (0.30, 0.180, 0.205, 0.037),  # inward ergonomic lumbar apex
    (0.50, 0.206, 0.214, 0.034),
    (0.74, 0.252, 0.229, 0.029),
    (0.90, 0.282, 0.237, 0.026),
    (1.00, 0.300, 0.238, 0.024),
]


def interp_back(v):
    """smooth Catmull-Rom / cubic interpolation along BACK_STATIONS for v in [0, 1]"""
    v = max(0.0, min(1.0, v))
    n = len(BACK_STATIONS)
    for i in range(n - 1):
        v0, v1 = BACK_STATIONS[i][0], BACK_STATIONS[i + 1][0]
        if v <= v1 or i == n - 2:
            t = (v - v0) / max(1e-6, v1 - v0)
            p0 = BACK_STATIONS[max(0, i - 1)]
            p1 = BACK_STATIONS[i]
            p2 = BACK_STATIONS[i + 1]
            p3 = BACK_STATIONS[min(n - 1, i + 2)]
            vals = []
            for k in (1, 2, 3):
                c = 0.5 * (
                    2 * p1[k]
                    + (-p0[k] + p2[k]) * t
                    + (2 * p0[k] - 5 * p1[k] + 4 * p2[k] - p3[k]) * t * t
                    + (-p0[k] + 3 * p1[k] - 3 * p2[k] + p3[k]) * t * t * t
                )
                vals.append(c)
            return vals[0], vals[1], vals[2]
    return BACK_STATIONS[-1][1:]


def back_point(u, v, offset=0.0):
    """3D point on the ergonomic S-curved backrest surface.
    u in [-1, 1] across width, v in [0, 1] bottom..top, offset along local rear (+Z) normal."""
    zc, hw, wrap = interp_back(v)
    x = u * hw
    # subtle arch on top/bottom edges for organic molded silhouette
    top_arch = -0.008 * (u ** 2) * smoothstep(0.65, 1.0, v)
    bot_arch = 0.016 * (u ** 2) * smoothstep(0.35, 0.0, v)
    y = BACK_Y0 + v * (BACK_Y1 - BACK_Y0) + top_arch + bot_arch
    # forward torso-hugging wrap concavity across width
    z = zc - wrap * (u ** 2)
    p = Vector((x, y, z))
    if offset != 0.0:
        nrm = back_normal(u, v)
        p = p + nrm * offset
    return p


def back_normal(u, v):
    """unit rear-facing (+Z) normal on the backrest surface"""
    eps = 0.01
    pu = back_point(min(1.0, u + eps), v) - back_point(max(-1.0, u - eps), v)
    pv = back_point(u, min(1.0, v + eps)) - back_point(u, max(0.0, v - eps))
    n = pu.cross(pv).normalized()
    if n.z < 0:
        n = -n
    return n


def back_boundary_uv(n_seg=96):
    """closed rounded-rectangle loop in (u, v) parameter space around the backrest perimeter"""
    # parameter space [-1..1] x [0..1] mapped cleanly through rounded corners
    pts = []
    # rounded rectangle in (u, v) with corner radii ru, rv
    ru, rv = 0.24, 0.12
    corners = [
        (1.0 - ru, 1.0 - rv, 0.0, math.pi / 2),       # top-right
        (-1.0 + ru, 1.0 - rv, math.pi / 2, math.pi),  # top-left
        (-1.0 + ru, rv, math.pi, 1.5 * math.pi),      # bottom-left
        (1.0 - ru, rv, 1.5 * math.pi, math.tau),      # bottom-right
    ]
    edge_steps = 12
    corner_steps = 8
    raw = []
    for idx, (cu, cv, a0, a1) in enumerate(corners):
        for k in range(corner_steps + 1):
            a = a0 + (a1 - a0) * k / corner_steps
            raw.append((cu + ru * math.cos(a), cv + rv * math.sin(a)))
        # interpolate straight edge to next corner start
        ncu, ncv, na0, _ = corners[(idx + 1) % 4]
        p_end = (ncu + ru * math.cos(na0), ncv + rv * math.sin(na0))
        p_start = raw[-1]
        for k in range(1, edge_steps):
            t = k / edge_steps
            raw.append((p_start[0] + (p_end[0] - p_start[0]) * t, p_start[1] + (p_end[1] - p_start[1]) * t))
    return raw


# 5a. Molded matte-black nylon perimeter backrest frame
loop_uv = back_boundary_uv()
frame_pts = [back_point(u, v, offset=0.008) for u, v in loop_uv]
frame_nrms = [back_normal(u, v) for u, v in loop_uv]


def frame_profile(t):
    """chamfered/rounded nylon frame section (u = radial out/in, v = rear/front)"""
    # slightly thicker and wider along lower/outer sides, sleeker at top arch
    return [
        (0.013, 0.010),
        (0.007, 0.014),
        (-0.007, 0.014),
        (-0.013, 0.009),
        (-0.013, -0.008),
        (-0.006, -0.013),
        (0.006, -0.013),
        (0.013, -0.008),
    ]


add(
    "back-perimeter-frame",
    sweep_oriented(frame_pts, frame_nrms, frame_profile, closed=True, caps=False),
    "chair-nylon",
    hard=42,
)


# 5b. Translucent breathable black woven backrest mesh (SEPARATE object for clean alpha!)
def build_backrest_mesh():
    """single curved quad sheet stretched taut inside the perimeter frame with clean weave UVs"""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("uv")
    n_u, n_v = 28, 30
    # map rectangular grid (su, sv) smoothly into rounded-rectangle interior of perimeter frame
    # using elliptical/superellipse corner blend so edges tuck cleanly 4 mm inside the frame!
    grid = []
    p_corner = 6.5  # matches rounded corners of back_boundary_uv
    for iv in range(n_v + 1):
        sv = iv / n_v * 2.0 - 1.0  # [-1..1]
        row = []
        for iu in range(n_u + 1):
            su = iu / n_u * 2.0 - 1.0  # [-1..1]
            # smooth superellipse mapping from square [-1,1]^2 -> rounded-rect [-0.985, 0.985]^2
            # keeps central grid super uniform while cleanly rounding all 4 corners!
            r_inf = max(abs(su), abs(sv))
            if r_inf > 1e-6:
                r_p = (abs(su) ** p_corner + abs(sv) ** p_corner) ** (1.0 / p_corner)
                scale = (r_inf / r_p) * 0.985
            else:
                scale = 0.985
            u = su * scale
            v = 0.5 + 0.5 * (sv * scale)
            pt = back_point(u, v, offset=0.0015)
            row.append(bm.verts.new(pt))
        grid.append(row)

    for iv in range(n_v):
        for iu in range(n_u):
            # face normal pointing front (-Z) for consistent front/back lighting (DoubleSide in Three.js)
            f = bm.faces.new((grid[iv][iu], grid[iv + 1][iu], grid[iv + 1][iu + 1], grid[iv][iu + 1]))
            for lp in f.loops:
                co = lp.vert.co
                lp[uv_layer].uv = (co.x / BACK_MESH_TILE, (co.y - BACK_Y0) / BACK_MESH_TILE)

    add("back-mesh-panel", bm, "chair-back-mesh", into=mesh_parts, hard=75, closed=False)


build_backrest_mesh()


# 5c. Iconic Rear Sculpted Y/V Lumbar Exoskeleton (matching IMG_5530.jpg!)
def build_rear_exoskeleton():
    """unified injection-molded rear Y/V exoskeleton: sweeping U/V lumbar bridge,
    sculpted V-shield cradle with twin vertical ribs, and contoured lumbar pad"""

    # 1) Sweeping curved U/V horizontal lumbar crossbar (IMG_5530.jpg signature feature!)
    # Dips gracefully to v=0.34 in center and sweeps up to v=0.56 at outer side rails
    n_uv_pts = 36
    uv_bar_pts = []
    uv_bar_nrms = []
    for k in range(n_uv_pts + 1):
        u = -0.99 + 1.98 * (k / n_uv_pts)
        v = 0.34 + 0.22 * (abs(u) ** 1.55)
        off = 0.020 - 0.009 * (u ** 2)
        uv_bar_pts.append(back_point(u, v, offset=off))
        uv_bar_nrms.append(back_normal(u, v))

    def uv_bar_section(t):
        u_abs = abs(2.0 * t - 1.0)
        # bold sculpted V-bridge (~4.2 cm tall at center, tapering sleekly into perimeter rails)
        h = 0.042 - 0.015 * (u_abs ** 1.3)
        d = 0.020 - 0.005 * u_abs
        return [
            (h * 0.50, 0.003),
            (h * 0.36, d * 0.55),
            (-h * 0.36, d * 0.55),
            (-h * 0.50, 0.003),
            (-h * 0.44, -d * 0.45),
            (h * 0.44, -d * 0.45),
        ]

    add(
        "back-uv-crossbar",
        sweep_oriented(uv_bar_pts, uv_bar_nrms, uv_bar_section, closed=False, caps=True),
        "chair-nylon",
        hard=42,
    )

    # 2) Unified Lower Rear Sculpted Y-Shield Cradle (v = 0.00 .. 0.34)
    #    Tapers cleanly from narrow central spine base (|u| <= 0.42) flaring up into
    #    the U/V bridge (|u| <= 0.64), leaving sleek open mesh windows at the lower corners
    #    just like IMG_5530.jpg and IMG_3271.jpeg!
    bm_sh = bmesh.new()
    nu_s, nv_s = 22, 14
    front_grid = []
    back_grid = []
    for iv in range(nv_s + 1):
        fv = iv / nv_s  # 0..1 from bottom edge to U/V bridge
        # gracefully narrow at base where spine joins, flaring into Y-cradle
        u_max = 0.38 + 0.24 * (fv ** 0.85)
        f_row, b_row = [], []
        for iu in range(nu_s + 1):
            fu = iu / nu_s * 2.0 - 1.0  # [-1..1]
            u = fu * u_max
            # top follows the exact sweeping U/V curve so it merges seamlessly into the crossbar!
            v_top = 0.34 + 0.22 * (abs(u) ** 1.55)
            v_bot = 0.005 + 0.020 * (fu ** 2)
            v = v_bot + fv * (v_top - v_bot)
            # sculpted outer Y-flanges + subtle recessed central vertical channel (IMG_5530.jpg!)
            outer_rib = 0.0065 * math.exp(-(((abs(fu) - 0.82) / 0.18) ** 2))
            center_slot = -0.0045 * math.exp(-((fu / 0.16) ** 2)) * smoothstep(0.18, 0.45, fv) * smoothstep(0.95, 0.72, fv)
            thick = 0.015 + outer_rib + center_slot
            # smooth beveled thickness feather at left/right edges
            edge_fade = smoothstep(1.0, 0.80, abs(fu))
            thick = 0.007 + (thick - 0.007) * (0.35 + 0.65 * edge_fade)
            p_in = back_point(u, v, offset=0.012)
            p_out = back_point(u, v, offset=0.012 + thick)
            f_row.append(bm_sh.verts.new(p_in))
            b_row.append(bm_sh.verts.new(p_out))
        front_grid.append(f_row)
        back_grid.append(b_row)

    for iv in range(nv_s):
        for iu in range(nu_s):
            bm_sh.faces.new((front_grid[iv][iu], front_grid[iv + 1][iu], front_grid[iv + 1][iu + 1], front_grid[iv][iu + 1]))
            bm_sh.faces.new((back_grid[iv][iu], back_grid[iv][iu + 1], back_grid[iv + 1][iu + 1], back_grid[iv + 1][iu]))
    for iv in range(nv_s):
        bm_sh.faces.new((front_grid[iv][0], back_grid[iv][0], back_grid[iv + 1][0], front_grid[iv + 1][0]))
        bm_sh.faces.new((front_grid[iv][-1], front_grid[iv + 1][-1], back_grid[iv + 1][-1], back_grid[iv][-1]))
    for iu in range(nu_s):
        bm_sh.faces.new((front_grid[0][iu], front_grid[0][iu + 1], back_grid[0][iu + 1], back_grid[0][iu]))
        bm_sh.faces.new((front_grid[-1][iu], back_grid[-1][iu], back_grid[-1][iu + 1], front_grid[-1][iu + 1]))
    add("back-lower-shell", bm_sh, "chair-nylon", hard=48)

    # 3) Sweeping outer Y-fork arms rising smoothly from the lower spine base up along
    #    the V-cradle outer edge directly into the perimeter frame (zero blunt seams!)
    for side in (-1, 1):
        fork_uv = [
            (side * 0.20, 0.01),
            (side * 0.42, 0.14),
            (side * 0.62, 0.30),
            (side * 0.80, 0.44),
            (side * 0.98, 0.55),
        ]
        s_pts = catmull([back_point(u, v, offset=0.022 - 0.010 * (u ** 2)) for u, v in fork_uv], sub=6)
        s_nrms = catmull([back_normal(u, v) for u, v in fork_uv], sub=6)
        add(
            f"back-y-fork-{side}",
            sweep_oriented(s_pts, s_nrms, lambda t: rounded_rect_2d(0.030 - 0.008 * t, 0.017 - 0.003 * t, 0.005, 2), caps=True),
            "chair-nylon",
            hard=44,
        )

    # 4) Contoured Ergonomic Lumbar Support Cushion nestled behind the lower-mid mesh
    #    (compact butterfly silhouette cleanly framed inside the Y/V exoskeleton!)
    bm_lp = bmesh.new()
    nu_l, nv_l = 18, 10
    lp_f, lp_b = [], []
    for iv in range(nv_l + 1):
        sv = iv / nv_l * 2.0 - 1.0  # [-1..1]
        f_row, b_row = [], []
        for iu in range(nu_l + 1):
            su = iu / nu_l * 2.0 - 1.0  # [-1..1]
            u = su * 0.56
            v_mid = 0.27 + 0.055 * (su ** 2)
            v_half = 0.095 * math.sqrt(max(0.05, 1.0 - 0.58 * (su ** 2)))
            v = v_mid + sv * v_half
            puff = max(0.0, 1.0 - (su ** 2) * 0.72 - (sv ** 2) * 0.85)
            p_front = back_point(u, v, offset=0.0045 + 0.003 * (1.0 - puff))
            p_back = back_point(u, v, offset=0.010 + 0.009 * (puff ** 0.7))
            f_row.append(bm_lp.verts.new(p_front))
            b_row.append(bm_lp.verts.new(p_back))
        lp_f.append(f_row)
        lp_b.append(b_row)
    for iv in range(nv_l):
        for iu in range(nu_l):
            bm_lp.faces.new((lp_f[iv][iu], lp_f[iv + 1][iu], lp_f[iv + 1][iu + 1], lp_f[iv][iu + 1]))
            bm_lp.faces.new((lp_b[iv][iu], lp_b[iv][iu + 1], lp_b[iv + 1][iu + 1], lp_b[iv + 1][iu]))
    for iv in range(nv_l):
        bm_lp.faces.new((lp_f[iv][0], lp_b[iv][0], lp_b[iv + 1][0], lp_f[iv + 1][0]))
        bm_lp.faces.new((lp_f[iv][-1], lp_f[iv + 1][-1], lp_b[iv + 1][-1], lp_b[iv][-1]))
    for iu in range(nu_l):
        bm_lp.faces.new((lp_f[0][iu], lp_f[0][iu + 1], lp_b[0][iu + 1], lp_b[0][iu]))
        bm_lp.faces.new((lp_f[-1][iu], lp_b[-1][iu], lp_b[-1][iu + 1], lp_f[-1][iu + 1]))
    add("back-lumbar-pad", bm_lp, "chair-lumbar-pad", hard=55)


build_rear_exoskeleton()


# ==============================================================================
# 6. SIGNATURE CURVED FLIP-UP ARMRESTS — FLIPPED UP ~76 DEG (IMG_5530 + IMG_3271)
# ==============================================================================
# Exact hardware from IMG_3271 (tight curved lower side bracket, circular outer
# pivot joint cap, open-cutout Y-arm strut, plush rounded oval mesh armrest pad),
# rotated UP around the pivot hub so both pads sit cleanly alongside the backrest
# exactly as Yassin keeps them at his desk in IMG_5530!

ARM_FLIP_DEG = 76.0
PIVOT_X = 0.256
PIVOT_Y = 0.536
PIVOT_Z = 0.168


def build_armrest_pad(name, mat_xform, length=0.228, width=0.072, pad_h=0.026):
    """plush domed stadium-oval 3D mesh armrest pad with crisp world-scale UVs"""
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("uv")
    n_ang = 36
    hw = width / 2

    def oval_pt(th):
        cx, cz = math.cos(th), math.sin(th)
        p = 2.6
        r = (abs(cx) ** p + abs(cz) ** p) ** (-1.0 / p)
        return cx * r * hw, cz * r * (length / 2)

    rings = []
    levels = [
        (0.18, pad_h),
        (0.52, pad_h * 0.94),
        (0.80, pad_h * 0.78),
        (0.95, pad_h * 0.52),
        (1.00, pad_h * 0.24),
        (0.96, 0.0),
    ]
    for r_s, y_l in levels:
        row = []
        for k in range(n_ang):
            ox, oz = oval_pt(k * math.tau / n_ang)
            row.append(bm.verts.new((ox * r_s, y_l, oz * r_s)))
        rings.append(row)

    for r0, r1 in zip(rings, rings[1:]):
        for k in range(n_ang):
            j = (k + 1) % n_ang
            f = bm.faces.new((r0[k], r1[k], r1[j], r0[j]))
            for lp in f.loops:
                co = lp.vert.co
                lp[uv_layer].uv = (co.x / SEAT_WEAVE_TILE, (co.z + (pad_h - co.y) * 0.5) / SEAT_WEAVE_TILE)

    top_c = bm.verts.new((0.0, pad_h + 0.001, 0.0))
    bot_c = bm.verts.new((0.0, 0.0, 0.0))
    for k in range(n_ang):
        j = (k + 1) % n_ang
        ft = bm.faces.new((top_c, rings[0][k], rings[0][j]))
        for lp in ft.loops:
            lp[uv_layer].uv = (lp.vert.co.x / SEAT_WEAVE_TILE, lp.vert.co.z / SEAT_WEAVE_TILE)
        fb = bm.faces.new((bot_c, rings[-1][j], rings[-1][k]))
        for lp in fb.loops:
            lp[uv_layer].uv = (lp.vert.co.x / SEAT_WEAVE_TILE, lp.vert.co.z / SEAT_WEAVE_TILE)

    add(name, bm, "chair-seat-mesh", matrix=mat_xform, hard=65)


for side in (-1, 1):
    tag = "l" if side < 0 else "r"

    # 1) Tight curved lower side bracket hugging around the seat edge to the pivot hub (IMG_3271!)
    brk_pts = catmull([
        (side * 0.145, 0.396, 0.048),
        (side * 0.212, 0.398, 0.062),
        (side * 0.248, 0.418, 0.102),
        (side * 0.258, 0.468, 0.148),
        (side * PIVOT_X, PIVOT_Y, PIVOT_Z),
    ], sub=6)

    def brk_section(t):
        w = 0.042 * (1.0 - t) + 0.032 * t
        d = 0.017 * (1.0 - t) + 0.023 * t
        return rounded_rect_2d(w, d, 0.007, 2)

    add(
        f"arm-bracket-{tag}",
        sweep_profile(brk_pts, brk_section, caps=True, up=(0, 1, 0)),
        "chair-nylon",
        hard=42,
    )

    # 2) Prominent circular outer pivot joint hub & concentric recessed cap (IMG_3271!)
    piv_mat = at(side * PIVOT_X, PIVOT_Y, PIVOT_Z)
    piv_prof = [
        (0.024, -0.018),
        (0.030, -0.014),
        (0.030, 0.014),
        (0.026, 0.018),
        (0.020, 0.018),
        (0.019, 0.015),
        (0.0, 0.015),
    ]
    piv_m = piv_mat @ Matrix.Diagonal((side, 1.0, 1.0, 1.0))
    add(f"arm-pivot-hub-{tag}", lathe_x(piv_prof, 28), "chair-nylon", matrix=piv_m, hard=40)
    add(
        f"arm-pivot-cap-{tag}",
        cylinder_x(0.017, 0.004, 24),
        "chair-nylon-dark",
        matrix=piv_mat @ at(side * 0.016, 0, 0),
    )

    # 3) Flipped-up arm assembly rotated +ARM_FLIP_DEG around pivot's +X axis
    #    Low-profile Y-strut (pad ~5 cm above pivot in horizontal pose, matching IMG_3271!)
    #    so when flipped UP +76 deg, the pad rides sleekly right alongside the backrest (IMG_5530!)
    arm_xf = piv_mat @ Matrix.Rotation(math.radians(ARM_FLIP_DEG), 4, "X")

    add(
        f"arm-knuckle-{tag}",
        cylinder_x(0.024, 0.022, 24),
        "chair-nylon",
        matrix=arm_xf @ at(-side * 0.009, 0, 0),
    )

    x_arm = -side * 0.006
    upper_rib = catmull([
        (x_arm, 0.015, -0.010),
        (x_arm, 0.038, -0.058),
        (x_arm, 0.050, -0.125),
        (x_arm, 0.052, -0.210),
    ], sub=6)
    lower_rib = catmull([
        (x_arm, -0.015, -0.010),
        (x_arm, -0.004, -0.088),
        (x_arm, 0.024, -0.165),
        (x_arm, 0.051, -0.218),
    ], sub=6)
    add(
        f"arm-y-upper-{tag}",
        sweep_profile(upper_rib, lambda t: rounded_rect_2d(0.019, 0.017 - 0.003 * t, 0.005, 2), caps=True, up=(0, 1, 0)),
        "chair-nylon",
        matrix=arm_xf,
        hard=42,
    )
    add(
        f"arm-y-lower-{tag}",
        sweep_profile(lower_rib, lambda t: rounded_rect_2d(0.018, 0.016 - 0.002 * t, 0.005, 2), caps=True, up=(0, 1, 0)),
        "chair-nylon",
        matrix=arm_xf,
        hard=42,
    )

    # molded matte-black plastic tray underneath the armrest pad
    pad_xf = arm_xf @ at(x_arm, 0.056, -0.140)
    bm_tray = bmesh.new()
    n_t = 32
    tray_rings = []
    for r_s, y_l in ((0.88, -0.010), (0.98, -0.005), (1.00, 0.004), (0.95, 0.006)):
        row = []
        for k in range(n_t):
            th = k * math.tau / n_t
            cx, cz = math.cos(th), math.sin(th)
            r = (abs(cx) ** 2.6 + abs(cz) ** 2.6) ** (-1.0 / 2.6)
            row.append(bm_tray.verts.new((cx * r * 0.0355 * r_s, y_l, cz * r * 0.114 * r_s)))
        tray_rings.append(row)
    for r0, r1 in zip(tray_rings, tray_rings[1:]):
        for k in range(n_t):
            j = (k + 1) % n_t
            bm_tray.faces.new((r0[k], r1[k], r1[j], r0[j]))
    bm_tray.faces.new(tray_rings[0][::-1])
    bm_tray.faces.new(tray_rings[-1])
    add(f"arm-pad-tray-{tag}", bm_tray, "chair-nylon", matrix=pad_xf, hard=45)

    # plush rounded oval 3D mesh armrest pad resting cleanly on top of the tray
    build_armrest_pad(f"arm-pad-mesh-{tag}", pad_xf @ at(0, 0.003, 0))


# ==============================================================================
# 7. JOIN & BAKE SOFT CPU CYCLES AO INTO VERTEX COLORS
# ==============================================================================

bpy.context.view_layer.update()


def join(objects, name):
    if len(objects) == 1:
        obj = objects[0]
        obj.name = obj.data.name = name
        return obj
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = objects[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = joined.data.name = name
    return joined


body = join(body_parts, "chair-body")
back_mesh = join(mesh_parts, "chair-back-mesh")

# hide translucent backrest mesh during AO bake so it never darkens the lumbar pad/frame
back_mesh.hide_render = True
back_mesh.hide_viewport = True

# temporary floor for soft ground-contact AO on the casters & base
bm_fl = bmesh.new()
bmesh.ops.create_grid(bm_fl, x_segments=1, y_segments=1, size=3.0)
fl_mesh = bpy.data.meshes.new("floor")
bm_fl.to_mesh(fl_mesh)
bm_fl.free()
floor_obj = bpy.data.objects.new("floor", fl_mesh)
fl_mesh.materials.append(material("chair-nylon-dark"))
scene.collection.objects.link(floor_obj)

scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 64
scene.world = bpy.data.worlds.new("world")
scene.world.light_settings.distance = 0.24

body.data.color_attributes.new("ao", "FLOAT_COLOR", "CORNER")
body.data.color_attributes.active_color_index = 0
body.data.color_attributes.render_color_index = 0
bpy.ops.object.select_all(action="DESELECT")
body.select_set(True)
bpy.context.view_layer.objects.active = body
bpy.ops.object.bake(type="AO", target="VERTEX_COLORS")

# smooth shared vertex corners & lift floor so dark nylon/mesh never crushes to pitch black
colors = body.data.color_attributes["ao"].data
shared = {}
for loop in body.data.loops:
    normal = body.data.corner_normals[loop.index].vector
    key = (loop.vertex_index, round(normal.x, 2), round(normal.y, 2), round(normal.z, 2))
    shared.setdefault(key, []).append(loop.index)
for corners in shared.values():
    raw = sum(colors[i].color[0] for i in corners) / len(corners)
    val = round(0.46 + 0.54 * min(1.0, raw), 3)
    for i in corners:
        colors[i].color = (val, val, val, 1.0)

# subtle clean vertex AO (pure white with gentle rim shading) on translucent backrest mesh
back_mesh.data.color_attributes.new("ao", "FLOAT_COLOR", "CORNER")
back_mesh.data.color_attributes.active_color_index = 0
back_mesh.data.color_attributes.render_color_index = 0
bm_cols = back_mesh.data.color_attributes["ao"].data
for i in range(len(bm_cols)):
    bm_cols[i].color = (1.0, 1.0, 1.0, 1.0)

# unhide backrest mesh for preview & export
back_mesh.hide_render = False
back_mesh.hide_viewport = False

if preview:
    os.makedirs(preview, exist_ok=True)
    # light studio floor + bright backdrop so translucent mesh pores & floor contact are obvious!
    fl_mat = bpy.data.materials.new("preview-floor")
    fl_mat.use_nodes = True
    fl_bsdf = fl_mat.node_tree.nodes["Principled BSDF"]
    fl_bsdf.inputs["Base Color"].default_value = (0.68, 0.67, 0.69, 1.0)
    fl_bsdf.inputs["Roughness"].default_value = 0.85
    floor_obj.data.materials[0] = fl_mat

    sun = bpy.data.lights.new("sun", type="SUN")
    sun.energy = 2.8
    sun.angle = 0.35
    sun_obj = bpy.data.objects.new("sun", sun)
    sun_obj.rotation_euler = (math.radians(38), math.radians(-26), math.radians(24))
    scene.collection.objects.link(sun_obj)

    rim = bpy.data.lights.new("rim", type="SUN")
    rim.energy = 1.1
    rim.angle = 0.5
    rim_obj = bpy.data.objects.new("rim", rim)
    rim_obj.rotation_euler = (math.radians(48), math.radians(32), math.radians(-145))
    scene.collection.objects.link(rim_obj)

    scene.world.use_nodes = True
    scene.world.node_tree.nodes["Background"].inputs["Color"].default_value = (0.78, 0.80, 0.84, 1.0)
    scene.world.node_tree.nodes["Background"].inputs["Strength"].default_value = 0.85

    lens = bpy.data.cameras.new("preview")
    eye = bpy.data.objects.new("preview", lens)
    scene.collection.objects.link(eye)
    scene.camera = eye
    lens.clip_start = 0.01
    scene.cycles.samples = 32
    scene.render.resolution_x, scene.render.resolution_y = 960, 720
    # Blender coords: x = room_x, y = -room_z (front is +Y, backrest is -Y), z = room_y (up is +Z)
    for name, position, focal, fov in (
        ("front-34", (-1.45, 1.72, 0.96), (0.0, 0.0, 0.50), 38),
        ("rear-34", (-1.38, -1.78, 1.02), (0.0, -0.02, 0.50), 38),
        ("side", (-2.38, 0.02, 0.56), (0.0, -0.02, 0.50), 36),
        ("top-34", (1.30, 1.48, 1.78), (0.0, -0.02, 0.46), 38),
    ):
        eye.location = position
        eye.rotation_euler = (Vector(focal) - Vector(position)).to_track_quat("-Z", "Y").to_euler()
        lens.angle = math.radians(fov)
        scene.render.filepath = os.path.join(preview, f"chair-{name}.png")
        bpy.ops.render.render(write_still=True)

bpy.data.objects.remove(floor_obj, do_unlink=True)

bpy.ops.object.select_all(action="DESELECT")
for obj in (body, back_mesh):
    obj.select_set(True)

triangles = sum(sum(len(p.vertices) - 2 for p in o.data.polygons) for o in (body, back_mesh))
corners = [Vector(c) for o in (body, back_mesh) for c in o.bound_box]
size = [(round(min(c[i] for c in corners), 4), round(max(c[i] for c in corners), 4)) for i in range(3)]
print(f"[office chair] {triangles} triangles, blender x {size[0]}, y {size[1]}, z {size[2]}")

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
print(f"[office chair] wrote {out_path}")
