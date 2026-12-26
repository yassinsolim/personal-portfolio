# Sculpted, photo-accurate Meta Quest 3 VR headset for Three.js / glTF 2.0.
#
# Drop-in replacement for scripts/blender/build-quest3.py:
#   $env:CUDA_VISIBLE_DEVICES = ''
#   blender -b -P build-quest3.py -- --out quest3.glb --preview qa
#
# Coordinate frame: built in Three.js Y-up metres (x viewer-right / wearer-left,
# y up from flat resting base y=0, +z front visor outward, -z pancake lenses,
# facial interface and Y-strap), then rotated +90 deg about X into Blender Z-up
# before CPU Cycles AO bake into COLOR_0 and glTF export (export_yup=True maps
# it cleanly back to Three.js Y-up metres).
#
# Hardware chirality (real Meta Quest 3, facing +Z):
#   +X (wearer's left, viewer's right in front view):
#       USB-C port in side-arm pivot, power button + LED, bottom-left IPD wheel
#   -X (wearer's right, viewer's left in front view):
#       3.5 mm jack in side-arm pivot, bottom-right volume rocker, 3 dock pins

import math
import os
import sys

import bmesh
import bpy
from mathutils import Matrix, Vector

argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
out_path = argv[argv.index("--out") + 1] if "--out" in argv else "quest3.glb"
preview_dir = argv[argv.index("--preview") + 1] if "--preview" in argv else None


def srgb(hex_value):
    channels = [((hex_value >> shift) & 255) / 255.0 for shift in (16, 8, 0)]
    return tuple(
        c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
        for c in channels
    )


def clamp(v, lo, hi):
    return lo if v < lo else (hi if v > hi else v)


def smoothstep(e0, e1, x):
    t = clamp((x - e0) / (e1 - e0), 0.0, 1.0)
    return t * t * (3.0 - 2.0 * t)


# (color, roughness, metallic, spec_ior_level, coat_weight, coat_roughness, coat_tint, emission, tex_key)
MATERIALS = {
    "q3-white": (srgb(0xECEEEB), 0.34, 0.00, 0.46, 0.12, 0.24, (1.0, 1.0, 1.0), 0.0, None),
    "q3-seam": (srgb(0x141619), 0.76, 0.02, 0.25, 0.00, 0.50, (1.0, 1.0, 1.0), 0.0, None),
    "q3-pod-bezel": (srgb(0x0C0E12), 0.28, 0.22, 0.34, 0.00, 0.22, (1.0, 1.0, 1.0), 0.0, None),
    # Real Quest 3 front sensor cover glass has AR coating -> deep velvety jet-black straight-on,
    # crisp glossy specular glint at curved edges without turning bright grey from floor bounce!
    "q3-pod-glass": (srgb(0x010102), 0.045, 0.00, 0.22, 0.00, 0.02, (1.0, 1.0, 1.0), 0.0, None),
    "q3-lens-ring": (srgb(0x07080B), 0.11, 0.14, 0.48, 0.35, 0.06, (1.0, 1.0, 1.0), 0.0, None),
    # Multi-coated Quest 3 optical glass (pancake & RGB/tracking lenses): obsidian-indigo + blue-violet AR sheen
    "q3-lens-glass": (srgb(0x02060F), 0.024, 0.04, 0.28, 0.36, 0.014, (0.36, 0.56, 1.0), 0.0, None),
    "q3-interface-plastic": (srgb(0x0B0C0F), 0.50, 0.02, 0.28, 0.00, 0.35, (1.0, 1.0, 1.0), 0.0, None),
    "q3-fabric": (srgb(0x0F1114), 0.94, 0.00, 0.16, 0.00, 0.50, (1.0, 1.0, 1.0), 0.0, "mesh"),
    "q3-interior": (srgb(0x040507), 0.78, 0.00, 0.18, 0.00, 0.50, (1.0, 1.0, 1.0), 0.0, None),
    "q3-rubber": (srgb(0x08090B), 0.78, 0.00, 0.20, 0.00, 0.50, (1.0, 1.0, 1.0), 0.0, None),
    "q3-silver": (srgb(0x9CA3AD), 0.26, 0.86, 0.50, 0.00, 0.20, (1.0, 1.0, 1.0), 0.0, None),
    "q3-strap": (srgb(0xE5E4DE), 0.86, 0.00, 0.32, 0.00, 0.50, (1.0, 1.0, 1.0), 0.0, "twill"),
    "q3-meta-logo": (srgb(0xD5D7D4), 0.28, 0.05, 0.45, 0.08, 0.24, (1.0, 1.0, 1.0), 0.0, None),
    "q3-led": (srgb(0xEEF7FF), 0.15, 0.00, 0.50, 0.00, 0.20, (1.0, 1.0, 1.0), 2.0, None),
}

TO_BLENDER = Matrix.Rotation(math.radians(90.0), 4, "X")

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene
parts = []
_normal_images = {}


def ensure_node_tree(datablock):
    if datablock.node_tree is None:
        datablock.use_nodes = True
    return datablock.node_tree


def make_weave_normal_image(kind, size=64):
    """Generate a compact seamless tileable tangent-space normal map in memory."""
    if kind in _normal_images:
        return _normal_images[kind]
    img = bpy.data.images.new(f"q3_norm_{kind}", width=size, height=size, alpha=False)
    img.colorspace_settings.name = "Non-Color"
    h = [[0.0] * size for _ in range(size)]
    if kind == "mesh":
        freq = 8.0
        for y in range(size):
            v = y / size
            for x in range(size):
                u = x / size
                w1 = math.sin(u * math.tau * freq) * math.sin(v * math.tau * freq)
                w2 = math.sin((u + v) * math.tau * (freq * 0.5)) * math.cos(
                    (u - v) * math.tau * (freq * 0.5)
                )
                h[y][x] = 0.55 * w1 + 0.45 * w2
        strength = 0.58
    else:
        freq_u = 10.0
        freq_v = 5.0
        for y in range(size):
            v = y / size
            for x in range(size):
                u = x / size
                diag = math.sin((u * freq_u + v * freq_v) * math.tau)
                cross = (
                    math.sin(u * freq_u * math.tau) * 0.35
                    + math.sin(v * freq_v * 2.0 * math.tau) * 0.25
                )
                h[y][x] = 0.72 * diag + 0.28 * cross
        strength = 0.40

    pixels = [0.0] * (size * size * 4)
    idx = 0
    for y in range(size):
        ym = (y - 1) % size
        yp = (y + 1) % size
        for x in range(size):
            xm = (x - 1) % size
            xp = (x + 1) % size
            dx = (h[y][xp] - h[y][xm]) * strength
            dy = (h[yp][x] - h[ym][x]) * strength
            nx, ny, nz = -dx, -dy, 1.0
            inv = 1.0 / math.sqrt(nx * nx + ny * ny + nz * nz)
            pixels[idx] = nx * inv * 0.5 + 0.5
            pixels[idx + 1] = ny * inv * 0.5 + 0.5
            pixels[idx + 2] = nz * inv * 0.5 + 0.5
            pixels[idx + 3] = 1.0
            idx += 4
    img.pixels.foreach_set(pixels)
    img.pack()
    _normal_images[kind] = img
    return img


def material(name):
    mat = bpy.data.materials.get(name)
    if mat:
        return mat
    color, roughness, metallic, spec_lvl, coat_w, coat_r, coat_tint, glow, tex_key = MATERIALS[name]
    mat = bpy.data.materials.new(name)
    nt = ensure_node_tree(mat)
    bsdf = nt.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = spec_lvl
    if coat_w > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat_w
        bsdf.inputs["Coat Roughness"].default_value = coat_r
        if "Coat Tint" in bsdf.inputs:
            bsdf.inputs["Coat Tint"].default_value = (*coat_tint, 1.0)
    if glow > 0.0:
        bsdf.inputs["Emission Color"].default_value = (*color, 1.0)
        bsdf.inputs["Emission Strength"].default_value = glow
    if tex_key:
        tex = nt.nodes.new("ShaderNodeTexImage")
        tex.image = make_weave_normal_image(tex_key)
        nmap = nt.nodes.new("ShaderNodeNormalMap")
        nmap.inputs["Strength"].default_value = 0.45 if tex_key == "mesh" else 0.28
        nt.links.new(tex.outputs["Color"], nmap.inputs["Color"])
        nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def add(name, bm, mat, matrix=None, hard=45, subsurf=0, uv_scale=28.0):
    if matrix is not None:
        bm.transform(matrix)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    for face in bm.faces:
        face.smooth = True
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    if not mesh.uv_layers:
        uv_layer = mesh.uv_layers.new(name="uv")
        for poly in mesh.polygons:
            n = poly.normal
            ax, ay, az = abs(n.x), abs(n.y), abs(n.z)
            for li in poly.loop_indices:
                co = mesh.vertices[mesh.loops[li].vertex_index].co
                if ax >= ay and ax >= az:
                    u, v = co.z * uv_scale, co.y * uv_scale
                elif ay >= ax and ay >= az:
                    u, v = co.x * uv_scale, co.z * uv_scale
                else:
                    u, v = co.x * uv_scale, co.y * uv_scale
                uv_layer.data[li].uv = (u, v)
    obj = bpy.data.objects.new(name, mesh)
    scene.collection.objects.link(obj)
    mesh.materials.append(material(mat))
    if subsurf > 0:
        mod = obj.modifiers.new("subsurf", "SUBSURF")
        mod.levels = subsurf
        mod.render_levels = subsurf
        bpy.context.view_layer.objects.active = obj
        bpy.ops.object.modifier_apply(modifier=mod.name)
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


def box_bm(sx, sy, sz, bevel=0.0, segments=2):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1.0)
    bmesh.ops.scale(bm, vec=(sx, sy, sz), verts=bm.verts)
    if bevel > 0.0:
        bmesh.ops.bevel(
            bm, geom=bm.edges[:], offset=bevel, segments=segments, affect="EDGES", profile=0.5
        )
    return bm


def cyl_bm(r, depth, segments=24, r2=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(
        bm,
        cap_ends=True,
        segments=segments,
        radius1=r,
        radius2=r if r2 is None else r2,
        depth=depth,
    )
    return bm


def lathe_z(profile, segments=32, cap_bottom=True, cap_top=True):
    bm = bmesh.new()
    rows = [
        [
            bm.verts.new((r * math.cos(a), r * math.sin(a), z))
            for a in (i * math.tau / segments for i in range(segments))
        ]
        for r, z in profile
    ]
    for a, b in zip(rows, rows[1:]):
        for i in range(segments):
            j = (i + 1) % segments
            bm.faces.new((a[i], a[j], b[j], b[i]))
    if cap_bottom and profile[0][0] > 1e-6:
        bm.faces.new(rows[0][::-1])
    if cap_top and profile[-1][0] > 1e-6:
        bm.faces.new(rows[-1])
    return bm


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
            2.0 * p1
            + (p2 - p0) * f
            + (2.0 * p0 - 5.0 * p1 + 4.0 * p2 - p3) * f * f
            + (3.0 * p1 - p0 - 3.0 * p2 + p3) * f**3
        )
        out.append(p)
    return out


def sweep_head_ribbon(
    name,
    points,
    widths,
    thick,
    mat,
    head_center=None,
    up_hint=(0, 1, 0),
    hard=58,
    uv_tile_len=0.016,
    cap_start=True,
    cap_end=True,
):
    """Smooth rounded-edge woven fabric strap.
    When head_center is supplied, the flat face normal points radially outward
    from the head sphere at every station -> zero ribbon twisting or pinching!
    """
    pts = [Vector(p) for p in points]
    n = len(pts)
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("uv")
    rings = []
    s_vals = [0.0]
    for i in range(1, n):
        s_vals.append(s_vals[-1] + (pts[i] - pts[i - 1]).length)

    # 8-point soft pillowed stitched-edge ribbon cross section
    sec_base = [
        (-1.00, 0.00),
        (-0.84, -0.92),
        (0.84, -0.92),
        (1.00, 0.00),
        (0.84, 0.92),
        (-0.84, 0.92),
    ]
    m = len(sec_base)
    hc = Vector(head_center) if head_center is not None else None
    hint = Vector(up_hint).normalized()
    prev_side = None
    for i, p in enumerate(pts):
        before = pts[max(0, i - 1)]
        after = pts[min(n - 1, i + 1)]
        tang = (after - before).normalized()
        if hc is not None:
            raw_norm = p - hc
            norm = raw_norm - tang * tang.dot(raw_norm)
            if norm.length < 1e-4:
                norm = tang.orthogonal()
            norm.normalize()
            side = tang.cross(norm).normalized()
        else:
            side = hint - tang * tang.dot(hint)
            if side.length < 1e-4:
                side = prev_side if prev_side is not None else tang.orthogonal()
            side.normalize()
            if prev_side is not None and side.dot(prev_side) < 0:
                side = -side
            norm = tang.cross(side).normalized()
        prev_side = side
        w = (widths[i] if isinstance(widths, (list, tuple)) else widths) * 0.5
        t = (thick[i] if isinstance(thick, (list, tuple)) else thick) * 0.5
        rings.append([bm.verts.new(p + side * (sx * w) + norm * (sy * t)) for sx, sy in sec_base])

    for i in range(n - 1):
        a, b = rings[i], rings[i + 1]
        u0 = s_vals[i] / uv_tile_len
        u1 = s_vals[i + 1] / uv_tile_len
        for k in range(m):
            j = (k + 1) % m
            v0 = k / m * 2.0
            v1 = (k + 1) / m * 2.0
            f = bm.faces.new((a[k], a[j], b[j], b[k]))
            f.loops[0][uv_layer].uv = (u0, v0)
            f.loops[1][uv_layer].uv = (u0, v1)
            f.loops[2][uv_layer].uv = (u1, v1)
            f.loops[3][uv_layer].uv = (u1, v0)
    if cap_start:
        bm.faces.new(rings[0][::-1])
    if cap_end:
        bm.faces.new(rings[-1])
    return add(name, bm, mat, hard=hard)


def sample_rounded_rect_ccw(w, h, r, n_horiz, n_vert, cx=0.0, cy=0.0):
    """CCW rounded rectangle / stadium loop starting at bottom-left corner (-135 deg)."""
    hw = w * 0.5
    hh = h * 0.5
    r = min(r, hw - 1e-5, hh - 1e-5)
    sh = hw - r
    sv = hh - r

    def sample_chain(segs, count):
        lengths = []
        for s in segs:
            if s[0] == "arc":
                lengths.append(abs(s[4] - s[3]) * s[5])
            else:
                lengths.append(math.hypot(s[3] - s[1], s[4] - s[2]))
        total = sum(lengths)
        pts = []
        for k in range(count):
            target = (k / count) * total
            acc = 0.0
            for s, sl in zip(segs, lengths):
                if target <= acc + sl + 1e-9 or s is segs[-1]:
                    frac = 0.0 if sl < 1e-9 else clamp((target - acc) / sl, 0.0, 1.0)
                    if s[0] == "arc":
                        a = s[3] + (s[4] - s[3]) * frac
                        pts.append((cx + s[1] + s[5] * math.cos(a), cy + s[2] + s[5] * math.sin(a)))
                    else:
                        pts.append((cx + s[1] + (s[3] - s[1]) * frac, cy + s[2] + (s[4] - s[2]) * frac))
                    break
                acc += sl
        return pts

    d45 = math.radians(45.0)
    d90 = math.radians(90.0)
    d135 = math.radians(135.0)
    d180 = math.radians(180.0)
    d225 = math.radians(225.0)
    d270 = math.radians(270.0)
    d315 = math.radians(315.0)
    d360 = math.radians(360.0)

    bot = sample_chain(
        [("arc", -sh, -sv, d225, d270, r), ("line", -sh, -hh, sh, -hh), ("arc", sh, -sv, d270, d315, r)],
        n_horiz,
    )
    right = sample_chain(
        [("arc", sh, -sv, d315, d360, r), ("line", hw, -sv, hw, sv), ("arc", sh, sv, 0.0, d45, r)],
        n_vert,
    )
    top = sample_chain(
        [("arc", sh, sv, d45, d90, r), ("line", sh, hh, -sh, hh), ("arc", -sh, sv, d90, d135, r)],
        n_horiz,
    )
    left = sample_chain(
        [("arc", -sh, sv, d135, d180, r), ("line", -hw, sv, -hw, -sv), ("arc", -sh, -sv, d180, d225, r)],
        n_vert,
    )
    return bot + right + top + left


# ============================================================================
# SHARED META QUEST 3 ANALYTIC SURFACE FUNCTIONS (real-world dimensions, m)
# ============================================================================
VISOR_Y = 0.050
VISOR_W = 0.184
VISOR_H = 0.098
VISOR_R = 0.0455

# Faceplate rim lies continuously along the SAME streamlined bullet/dome shell,
# separated from the rear collar ONLY by a razor-clean 1.4 mm hairline parting groove!
FP_SCALE = 0.962
FP_W = VISOR_W * FP_SCALE
FP_H = VISOR_H * FP_SCALE
FP_R = VISOR_R * FP_SCALE

# Triple front sensor pills (positioned authentically in the LOWER half!)
PILL_XS = (-0.0365, 0.0, 0.0365)
PILL_CY = 0.0325
PILL_W = 0.0144
PILL_H = 0.0332
PILL_R = 0.00715


def wrap_z(x):
    """Graceful horizontal wrap curvature of the Quest 3 visor around the face."""
    nx = x / (VISOR_W * 0.5)
    return -0.0235 * (nx * nx) - 0.0028 * (nx**4)


def nose_arch_y(x, y):
    """Subtle bottom-center ergonomic upward arch for the nose bridge."""
    if y >= VISOR_Y:
        return 0.0
    below = clamp((VISOR_Y - y) / (VISOR_H * 0.5), 0.0, 1.0)
    return 0.0038 * math.exp(-((x / 0.024) ** 2)) * (below**1.4)


def visor_front_z(x, y):
    """Class-A compound-curved convex front faceplate surface."""
    nx = x / (VISOR_W * 0.52)
    ny = (y - VISOR_Y) / (VISOR_H * 0.54)
    r2 = clamp(0.55 * nx * nx + 0.60 * ny * ny, 0.0, 0.999)
    dome = 0.0085 * ((1.0 - r2) ** 0.78)
    slope = -0.0022 * (ny * ny)
    return 0.0445 + wrap_z(x) + dome + slope


def visor_groove_z(x, y):
    """3D Z coordinate of the razor-clean perimeter hairline parting groove."""
    ny = (y - VISOR_Y) / (VISOR_H * 0.5)
    return 0.0372 + wrap_z(x) - 0.0022 * (ny * ny)


def visor_rear_z(x, y):
    """3D Z coordinate where the white outer shell meets the matte-black interface."""
    ny = (y - VISOR_Y) / (VISOR_H * 0.5)
    return 0.0075 + wrap_z(x) * 0.92 - 0.0028 * (ny * ny)


def visor_normal_angles(x, y):
    """Return (rx_deg, ry_deg) to align a local +Z part with visor_front_z normal."""
    eps = 0.0008
    dz_dx = (visor_front_z(x + eps, y) - visor_front_z(x - eps, y)) / (2.0 * eps)
    dz_dy = (visor_front_z(x, y + eps) - visor_front_z(x, y - eps)) / (2.0 * eps)
    ry = math.degrees(math.atan2(-dz_dx, 1.0))
    rx = math.degrees(math.atan2(dz_dy, 1.0))
    return rx, ry


def collar_surface_pos(ox, oy, zmix):
    """Exact 3D point on the streamlined white outer collar at stadium point (ox, oy) and zmix in [0..1]."""
    # Continuous smooth radial profile matching faceplate shoulder -> 1.000 widest -> 0.968 rear
    if zmix < 0.35:
        t = zmix / 0.35
        sc = FP_SCALE + (1.002 - FP_SCALE) * (1.0 - (1.0 - t) ** 2.2)
    else:
        t = (zmix - 0.35) / 0.65
        sc = 1.002 - 0.032 * (t**1.8)
    x = ox * sc
    y_raw = VISOR_Y + (oy - VISOR_Y) * sc
    y = y_raw + nose_arch_y(x, y_raw)
    zg = visor_groove_z(x, y) - 0.0014
    zr = visor_rear_z(x, y)
    z = zg * (1.0 - zmix) + zr * zmix
    return Vector((x, y, z))


# ============================================================================
# 1. ALL-QUAD CONFORMAL FRONT FACEPLATE WITH PHYSICAL RECESSED PILL POCKETS
# ============================================================================
def build_visor_faceplate():
    nx_cell = 4
    ny_cell = 6
    n_cell = 2 * (nx_cell + ny_cell)  # 20 verts per cell (-> 40 smooth verts with Subsurf 1!)
    cell_half_w = 0.0365 * 0.5
    cell_y_bot = 0.0110
    cell_y_top = 0.0540
    cell_h = cell_y_top - cell_y_bot

    bm = bmesh.new()

    for cx in PILL_XS:
        p_w = PILL_W + 0.0007
        p_h = PILL_H + 0.0007
        p_r = PILL_R + 0.00035
        pill_pts = sample_rounded_rect_ccw(p_w, p_h, p_r, nx_cell, ny_cell, cx=cx, cy=PILL_CY)

        x0, x1 = cx - cell_half_w, cx + cell_half_w
        y0, y1 = cell_y_bot, cell_y_top
        rect_pts = []
        for k in range(nx_cell):
            rect_pts.append((x0 + (x1 - x0) * (k / nx_cell), y0))
        for k in range(ny_cell):
            rect_pts.append((x1, y0 + (y1 - y0) * (k / ny_cell)))
        for k in range(nx_cell):
            rect_pts.append((x1 - (x1 - x0) * (k / nx_cell), y1))
        for k in range(ny_cell):
            rect_pts.append((x0, y1 - (y1 - y0) * (k / ny_cell)))

        # Deep recessed pocket -> crisp rounded white bezel swell -> smooth faceplate dome
        rings_spec = [
            (-0.015, -0.0028),
            (0.000, -0.0008),
            (0.032, +0.00050),
            (0.140, +0.00032),
            (0.500, 0.0000),
            (1.000, 0.0000),
        ]
        rings = []
        for rt, dz in rings_spec:
            row = []
            for (px, py), (rx, ry) in zip(pill_pts, rect_pts):
                if rt < 0.0:
                    x = px + (cx - px) * (-rt * 2.5)
                    y = py + (PILL_CY - py) * (-rt * 2.5)
                else:
                    x = px + (rx - px) * rt
                    y = py + (ry - py) * rt
                y_adj = y + nose_arch_y(x, y)
                z = visor_front_z(x, y_adj) + dz
                row.append(bm.verts.new((x, y_adj, z)))
            rings.append(row)

        for a, b in zip(rings, rings[1:]):
            for k in range(n_cell):
                j = (k + 1) % n_cell
                bm.faces.new((a[k], a[j], b[j], b[k]))

    bmesh.ops.remove_doubles(bm, verts=bm.verts[:], dist=1e-5)

    x_left = PILL_XS[0] - cell_half_w
    x_right = PILL_XS[2] + cell_half_w
    n_top_bot = 3 * nx_cell  # 15
    n_perim = 2 * (n_top_bot + ny_cell)  # 46

    perim_2d_inner = []
    for cx in PILL_XS:
        x0, x1 = cx - cell_half_w, cx + cell_half_w
        for k in range(nx_cell):
            perim_2d_inner.append((x0 + (x1 - x0) * (k / nx_cell), cell_y_bot))
    for k in range(ny_cell):
        perim_2d_inner.append((x_right, cell_y_bot + cell_h * (k / ny_cell)))
    for cx in reversed(PILL_XS):
        x0, x1 = cx - cell_half_w, cx + cell_half_w
        for k in range(nx_cell):
            perim_2d_inner.append((x1 - (x1 - x0) * (k / nx_cell), cell_y_top))
    for k in range(ny_cell):
        perim_2d_inner.append((x_left, cell_y_top - cell_h * (k / ny_cell)))

    existing_verts = list(bm.verts)
    inner_ring_verts = []
    for px, py in perim_2d_inner:
        y_adj = py + nose_arch_y(px, py)
        target = Vector((px, y_adj, visor_front_z(px, y_adj)))
        best = min(existing_verts, key=lambda v: (v.co - target).length_squared)
        inner_ring_verts.append(best)

    # Matching 46-vertex outer faceplate stadium perimeter (continuous with collar tangent!)
    fp_outer_2d = sample_rounded_rect_ccw(FP_W, FP_H, FP_R, n_top_bot, ny_cell, cx=0.0, cy=VISOR_Y)

    outer_rings = [inner_ring_verts]
    for t in (0.36, 0.72, 0.985):
        row = []
        for (ix, iy), (ox, oy) in zip(perim_2d_inner, fp_outer_2d):
            x = ix + (ox - ix) * t
            y = iy + (oy - iy) * t
            y_adj = y + nose_arch_y(x, y)
            z = visor_front_z(x, y_adj)
            if t > 0.86:
                roll = smoothstep(0.86, 1.00, t)
                z = z * (1.0 - 0.35 * roll) + (visor_groove_z(x, y_adj) + 0.0028) * (0.35 * roll)
            row.append(bm.verts.new((x, y_adj, z)))
        outer_rings.append(row)

    # Streamlined outer tangent rolling directly into the 1.4 mm hairline parting groove
    # Stops cleanly +0.4 mm forward of groove center so faceplate & collar NEVER overlap!
    rim_spec = [
        (1.000, 0.72, +0.0014),
        (1.000, 1.00, +0.0004),
        (0.980, 1.00, +0.0002),
    ]
    for sc, gmix, zext in rim_spec:
        row = []
        for ox, oy in fp_outer_2d:
            x = ox * sc
            y_raw = VISOR_Y + (oy - VISOR_Y) * sc
            y_adj = y_raw + nose_arch_y(x, y_raw)
            zf = visor_front_z(x, y_adj)
            zg = visor_groove_z(x, y_adj)
            z = zf * (1.0 - gmix) + zg * gmix + zext
            row.append(bm.verts.new((x, y_adj, z)))
        outer_rings.append(row)

    for a, b in zip(outer_rings, outer_rings[1:]):
        for k in range(n_perim):
            j = (k + 1) % n_perim
            bm.faces.new((a[k], a[j], b[j], b[k]))

    return add("visor-faceplate", bm, "q3-white", hard=60, subsurf=1)


# ============================================================================
# 2. RAZOR-CLEAN HAIRLINE PARTING GROOVE & STREAMLINED OUTER WHITE COLLAR
# ============================================================================
def build_visor_collar_and_groove():
    # Clean 72-vert stadium (5 deg steps) — strictly concentric with Subsurf faceplate!
    perim_outer = sample_rounded_rect_ccw(VISOR_W, VISOR_H, VISOR_R, 24, 12, cx=0.0, cy=VISOR_Y)
    m = len(perim_outer)

    # Dark recessed hairline vent groove floor tucked cleanly 2.5 mm inside the white shell
    # (zero z-fighting or chord clipping along the top/side brow curve!)
    bm_g = bmesh.new()
    g_rows = []
    for dz, sc in ((+0.0012, FP_SCALE * 0.980), (-0.0005, FP_SCALE * 0.982), (-0.0024, FP_SCALE * 0.980)):
        row = []
        for ox, oy in perim_outer:
            x = ox * sc
            y_raw = VISOR_Y + (oy - VISOR_Y) * sc
            y_adj = y_raw + nose_arch_y(x, y_raw)
            z = visor_groove_z(x, y_adj) + dz
            row.append(bm_g.verts.new((x, y_adj, z)))
        g_rows.append(row)
    for a, b in zip(g_rows, g_rows[1:]):
        for k in range(m):
            j = (k + 1) % m
            bm_g.faces.new((a[k], a[j], b[j], b[k]))
    add("visor-groove", bm_g, "q3-seam", hard=45)

    # Streamlined outer white collar picking up smoothly at the exact same radius (FP_SCALE)
    bm_c = bmesh.new()
    c_rows = []
    flange_row = []
    for ox, oy in perim_outer:
        x = ox * (FP_SCALE * 0.980)
        y_raw = VISOR_Y + (oy - VISOR_Y) * (FP_SCALE * 0.980)
        y_adj = y_raw + nose_arch_y(x, y_raw)
        flange_row.append(bm_c.verts.new((x, y_adj, visor_groove_z(x, y_adj) - 0.0015)))
    c_rows.append(flange_row)

    for zmix in (0.00, 0.14, 0.38, 0.68, 0.92, 1.00):
        row = []
        for ox, oy in perim_outer:
            row.append(bm_c.verts.new(collar_surface_pos(ox, oy, zmix)))
        c_rows.append(row)

    # Inner rear return flange sealing cleanly behind the dark facial interface housing
    rear_flange = []
    for ox, oy in perim_outer:
        p = collar_surface_pos(ox, oy, 1.0)
        rear_flange.append(bm_c.verts.new((p.x * 0.94, VISOR_Y + (p.y - VISOR_Y) * 0.94, p.z + 0.0025)))
    c_rows.append(rear_flange)

    for a, b in zip(c_rows, c_rows[1:]):
        for k in range(m):
            j = (k + 1) % m
            bm_c.faces.new((a[k], a[j], b[j], b[k]))
    add("visor-collar", bm_c, "q3-white", hard=55)
    return perim_outer


# ============================================================================
# 3. THREE FLUSH-RECESSED PIANO-BLACK SENSOR PILLS + DUAL CAMERAS + META LOGO
# ============================================================================
def build_front_sensor_pills():
    pill_outline = sample_rounded_rect_ccw(PILL_W, PILL_H, PILL_R, 8, 10, cx=0.0, cy=0.0)
    pm = len(pill_outline)

    for idx, cx in enumerate(PILL_XS):
        cy = PILL_CY
        # 3a. Dark satin bezel frame seated cleanly flush inside molded white pocket
        bm_bez = bmesh.new()
        bez_spec = [
            (1.03, -0.0025),
            (1.02, -0.0001),
            (0.97, +0.00028),
            (0.91, -0.00050),
        ]
        b_rows = []
        for sc, dz in bez_spec:
            row = []
            for ox, oy in pill_outline:
                px = cx + ox * sc
                py = cy + oy * sc + nose_arch_y(cx + ox * sc, cy + oy * sc)
                pz = visor_front_z(px, py) + dz
                row.append(bm_bez.verts.new((px, py, pz)))
            b_rows.append(row)
        for a, b in zip(b_rows, b_rows[1:]):
            for k in range(pm):
                j = (k + 1) % pm
                bm_bez.faces.new((a[k], a[j], b[j], b[k]))
        add(f"pod-bezel-{idx}", bm_bez, "q3-pod-bezel", hard=38)

        # 3b. Deep piano-black glossy sensor glass conforming cleanly to visor dome
        bm_g = bmesh.new()
        g_rows = []
        for sc, dz in ((0.925, -0.0003), (0.905, +0.00008), (0.50, +0.00020)):
            row = []
            for ox, oy in pill_outline:
                px = cx + ox * sc
                py = cy + oy * sc + nose_arch_y(cx + ox * sc, cy + oy * sc)
                pz = visor_front_z(px, py) + dz
                row.append(bm_g.verts.new((px, py, pz)))
            g_rows.append(row)
        cy_adj = cy + nose_arch_y(cx, cy)
        gc = bm_g.verts.new((cx, cy_adj, visor_front_z(cx, cy_adj) + 0.00024))
        for a, b in zip(g_rows, g_rows[1:]):
            for k in range(pm):
                j = (k + 1) % pm
                bm_g.faces.new((a[k], a[j], b[j], b[k]))
        for k in range(pm):
            j = (k + 1) % pm
            bm_g.faces.new((g_rows[-1][k], g_rows[-1][j], gc))
        add(f"pod-glass-{idx}", bm_g, "q3-pod-glass", hard=65)

        # 3c. Subtly visible internal optical camera barrels inside each pill
        if idx != 1:
            lens_specs = (
                (+0.0074, 0.0046, 0.0028),
                (-0.0074, 0.0040, 0.0023),
            )
            for l_idx, (dy, r_outer, r_glass) in enumerate(lens_specs):
                ly = cy + dy + nose_arch_y(cx, cy + dy)
                lz = visor_front_z(cx, ly) + 0.00026
                rx, ry = visor_normal_angles(cx, ly)
                ring = lathe_z(
                    [
                        (r_outer, -0.00035),
                        (r_outer, +0.00014),
                        (r_outer * 0.84, +0.00018),
                        (r_glass, +0.00002),
                    ],
                    18,
                )
                add(f"pod-ring-{idx}-{l_idx}", ring, "q3-pod-bezel", at(cx, ly, lz, rx=rx, ry=ry), hard=35)
                dome = lathe_z(
                    [
                        (r_glass * 1.02, -0.00010),
                        (r_glass * 0.85, +0.00014),
                        (r_glass * 0.42, +0.00026),
                        (0.0001, +0.00032),
                    ],
                    18,
                    cap_bottom=False,
                )
                add(f"pod-lens-{idx}-{l_idx}", dome, "q3-lens-glass", at(cx, ly, lz, rx=rx, ry=ry), hard=65)
        else:
            for l_idx, (dy, r_win) in enumerate(((+0.0068, 0.0033), (-0.0072, 0.0027))):
                ly = cy + dy + nose_arch_y(cx, cy + dy)
                lz = visor_front_z(cx, ly) + 0.00024
                rx, ry = visor_normal_angles(cx, ly)
                add(
                    f"pod-depth-win-{l_idx}",
                    cyl_bm(r_win, 0.00026, 16),
                    "q3-pod-bezel",
                    at(cx, ly, lz, rx=rx, ry=ry),
                    hard=50,
                )


def build_meta_logo():
    """Ultra-subtle flush satin Meta infinity emblem centered near top of faceplate."""
    cy = 0.0755
    n_pts = 28
    pts = []
    for k in range(n_pts):
        t = k * math.tau / n_pts
        s = math.sin(t)
        c = math.cos(t)
        denom = 1.0 + 0.45 * s * s
        x = 0.0066 * c / denom
        y = cy + 0.0042 * (s * c) / denom * 1.45 - 0.0004 * (c * c)
        z = visor_front_z(x, y) + 0.00012
        pts.append((x, y, z))
    bm = bmesh.new()
    rad = 0.00056
    n_sec = 6
    rings = []
    for i, p in enumerate(pts):
        p_vec = Vector(p)
        p_prev = Vector(pts[(i - 1) % n_pts])
        p_next = Vector(pts[(i + 1) % n_pts])
        tang = (p_next - p_prev).normalized()
        normal = Vector((0.0, 0.0, 1.0))
        side = normal.cross(tang).normalized()
        up = tang.cross(side).normalized()
        row = []
        for s_idx in range(n_sec):
            a = s_idx * math.tau / n_sec
            off = side * (math.cos(a) * rad) + up * (math.sin(a) * rad * 0.22)
            row.append(bm.verts.new(p_vec + off))
        rings.append(row)
    for i in range(n_pts):
        a = rings[i]
        b = rings[(i + 1) % n_pts]
        for k in range(n_sec):
            j = (k + 1) % n_sec
            bm.faces.new((a[k], a[j], b[j], b[k]))
    add("meta-logo", bm, "q3-meta-logo", hard=65)


# ============================================================================
# 4. CONTOURED FACIAL INTERFACE HOUSING + PLUSH C-SHAPED WOVEN CUSHION
# ============================================================================
def interface_back_z(x, y):
    """Ergonomic rigid dark plastic facial interface rear edge contour."""
    nx = clamp(x / (VISOR_W * 0.5), -1.0, 1.0)
    ny = clamp((y - VISOR_Y) / (VISOR_H * 0.5), -1.0, 1.0)
    temple_sweep = -0.0235 * (nx * nx) - 0.0050 * (nx**4)
    brow = 0.0038 * max(0.0, ny) * math.exp(-((nx / 0.45) ** 2))
    nose = 0.0085 * max(0.0, -ny) * math.exp(-((x / 0.026) ** 2))
    return -0.0255 + temple_sweep + brow + nose


def cushion_brow_dip(x, y):
    """Authentic Quest 3 ergonomic brow glabella dip on top of facial cushion."""
    if y <= VISOR_Y:
        return 0.0
    above = clamp((y - VISOR_Y) / (VISOR_H * 0.5), 0.0, 1.0)
    return -0.0066 * math.exp(-((x / 0.032) ** 2)) * (above**1.3)


def build_facial_interface_and_interior(perim_outer):
    m = len(perim_outer)  # 80 verts

    # 4a. Rigid matte dark-charcoal plastic facial interface housing
    frame_spec = [
        (0.948, 0.00, +0.0040),
        (0.962, 0.10, +0.0005),
        (0.954, 0.45, 0.0000),
        (0.928, 0.86, 0.0000),
        (0.900, 0.99, -0.0010),
        (0.868, 1.00, -0.0005),
        (0.832, 0.78, +0.0020),
        (0.806, 0.36, +0.0025),
        (0.794, 0.04, +0.0000),
    ]
    bm_f = bmesh.new()
    f_rows = []
    for sc, zmix, zext in frame_spec:
        row = []
        for ox, oy in perim_outer:
            x = ox * sc
            y_raw = VISOR_Y + (oy - VISOR_Y) * sc
            brow_d = cushion_brow_dip(ox, oy) * (0.65 * zmix)
            nose_a = nose_arch_y(ox, oy) * (1.0 + 1.45 * zmix)
            y = max(0.0032, y_raw + brow_d + nose_a)
            zf = visor_rear_z(x, y_raw)
            zb = interface_back_z(ox, oy)
            z = zf * (1.0 - zmix) + zb * zmix + zext
            row.append(bm_f.verts.new((x, y, z)))
        f_rows.append(row)

    for a, b in zip(f_rows, f_rows[1:]):
        for k in range(m):
            j = (k + 1) % m
            bm_f.faces.new((a[k], a[j], b[j], b[k]))
    for k in range(m):
        j = (k + 1) % m
        bm_f.faces.new((f_rows[-1][k], f_rows[-1][j], f_rows[0][j], f_rows[0][k]))

    frame_obj = add("facial-interface-frame", bm_f, "q3-interface-plastic", hard=58)
    frame_obj.data.materials.append(material("q3-interior"))
    inner_poly_start = 5 * m
    for p_idx, poly in enumerate(frame_obj.data.polygons):
        if p_idx >= inner_poly_start:
            poly.material_index = 1

    # 4b. Smooth continuous dark matte interior optical shroud with central nose bridge
    bm_s = bmesh.new()
    shroud_rings = []
    for sc in (0.835, 0.66, 0.44, 0.22):
        row = []
        for ox, oy in perim_outer:
            x = ox * sc
            y_raw = VISOR_Y + (oy - VISOR_Y) * sc
            nose_a = nose_arch_y(ox, oy) * (1.35 * sc)
            y = y_raw + nose_a
            nx = x / 0.082
            ny = (y - VISOR_Y) / 0.044
            bridge = 0.0082 * math.exp(-((x / 0.014) ** 2)) * smoothstep(-0.90, 0.40, ny)
            d_left = math.hypot(x - 0.0318, y - VISOR_Y)
            d_right = math.hypot(x + 0.0318, y - VISOR_Y)
            lens_well = -0.0032 * (
                math.exp(-((d_left / 0.025) ** 2)) + math.exp(-((d_right / 0.025) ** 2))
            )
            edge_back = -0.0075 * (nx * nx) - 0.0045 * (ny * ny)
            z = -0.0095 + edge_back - bridge + lens_well
            row.append(bm_s.verts.new((x, y, z)))
        shroud_rings.append(row)
    center_v = bm_s.verts.new((0.0, VISOR_Y, -0.0172))
    for a, b in zip(shroud_rings, shroud_rings[1:]):
        for k in range(m):
            j = (k + 1) % m
            bm_s.faces.new((a[j], a[k], b[k], b[j]))
    for k in range(m):
        j = (k + 1) % m
        bm_s.faces.new((shroud_rings[-1][j], shroud_rings[-1][k], center_v))
    add("interior-shroud", bm_s, "q3-interior", hard=65)

    # 4c. Plush C-Shaped Ergonomic Dark Charcoal Woven Fabric Facial Cushion!
    n_cush = 38
    full_cush_loop = sample_rounded_rect_ccw(
        VISOR_W * 0.885, VISOR_H * 0.865, VISOR_R * 0.85, 20, 12, cx=0.0, cy=VISOR_Y + 0.0015
    )
    # Bottom center is index 10 out of 64 (0..19 bottom, 20..31 right, 32..51 top, 52..63 left)
    ordered_2d = full_cush_loop[13:] + full_cush_loop[:8]
    spine_raw = []
    for ox, oy in ordered_2d:
        brow_d = cushion_brow_dip(ox, oy) * 0.95
        nose_a = nose_arch_y(ox, oy) * 1.35
        y = max(0.0115, oy + brow_d + nose_a)
        z = interface_back_z(ox, oy)
        spine_raw.append((ox, y, z))
    spine = catmull_rom(spine_raw, n_cush)

    bm_cu = bmesh.new()
    uv_cu = bm_cu.loops.layers.uv.new("uv")
    pad_sec = []
    n_psec = 10
    for s_i in range(n_psec):
        ang = s_i * math.tau / n_psec
        ca = math.cos(ang)
        sa = math.sin(ang)
        rr = 0.0108 * ca
        zz = -0.0105 * sa - 0.0082
        if zz > 0.0018:
            zz = 0.0018 + (zz - 0.0018) * 0.25
        pad_sec.append((rr, zz))

    cu_rings = []
    s_arc = [0.0]
    for i in range(1, len(spine)):
        s_arc.append(s_arc[-1] + (spine[i] - spine[i - 1]).length)

    for i, p in enumerate(spine):
        u_frac = i / (len(spine) - 1)
        tip_env = smoothstep(0.0, 0.070, u_frac) * smoothstep(1.0, 0.930, u_frac)
        tip_scale = 0.24 + 0.76 * (tip_env**0.48)
        temple_full = 1.0 + 0.14 * clamp(abs(p.x) / 0.075, 0.0, 1.0)
        rad_dir = Vector((p.x, p.y - VISOR_Y, 0.0))
        if rad_dir.length < 1e-5:
            rad_dir = Vector((0.0, 1.0, 0.0))
        rad_dir.normalize()
        back_dir = Vector((-rad_dir.x * 0.15, -rad_dir.y * 0.15, 1.0)).normalized()
        tip_z_pull = (1.0 - tip_env) * 0.0062
        row = []
        for rr, zz in pad_sec:
            pos = p + rad_dir * (rr * tip_scale * temple_full) + back_dir * (
                zz * tip_scale * (0.94 + 0.08 * temple_full) + tip_z_pull
            )
            if pos.y < 0.0014:
                pos.y = 0.0014 + (pos.y - 0.0014) * 0.10
            row.append(bm_cu.verts.new(pos))
        cu_rings.append(row)

    for i in range(len(cu_rings) - 1):
        a, b = cu_rings[i], cu_rings[i + 1]
        u0 = s_arc[i] / 0.013
        u1 = s_arc[i + 1] / 0.013
        for k in range(n_psec):
            j = (k + 1) % n_psec
            v0 = k / n_psec * 4.8
            v1 = (k + 1) / n_psec * 4.8
            f = bm_cu.faces.new((a[k], a[j], b[j], b[k]))
            f.loops[0][uv_cu].uv = (u0, v0)
            f.loops[1][uv_cu].uv = (u0, v1)
            f.loops[2][uv_cu].uv = (u1, v1)
            f.loops[3][uv_cu].uv = (u1, v0)

    for end_idx, flip in ((0, True), (-1, False)):
        ring = cu_rings[end_idx]
        ctr = sum((v.co for v in ring), Vector()) / len(ring)
        tang = (spine[1] - spine[0]).normalized() if end_idx == 0 else (spine[-2] - spine[-1]).normalized()
        cap_v = bm_cu.verts.new(ctr - tang * 0.0028)
        for k in range(n_psec):
            j = (k + 1) % n_psec
            if flip:
                bm_cu.faces.new((ring[j], ring[k], cap_v))
            else:
                bm_cu.faces.new((ring[k], ring[j], cap_v))

    add("facial-cushion", bm_cu, "q3-fabric", hard=70, subsurf=1)

    # 4d. Soft matte-black silicone nose light-blocker lips tucked smoothly INSIDE the nose arch
    # (low-profile, contoured cleanly along the arch — no vertical tabs sticking up!)
    for side in (-1, 1):
        flap_pts = catmull_rom(
            [
                (side * 0.022, 0.0115, -0.0145),
                (side * 0.014, 0.0128, -0.0175),
                (side * 0.0045, 0.0136, -0.0190),
            ],
            8,
        )
        sweep_head_ribbon(
            f"nose-flap-{side}",
            flap_pts,
            [0.0065, 0.0062, 0.0058, 0.0055, 0.0052, 0.0048, 0.0044, 0.0038, 0.0030],
            0.0012,
            "q3-rubber",
            up_hint=(0, 0, -1),
            hard=62,
        )


# ============================================================================
# 5. DUAL MULTI-COATED PANCAKE LENSES + VERTICAL PROXIMITY SENSOR (HERO!)
# ============================================================================
def quest3_lens_radius(angle, side):
    """Authentic Quest 3 subtly contoured circular pancake lens (~46 mm dia)."""
    nose_dir = math.radians(212.0 if side > 0 else -32.0)
    diff = math.atan2(math.sin(angle - nose_dir), math.cos(angle - nose_dir))
    flat = 0.068 * math.exp(-((diff / 0.62) ** 2))
    return 1.0 - flat


def build_pancake_lenses():
    n_seg = 32
    for side in (-1, 1):
        # Eye-box center: IPD = 63.6 mm (x = +/-0.0318), y = 0.050, lens apex z = -0.0222!
        lx = side * 0.0318
        ly = VISOR_Y - 0.0005
        lz = -0.0110
        mat_xform = at(lx, ly, lz, rx=-1.5, ry=-side * 3.5)

        def build_contoured_lathe(name, profile, mat_name, hard=50, cap_top=False):
            bm = bmesh.new()
            rows = []
            for r_base, z_val in profile:
                row = []
                for i in range(n_seg):
                    a = i * math.tau / n_seg
                    r = r_base * quest3_lens_radius(a, side)
                    row.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z_val)))
                rows.append(row)
            for a, b in zip(rows, rows[1:]):
                for i in range(n_seg):
                    j = (i + 1) % n_seg
                    bm.faces.new((a[i], a[j], b[j], b[i]))
            if cap_top:
                ctr = bm.verts.new((0.0, 0.0, profile[-1][1]))
                for i in range(n_seg):
                    j = (i + 1) % n_seg
                    bm.faces.new((rows[-1][i], rows[-1][j], ctr))
            return add(name, bm, mat_name, mat_xform, hard=hard)

        # 5a. Smooth matte dark-charcoal outer optical barrel blended seamlessly into shroud
        build_contoured_lathe(
            f"pancake-barrel-{side}",
            [
                (0.0285, +0.0025),
                (0.0272, -0.0038),
                (0.0258, -0.0080),
                (0.0246, -0.0096),
                (0.0233, -0.0098),
                (0.0226, -0.0075),
            ],
            "q3-interface-plastic",
            hard=48,
        )

        # 5b. Signature crisp glossy piano-black stepped retaining bezel ring
        build_contoured_lathe(
            f"pancake-bezel-{side}",
            [
                (0.0235, -0.0080),
                (0.0234, -0.0102),
                (0.0228, -0.0109),
                (0.0220, -0.0105),
                (0.0215, -0.0085),
                (0.0210, -0.0080),
            ],
            "q3-lens-ring",
            hard=36,
        )

        # 5c. Large gently domed deep multi-coated pancake optical glass (~44 mm clear aperture)
        build_contoured_lathe(
            f"pancake-lens-{side}",
            [
                (0.0214, -0.0080),
                (0.0212, -0.0090),
                (0.0192, -0.0098),
                (0.0155, -0.01045),
                (0.0108, -0.01090),
                (0.0055, -0.01115),
                (0.0018, -0.01125),
            ],
            "q3-lens-glass",
            hard=75,
            cap_top=True,
        )

    # 5d. Vertical glossy-black proximity sensor pill cleanly proud on the top central nose bridge!
    # (exact match to Lens_inside_Meta_Quest_3_-_2.jpg!)
    prox_cy = VISOR_Y + 0.0145
    prox_pts = sample_rounded_rect_ccw(0.0044, 0.0098, 0.0021, 5, 7, cx=0.0, cy=prox_cy)
    pm = len(prox_pts)
    # Recessed dark bezel collar + glossy black pill sensor sitting cleanly on bridge z=-0.0185..-0.0204
    bm_pb = bmesh.new()
    pb_rows = []
    for sc, z in ((1.22, -0.0155), (1.20, -0.0196), (1.02, -0.0202), (0.96, -0.0197)):
        row = []
        for ox, oy in prox_pts:
            x = ox * sc
            y = prox_cy + (oy - prox_cy) * sc
            row.append(bm_pb.verts.new((x, y, z)))
        pb_rows.append(row)
    for a, b in zip(pb_rows, pb_rows[1:]):
        for k in range(pm):
            j = (k + 1) % pm
            bm_pb.faces.new((a[j], a[k], b[k], b[j]))
    add("prox-bezel", bm_pb, "q3-interface-plastic", hard=40)

    bm_pr = bmesh.new()
    pr_rows = []
    for sc, z in ((0.98, -0.0190), (0.95, -0.0200), (0.55, -0.0203)):
        row = []
        for ox, oy in prox_pts:
            x = ox * sc
            y = prox_cy + (oy - prox_cy) * sc
            row.append(bm_pr.verts.new((x, y, z)))
        pr_rows.append(row)
    ctr = bm_pr.verts.new((0.0, prox_cy, -0.0204))
    for a, b in zip(pr_rows, pr_rows[1:]):
        for k in range(pm):
            j = (k + 1) % pm
            bm_pr.faces.new((a[j], a[k], b[k], b[j]))
    for k in range(pm):
        j = (k + 1) % pm
        bm_pr.faces.new((pr_rows[-1][j], pr_rows[-1][k], ctr))
    add("prox-sensor", bm_pr, "q3-pod-glass", hard=55)


# ============================================================================
# 6. ARTICULATED WHITE SPEAKER ARMS + TEXTILE WRAP + SURFACE-FLUSH HARDWARE
# ============================================================================
def build_side_arms_and_hardware(perim_outer):
    for side in (-1, 1):
        # 6a. Solid sculpted white pivot hinge boss connecting arm smoothly into visor temple
        add(
            f"arm-hinge-{side}",
            cyl_bm(0.0102, 0.017, 22),
            "q3-white",
            at(side * 0.0885, VISOR_Y + 0.001, -0.001, ry=side * 90),
            hard=42,
        )

        # 6b. Sleek tapered rounded-stadium rigid matte-white side speaker arm
        arm_len = 0.106
        arm_h_front = 0.0300
        arm_h_back = 0.0256
        arm_thick = 0.0076
        arm_pitch = 6.2
        arm_cx = side * 0.0958
        arm_cy = VISOR_Y + 0.0052
        arm_cz = -0.039

        arm_outline_yz = []
        r_f = arm_h_front * 0.5
        r_b = arm_h_back * 0.5
        z_f = arm_len * 0.5 - r_f
        z_b = -arm_len * 0.5 + r_b
        n_f, n_line, n_b = 12, 7, 12
        for k in range(n_f):
            a = -math.pi * 0.5 + math.pi * (k / n_f)
            arm_outline_yz.append((z_f + r_f * math.cos(a), r_f * math.sin(a)))
        for k in range(n_line):
            f = k / n_line
            arm_outline_yz.append((z_f + (z_b - z_f) * f, r_f + (r_b - r_f) * f))
        for k in range(n_b):
            a = math.pi * 0.5 + math.pi * (k / n_b)
            arm_outline_yz.append((z_b + r_b * math.cos(a), r_b * math.sin(a)))
        for k in range(n_line):
            f = k / n_line
            arm_outline_yz.append((z_b + (z_f - z_b) * f, -r_b + (-r_f + r_b) * f))
        am = len(arm_outline_yz)

        bm_arm = bmesh.new()
        arm_rows = []
        arm_x_spec = [
            (0.60, -arm_thick * 0.50),
            (0.92, -arm_thick * 0.48),
            (0.99, -arm_thick * 0.24),
            (1.00, +arm_thick * 0.06),
            (0.98, +arm_thick * 0.34),
            (0.91, +arm_thick * 0.48),
            (0.60, +arm_thick * 0.53),
        ]
        for sc, xl in arm_x_spec:
            row = []
            for pz, py in arm_outline_yz:
                bow = -0.0020 * ((pz / (arm_len * 0.5)) ** 2)
                x = side * (xl + bow)
                row.append(bm_arm.verts.new((x, py * sc, pz * sc)))
            arm_rows.append(row)
        c_in = bm_arm.verts.new((-side * arm_thick * 0.50, 0.0, 0.0))
        c_out = bm_arm.verts.new((+side * arm_thick * 0.55, 0.0, 0.0))
        for a, b in zip(arm_rows, arm_rows[1:]):
            for k in range(am):
                j = (k + 1) % am
                if side > 0:
                    bm_arm.faces.new((a[k], a[j], b[j], b[k]))
                else:
                    bm_arm.faces.new((a[j], a[k], b[k], b[j]))
        for k in range(am):
            j = (k + 1) % am
            if side > 0:
                bm_arm.faces.new((arm_rows[0][j], arm_rows[0][k], c_in))
                bm_arm.faces.new((arm_rows[-1][k], arm_rows[-1][j], c_out))
            else:
                bm_arm.faces.new((arm_rows[0][k], arm_rows[0][j], c_in))
                bm_arm.faces.new((arm_rows[-1][j], arm_rows[-1][k], c_out))

        arm_xform = at(arm_cx, arm_cy, arm_cz, rx=arm_pitch, ry=-side * 1.4)
        add(f"side-arm-{side}", bm_arm, "q3-white", arm_xform, hard=48)

        # 6c. Signature woven textile outer wrap sleeve on outer face of each rigid arm
        bm_wrap = bmesh.new()
        w_rows = []
        for sc, xl in ((0.94, +arm_thick * 0.39), (0.91, +arm_thick * 0.51), (0.58, +arm_thick * 0.56)):
            row = []
            for pz, py in arm_outline_yz:
                bow = -0.0020 * ((pz / (arm_len * 0.5)) ** 2)
                row.append(bm_wrap.verts.new((side * (xl + bow), py * sc, pz * sc)))
            w_rows.append(row)
        wc = bm_wrap.verts.new((side * (arm_thick * 0.58), 0.0, 0.0))
        for a, b in zip(w_rows, w_rows[1:]):
            for k in range(am):
                j = (k + 1) % am
                if side > 0:
                    bm_wrap.faces.new((a[k], a[j], b[j], b[k]))
                else:
                    bm_wrap.faces.new((a[j], a[k], b[k], b[j]))
        for k in range(am):
            j = (k + 1) % am
            if side > 0:
                bm_wrap.faces.new((w_rows[-1][k], w_rows[-1][j], wc))
            else:
                bm_wrap.faces.new((w_rows[-1][j], w_rows[-1][k], wc))
        add(f"side-arm-weave-{side}", bm_wrap, "q3-strap", arm_xform, hard=55, uv_scale=68.0)

        # 6d. Recessed acoustic speaker slots on inner and upper faces of each arm
        add(
            f"speaker-slot-inner-{side}",
            box_bm(0.0018, 0.0026, 0.0160, 0.0007, 2),
            "q3-interior",
            arm_xform @ at(-side * (arm_thick * 0.48), 0.0055, -0.004),
            hard=35,
        )
        add(
            f"speaker-slot-top-{side}",
            box_bm(0.0022, 0.0015, 0.0150, 0.0005, 2),
            "q3-interior",
            arm_xform @ at(0.0, 0.0134, -0.004),
            hard=35,
        )

        # 6e. Flush ports centered in the front rounded pivot end of each side arm:
        port_local_z = z_f + 0.001
        bow_f = -0.0020 * ((port_local_z / (arm_len * 0.5)) ** 2)
        if side > 0:
            # Flush oval USB-C bezel + metal shell + dark cavity + center tongue
            x_surf = arm_thick * 0.52 + bow_f
            add(
                "usbc-surround",
                box_bm(0.0010, 0.0110, 0.0058, 0.0016, 2),
                "q3-white",
                arm_xform @ at(x_surf, 0.0, port_local_z),
                hard=40,
            )
            add(
                "usbc-rim",
                box_bm(0.0010, 0.0086, 0.0034, 0.0010, 2),
                "q3-silver",
                arm_xform @ at(x_surf + 0.00025, 0.0, port_local_z),
                hard=35,
            )
            add(
                "usbc-bore",
                box_bm(0.0012, 0.0072, 0.0022, 0.0006, 2),
                "q3-interior",
                arm_xform @ at(x_surf + 0.00032, 0.0, port_local_z),
                hard=35,
            )
            add(
                "usbc-tongue",
                box_bm(0.0010, 0.0050, 0.0007, 0.0002, 1),
                "q3-silver",
                arm_xform @ at(x_surf + 0.00022, 0.0, port_local_z),
                hard=35,
            )
        else:
            x_surf = -(arm_thick * 0.51 + bow_f)
            add(
                "jack-ring",
                lathe_z([(0.0032, 0.0), (0.0032, 0.0008), (0.0019, 0.0009), (0.0019, 0.0)], 20),
                "q3-seam",
                arm_xform @ at(x_surf, 0.0, port_local_z, ry=-90),
                hard=35,
            )
            add(
                "jack-bore",
                cyl_bm(0.0018, 0.0010, 18),
                "q3-interior",
                arm_xform @ at(x_surf - 0.0001, 0.0, port_local_z, ry=-90),
                hard=35,
            )

    # Helper: exact surface point + outward normal on the curved white outer collar!
    m = len(perim_outer)

    def collar_frame(idx, zmix):
        i_prev = (idx - 1) % m
        i_next = (idx + 1) % m
        p = collar_surface_pos(*perim_outer[idx], zmix)
        t_perim = (
            collar_surface_pos(*perim_outer[i_next], zmix)
            - collar_surface_pos(*perim_outer[i_prev], zmix)
        ).normalized()
        t_z = (
            collar_surface_pos(*perim_outer[idx], clamp(zmix + 0.04, 0.0, 1.0))
            - collar_surface_pos(*perim_outer[idx], clamp(zmix - 0.04, 0.0, 1.0))
        ).normalized()
        # Outward normal of the white collar (ensure pointing away from visor center)
        n = t_z.cross(t_perim).normalized()
        if n.dot(Vector((p.x, p.y - VISOR_Y, 0.0))) < 0:
            n = -n
        # Re-orthogonalize basis (local +Z = outward normal, +X = along perimeter, +Y = along collar Z)
        u = (t_perim - n * n.dot(t_perim)).normalized()
        v = n.cross(u).normalized()
        mat = Matrix((
            (u.x, v.x, n.x, p.x),
            (u.y, v.y, n.y, p.y),
            (u.z, v.z, n.z, p.z),
            (0.0, 0.0, 0.0, 1.0),
        ))
        return mat, n

    # 6f. Two flush-recessed angled bottom-corner SLAM tracking cameras on lower collar chamfer!
    # Find perimeter indices closest to bottom-right (-X, ~-44 deg) and bottom-left (+X, ~-44 deg)
    for side in (-1, 1):
        target_pt = (side * 0.077, 0.0145)
        best_idx = min(
            range(m),
            key=lambda i: (perim_outer[i][0] - target_pt[0]) ** 2 + (perim_outer[i][1] - target_pt[1]) ** 2,
        )
        cmat, _ = collar_frame(best_idx, 0.30)
        # Flush-recessed camera ring & glossy glass seated right into the curved white collar (zero wart!)
        add(
            f"slam-cam-ring-{side}",
            lathe_z([(0.0038, -0.0010), (0.0038, 0.00028), (0.0027, 0.00034), (0.0027, -0.0010)], 20),
            "q3-pod-bezel",
            cmat,
            hard=35,
        )
        add(
            f"slam-cam-glass-{side}",
            cyl_bm(0.0026, 0.0006, 18),
            "q3-lens-glass",
            cmat @ at(0.0, 0.0, 0.00005),
            hard=50,
        )

    # 6g. Wearer's LEFT (+X) flush oval Power Button + tiny Status LED seated directly INTO collar surface!
    # Embedded slightly below tangent so zero corners ever poke past the curved silhouette!
    pwr_idx = min(
        range(m),
        key=lambda i: (perim_outer[i][0] - 0.090) ** 2 + (perim_outer[i][1] - 0.032) ** 2,
    )
    pwr_mat, _ = collar_frame(pwr_idx, 0.44)
    add("power-btn-seam", box_bm(0.0056, 0.0086, 0.0010, 0.0014, 2), "q3-seam", pwr_mat @ at(0, 0, -0.00050), hard=40)
    add("power-btn", box_bm(0.0048, 0.0078, 0.0012, 0.0012, 2), "q3-white", pwr_mat @ at(0, 0, -0.00028), hard=40)

    led_idx = min(
        range(m),
        key=lambda i: (perim_outer[i][0] - 0.091) ** 2 + (perim_outer[i][1] - 0.041) ** 2,
    )
    led_mat, _ = collar_frame(led_idx, 0.34)
    add("status-led", cyl_bm(0.00095, 0.0006, 12), "q3-led", led_mat @ at(0, 0, -0.00018), hard=40)

    # 6h. Underside hardware:
    #   Wearer's LEFT (+X bottom): knurled IPD adjustment thumbwheel inside recessed slot
    #   Wearer's RIGHT (-X bottom): flush matte-white volume rocker + 3 charging dock pins
    add("ipd-slot", box_bm(0.017, 0.0020, 0.0062, 0.0008, 2), "q3-seam", at(+0.043, 0.0028, 0.022), hard=35)
    bm_ipd = bmesh.new()
    n_teeth = 20
    r_in, r_out = 0.0052, 0.0059
    w_ipd = 0.0040
    top_v, bot_v = [], []
    for k in range(n_teeth * 2):
        a = k * math.tau / (n_teeth * 2)
        r = r_out if (k % 2 == 0) else r_in
        top_v.append(bm_ipd.verts.new((r * math.cos(a), r * math.sin(a), +w_ipd * 0.5)))
        bot_v.append(bm_ipd.verts.new((r * math.cos(a), r * math.sin(a), -w_ipd * 0.5)))
    nt = len(top_v)
    for k in range(nt):
        j = (k + 1) % nt
        bm_ipd.faces.new((bot_v[k], bot_v[j], top_v[j], top_v[k]))
    bm_ipd.faces.new(bot_v[::-1])
    bm_ipd.faces.new(top_v)
    add("ipd-wheel", bm_ipd, "q3-interface-plastic", at(+0.043, 0.0060, 0.022), hard=30)

    add("volume-rocker-seam", box_bm(0.024, 0.0016, 0.0062, 0.0011, 2), "q3-seam", at(-0.040, 0.0026, 0.022), hard=35)
    add("volume-rocker", box_bm(0.0225, 0.0024, 0.0050, 0.0011, 2), "q3-white", at(-0.040, 0.0020, 0.022), hard=40)

    for i, dx in enumerate((-0.0062, 0.0, +0.0062)):
        add(f"dock-pin-{i}", cyl_bm(0.0010, 0.0008, 12), "q3-silver", at(-0.014 + dx, 0.0028, 0.016, rx=90), hard=40)

    # 6i. Top-center recessed brushed-metal strap anchor bar above forehead
    add("top-anchor-recess", box_bm(0.031, 0.0034, 0.012, 0.0012, 2), "q3-interface-plastic", at(0.0, VISOR_Y + 0.0472, 0.0075), hard=40)
    add("top-anchor-bar", box_bm(0.028, 0.0022, 0.0042, 0.0008, 2), "q3-silver", at(0.0, VISOR_Y + 0.0490, 0.0092), hard=40)


# ============================================================================
# 7. HEAD-TANGENT WOVEN OFF-WHITE Y-HEADSTRAP + DUAL WHITE SLIDING BUCKLES
# ============================================================================
def build_y_headstrap():
    # Head-sphere center used to align EVERY strap ribbon smoothly tangent to the skull
    # (guarantees zero ribbon twisting or awkward edge pinching anywhere on the Y-strap!)
    head_ctr = (0.0, 0.056, -0.096)

    # 7a. Continuous horizontal rear cradle band exiting cleanly FROM INSIDE each rigid side arm
    # (slightly narrower at 21.8 mm than the arm's 25.6 mm rear paddle -> clean recessed slot fit!)
    rear_band_ctrl = [
        (-0.0942, 0.0608, -0.084),
        (-0.0928, 0.0612, -0.116),
        (-0.0825, 0.0602, -0.152),
        (-0.0610, 0.0580, -0.180),
        (-0.0335, 0.0558, -0.196),
        (0.0000, 0.0548, -0.201),
        (+0.0335, 0.0558, -0.196),
        (+0.0610, 0.0580, -0.180),
        (+0.0825, 0.0602, -0.152),
        (+0.0928, 0.0612, -0.116),
        (+0.0942, 0.0608, -0.084),
    ]
    rear_pts = catmull_rom(rear_band_ctrl, 32)
    sweep_head_ribbon(
        "strap-rear-band",
        rear_pts,
        0.0220,
        0.0024,
        "q3-strap",
        up_hint=(0, 1, 0),
        hard=58,
    )

    # Overlapping double-layer adjustment weave across rear center (passes through both white sliders)
    overlap_ctrl = [
        (-0.0540, 0.0576, -0.1852),
        (-0.0315, 0.0560, -0.1982),
        (0.0000, 0.0550, -0.2032),
        (+0.0315, 0.0560, -0.1982),
        (+0.0540, 0.0576, -0.1852),
    ]
    overlap_pts = catmull_rom(overlap_ctrl, 14)
    sweep_head_ribbon(
        "strap-rear-overlap",
        overlap_pts,
        0.0216,
        0.0020,
        "q3-strap",
        up_hint=(0, 1, 0),
        hard=58,
    )

    # Dual sleek molded matte-WHITE sliding adjustment buckles on the rear band (Meta_Quest_3_back_View.jpg!)
    for side in (-1, 1):
        bx = side * 0.0335
        by = 0.0560
        bz = -0.1966
        yaw = -side * 22.0
        bm_bk = bmesh.new()
        bk_out = sample_rounded_rect_ccw(0.0080, 0.0262, 0.0020, 4, 6, cx=0.0, cy=0.0)
        bkm = len(bk_out)
        bk_rows = []
        for lx, sc in ((-0.0052, 0.94), (-0.0040, 1.00), (+0.0040, 1.00), (+0.0052, 0.94)):
            row = [bm_bk.verts.new((lx, oy * sc, oz * sc)) for oz, oy in bk_out]
            bk_rows.append(row)
        bk_in = sample_rounded_rect_ccw(0.0050, 0.0224, 0.0012, 4, 6, cx=0.0, cy=0.0)
        in_l = [bm_bk.verts.new((-0.0052, oy, oz)) for oz, oy in bk_in]
        in_r = [bm_bk.verts.new((+0.0052, oy, oz)) for oz, oy in bk_in]
        for a, b in zip(bk_rows, bk_rows[1:]):
            for k in range(bkm):
                j = (k + 1) % bkm
                bm_bk.faces.new((a[k], a[j], b[j], b[k]))
        for k in range(bkm):
            j = (k + 1) % bkm
            bm_bk.faces.new((in_l[j], in_l[k], bk_rows[0][k], bk_rows[0][j]))
            bm_bk.faces.new((bk_rows[-1][j], bk_rows[-1][k], in_r[k], in_r[j]))
            bm_bk.faces.new((in_l[k], in_l[j], in_r[j], in_r[k]))
        add(f"strap-buckle-{side}", bm_bk, "q3-white", at(bx, by, bz, ry=yaw), hard=42)

    # 7b. Wide top center woven strap arching gracefully over the head (crest ~0.136 m < 0.15 m!)
    top_ctrl = [
        (0.0, VISOR_Y + 0.0488, +0.0092),
        (0.0, VISOR_Y + 0.0680, -0.0140),
        (0.0, VISOR_Y + 0.0840, -0.0550),
        (0.0, VISOR_Y + 0.0848, -0.1000),
        (0.0, VISOR_Y + 0.0740, -0.1420),
        (0.0, VISOR_Y + 0.0620, -0.1650),
    ]
    top_pts = catmull_rom(top_ctrl, 20)
    sweep_head_ribbon(
        "strap-top",
        top_pts,
        0.0245,
        0.0024,
        "q3-strap",
        up_hint=(1, 0, 0),
        hard=58,
    )

    # Neat folded Velcro return tab on the front rise of the top strap
    velcro_ctrl = [
        (0.0, VISOR_Y + 0.0504, +0.0066),
        (0.0, VISOR_Y + 0.0655, -0.0155),
        (0.0, VISOR_Y + 0.0762, -0.0340),
    ]
    velcro_pts = catmull_rom(velcro_ctrl, 8)
    sweep_head_ribbon(
        "strap-top-velcro",
        velcro_pts,
        0.0238,
        0.0019,
        "q3-strap",
        up_hint=(1, 0, 0),
        hard=58,
    )

    # Sleek low-profile molded rear Y-crown split collar (subtle & organic, matching Meta_Quest_3_-_1.jpg!)
    add(
        "strap-y-crown",
        box_bm(0.028, 0.0052, 0.0135, 0.0020, 2),
        "q3-white",
        at(0.0, VISOR_Y + 0.0620, -0.1650, rx=-36),
        hard=45,
    )

    # 7c. Smooth Head-Tangent Inverted-Y Twin Rear Branches (ZERO twist, ZERO chunky blocks!)
    for side in (-1, 1):
        branch_ctrl = [
            (side * 0.0060, VISOR_Y + 0.0615, -0.1655),
            (side * 0.0265, VISOR_Y + 0.0510, -0.1750),
            (side * 0.0475, VISOR_Y + 0.0335, -0.1810),
            (side * 0.0595, VISOR_Y + 0.0155, -0.1812),
            (side * 0.0615, VISOR_Y + 0.0072, -0.1794),
        ]
        b_pts = catmull_rom(branch_ctrl, 14)
        b_widths = [0.0155 + 0.0022 * (k / (len(b_pts) - 1)) for k in range(len(b_pts))]
        sweep_head_ribbon(
            f"strap-y-branch-{side}",
            b_pts,
            b_widths,
            0.0022,
            "q3-strap",
            head_center=head_ctr,
            hard=58,
        )


# ============================================================================
# BUILD ALL PARTS
# ============================================================================
build_visor_faceplate()
perim_outer = build_visor_collar_and_groove()
build_front_sensor_pills()
build_meta_logo()
build_facial_interface_and_interior(perim_outer)
build_pancake_lenses()
build_side_arms_and_hardware(perim_outer)
build_y_headstrap()


# ============================================================================
# JOIN, GROUND FLUSH AT Y=0, TRANSFORM TO BLENDER Z-UP
# ============================================================================
bpy.context.view_layer.update()
bpy.ops.object.select_all(action="DESELECT")
for obj in parts:
    obj.select_set(True)
bpy.context.view_layer.objects.active = parts[0]
bpy.ops.object.join()
quest3 = bpy.context.view_layer.objects.active
quest3.name = "quest3"
quest3.data.name = "quest3"

min_y = min(v.co.y for v in quest3.data.vertices)
for v in quest3.data.vertices:
    v.co.y -= min_y

xs = [v.co.x for v in quest3.data.vertices]
ys = [v.co.y for v in quest3.data.vertices]
zs = [v.co.z for v in quest3.data.vertices]
print(
    f"[quest3] Three.js Y-up bounds (m): "
    f"X=[{min(xs):.4f}, {max(xs):.4f}] (W={max(xs)-min(xs):.4f}), "
    f"Y=[{min(ys):.4f}, {max(ys):.4f}] (H={max(ys)-min(ys):.4f}), "
    f"Z=[{min(zs):.4f}, {max(zs):.4f}] (D={max(zs)-min(zs):.4f})"
)

quest3.data.transform(TO_BLENDER)
quest3.data.update()


# ============================================================================
# BAKE CPU CYCLES AMBIENT OCCLUSION INTO COLOR_0 (vertex colors)
# ============================================================================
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
    value = round(0.46 + 0.54 * min(1.0, value), 3)
    for i in corners:
        colors[i].color = (value, value, value, 1.0)


# ============================================================================
# STUDIO 6-ANGLE CPU CYCLES QA RENDERS (1024x1024)
# ============================================================================
if preview_dir:
    os.makedirs(preview_dir, exist_ok=True)
    fmat = bpy.data.materials.new("studio-floor")
    fnt = ensure_node_tree(fmat)
    fbsdf = fnt.nodes.get("Principled BSDF")
    fbsdf.inputs["Base Color"].default_value = (*srgb(0xB2BAC4), 1.0)
    fbsdf.inputs["Roughness"].default_value = 0.88
    floor_mesh.materials.append(fmat)

    # Controlled contrast studio world (rich product-photo separation for both white shell & black glass!)
    wnt = ensure_node_tree(scene.world)
    bg = wnt.nodes["Background"]
    bg.inputs["Color"].default_value = (*srgb(0x9BA4B0), 1.0)
    bg.inputs["Strength"].default_value = 0.36

    def add_area(name, loc, target, energy, size, color=(1.0, 1.0, 1.0)):
        ldata = bpy.data.lights.new(name, type="AREA")
        ldata.energy = energy
        ldata.shape = "RECTANGLE"
        ldata.size = size[0]
        ldata.size_y = size[1]
        ldata.color = color
        lobj = bpy.data.objects.new(name, ldata)
        lobj.location = loc
        lobj.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
        scene.collection.objects.link(lobj)
        return lobj

    # Crisp product-photography softbox rig
    add_area("key-light", (-0.52, -0.60, 0.72), (0.0, 0.04, 0.05), 40.0, (0.55, 0.38), (1.0, 0.99, 0.97))
    add_area("fill-light", (0.68, -0.40, 0.44), (0.0, 0.04, 0.05), 16.0, (0.70, 0.50), (0.94, 0.97, 1.0))
    add_area("rim-light", (0.12, 0.62, 0.64), (0.0, 0.04, 0.05), 22.0, (0.70, 0.35), (0.97, 0.99, 1.0))
    lens_fill = add_area(
        "lens-fill", (0.18, 0.46, 0.34), (0.0, 0.01, 0.05), 0.0, (0.26, 0.16), (0.85, 0.92, 1.0)
    )

    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"
    scene.view_settings.exposure = 0.05

    cam_data = bpy.data.cameras.new("qa-cam")
    cam_data.clip_start = 0.005
    cam_obj = bpy.data.objects.new("qa-cam", cam_data)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    scene.cycles.samples = 48
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.image_settings.file_format = "PNG"

    # Blender Z-up: front visor faces -Y, pancake lenses & strap face +Y, up is +Z!
    qa_views = (
        ("01-front.png", (0.00, -0.37, 0.060), (0.00, 0.00, 0.054), 36, 0.0),
        ("02-front34.png", (0.25, -0.32, 0.132), (0.00, 0.058, 0.056), 38, 0.0),
        ("03-side.png", (0.46, 0.078, 0.070), (0.00, 0.078, 0.062), 38, 0.0),
        ("04-top.png", (0.00, 0.075, 0.46), (0.00, 0.075, 0.050), 38, 0.0),
        ("05-back.png", (0.18, 0.45, 0.135), (0.00, 0.068, 0.060), 38, 9.0),
        # Close-up hero interior view cleanly over rear strap looking straight
        # into the contoured dark cushion, open nose cutout, dual pancake lenses & prox sensor!
        ("06-inside-lenses.png", (0.00, 0.185, 0.098), (0.00, 0.008, 0.044), 56, 13.0),
    )
    for fname, pos, target, fov, l_energy in qa_views:
        lens_fill.data.energy = l_energy
        cam_obj.location = pos
        if fname == "04-top.png":
            cam_obj.rotation_euler = (0.0, 0.0, 0.0)
        else:
            cam_obj.rotation_euler = (Vector(target) - Vector(pos)).to_track_quat("-Z", "Y").to_euler()
        cam_data.angle = math.radians(fov)
        scene.render.filepath = os.path.join(preview_dir, fname)
        bpy.ops.render.render(write_still=True)


# ============================================================================
# EXPORT CLEAN GLB (ONLY THE QUEST 3 MESH)
# ============================================================================
bpy.ops.object.select_all(action="DESELECT")
quest3.select_set(True)
triangles = sum(len(p.vertices) - 2 for p in quest3.data.polygons)
corners = [quest3.matrix_world @ Vector(c) for c in quest3.bound_box]
bounds_b = [(round(min(c[i] for c in corners), 4), round(max(c[i] for c in corners), 4)) for i in range(3)]
print(
    f"[quest3] {triangles} triangles, {len(quest3.data.vertices)} verts, "
    f"blender x {bounds_b[0]}, y {bounds_b[1]}, z {bounds_b[2]}"
)
print(f"[quest3] materials ({len(quest3.data.materials)}): {[m.name for m in quest3.data.materials]}")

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
size_kb = os.path.getsize(out_path) / 1024.0
print(f"[quest3] wrote {out_path} ({size_kb:.1f} KB)")
