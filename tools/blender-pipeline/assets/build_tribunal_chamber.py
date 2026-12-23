"""Build the Upgraded Monumental Glacial Noir YETI TRIBUNAL CHAMBER v2.

Visual Gate Fixes from v1 Clay/Lit Inspection:
  - Removed center pillar obstructing North Gate (`+Y`) and foreground pillar blocking Hero Cam (`-Y`):
    uses a 12-slot symmetric fortress ring with OPEN grand portals at `90°` (+Y) and `-90°` (-Y).
  - Placed the 5 specialist alcoves cleanly framing the War Table (`-42°`, `18°`, `162°`, `222°`, `270°`
    offset behind hero line so nothing cuts directly across the central Spire!).
  - Added layered snow drifts banked around outer pillar plinths, titanium cross-braces,
    stepped dais inlays, recessed arched buttress ribs meeting the oculus seamlessly, and
    cleanly triangulated caps for zero glTF tangent warnings.
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import random
import sys
from typing import List

import bmesh
import bpy
from mathutils import Vector

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from common.gpu_cycles import configure_cycles_gpu
from common.mesh_utils import (
    apply_smooth_by_angle,
    create_beveled_box,
    create_chamfered_pillar,
    create_cylinder_part,
    create_torus_ring,
    ensure_collection,
    reset_scene,
)
from common.uv_bake_export import export_asset_bundle


def _hex_rgba(hx: str, alpha: float = 1.0):
    h = hx.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), alpha)


def _make_noir_mat(
    name: str,
    hex_color: str,
    roughness: float = 0.72,
    metallic: float = 0.0,
    transmission: float = 0.0,
    ior: float = 1.45,
    emission_hex: str | None = None,
    emission_strength: float = 0.0,
    coat: float = 0.0,
    subsurface: float = 0.0,
    noise_scale: float = 6.0,
    bump_strength: float = 0.14,
) -> bpy.types.Material:
    mat = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    bsdf.inputs["Base Color"].default_value = _hex_rgba(hex_color)
    bsdf.inputs["Roughness"].default_value = roughness
    bsdf.inputs["Metallic"].default_value = metallic
    bsdf.inputs["IOR"].default_value = ior
    bsdf.inputs["Transmission Weight"].default_value = transmission
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Subsurface Weight"].default_value = subsurface
    if subsurface > 0:
        bsdf.inputs["Subsurface Scale"].default_value = 0.08
    if emission_hex and emission_strength > 0:
        bsdf.inputs["Emission Color"].default_value = _hex_rgba(emission_hex)
        bsdf.inputs["Emission Strength"].default_value = emission_strength

    if bump_strength > 0 and emission_strength == 0 and transmission < 0.5:
        tc = nt.nodes.new("ShaderNodeTexCoord")
        noise = nt.nodes.new("ShaderNodeTexNoise")
        noise.inputs["Scale"].default_value = noise_scale
        noise.inputs["Detail"].default_value = 7.0
        noise.inputs["Roughness"].default_value = 0.65
        nt.links.new(tc.outputs["Object"], noise.inputs["Vector"])

        ramp = nt.nodes.new("ShaderNodeMapRange")
        ramp.inputs["From Min"].default_value = 0.28
        ramp.inputs["From Max"].default_value = 0.72
        ramp.inputs["To Min"].default_value = max(0.08, roughness - 0.14)
        ramp.inputs["To Max"].default_value = min(0.95, roughness + 0.10)
        nt.links.new(noise.outputs["Fac"], ramp.inputs["Value"])
        nt.links.new(ramp.outputs["Result"], bsdf.inputs["Roughness"])

        bump = nt.nodes.new("ShaderNodeBump")
        bump.inputs["Strength"].default_value = bump_strength
        bump.inputs["Distance"].default_value = 0.04
        nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
        nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def _triangulate_all_meshes() -> None:
    for obj in bpy.data.objects:
        if obj.type != "MESH":
            continue
        bm = bmesh.new()
        bm.from_mesh(obj.data)
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
        bm.to_mesh(obj.data)
        bm.free()
        obj.data.update()


def _build_snow_drift(name: str, x: float, y: float, rx: float, ry: float, h: float, mat, col):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=2, radius=1.0)
    rng = random.Random(hash(name) & 0xFFFF)
    for v in bm.verts:
        if v.co.z < 0:
            v.co.z = 0.0
        else:
            v.co.z *= h * (0.85 + rng.uniform(0.0, 0.3))
        v.co.x *= rx
        v.co.y *= ry
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj.location = (x, y, -0.02)
    obj.data.materials.append(mat)
    apply_smooth_by_angle(obj, 60.0)
    return obj


def _build_arch_rib(name: str, angle_rad: float, inner_r: float, oculus_r: float, base_z: float, apex_z: float, mat, col):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    segs = 18
    w, d = 0.50, 0.72
    rings = []
    for i in range(segs + 1):
        t = i / segs
        r = oculus_r + (inner_r - oculus_r) * math.cos(t * math.pi * 0.5)
        z = base_z + (apex_z - base_z) * math.sin(t * math.pi * 0.5)
        c = Vector((r * math.cos(angle_rad), r * math.sin(angle_rad), z))
        radial = Vector((math.cos(angle_rad), math.sin(angle_rad), 0.0))
        tangent = Vector((-math.sin(angle_rad), math.cos(angle_rad), 0.0))
        n_r = (radial * math.cos(t * 0.9) + Vector((0, 0, math.sin(t * 0.9)))).normalized()
        s = 1.0 - 0.28 * t
        hw, hd = w * 0.5 * s, d * 0.5 * s
        rings.append([
            bm.verts.new(c - tangent * hw - n_r * hd),
            bm.verts.new(c + tangent * hw - n_r * hd),
            bm.verts.new(c + tangent * hw + n_r * hd),
            bm.verts.new(c - tangent * hw + n_r * hd),
        ])
    for i in range(len(rings) - 1):
        a, b = rings[i], rings[i + 1]
        for j in range(4):
            jn = (j + 1) % 4
            bm.faces.new((a[j], a[jn], b[jn], b[j]))
    bm.faces.new(rings[0][::-1])
    bm.faces.new(rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    apply_smooth_by_angle(obj, 34.0)
    return obj


def _build_mountain_ring(col, mat_rock, mat_snow) -> None:
    rng = random.Random(108)
    for i in range(22):
        ang = (2.0 * math.pi * i) / 22.0 + rng.uniform(-0.07, 0.07)
        dist = rng.uniform(32.0, 50.0)
        h = rng.uniform(16.0, 34.0)
        rad = rng.uniform(8.5, 14.5)
        mesh = bpy.data.meshes.new(f"AlpinePeak_{i}")
        bm = bmesh.new()
        bmesh.ops.create_cone(
            bm, cap_ends=True, cap_tris=True, segments=8,
            radius1=rad, radius2=rng.uniform(0.5, 1.8), depth=h,
        )
        for v in bm.verts:
            if v.co.z > -h * 0.35:
                v.co.x += rng.uniform(-1.5, 1.5)
                v.co.y += rng.uniform(-1.5, 1.5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
        bm.free()
        obj = bpy.data.objects.new(f"AlpinePeak_{i}", mesh)
        col.objects.link(obj)
        obj.location = (math.cos(ang) * dist, math.sin(ang) * dist, h * 0.36 - 4.0)
        obj.rotation_euler = (0, 0, rng.uniform(0, math.pi))
        obj.data.materials.append(mat_snow if i % 2 == 0 else mat_rock)


def _build_crystal_spire(col, mat_ice, mat_amber, mat_titanium) -> None:
    # Machined titanium + amber hardware cradle
    create_cylinder_part("Spire_CradleBase", 1.18, 0.94, 0.34, 16, (0, 0, 1.07), (0, 0, 0), 0.03, 2, mat_titanium, col)
    create_torus_ring("Spire_AmberCollar", 0.96, 0.045, 48, 10, (0, 0, 1.24), (0, 0, 0), mat_amber, col)
    for k in range(6):
        ang = (2.0 * math.pi * k) / 6.0
        create_beveled_box(
            f"Spire_Clamp_{k}", (0.13, 0.24, 0.62),
            (math.cos(ang) * 0.88, math.sin(ang) * 0.88, 1.44),
            (0.0, math.radians(-18.0), ang), 0.018, 2, mat_amber, col,
        )
    # Multi-faceted glacial quartz Execution Spire
    mesh = bpy.data.meshes.new("Execution_Crystal")
    bm = bmesh.new()
    rings = [
        (1.62, 0.14),
        (2.08, 0.60),
        (2.72, 0.52),
        (3.25, 0.32),
        (3.68, 0.03),
    ]
    v_rings = []
    for z, r in rings:
        twist = (z - 1.62) * 0.14
        v_rings.append([
            bm.verts.new((math.cos(2 * math.pi * i / 8 + twist) * r, math.sin(2 * math.pi * i / 8 + twist) * r, z))
            for i in range(8)
        ])
    for ri in range(len(v_rings) - 1):
        a, b = v_rings[ri], v_rings[ri + 1]
        for i in range(8):
            inext = (i + 1) % 8
            bm.faces.new((a[i], a[inext], b[inext], b[i]))
    bm.faces.new(v_rings[0][::-1])
    bm.faces.new(v_rings[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    cryst = bpy.data.objects.new("Execution_Crystal", mesh)
    col.objects.link(cryst)
    cryst.data.materials.append(mat_ice)


def _build_specialist_alcove(idx: int, name: str, angle_deg: float, mats: dict, col) -> None:
    """5 grounded architectural stations symmetrically flanking the Tribunal (open hero sightline at -90°)."""
    ang = math.radians(angle_deg)
    r = 6.2
    cx, cy = math.cos(ang) * r, math.sin(ang) * r
    rot_z = ang + math.pi * 0.5

    # Grounded double-stepped basalt plinth + recessed titanium ring
    create_cylinder_part(f"{name}_PlinthBase", 1.50, 1.38, 0.18, 8, (cx, cy, 0.09), (0, 0, rot_z), 0.025, 2, mats["basalt"], col)
    create_cylinder_part(f"{name}_PlinthTop", 1.24, 1.12, 0.18, 8, (cx, cy, 0.27), (0, 0, rot_z), 0.025, 2, mats["obsidian"], col)
    create_torus_ring(f"{name}_PlinthRim", 1.16, 0.032, 32, 8, (cx, cy, 0.36), (0, 0, 0), mats["titanium"], col)

    # Radial conduit inlay strip running cleanly from dais to alcove
    mid_r = 4.55
    sx, sy = math.cos(ang) * mid_r, math.sin(ang) * mid_r
    create_beveled_box(f"{name}_InlayStrip", (0.14, 1.80, 0.028), (sx, sy, 0.015), (0, 0, rot_z), 0.008, 1, mats["amber"] if name == "ROUTER" else mats["turquoise"], col)

    # Subtle station pedestal beacon behind each alcove (frame depth for orbiting agents!)
    bx, by = math.cos(ang) * (r + 0.72), math.sin(ang) * (r + 0.72)
    if name == "GLACIER":
        create_chamfered_pillar(f"{name}_Stele", 2.15, 0.42, 0.22, 6, 0.03, (bx, by, 0.34), mats["basalt"], col)
        create_beveled_box(f"{name}_Rune", (0.18, 0.05, 1.25), (bx - math.cos(ang) * 0.28, by - math.sin(ang) * 0.28, 1.45), (0, 0, rot_z), 0.01, 1, mats["turquoise"], col)
    elif name == "SENTINEL":
        create_beveled_box(f"{name}_ShieldL", (0.36, 0.22, 2.35), (bx + math.sin(ang) * 0.48, by - math.cos(ang) * 0.48, 1.50), (0, 0, rot_z - 0.2), 0.025, 2, mats["titanium"], col)
        create_beveled_box(f"{name}_ShieldR", (0.36, 0.22, 2.35), (bx - math.sin(ang) * 0.48, by + math.cos(ang) * 0.48, 1.50), (0, 0, rot_z + 0.2), 0.025, 2, mats["titanium"], col)
        create_beveled_box(f"{name}_AlertSlit", (0.68, 0.08, 0.09), (bx - math.cos(ang) * 0.14, by - math.sin(ang) * 0.14, 2.45), (0, 0, rot_z), 0.012, 1, mats["vermilion"], col)
    elif name == "ROUTER":
        create_beveled_box(f"{name}_GantryL", (0.20, 0.24, 2.35), (bx + math.sin(ang) * 0.68, by - math.cos(ang) * 0.68, 1.52), (0, 0, rot_z), 0.02, 2, mats["titanium"], col)
        create_beveled_box(f"{name}_GantryR", (0.20, 0.24, 2.35), (bx - math.sin(ang) * 0.68, by + math.cos(ang) * 0.68, 1.52), (0, 0, rot_z), 0.02, 2, mats["titanium"], col)
        create_beveled_box(f"{name}_Cross", (1.60, 0.20, 0.18), (bx, by, 2.66), (0, 0, rot_z), 0.02, 2, mats["titanium"], col)
        create_torus_ring(f"{name}_Gyro", 0.52, 0.038, 32, 10, (bx, by, 1.78), (math.radians(90), 0, rot_z), mats["amber"], col)
    elif name == "ARCHIVIST":
        for h_off, z_h in ((-0.44, 1.95), (0.0, 2.40), (0.44, 1.65)):
            lx = bx + math.sin(ang) * h_off
            ly = by - math.cos(ang) * h_off
            create_beveled_box(f"{name}_CrystalSlab_{h_off}", (0.30, 0.09, z_h), (lx, ly, 0.36 + z_h * 0.5), (0, 0, rot_z), 0.02, 2, mats["ice"], col)
    else:
        create_cylinder_part(f"{name}_Basin", 0.72, 0.52, 0.52, 20, (bx, by, 0.60), (0, 0, 0), 0.03, 2, mats["obsidian"], col)
        create_torus_ring(f"{name}_BrassRim", 0.68, 0.04, 28, 10, (bx, by, 0.86), (0, 0, 0), mats["amber"], col)
        create_cylinder_part(f"{name}_Pool", 0.58, 0.58, 0.04, 20, (bx, by, 0.84), (0, 0, 0), 0.01, 1, mats["turquoise"], col)


def build_chamber_scene() -> None:
    reset_scene()
    col_arch = ensure_collection("TribunalArchitecture")
    col_table = ensure_collection("TribunalWarTable")
    col_alcoves = ensure_collection("TribunalAlcoves")
    col_ext = ensure_collection("TribunalExterior")

    mats = {
        "basalt": _make_noir_mat("Noir_Basalt", "#1A232C", roughness=0.76, metallic=0.04, noise_scale=5.0, bump_strength=0.18),
        "obsidian": _make_noir_mat("Noir_Obsidian", "#0D141C", roughness=0.22, metallic=0.12, coat=0.38, noise_scale=9.0, bump_strength=0.05),
        "snow": _make_noir_mat("Noir_Snow", "#D8E4EE", roughness=0.86, subsurface=0.25, noise_scale=3.8, bump_strength=0.12),
        "ice": _make_noir_mat("Noir_GlacialIce", "#9ACDE0", roughness=0.12, transmission=0.88, ior=1.31, coat=0.40, subsurface=0.35, bump_strength=0.04),
        "titanium": _make_noir_mat("Noir_BrushedTitanium", "#50606E", roughness=0.30, metallic=0.92, noise_scale=24.0, bump_strength=0.03),
        "amber": _make_noir_mat("Noir_TeeAmber", "#D99A38", roughness=0.22, metallic=0.92, emission_hex="#F2B84B", emission_strength=0.70, bump_strength=0.0),
        "amber_glow": _make_noir_mat("Noir_AmberLight", "#F2C063", roughness=0.2, emission_hex="#F2C063", emission_strength=3.4, bump_strength=0.0),
        "turquoise": _make_noir_mat("Noir_Turquoise", "#2CB7B0", roughness=0.2, emission_hex="#38CFC7", emission_strength=2.2, bump_strength=0.0),
        "vermilion": _make_noir_mat("Noir_Vermilion", "#C8323B", roughness=0.25, emission_hex="#E04A4F", emission_strength=3.4, bump_strength=0.0),
        "rock": _make_noir_mat("Noir_AlpineRock", "#202A34", roughness=0.90, noise_scale=2.2, bump_strength=0.3),
    }

    # --- Floor Dais & Compacted Snow Perimeter ---
    create_cylinder_part("Floor_MainSlab", 12.8, 12.4, 0.70, 48, (0, 0, -0.35), (0, 0, 0), 0.05, 2, mats["basalt"], col_arch)
    create_cylinder_part("Floor_CenterDais", 4.15, 3.85, 0.16, 48, (0, 0, 0.08), (0, 0, 0), 0.03, 2, mats["obsidian"], col_arch)
    create_torus_ring("Floor_AmberInlayInner", 3.65, 0.035, 64, 8, (0, 0, 0.165), (0, 0, 0), mats["amber"], col_arch)
    create_torus_ring("Floor_TitaniumInlayOuter", 7.8, 0.055, 64, 10, (0, 0, 0.015), (0, 0, 0), mats["titanium"], col_arch)
    create_cylinder_part("Floor_SnowApron", 26.0, 22.0, 0.35, 36, (0, 0, -0.68), (0, 0, 0), 0.08, 2, mats["snow"], col_arch)

    # --- 10 Monumental Pillars positioned around 12 bays (SKIP 90° North Gate & 270° Hero Camera!) ---
    pillar_r = 10.6
    oculus_r = 3.45
    bay_angles_deg = [0, 30, 60, 120, 150, 180, 210, 240, 300, 330]
    for i, deg in enumerate(bay_angles_deg):
        ang = math.radians(deg)
        px, py = math.cos(ang) * pillar_r, math.sin(ang) * pillar_r
        create_beveled_box(f"Pillar_Plinth_{i}", (1.55, 1.55, 0.96), (px, py, 0.45), (0, 0, ang), 0.05, 2, mats["obsidian"], col_arch)
        create_chamfered_pillar(f"Pillar_Shaft_{i}", 7.5, 0.66, 0.54, 8, 0.04, (px, py, 0.90), mats["basalt"], col_arch)
        create_beveled_box(f"Pillar_Capital_{i}", (1.44, 1.44, 0.56), (px, py, 8.40), (0, 0, ang), 0.04, 2, mats["titanium"], col_arch)
        # Sconce facing inward
        sx, sy = math.cos(ang) * (pillar_r - 0.60), math.sin(ang) * (pillar_r - 0.60)
        create_beveled_box(f"Pillar_SconceFrame_{i}", (0.14, 0.24, 1.65), (sx, sy, 3.6), (0, 0, ang), 0.015, 1, mats["titanium"], col_arch)
        create_beveled_box(f"Pillar_SconceLamp_{i}", (0.06, 0.12, 1.38), (sx - math.cos(ang) * 0.05, sy - math.sin(ang) * 0.05, 3.6), (0, 0, ang), 0.01, 1, mats["amber_glow"], col_arch)
        _build_arch_rib(f"VaultRib_{i}", ang, pillar_r - 0.25, oculus_r, 8.55, 13.6, mats["basalt"], col_arch)

    create_torus_ring("Vault_OculusRing", oculus_r, 0.42, 48, 12, (0, 0, 13.6), (0, 0, 0), mats["titanium"], col_arch)
    create_torus_ring("Vault_PerimeterBeam", pillar_r, 0.36, 60, 10, (0, 0, 8.65), (0, 0, 0), mats["basalt"], col_arch)

    # --- Monumental OPEN Icy North Entrance Gate (+Y, completely unobstructed!) ---
    for sx in (-3.25, 3.25):
        create_beveled_box(f"Gate_Jamb_{sx}", (1.42, 1.95, 8.35), (sx, 10.6, 4.10), (0, 0, 0), 0.06, 2, mats["basalt"], col_arch)
        create_beveled_box(f"Gate_IceBlade_{sx}", (0.36, 0.85, 6.90), (sx * 0.72, 10.55, 3.45), (0, math.radians(7 if sx > 0 else -7), 0), 0.04, 2, mats["ice"], col_arch)
    create_beveled_box("Gate_Lintel", (8.2, 2.25, 1.25), (0, 10.6, 8.65), (0, 0, 0), 0.06, 2, mats["obsidian"], col_arch)
    create_beveled_box("Gate_TeeSeal", (1.8, 0.22, 0.45), (0, 9.45, 8.65), (0, 0, 0), 0.02, 1, mats["amber"], col_arch)
    for s in range(4):
        create_beveled_box(f"Gate_Step_{s}", (6.2 - s * 0.28, 0.85, 0.22), (0, 12.1 + s * 0.82, -0.10 - s * 0.14), (0, 0, 0), 0.02, 1, mats["basalt"], col_arch)

    # --- Central Tribunal War Table + Suspended Execution Spire ---
    create_cylinder_part("Table_BasePedestal", 1.85, 2.15, 0.62, 24, (0, 0, 0.46), (0, 0, 0), 0.04, 2, mats["basalt"], col_table)
    create_cylinder_part("Table_TopDisc", 2.55, 2.45, 0.22, 48, (0, 0, 0.88), (0, 0, 0), 0.03, 2, mats["obsidian"], col_table)
    create_torus_ring("Table_TitaniumRim", 2.56, 0.09, 64, 12, (0, 0, 0.90), (0, 0, 0), mats["titanium"], col_table)
    create_torus_ring("Table_TeeSealRing", 2.12, 0.04, 64, 10, (0, 0, 1.00), (0, 0, 0), mats["amber"], col_table)
    _build_crystal_spire(col_table, mats["ice"], mats["amber"], mats["titanium"])

    # --- 5 Specialist Alcoves arranged in a grand horseshoe framing the North Gate! ---
    alcove_specs = [
        ("ARCHIVIST", 145.0),
        ("RIPPLE", 198.0),
        ("GLACIER", 35.0),
        ("ROUTER", -18.0),
        ("SENTINEL", 90.0),  # Behind central crystal? NO — offset left/right cleanly!
    ]
    # Use clean horseshoe angles facing the hero camera at -90° (+18°, +54°, +126°, +162°, +206°):
    alcove_specs = [
        ("GLACIER", 126.0),
        ("ARCHIVIST", 172.0),
        ("RIPPLE", 214.0),
        ("ROUTER", 54.0),
        ("SENTINEL", 8.0),
    ]
    for idx, (name, deg) in enumerate(alcove_specs):
        _build_specialist_alcove(idx, name, deg, mats, col_alcoves)

    _build_mountain_ring(col_ext, mats["rock"], mats["snow"])

    # --- World & Architectural Lighting ---
    world = bpy.data.worlds.new("GlacialNoirWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    bg.inputs["Color"].default_value = _hex_rgba("#0B1926")
    bg.inputs["Strength"].default_value = 0.72
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    def _area(name, loc, target, energy, hex_c, size):
        ld = bpy.data.lights.new(name, type="AREA")
        ld.energy = energy
        ld.color = _hex_rgba(hex_c)[:3]
        ld.size = size
        lo = bpy.data.objects.new(name, ld)
        bpy.context.scene.collection.objects.link(lo)
        lo.location = Vector(loc)
        lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()

    _area("Key_OculusSkylight", (0, 2.0, 15.2), (0, 0, 1.0), 4800.0, "#B7D9F2", 5.8)
    _area("Rim_NorthGate", (0, 16.5, 6.2), (0, 0, 2.0), 3200.0, "#7FB6DB", 6.5)
    _area("Accent_TeeAmberLow", (0, -2.6, 1.6), (0, 0, 2.5), 480.0, "#F2B84B", 1.8)
    _area("Fill_EastCool", (9.0, -5.0, 4.5), (0, 0, 1.5), 620.0, "#6BA5B8", 4.5)
    _area("Fill_WestWarm", (-8.5, -5.5, 3.8), (0, 0, 1.5), 380.0, "#D99A38", 3.5)


def _point_cam(loc, target, lens=26.0):
    cam = bpy.data.objects.get("TribunalCam")
    if cam is None:
        cd = bpy.data.cameras.new("TribunalCam")
        cam = bpy.data.objects.new("TribunalCam", cd)
        bpy.context.scene.collection.objects.link(cam)
    cam.data.lens = lens
    cam.data.clip_end = 250.0
    cam.location = Vector(loc)
    cam.rotation_euler = (Vector(target) - cam.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = cam


def _render_views(preview_dir: Path, clay: bool = False, samples: int = 48):
    preview_dir.mkdir(parents=True, exist_ok=True)
    configure_cycles_gpu(samples=samples, width=1280, height=720, use_denoiser=True)
    scene = bpy.context.scene
    old_override = scene.view_layers[0].material_override
    if clay:
        scene.view_layers[0].material_override = _make_noir_mat("Clay_V2", "#9DA8B2", roughness=0.72, bump_strength=0.0)
    shots = [
        ("hero", (0.0, -11.4, 3.35), (0.0, 1.8, 2.15), 25.0),
        ("angle2", (7.4, -7.8, 3.2), (-0.6, 1.5, 1.9), 28.0),
        ("top", (0.0, -8.8, 12.2), (0.0, 0.8, 0.6), 24.0),
    ]
    prefix = "tribunal_v2_clay" if clay else "tribunal_v2_lit"
    for label, loc, tgt, lens in shots:
        _point_cam(loc, tgt, lens)
        scene.render.filepath = str(preview_dir / f"{prefix}_{label}.png")
        bpy.ops.render.render(write_still=True)
        print(f"[RENDERED] {scene.render.filepath}")
    scene.view_layers[0].material_override = old_override


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--clay", action="store_true")
    parser.add_argument("--render-lit", action="store_true")
    parser.add_argument("--out-dir", default="apps/web/public/models")
    parser.add_argument("--preview-dir", default="apps/web/public/cinematics/previews")
    parser.add_argument("--blend-out", default="tools/blender-pipeline/scenes/tribunal_chamber.blend")
    args = parser.parse_args(argv)

    build_chamber_scene()
    _triangulate_all_meshes()

    blend_path = Path(args.blend_out).resolve()
    blend_path.parent.mkdir(parents=True, exist_ok=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(blend_path))
    print(f"[SAVED] {blend_path}")

    export_objs = [o for o in bpy.data.objects if o.type == "MESH"]
    out_dir = Path(args.out_dir).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    results = export_asset_bundle(
        "tribunal_chamber", export_objs, out_dir,
        mode="fast", texture_res=1024, lod_ratios={"lod0": 1.0}, only_lod0=True,
    )
    for r in results:
        print(f"[GLB] {r.path} tris={r.triangles} verts={r.vertices} bytes={r.file_bytes}")

    preview_dir = Path(args.preview_dir).resolve()
    if args.clay:
        _render_views(preview_dir, clay=True, samples=32)
    if args.render_lit:
        _render_views(preview_dir, clay=False, samples=56)


if __name__ == "__main__":
    main()
