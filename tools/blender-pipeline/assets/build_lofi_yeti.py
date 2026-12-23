"""Build the CANONICAL `@lofitheyeti`-inspired Lofi Yeti (`lofi_yeti_lod{0,1,2}.glb`).

Grounded directly in:
  - `@lofitheyeti` X DP (pure spiky white fur, `#4D7EAF` steel-blue inset face
    pad, low rounded side ears, two small curved temple horns, flame-like spiky
    crown tufts — ZERO bear ears & ZERO face-blocking robot goggles — heavy-lidded
    chill oval eyes, short broad snout with 2 nostril dots, wide thick rubbery
    lips, and rainbow diamond grillz grin).
  - Full-body Lofi Arcade selection proportions (`2.75m` tall, slightly lanky
    athletic ape-yeti build, spiky jagged wrist/ankle/shoulder tufts, 5-finger
    bare steel-blue hands, 4-toe bare steel-blue flat feet).

Named modular skinned meshes under `LofiYetiRig` (for 0ms runtime swapping in R3F!):
  - `Yeti_FurBody`            (swappable across 12 archetype shaders!)
  - `Yeti_SkinParts`          (face pad, ears, brow ridge, snout, hands, feet — swappable Blue/Pink/Purple/Cyan/etc.!)
  - `Yeti_Horns`              (two small curved steel-blue temple horns)
  - `Yeti_Eyes_Chill`         (canonical heavy-lidded oval chill eyes!)
  - `Yeti_Eyes_Cosmic`        (glowing cyan/gold cosmic oval eyes)
  - `Yeti_Eyes_ThirdEye`      (classic eyes + forehead glowing third eye!)
  - `Yeti_Eyes_Matrix`        (dark angled comic shades!)
  - `Yeti_Eyes_Scouter`       (classic eyes + glowing side energy scouter lens!)
  - `Yeti_Mouth_DiamondGrillz`(wide open grin + thick lips + faceted diamond grillz teeth!)
  - `Yeti_Mouth_Smirk`        (thick closed rubbery chill smirk lips!)
  - `Yeti_Mouth_IceBreath`    (parted lips + glowing cryo breath shard mouth!)
  - `Yeti_Mouth_Zipper`       (metallic stitched zipper mouth!)
  - `Yeti_Mouth_Bone`         (stark bone-white toothy skull grin!)

8 baked NLA actions:
  `idle_breathe`, `grillz_flex`, `vibe_coder_lean`, `snowboard_stance`,
  `meditate_think`, `shield_alert`, `celebrate_water`, `strike_combo`.
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys
from typing import Dict, List, Sequence, Tuple

import bmesh
import bpy
from mathutils import Euler, Vector

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from common.mesh_utils import (
    apply_smooth_by_angle,
    assign_material,
    create_beveled_box,
    create_cylinder_part,
    create_torus_ring,
    ensure_collection,
    join_objects,
    loft_profiles,
    recalc_mesh_normals,
    reset_scene,
)
from common.pbr_materials import get_or_create_material
from common.uv_bake_export import ExportResult, export_asset_bundle


def _ellipse_ring(
    center: Tuple[float, float, float],
    rx: float,
    ry: float,
    segments: int = 24,
    spike_amp: float = 0.0,
    spike_freq: int = 8,
    phase: float = 0.0,
) -> List[Tuple[float, float, float]]:
    cx, cy, cz = center
    pts: List[Tuple[float, float, float]] = []
    for i in range(segments):
        a = (2.0 * math.pi * i) / segments
        wave = 1.0 + spike_amp * (0.5 + 0.5 * math.cos(a * spike_freq + phase)) ** 1.8
        pts.append((cx + rx * wave * math.cos(a), cy + ry * wave * math.sin(a), cz))
    return pts


def _create_spike_cone(
    name: str,
    base: Tuple[float, float, float],
    tip: Tuple[float, float, float],
    r_base_x: float,
    r_base_y: float,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    segments: int = 7,
    bend: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    """Create a tapered curved comic fur spike / horn tuft pointing from base to tip."""
    b_vec = Vector(base)
    t_vec = Vector(tip)
    axis = t_vec - b_vec
    length = max(axis.length, 1e-4)
    fwd = axis.normalized()
    ref = Vector((0.0, 1.0, 0.0)) if abs(fwd.y) < 0.85 else Vector((1.0, 0.0, 0.0))
    right = fwd.cross(ref).normalized()
    up = right.cross(fwd).normalized()

    bend_vec = Vector(bend)
    profiles: List[List[Tuple[float, float, float]]] = []
    for step, (frac, s_x, s_y) in enumerate([
        (0.0, 1.0, 1.0),
        (0.32, 0.78, 0.72),
        (0.68, 0.42, 0.36),
        (1.0, 0.05, 0.05),
    ]):
        center = b_vec + fwd * (length * frac) + bend_vec * math.sin(frac * math.pi)
        ring: List[Tuple[float, float, float]] = []
        for i in range(segments):
            a = (2.0 * math.pi * i) / segments
            pt = center + right * (math.cos(a) * r_base_x * s_x) + up * (math.sin(a) * r_base_y * s_y)
            ring.append((pt.x, pt.y, pt.z))
        profiles.append(ring)
    return loft_profiles(name, profiles, closed_ring=True, cap_ends=True, material=mat, collection=col, smooth_angle_deg=42.0)


def _create_sculpted_ellipsoid(
    name: str,
    center: Tuple[float, float, float],
    radii: Tuple[float, float, float],
    subdivisions: int = 3,
    sculpt_fn=None,
    mat: bpy.types.Material | None = None,
    col: bpy.types.Collection | None = None,
    rot_euler: Tuple[float, float, float] = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    try:
        bmesh.ops.create_icosphere(bm, subdivisions=subdivisions, radius=1.0)
        for v in bm.verts:
            p = Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2]))
            if sculpt_fn is not None:
                p = sculpt_fn(p, v.co)
            v.co = p
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
    finally:
        bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = center
    obj.rotation_euler = rot_euler
    if col is not None:
        col.objects.link(obj)
    if mat is not None:
        assign_material(obj, mat)
    apply_smooth_by_angle(obj, 62.0)
    return obj


def _create_jagged_cuff(
    name: str,
    center: Tuple[float, float, float],
    rx: float,
    ry: float,
    height: float,
    spikes: int,
    flare: float,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    point_down: bool = True,
) -> List[bpy.types.Object]:
    """Create sharp downward (or outward) jagged comic fur spikes around limbs/neck."""
    objs: List[bpy.types.Object] = []
    cx, cy, cz = center
    sign_z = -1.0 if point_down else 1.0
    for i in range(spikes):
        a = (2.0 * math.pi * i) / spikes
        bx = cx + math.cos(a) * rx * 0.78
        by = cy + math.sin(a) * ry * 0.78
        tx = cx + math.cos(a) * (rx * (1.0 + flare))
        ty = cy + math.sin(a) * (ry * (1.0 + flare))
        jitter = 0.85 + 0.30 * abs(math.sin(i * 1.9 + 0.4))
        objs.append(
            _create_spike_cone(
                f"{name}_{i}",
                (bx, by, cz),
                (tx, ty, cz + sign_z * height * jitter),
                r_base_x=max(0.055, rx * 0.34),
                r_base_y=max(0.048, ry * 0.30),
                mat=mat,
                col=col,
                segments=6,
            )
        )
    return objs


def _limb_loft(
    name: str,
    stations: Sequence[Tuple[Tuple[float, float, float], float, float]],
    segments: int,
    mat: bpy.types.Material,
    col: bpy.types.Collection,
    rib_amp: float = 0.04,
) -> bpy.types.Object:
    profiles: List[List[Tuple[float, float, float]]] = []
    for idx, (pos, rx, ry) in enumerate(stations):
        p_vec = Vector(pos)
        if idx == 0:
            tangent = Vector(stations[1][0]) - p_vec
        elif idx == len(stations) - 1:
            tangent = p_vec - Vector(stations[-2][0])
        else:
            tangent = Vector(stations[idx + 1][0]) - Vector(stations[idx - 1][0])
        tangent.normalize()
        up_ref = Vector((0.0, 1.0, 0.0)) if abs(tangent.y) < 0.85 else Vector((1.0, 0.0, 0.0))
        side_x = tangent.cross(up_ref).normalized()
        side_y = tangent.cross(side_x).normalized()

        ring: List[Tuple[float, float, float]] = []
        for s in range(segments):
            a = (2.0 * math.pi * s) / segments
            mod = 1.0 + rib_amp * math.cos(a * 6.0 + idx * 1.1)
            pt = p_vec + side_x * (math.cos(a) * rx * mod) + side_y * (math.sin(a) * ry * mod)
            ring.append((pt.x, pt.y, pt.z))
        profiles.append(ring)
    return loft_profiles(name, profiles, True, True, mat, col, 48.0)


def _build_fur_body(col: bpy.types.Collection, fur_mat: bpy.types.Material) -> List[bpy.types.Object]:
    parts: List[bpy.types.Object] = []

    # 1. Lean-athletic shaggy torso (matches Lofi Arcade standing proportions!)
    # Sculpted jagged outer silhouette via organic layered ridge modulation (zero pineapple chest cones!)
    torso_profiles = [
        _ellipse_ring((0.0, 0.02, 0.88), 0.31, 0.22, 28, 0.07, 10, 0.0),
        _ellipse_ring((0.0, 0.01, 1.04), 0.35, 0.25, 28, 0.09, 12, 0.35),
        _ellipse_ring((0.0, 0.00, 1.24), 0.36, 0.26, 28, 0.06, 10, 0.7),
        _ellipse_ring((0.0, -0.01, 1.44), 0.39, 0.27, 28, 0.08, 12, 1.1),
        _ellipse_ring((0.0, -0.02, 1.66), 0.44, 0.29, 28, 0.09, 14, 1.5),
        _ellipse_ring((0.0, -0.01, 1.88), 0.50, 0.31, 28, 0.11, 14, 2.0),
        _ellipse_ring((0.0, 0.00, 2.06), 0.46, 0.29, 28, 0.08, 12, 2.4),
        _ellipse_ring((0.0, 0.01, 2.20), 0.34, 0.26, 28, 0.05, 8, 2.8),
    ]
    parts.append(loft_profiles("Yeti_Torso", torso_profiles, True, True, fur_mat, col, 48.0))

    # Flat subtle outer-side silhouette fur fringes (ONLY on left/right flanks + pelvis skirt, hugging body smoothly!)
    for sign in (-1.0, 1.0):
        for z_pos, x_pos, h_len in [(1.88, 0.46, 0.26), (1.62, 0.42, 0.24), (1.36, 0.37, 0.22), (1.10, 0.34, 0.22)]:
            parts.append(
                _create_spike_cone(
                    f"Yeti_FlankFur_{sign}_{z_pos}",
                    (sign * x_pos, 0.0, z_pos),
                    (sign * (x_pos + 0.12), -0.01, z_pos - h_len),
                    0.075, 0.085, fur_mat, col, 6,
                )
            )
    parts.extend(_create_jagged_cuff("Yeti_PelvisSkirt", (0.0, 0.01, 1.00), 0.36, 0.24, 0.26, 12, 0.18, fur_mat, col, True))

    # 2. Iconic boxy-broad Yeti cranium + SPIKY FLAME CROWN & RADIAL CHEEK MANE (ZERO bear ears!)
    def head_sculpt(p: Vector, n: Vector) -> Vector:
        # Broad slightly square ape-yeti silhouette tapering softly upward
        p.x *= 1.0 + 0.08 * (1.0 - abs(n.z))
        if n.z > 0.35:
            p.x *= 0.90
        if n.y < -0.35:
            p.y *= 0.88  # slightly flatter front socket for Face Pad mask!
        return p

    parts.append(_create_sculpted_ellipsoid("Yeti_Cranium", (0.0, 0.02, 2.38), (0.38, 0.30, 0.35), 3, head_sculpt, fur_mat, col))

    # Flame-like spiky crown hair tufts (9 bold asymmetric spikes rising on top!)
    crown_specs = [
        ((0.00, -0.02, 2.66), (0.02, -0.04, 2.94), 0.11, 0.09, (0.03, 0.0, 0.0)),
        ((-0.13, -0.02, 2.65), (-0.21, -0.03, 2.91), 0.10, 0.08, (-0.02, 0.0, 0.0)),
        ((0.13, -0.02, 2.65), (0.20, -0.03, 2.90), 0.10, 0.08, (0.03, 0.0, 0.0)),
        ((-0.24, 0.00, 2.58), (-0.42, 0.01, 2.81), 0.09, 0.08, (-0.02, 0.0, 0.0)),
        ((0.24, 0.00, 2.58), (0.43, 0.01, 2.79), 0.09, 0.08, (0.02, 0.0, 0.0)),
        ((-0.07, 0.14, 2.64), (-0.11, 0.24, 2.88), 0.10, 0.09, (0.0, 0.03, 0.0)),
        ((0.09, 0.14, 2.64), (0.14, 0.24, 2.86), 0.10, 0.09, (0.0, 0.03, 0.0)),
        ((-0.21, 0.14, 2.56), (-0.36, 0.28, 2.72), 0.09, 0.08, (0.0, 0.02, 0.0)),
        ((0.21, 0.14, 2.56), (0.36, 0.28, 2.72), 0.09, 0.08, (0.0, 0.02, 0.0)),
    ]
    for idx, (b, t, rx, ry, bend) in enumerate(crown_specs):
        parts.append(_create_spike_cone(f"Yeti_CrownSpike_{idx}", b, t, rx, ry, fur_mat, col, 6, bend))

    # Signature jagged white mane/cheek ruffs framing the steel-blue Face Pad (pulled slightly back so side ears pop!)
    for sign, side in ((-1.0, "L"), (1.0, "R")):
        cheek_specs = [
            ((sign * 0.29, 0.02, 2.52), (sign * 0.49, 0.02, 2.61), 0.095, 0.08),
            ((sign * 0.30, 0.05, 2.38), (sign * 0.52, 0.05, 2.40), 0.095, 0.08),
            ((sign * 0.29, -0.01, 2.24), (sign * 0.50, -0.02, 2.18), 0.092, 0.075),
            ((sign * 0.26, -0.04, 2.13), (sign * 0.44, -0.08, 2.01), 0.090, 0.075),
            ((sign * 0.16, -0.08, 2.09), (sign * 0.28, -0.14, 1.93), 0.085, 0.070),
        ]
        for j, (b, t, rx, ry) in enumerate(cheek_specs):
            parts.append(_create_spike_cone(f"Yeti_CheekSpike_{side}_{j}", b, t, rx, ry, fur_mat, col, 6))

    # Beard chin spikes directly below face pad
    for bx, tx in [(-0.08, -0.10), (0.0, 0.0), (0.08, 0.10)]:
        parts.append(_create_spike_cone(f"Yeti_BeardSpike_{tx}", (bx, -0.10, 2.07), (tx, -0.16, 1.91), 0.082, 0.065, fur_mat, col, 6))

    # 3. Long athletic lanky arms w/ rounded deltoid shoulder caps (zero flat seam!)
    for sign, side in ((-1.0, "L"), (1.0, "R")):
        parts.append(_create_sculpted_ellipsoid(f"Yeti_ShoulderCap_{side}", (sign * 0.42, 0.00, 1.89), (0.20, 0.21, 0.20), 2, None, fur_mat, col))
        arm_stations = [
            ((sign * 0.40, 0.00, 1.86), 0.165, 0.165),
            ((sign * 0.58, 0.00, 1.68), 0.155, 0.150),
            ((sign * 0.70, 0.01, 1.46), 0.145, 0.140),
            ((sign * 0.78, -0.02, 1.24), 0.150, 0.145),
            ((sign * 0.84, -0.05, 0.99), 0.158, 0.150),
        ]
        parts.append(_limb_loft(f"Yeti_Arm_{side}", arm_stations, 18, fur_mat, col, 0.05))
        parts.extend(_create_jagged_cuff(f"Yeti_WristCuff_{side}", (sign * 0.84, -0.05, 1.04), 0.160, 0.150, 0.18, 8, 0.28, fur_mat, col, True))

        # 4. Lean athletic shaggy legs seamlessly tucked inside hips (zero ledge!)
        leg_stations = [
            ((sign * 0.19, 0.01, 1.12), 0.150, 0.155),
            ((sign * 0.21, 0.01, 0.92), 0.172, 0.180),
            ((sign * 0.23, 0.00, 0.68), 0.162, 0.168),
            ((sign * 0.24, 0.02, 0.45), 0.150, 0.155),
            ((sign * 0.25, 0.01, 0.22), 0.160, 0.155),
        ]
        parts.append(_limb_loft(f"Yeti_Leg_{side}", leg_stations, 18, fur_mat, col, 0.05))
        parts.extend(_create_jagged_cuff(f"Yeti_AnkleCuff_{side}", (sign * 0.25, 0.01, 0.24), 0.168, 0.162, 0.18, 8, 0.30, fur_mat, col, True))

    return parts


def _build_skin_parts(col: bpy.types.Collection, skin_mat: bpy.types.Material, obs_mat: bpy.types.Material) -> List[bpy.types.Object]:
    """Build iconic steel-blue `#4D7EAF` face pad, low ears, broad snout w/ 2 nostrils, 5-finger hands, 4-toe feet."""
    parts: List[bpy.types.Object] = []

    # Distinct inset peanut-shaped Face Pad (matches X DP cleanly!)
    def facepad_sculpt(p: Vector, n: Vector) -> Vector:
        # Pinch slightly around temples/cheeks for iconic peanut-heart Yeti mask contour
        pinch = 1.0 - 0.14 * math.exp(-((n.z - 0.12) ** 2) * 18.0)
        p.x *= pinch
        if n.z < -0.30:
            p.x *= 1.08  # wider cheek/jaw base for thick wide lips!
        return p

    parts.append(_create_sculpted_ellipsoid("Yeti_FacePad", (0.0, -0.225, 2.34), (0.285, 0.155, 0.255), 3, facepad_sculpt, skin_mat, col))

    # Heavy brow ridge cushion curving over the top of the heavy-lidded eyes
    parts.append(_create_sculpted_ellipsoid("Yeti_BrowRidge", (0.0, -0.305, 2.485), (0.24, 0.105, 0.068), 3, None, skin_mat, col))

    # Short broad upturned snout shelf + 2 CRISP DARK OVAL NOSTRIL DOTS (NOT a dog button nose!)
    parts.append(_create_sculpted_ellipsoid("Yeti_Snout", (0.0, -0.365, 2.305), (0.125, 0.095, 0.068), 3, None, skin_mat, col))
    for sign, side in ((-1.0, "L"), (1.0, "R")):
        parts.append(
            _create_sculpted_ellipsoid(
                f"Yeti_Nostril_{side}",
                (sign * 0.044, -0.452, 2.312),
                (0.022, 0.012, 0.013),
                2,
                None,
                obs_mat,
                col,
                rot_euler=(0.0, 0.0, sign * 0.22),
            )
        )

    # Low rounded monkey-like side ears tucked warmly next to cheeks (organic skin inner curve, NOT black speaker pods!)
    for sign, side in ((-1.0, "L"), (1.0, "R")):
        parts.append(_create_sculpted_ellipsoid(f"Yeti_Ear_{side}", (sign * 0.395, -0.08, 2.38), (0.095, 0.048, 0.116), 3, None, skin_mat, col))
        parts.append(create_torus_ring(f"Yeti_EarRim_{side}", 0.056, 0.014, 18, 8, (sign * 0.405, -0.118, 2.38), (math.radians(90.0), 0.0, sign * math.radians(-16.0)), obs_mat, col))

    # Expressive flattened cartoon 5-finger hands (organic knuckles + rounded fingertips!)
    for sign, side in ((-1.0, "L"), (1.0, "R")):
        hand_cx, hand_cy, hand_cz = sign * 0.85, -0.06, 0.88
        parts.append(
            _create_sculpted_ellipsoid(
                f"Yeti_Palm_{side}",
                (hand_cx, hand_cy, hand_cz),
                (0.112, 0.056, 0.102),
                3, None, skin_mat, col,
            )
        )
        # Organic curved thumb
        parts.append(
            _create_sculpted_ellipsoid(
                f"Yeti_Thumb_{side}",
                (hand_cx - sign * 0.115, hand_cy - 0.025, hand_cz - 0.005),
                (0.058, 0.032, 0.032),
                2, None, skin_mat, col,
                rot_euler=(0.0, sign * 0.45, sign * 0.15),
            )
        )
        # 4 rounded capsule-ellipsoid fingers emerging seamlessly from palm!
        for f_idx, (fx_off, f_len) in enumerate([(-0.070, 0.088), (-0.022, 0.102), (0.028, 0.094), (0.074, 0.076)]):
            parts.append(
                _create_sculpted_ellipsoid(
                    f"Yeti_Finger_{side}_{f_idx}",
                    (hand_cx + sign * fx_off, hand_cy - 0.012, hand_cz - 0.095 - f_len * 0.45),
                    (0.026, 0.028, f_len * 0.72),
                    2, None, skin_mat, col,
                )
            )

        # Bare flat steel-blue feet with 4 visible sculpted toes peeking under ankle cuffs
        foot_cx, foot_cy = sign * 0.255, -0.10
        parts.append(
            _create_sculpted_ellipsoid(
                f"Yeti_Foot_{side}",
                (foot_cx, foot_cy, 0.075),
                (0.148, 0.235, 0.078),
                2,
                lambda p, n: Vector((p.x, p.y, max(p.z, -0.075))),
                skin_mat,
                col,
            )
        )
        for t_idx in range(4):
            tx = foot_cx + sign * (-0.095 + t_idx * 0.063)
            t_len = 0.088 if t_idx == 1 else 0.075
            parts.append(
                _create_sculpted_ellipsoid(
                    f"Yeti_Toe_{side}_{t_idx}",
                    (tx, foot_cy - 0.205, 0.044),
                    (0.031, t_len * 0.68, 0.036),
                    2,
                    None,
                    skin_mat,
                    col,
                )
            )

    return parts


def _build_horns(col: bpy.types.Collection, skin_mat: bpy.types.Material) -> bpy.types.Object:
    """Two small curved steel-blue temple horns deeply seated inside crown fur (zero floating gap!)."""
    parts: List[bpy.types.Object] = []
    for sign, side in ((-1.0, "L"), (1.0, "R")):
        parts.append(
            _create_spike_cone(
                f"Yeti_Horn_{side}",
                (sign * 0.21, -0.03, 2.55),
                (sign * 0.34, -0.07, 2.86),
                0.052, 0.048,
                skin_mat, col, 12,
                bend=(sign * 0.040, -0.015, 0.0),
            )
        )
    obj = join_objects(parts, "Yeti_Horns", col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 50.0)
    return obj


def _build_eye_variants(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[bpy.types.Object]:
    """Create swappable iconic eye meshes matching @lofitheyeti & TradePort traits."""
    variants: List[bpy.types.Object] = []

    # 1. CHILL OVAL (Canonical X DP heavy-lidded Pepe-meets-Yeti eyes!)
    chill_parts: List[bpy.types.Object] = []
    for sign, side in ((-1.0, "L"), (1.0, "R")):
        # Large touching white horizontal oval sclera
        chill_parts.append(
            _create_sculpted_ellipsoid(
                f"EyeChill_Sclera_{side}",
                (sign * 0.098, -0.355, 2.405),
                (0.098, 0.042, 0.068),
                3, None, mats["lofi_yeti_sclera"], col,
            )
        )
        # Heavy-lidded droopy flat horizontal steel-blue upper lid covering top 46%!
        chill_parts.append(
            _create_sculpted_ellipsoid(
                f"EyeChill_UpperLid_{side}",
                (sign * 0.098, -0.368, 2.438),
                (0.104, 0.046, 0.045),
                3,
                lambda p, n: Vector((p.x, p.y, max(p.z, -0.012))),
                mats["lofi_yeti_skin"],
                col,
            )
        )
        # Crisp black pupil tucked just beneath the droopy lid
        chill_parts.append(
            _create_sculpted_ellipsoid(
                f"EyeChill_Pupil_{side}",
                (sign * 0.095, -0.398, 2.398),
                (0.032, 0.014, 0.033),
                2, None, mats["honed_obsidian"], col,
            )
        )
        # Tiny eye-white specular gleam dot
        chill_parts.append(
            _create_sculpted_ellipsoid(
                f"EyeChill_Highlight_{side}",
                (sign * 0.084, -0.410, 2.410),
                (0.009, 0.006, 0.009),
                1, None, mats["packed_snow"], col,
            )
        )
        # Subtle curved lower eye socket shadow (recessed cleanly flush against sclera)
        chill_parts.append(
            _create_sculpted_ellipsoid(
                f"EyeChill_LowerLid_{side}",
                (sign * 0.098, -0.358, 2.345),
                (0.094, 0.036, 0.014),
                2, None, mats["lofi_yeti_skin"], col,
            )
        )
    obj = join_objects(chill_parts, "Yeti_Eyes_Chill", col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 55.0)
    variants.append(obj)

    # 2. COSMIC GLOW (Inferno / Void / Water / X-Ray emissive eyes!)
    cos_parts: List[bpy.types.Object] = []
    for sign, side in ((-1.0, "L"), (1.0, "R")):
        cos_parts.append(_create_sculpted_ellipsoid(f"EyeCos_{side}", (sign * 0.098, -0.365, 2.405), (0.094, 0.038, 0.056), 2, None, mats["arctic_emission_aqua"], col))
    obj = join_objects(cos_parts, "Yeti_Eyes_Cosmic", col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 55.0)
    variants.append(obj)

    # 3. THIRD EYE (Chill eyes + glowing forehead vertical diamond eye!)
    third_parts: List[bpy.types.Object] = []
    third_parts.append(_create_sculpted_ellipsoid("EyeThird_Lid", (0.0, -0.340, 2.515), (0.048, 0.026, 0.034), 2, None, mats["lofi_yeti_skin"], col))
    third_parts.append(_create_sculpted_ellipsoid("EyeThird_Core", (0.0, -0.365, 2.515), (0.032, 0.016, 0.022), 2, None, mats["arctic_emission_gold"], col))
    obj = join_objects(third_parts, "Yeti_Eyes_ThirdEye", col)
    recalc_mesh_normals(obj)
    variants.append(obj)

    # 4. MATRIX SHADES (Sleek dark comic sunglasses!)
    shade_parts = [
        create_beveled_box("Shades_L", (0.185, 0.06, 0.11), (-0.105, -0.405, 2.405), (0.0, -0.06, -0.05), 0.018, 2, mats["honed_obsidian"], col),
        create_beveled_box("Shades_R", (0.185, 0.06, 0.11), (0.105, -0.405, 2.405), (0.0, 0.06, 0.05), 0.018, 2, mats["honed_obsidian"], col),
        create_beveled_box("Shades_Bridge", (0.08, 0.05, 0.028), (0.0, -0.415, 2.435), (0.0, 0.0, 0.0), 0.008, 1, mats["anodized_mystic_gold"], col),
        create_beveled_box("Shades_GlintL", (0.10, 0.01, 0.016), (-0.125, -0.436, 2.430), (0.0, 0.35, 0.0), 0.002, 1, mats["arctic_emission_cobalt"], col),
        create_beveled_box("Shades_GlintR", (0.10, 0.01, 0.016), (0.085, -0.436, 2.430), (0.0, 0.35, 0.0), 0.002, 1, mats["arctic_emission_cobalt"], col),
    ]
    obj = join_objects(shade_parts, "Yeti_Eyes_Matrix", col)
    recalc_mesh_normals(obj)
    variants.append(obj)

    # 5. ENERGY SCOUTER (Transparent crimson/gold mono-visor over right eye!)
    sc_parts = [
        create_beveled_box("Scouter_Mount", (0.06, 0.16, 0.09), (0.31, -0.22, 2.41), (0.0, 0.0, 0.2), 0.014, 2, mats["brushed_solar_aluminum"], col),
        create_beveled_box("Scouter_Lens", (0.20, 0.03, 0.12), (0.115, -0.425, 2.405), (0.0, 0.0, 0.05), 0.01, 1, mats["arctic_emission_rose"], col),
    ]
    obj = join_objects(sc_parts, "Yeti_Eyes_Scouter", col)
    recalc_mesh_normals(obj)
    variants.append(obj)

    return variants


def _build_mouth_variants(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[bpy.types.Object]:
    """Create 5 iconic swappable thick-lipped mouth meshes (incl. DIAMOND GRILLZ DP!)."""
    variants: List[bpy.types.Object] = []

    # 1. DIAMOND GRILLZ (Canonical X DP wide grin + continuous thick curved lips + full diamond teeth!)
    g_parts: List[bpy.types.Object] = []
    lip_ring = create_torus_ring(
        "Grillz_LipFrame",
        0.165, 0.036, 36, 14,
        (0.0, -0.372, 2.192),
        (math.radians(90.0), 0.0, 0.0),
        mats["lofi_yeti_lips"], col,
    )
    lip_ring.scale = (1.36, 0.48, 1.05)
    bpy.context.view_layer.update()
    g_parts.append(lip_ring)
    # Dark mouth cavity snugly behind teeth (deep matte black so teeth pop!)
    g_parts.append(create_beveled_box("Grillz_Cavity", (0.39, 0.04, 0.098), (0.0, -0.352, 2.192), (0.0, 0.0, 0.0), 0.012, 1, mats["honed_obsidian"], col))
    # 2 rows × 7 crisp square faceted sparkling DIAMOND GRILLZ teeth filling mouth cleanly!
    for row_z in (2.216, 2.168):
        for col_i in range(-3, 4):
            tx = col_i * 0.051
            ty = -0.392 + (col_i * col_i) * 0.0028
            g_parts.append(
                create_beveled_box(
                    f"Grillz_Tooth_{row_z}_{col_i}",
                    (0.046, 0.028, 0.043),
                    (tx, ty, row_z),
                    (0.0, 0.0, 0.0),
                    0.008, 2, mats["lofi_yeti_grillz"], col,
                )
            )
    obj = join_objects(g_parts, "Yeti_Mouth_DiamondGrillz", col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 42.0)
    variants.append(obj)

    # 2. SMIRK CHILL (Thick closed horizontal lips matching Lofi Arcade!)
    sm_parts = [
        _create_sculpted_ellipsoid("Smirk_Upper", (0.0, -0.358, 2.226), (0.205, 0.082, 0.036), 3, None, mats["lofi_yeti_lips"], col),
        _create_sculpted_ellipsoid("Smirk_Lower", (0.0, -0.356, 2.172), (0.198, 0.080, 0.034), 3, None, mats["lofi_yeti_lips"], col),
        create_beveled_box("Smirk_Line", (0.34, 0.02, 0.011), (0.0, -0.432, 2.200), (0.0, 0.03, 0.0), 0.004, 1, mats["honed_obsidian"], col),
    ]
    obj = join_objects(sm_parts, "Yeti_Mouth_Smirk", col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 55.0)
    variants.append(obj)

    # 3. ICE BREATH (Parted glowing cyan cryo mouth!)
    ib_parts = [
        _create_sculpted_ellipsoid("IceB_Upper", (0.0, -0.355, 2.240), (0.19, 0.08, 0.032), 2, None, mats["lofi_yeti_lips"], col),
        _create_sculpted_ellipsoid("IceB_Lower", (0.0, -0.355, 2.148), (0.185, 0.08, 0.032), 2, None, mats["lofi_yeti_lips"], col),
        create_beveled_box("IceB_Glow", (0.29, 0.05, 0.068), (0.0, -0.375, 2.194), (0.0, 0.0, 0.0), 0.014, 1, mats["arctic_emission_cobalt"], col),
        _create_spike_cone("IceB_Plume", (0.0, -0.41, 2.194), (0.0, -0.68, 2.13), 0.075, 0.042, mats["glacial_ice"], col, 7),
    ]
    obj = join_objects(ib_parts, "Yeti_Mouth_IceBreath", col)
    recalc_mesh_normals(obj)
    variants.append(obj)

    # 4. ZIPPER (Thick lips stitched with metallic aluminum zipper!)
    z_parts = [
        _create_sculpted_ellipsoid("Zip_Upper", (0.0, -0.356, 2.228), (0.20, 0.082, 0.034), 2, None, mats["lofi_yeti_lips"], col),
        _create_sculpted_ellipsoid("Zip_Lower", (0.0, -0.356, 2.170), (0.196, 0.082, 0.034), 2, None, mats["lofi_yeti_lips"], col),
    ]
    for zi in range(-5, 6):
        z_parts.append(create_beveled_box(f"Zip_Tooth_{zi}", (0.018, 0.024, 0.034), (zi * 0.031, -0.428 + abs(zi) * 0.008, 2.199), (0, 0, 0), 0.004, 1, mats["brushed_solar_aluminum"], col))
    z_parts.append(create_beveled_box("Zip_Pull", (0.026, 0.024, 0.064), (0.165, -0.405, 2.162), (0, 0.12, 0), 0.005, 1, mats["anodized_mystic_gold"], col))
    obj = join_objects(z_parts, "Yeti_Mouth_Zipper", col)
    recalc_mesh_normals(obj)
    variants.append(obj)

    # 5. BONE MOUTH (Stark bone-ivory skull grin for X-Ray Spectral!)
    b_parts = [create_beveled_box("Bone_JawBack", (0.34, 0.06, 0.095), (0.0, -0.365, 2.194), (0, 0, 0), 0.016, 1, mats["honed_obsidian"], col)]
    for col_i in range(-3, 4):
        tx = col_i * 0.048
        ty = -0.402 + abs(col_i) * 0.010
        b_parts.append(create_beveled_box(f"Bone_T_{col_i}", (0.036, 0.028, 0.082), (tx, ty, 2.194), (0, 0, col_i * -0.14), 0.006, 1, mats["bone_ivory"], col))
    obj = join_objects(b_parts, "Yeti_Mouth_Bone", col)
    recalc_mesh_normals(obj)
    variants.append(obj)

    return variants


def _build_armature(col: bpy.types.Collection) -> bpy.types.Object:
    arm_data = bpy.data.armatures.new("LofiYetiArmature")
    arm_obj = bpy.data.objects.new("LofiYetiRig", arm_data)
    col.objects.link(arm_obj)
    bpy.context.view_layer.objects.active = arm_obj
    arm_obj.select_set(True)
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def add_bone(name: str, head, tail, parent: str | None = None, connect: bool = False):
        b = eb.new(name)
        b.head = Vector(head)
        b.tail = Vector(tail)
        if parent is not None:
            b.parent = eb[parent]
            b.use_connect = connect
        return b

    add_bone("root", (0.0, 0.0, 0.0), (0.0, 0.0, 0.35))
    add_bone("pelvis", (0.0, 0.0, 0.94), (0.0, 0.0, 1.24), "root")
    add_bone("spine", (0.0, 0.0, 1.24), (0.0, -0.01, 1.62), "pelvis", True)
    add_bone("chest", (0.0, -0.01, 1.62), (0.0, 0.0, 2.02), "spine", True)
    add_bone("neck", (0.0, 0.0, 2.02), (0.0, 0.0, 2.18), "chest", True)
    add_bone("head", (0.0, 0.0, 2.18), (0.0, 0.0, 2.75), "neck", True)

    for sign, side in ((-1.0, "L"), (1.0, "R")):
        add_bone(f"clavicle.{side}", (sign * 0.14, 0.0, 1.94), (sign * 0.44, 0.0, 1.93), "chest")
        add_bone(f"upperarm.{side}", (sign * 0.44, 0.0, 1.93), (sign * 0.72, 0.01, 1.48), f"clavicle.{side}", True)
        add_bone(f"forearm.{side}", (sign * 0.72, 0.01, 1.48), (sign * 0.85, -0.05, 0.99), f"upperarm.{side}", True)
        add_bone(f"hand.{side}", (sign * 0.85, -0.05, 0.99), (sign * 0.87, -0.09, 0.74), f"forearm.{side}", True)

        add_bone(f"thigh.{side}", (sign * 0.21, 0.01, 0.98), (sign * 0.24, 0.02, 0.46), "pelvis")
        add_bone(f"shin.{side}", (sign * 0.24, 0.02, 0.46), (sign * 0.25, 0.01, 0.14), f"thigh.{side}", True)
        add_bone(f"foot.{side}", (sign * 0.25, 0.01, 0.14), (sign * 0.255, -0.26, 0.05), f"shin.{side}", True)

    bpy.ops.object.mode_set(mode="OBJECT")
    return arm_obj


def _point_to_segment_dist(p: Vector, a: Vector, b: Vector) -> float:
    ab = b - a
    denom = ab.dot(ab)
    if denom < 1e-8:
        return (p - a).length
    t = max(0.0, min(1.0, (p - a).dot(ab) / denom))
    return (p - (a + ab * t)).length


def _assign_weights(mesh_obj: bpy.types.Object, arm_obj: bpy.types.Object, rigid_head: bool = False) -> None:
    if rigid_head:
        vg = mesh_obj.vertex_groups.new(name="head")
        vg.add(list(range(len(mesh_obj.data.vertices))), 1.0, "REPLACE")
    else:
        bone_segments = [
            (b.name, arm_obj.matrix_world @ b.head_local, arm_obj.matrix_world @ b.tail_local)
            for b in arm_obj.data.bones
            if b.name != "root"
        ]
        vgroups = {name: mesh_obj.vertex_groups.new(name=name) for name, _, _ in bone_segments}
        mw = mesh_obj.matrix_world
        for v in mesh_obj.data.vertices:
            p = mw @ v.co
            dists = []
            for name, a, b in bone_segments:
                # Keep head details firmly welded to head bone!
                d = _point_to_segment_dist(p, a, b)
                if p.z > 2.08 and name == "head":
                    d *= 0.45
                sigma = 0.28 if name in ("spine", "chest", "pelvis", "head") else 0.17
                dists.append((name, math.exp(-((d / sigma) ** 2))))
            dists.sort(key=lambda item: item[1], reverse=True)
            top = dists[:4]
            total = sum(w for _, w in top)
            if total < 1e-6:
                vgroups["head" if p.z > 2.0 else "chest"].add([v.index], 1.0, "REPLACE")
            else:
                for name, w in top:
                    nw = w / total
                    if nw > 0.01:
                        vgroups[name].add([v.index], nw, "REPLACE")

    mesh_obj.parent = arm_obj
    mod = mesh_obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    mod.use_vertex_groups = True


def _key_pose(arm_obj: bpy.types.Object, frame: int, poses: Dict[str, Tuple[float, float, float]], pelvis_offset=(0.0, 0.0, 0.0)) -> None:
    pbones = arm_obj.pose.bones
    for pb in pbones:
        pb.rotation_mode = "XYZ"
        rot = poses.get(pb.name, (0.0, 0.0, 0.0))
        pb.rotation_euler = Euler((math.radians(rot[0]), math.radians(rot[1]), math.radians(rot[2])), "XYZ")
        pb.keyframe_insert(data_path="rotation_euler", frame=frame)
    pelvis = pbones.get("pelvis")
    if pelvis is not None:
        pelvis.location = Vector(pelvis_offset)
        pelvis.keyframe_insert(data_path="location", frame=frame)


def _create_action(arm_obj: bpy.types.Object, name: str, keyframes) -> None:
    act = bpy.data.actions.new(name=name)
    act.use_fake_user = True
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = act
    for frame, pose_map, pelv_off in keyframes:
        _key_pose(arm_obj, frame, pose_map, pelv_off)
    for fc in act.fcurves:
        for kp in fc.keyframe_points:
            kp.interpolation = "BEZIER"
    track = arm_obj.animation_data.nla_tracks.new()
    track.name = name
    strip = track.strips.new(name=name, start=1, action=act)
    strip.name = name
    arm_obj.animation_data.action = None


def _bake_eight_actions(arm_obj: bpy.types.Object) -> None:
    bpy.context.view_layer.objects.active = arm_obj

    _create_action(arm_obj, "idle_breathe", [
        (1, {"upperarm.L": (4, 0, -4), "upperarm.R": (4, 0, 4)}, (0, 0, 0.0)),
        (24, {"spine": (2, 0, 0), "chest": (3, 0, 0), "head": (-2, 4, 0), "upperarm.L": (7, 0, -7), "upperarm.R": (7, 0, 7)}, (0, 0, 0.03)),
        (48, {"upperarm.L": (4, 0, -4), "upperarm.R": (4, 0, 4)}, (0, 0, 0.0)),
    ])

    # Iconic X DP gesture: both hands raised pointing toward the corners of the Diamond Grillz grin!
    _create_action(arm_obj, "grillz_flex", [
        (1, {
            "spine": (3, 0, 0),
            "head": (-3, -2, 0),
            "upperarm.L": (-48, 22, -24), "forearm.L": (-108, 12, 18), "hand.L": (-18, 0, 12),
            "upperarm.R": (-48, -22, 24), "forearm.R": (-108, -12, -18), "hand.R": (-18, 0, -12),
        }, (0, 0, 0.0)),
        (24, {
            "spine": (5, 0, 0),
            "head": (-5, 3, -3),
            "upperarm.L": (-54, 24, -26), "forearm.L": (-114, 14, 20), "hand.L": (-22, 0, 14),
            "upperarm.R": (-54, -24, 26), "forearm.R": (-114, -14, -20), "hand.R": (-22, 0, -14),
        }, (0, 0, 0.025)),
        (48, {
            "spine": (3, 0, 0),
            "head": (-3, -2, 0),
            "upperarm.L": (-48, 22, -24), "forearm.L": (-108, 12, 18), "hand.L": (-18, 0, 12),
            "upperarm.R": (-48, -22, 24), "forearm.R": (-108, -12, -18), "hand.R": (-18, 0, -12),
        }, (0, 0, 0.0)),
    ])

    # X Builder Card "The Vibe Coder": relaxed lean, hands behind head!
    _create_action(arm_obj, "vibe_coder_lean", [
        (1, {
            "spine": (-8, 0, 0), "head": (-6, 5, -4),
            "upperarm.L": (-112, -28, -42), "forearm.L": (-86, 0, 26),
            "upperarm.R": (-112, 28, 42), "forearm.R": (-86, 0, -26),
        }, (0, 0, -0.02)),
        (30, {
            "spine": (-10, 2, 0), "head": (-8, -5, 4),
            "upperarm.L": (-116, -28, -42), "forearm.L": (-88, 0, 28),
            "upperarm.R": (-116, 28, 42), "forearm.R": (-88, 0, -28),
        }, (0, 0, 0.01)),
        (60, {
            "spine": (-8, 0, 0), "head": (-6, 5, -4),
            "upperarm.L": (-112, -28, -42), "forearm.L": (-86, 0, 26),
            "upperarm.R": (-112, 28, 42), "forearm.R": (-86, 0, -26),
        }, (0, 0, -0.02)),
    ])

    # Carving snowboard stance
    _create_action(arm_obj, "snowboard_stance", [
        (1, {
            "pelvis": (0, 24, 0), "thigh.L": (-24, 0, -8), "shin.L": (28, 0, 0),
            "thigh.R": (-20, 0, 8), "shin.R": (26, 0, 0), "spine": (12, -16, 0),
            "upperarm.L": (-18, 0, -52), "upperarm.R": (-18, 0, 52),
        }, (0, 0, -0.11)),
        (22, {
            "pelvis": (0, -20, 0), "thigh.L": (-20, 0, -8), "shin.L": (26, 0, 0),
            "thigh.R": (-24, 0, 8), "shin.R": (28, 0, 0), "spine": (14, 16, 0),
            "upperarm.L": (-24, 0, -58), "upperarm.R": (-12, 0, 48),
        }, (0, 0, -0.09)),
        (44, {
            "pelvis": (0, 24, 0), "thigh.L": (-24, 0, -8), "shin.L": (28, 0, 0),
            "thigh.R": (-20, 0, 8), "shin.R": (26, 0, 0), "spine": (12, -16, 0),
            "upperarm.L": (-18, 0, -52), "upperarm.R": (-18, 0, 52),
        }, (0, 0, -0.11)),
    ])

    _create_action(arm_obj, "meditate_think", [
        (1, {"spine": (6, 0, 0), "chest": (6, 0, 0), "head": (10, -8, 0), "upperarm.L": (-36, 12, -14), "forearm.L": (-55, 0, 0), "upperarm.R": (-28, -10, 14), "forearm.R": (-42, 0, 0)}, (0, 0, -0.04)),
        (30, {"spine": (8, 0, 0), "chest": (8, 0, 0), "head": (8, 6, 4), "upperarm.L": (-40, 14, -18), "forearm.L": (-60, 0, 0), "upperarm.R": (-32, -12, 16), "forearm.R": (-48, 0, 0)}, (0, 0, -0.02)),
        (60, {"spine": (6, 0, 0), "chest": (6, 0, 0), "head": (10, -8, 0), "upperarm.L": (-36, 12, -14), "forearm.L": (-55, 0, 0), "upperarm.R": (-28, -10, 14), "forearm.R": (-42, 0, 0)}, (0, 0, -0.04)),
    ])

    _create_action(arm_obj, "shield_alert", [
        (1, {"thigh.L": (-14, 0, 0), "shin.L": (18, 0, 0), "thigh.R": (10, 0, 0), "spine": (8, -6, 0), "upperarm.L": (-58, 22, -24), "forearm.L": (-68, 0, 0), "upperarm.R": (-42, -18, 22), "forearm.R": (-36, 0, 0)}, (0, 0, -0.07)),
        (16, {"thigh.L": (-18, 0, 0), "shin.L": (22, 0, 0), "thigh.R": (12, 0, 0), "spine": (12, -8, 0), "head": (-6, 10, 0), "upperarm.L": (-66, 26, -28), "forearm.L": (-76, 0, 0), "upperarm.R": (-48, -22, 26), "forearm.R": (-46, 0, 0)}, (0, 0, -0.10)),
        (32, {"thigh.L": (-14, 0, 0), "shin.L": (18, 0, 0), "thigh.R": (10, 0, 0), "spine": (8, -6, 0), "upperarm.L": (-58, 22, -24), "forearm.L": (-68, 0, 0), "upperarm.R": (-42, -18, 22), "forearm.R": (-36, 0, 0)}, (0, 0, -0.07)),
    ])

    _create_action(arm_obj, "celebrate_water", [
        (1, {"spine": (-6, 0, 0), "upperarm.L": (-118, 0, -26), "forearm.L": (-24, 0, 0), "upperarm.R": (-118, 0, 26), "forearm.R": (-24, 0, 0), "head": (-12, 0, 0)}, (0, 0, 0.04)),
        (18, {"spine": (-10, 0, 0), "thigh.L": (-10, 0, 0), "thigh.R": (-10, 0, 0), "upperarm.L": (-140, 0, -32), "forearm.L": (-12, 0, 0), "upperarm.R": (-140, 0, 32), "forearm.R": (-12, 0, 0), "head": (-18, 0, 0)}, (0, 0, 0.14)),
        (36, {"spine": (-6, 0, 0), "upperarm.L": (-118, 0, -26), "forearm.L": (-24, 0, 0), "upperarm.R": (-118, 0, 26), "forearm.R": (-24, 0, 0), "head": (-12, 0, 0)}, (0, 0, 0.04)),
    ])

    _create_action(arm_obj, "strike_combo", [
        (1, {"spine": (8, -18, 0), "upperarm.R": (-28, -20, 28), "forearm.R": (-42, 0, 0), "upperarm.L": (-48, 12, -20), "forearm.L": (-55, 0, 0)}, (0, 0, -0.06)),
        (10, {"spine": (18, 28, 0), "chest": (12, 16, 0), "upperarm.R": (-92, 0, 18), "forearm.R": (-18, 0, 0), "upperarm.L": (24, 0, -22)}, (0, -0.09, -0.07)),
        (22, {"spine": (16, -32, 0), "chest": (10, -18, 0), "upperarm.L": (-98, 0, -16), "forearm.L": (-16, 0, 0), "upperarm.R": (26, 0, 24)}, (0, -0.11, -0.05)),
        (38, {"spine": (0, 0, 0)}, (0, 0, 0.0)),
    ])


def build_asset(
    out_dir: Path,
    mode: str = "fast",
    texture_res: int = 2048,
    only_lod0: bool = False,
) -> List[ExportResult]:
    """Construct, rig, animate and export the canonical `@lofitheyeti` hero GLB bundle."""
    reset_scene()
    col = ensure_collection("CanonicalLofiYeti")

    mats = {
        "lofi_yeti_fur": get_or_create_material("lofi_yeti_fur"),
        "lofi_yeti_skin": get_or_create_material("lofi_yeti_skin"),
        "lofi_yeti_lips": get_or_create_material("lofi_yeti_lips"),
        "lofi_yeti_sclera": get_or_create_material("lofi_yeti_sclera"),
        "lofi_yeti_grillz": get_or_create_material("lofi_yeti_grillz"),
        "honed_obsidian": get_or_create_material("honed_obsidian"),
        "brushed_solar_aluminum": get_or_create_material("brushed_solar_aluminum"),
        "anodized_mystic_gold": get_or_create_material("anodized_mystic_gold"),
        "glacial_ice": get_or_create_material("glacial_ice"),
        "packed_snow": get_or_create_material("packed_snow"),
        "bone_ivory": get_or_create_material("bone_ivory"),
        "arctic_emission_cobalt": get_or_create_material("arctic_emission_cobalt"),
        "arctic_emission_aqua": get_or_create_material("arctic_emission_aqua"),
        "arctic_emission_gold": get_or_create_material("arctic_emission_gold"),
        "arctic_emission_rose": get_or_create_material("arctic_emission_rose"),
    }

    fur_parts = _build_fur_body(col, mats["lofi_yeti_fur"])
    fur_obj = join_objects(fur_parts, "Yeti_FurBody", col)
    recalc_mesh_normals(fur_obj)
    apply_smooth_by_angle(fur_obj, 42.0)

    skin_parts = _build_skin_parts(col, mats["lofi_yeti_skin"], mats["honed_obsidian"])
    skin_obj = join_objects(skin_parts, "Yeti_SkinParts", col)
    recalc_mesh_normals(skin_obj)
    apply_smooth_by_angle(skin_obj, 54.0)

    horns_obj = _build_horns(col, mats["lofi_yeti_skin"])
    eye_objs = _build_eye_variants(col, mats)
    mouth_objs = _build_mouth_variants(col, mats)

    arm_obj = _build_armature(col)
    _assign_weights(fur_obj, arm_obj, rigid_head=False)
    _assign_weights(skin_obj, arm_obj, rigid_head=False)
    _assign_weights(horns_obj, arm_obj, rigid_head=True)
    for o in eye_objs:
        _assign_weights(o, arm_obj, rigid_head=True)
    for o in mouth_objs:
        _assign_weights(o, arm_obj, rigid_head=True)

    _bake_eight_actions(arm_obj)

    # Restore idle_breathe as active action & reset to neutral frame 1 before exporting
    idle = bpy.data.actions.get("idle_breathe")
    if idle is not None:
        arm_obj.animation_data.action = idle
        bpy.context.scene.frame_set(1)
        arm_obj.animation_data.action = None

    export_objs = [arm_obj, fur_obj, skin_obj, horns_obj, *eye_objs, *mouth_objs]
    return export_asset_bundle(
        asset_name="lofi_yeti",
        objects=export_objs,
        out_dir=out_dir,
        mode=mode,
        texture_res=texture_res,
        lod_ratios={"lod0": 1.0, "lod1": 0.44, "lod2": 0.18},
        only_lod0=only_lod0,
    )


def _parse_args(argv: List[str]) -> argparse.Namespace:
    args_list = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser(description="Build Canonical Lofi Yeti GLB bundle.")
    p.add_argument("--out", default="output/models")
    p.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    p.add_argument("--res", type=int, default=2048)
    p.add_argument("--only-lod0", action="store_true")
    return p.parse_args(args_list)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    build_asset(Path(args.out), mode=args.mode, texture_res=args.res, only_lod0=args.only_lod0)
