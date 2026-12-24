"""Upgrade canonical `@lofitheyeti` Hero Yeti (`lofi_yeti_lod{0,1,2}.glb`) with:
  - 12 procedural facial Shape Keys (morph targets) exported cleanly into glTF
  - 14 baked NLA actions (`idle_breathe`, `grillz_flex`, `vibe_coder_lean`,
    `snowboard_stance`, `meditate_think`, `shield_alert`, `celebrate_water`,
    `strike_combo`, `walk_cycle`, `turn_left_scan`, `reach_console`,
    `analyze_scan`, `veto_slam`, `victory_leap`)
  - Optional RTX 4050 Cycles 2K PBR texture bake (`--mode full-bake`)
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys
from typing import Callable, List

import bpy
from mathutils import Vector

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from assets.build_lofi_yeti import (
    _assign_weights,
    _bake_eight_actions,
    _build_armature,
    _build_eye_variants,
    _build_fur_body,
    _build_horns,
    _build_mouth_variants,
    _build_skin_parts,
    _create_action,
)
from common.mesh_utils import (
    apply_smooth_by_angle,
    ensure_collection,
    join_objects,
    recalc_mesh_normals,
    reset_scene,
)
from common.pbr_materials import get_or_create_material
from common.uv_bake_export import ExportResult, export_asset_bundle


def _add_shape_key(
    obj: bpy.types.Object,
    name: str,
    displace_fn: Callable[[Vector], Vector],
) -> None:
    if obj.type != "MESH" or obj.data is None or len(obj.data.vertices) == 0:
        return
    if obj.data.shape_keys is None:
        obj.shape_key_add(name="Basis", from_mix=False)
    kb = obj.shape_key_add(name=name, from_mix=False)
    basis = obj.data.shape_keys.key_blocks["Basis"]
    for i, bvert in enumerate(basis.data):
        delta = displace_fn(bvert.co.copy())
        kb.data[i].co = bvert.co + delta


def add_twelve_facial_shape_keys(
    skin_obj: bpy.types.Object,
    eye_objs: List[bpy.types.Object],
    mouth_objs: List[bpy.types.Object],
) -> List[str]:
    """Attach 12 facial Shape Keys across SkinParts, Eyes, and Mouths."""
    # Head-local approximate anchors in LofiYeti world coords (height ~2.10..2.70m, front -Y)
    EYE_L_X = -0.145
    EYE_R_X = 0.145
    EYE_Z = 2.40
    BROW_Z = 2.47
    MOUTH_Z = 2.15
    EAR_X = 0.42

    def is_eye_left(co: Vector) -> bool:
        return co.z > 2.28 and co.z < 2.55 and co.y < -0.18 and co.x < -0.02

    def is_eye_right(co: Vector) -> bool:
        return co.z > 2.28 and co.z < 2.55 and co.y < -0.18 and co.x > 0.02

    def is_brow(co: Vector) -> bool:
        return co.z >= BROW_Z - 0.05 and co.z <= BROW_Z + 0.10 and co.y < -0.22

    def is_mouth(co: Vector) -> bool:
        return co.z >= 2.00 and co.z <= MOUTH_Z + 0.14 and co.y < -0.20

    def is_cheek(co: Vector) -> bool:
        return co.z >= 2.10 and co.z <= 2.34 and abs(co.x) > 0.16 and co.y < -0.12

    def is_ear(co: Vector) -> bool:
        return co.z >= 2.25 and co.z <= 2.55 and abs(co.x) >= EAR_X - 0.06

    # Apply to eye meshes + skin lids
    for obj in [skin_obj, *eye_objs]:
        _add_shape_key(obj, "blink_L", lambda co: Vector((0.0, 0.0, -0.045)) if is_eye_left(co) and co.z > EYE_Z else Vector())
        _add_shape_key(obj, "blink_R", lambda co: Vector((0.0, 0.0, -0.045)) if is_eye_right(co) and co.z > EYE_Z else Vector())
        _add_shape_key(obj, "wink_right", lambda co: Vector((0.0, 0.0, -0.052)) if is_eye_right(co) and co.z > EYE_Z else Vector())
        _add_shape_key(obj, "squint_scan", lambda co: Vector((0.0, -0.008, -0.024 if co.z > EYE_Z else 0.018)) if (is_eye_left(co) or is_eye_right(co)) else Vector())

    # Apply brow / cheek / ear morphs to skin_obj
    _add_shape_key(skin_obj, "brow_furrow", lambda co: Vector((-0.018 if co.x > 0 else 0.018, -0.015, -0.032)) if is_brow(co) else Vector())
    _add_shape_key(skin_obj, "brow_raise", lambda co: Vector((0.0, -0.01, 0.038)) if is_brow(co) else Vector())
    _add_shape_key(skin_obj, "cheek_puff", lambda co: Vector((0.028 if co.x > 0 else -0.028, -0.022, 0.012)) if is_cheek(co) else Vector())
    _add_shape_key(skin_obj, "ear_twitch", lambda co: Vector((0.02 if co.x > 0 else -0.02, 0.015, 0.036)) if is_ear(co) else Vector())

    # Apply mouth morphs to skin_obj & mouth meshes
    for obj in [skin_obj, *mouth_objs]:
        _add_shape_key(obj, "smirk_wide", lambda co: Vector((0.034 if co.x > 0 else -0.015, -0.012, 0.022 if co.x > 0.04 else 0.0)) if is_mouth(co) else Vector())
        _add_shape_key(obj, "grin_open", lambda co: Vector((0.038 * (1 if co.x >= 0 else -1), -0.015, 0.018 if co.z > MOUTH_Z else -0.025)) if is_mouth(co) else Vector())
        _add_shape_key(obj, "jaw_drop", lambda co: Vector((0.0, 0.012, -0.055)) if is_mouth(co) and co.z < MOUTH_Z else Vector())
        _add_shape_key(obj, "snarl_veto", lambda co: Vector((0.012 * (1 if co.x >= 0 else -1), -0.026, 0.028 if co.z > MOUTH_Z else -0.015)) if is_mouth(co) else Vector())

    return [
        "blink_L",
        "blink_R",
        "brow_furrow",
        "brow_raise",
        "smirk_wide",
        "grin_open",
        "jaw_drop",
        "snarl_veto",
        "squint_scan",
        "wink_right",
        "cheek_puff",
        "ear_twitch",
    ]


def bake_six_additional_actions(arm_obj: bpy.types.Object) -> None:
    """Append 6 more NLA locomotion & interaction actions (total 14 NLA clips)."""
    bpy.context.view_layer.objects.active = arm_obj

    _create_action(arm_obj, "walk_cycle", [
        (1, {"thigh.L": (-24, 0, 0), "shin.L": (20, 0, 0), "thigh.R": (22, 0, 0), "shin.R": (8, 0, 0), "upperarm.L": (18, 0, -6), "upperarm.R": (-20, 0, 6), "spine": (4, -6, 0)}, (0, 0, -0.02)),
        (15, {"thigh.L": (22, 0, 0), "shin.L": (8, 0, 0), "thigh.R": (-24, 0, 0), "shin.R": (20, 0, 0), "upperarm.L": (-20, 0, -6), "upperarm.R": (18, 0, 6), "spine": (4, 6, 0)}, (0, 0, -0.02)),
        (29, {"thigh.L": (-24, 0, 0), "shin.L": (20, 0, 0), "thigh.R": (22, 0, 0), "shin.R": (8, 0, 0), "upperarm.L": (18, 0, -6), "upperarm.R": (-20, 0, 6), "spine": (4, -6, 0)}, (0, 0, -0.02)),
    ])

    _create_action(arm_obj, "turn_left_scan", [
        (1, {"spine": (0, 0, 0), "head": (0, 0, 0)}, (0, 0, 0)),
        (18, {"spine": (4, 24, 0), "chest": (4, 14, 0), "head": (-4, 28, 0), "upperarm.L": (-24, 0, -14), "forearm.L": (-40, 0, 0)}, (0, 0, 0.01)),
        (36, {"spine": (0, 0, 0), "head": (0, 0, 0)}, (0, 0, 0)),
    ])

    _create_action(arm_obj, "reach_console", [
        (1, {"spine": (4, 0, 0)}, (0, 0, 0)),
        (20, {"spine": (14, -10, 0), "chest": (10, -8, 0), "head": (8, -6, 0), "upperarm.R": (-68, -12, 16), "forearm.R": (-22, 0, 0), "hand.R": (-12, 0, 0)}, (0, -0.04, -0.02)),
        (40, {"spine": (4, 0, 0)}, (0, 0, 0)),
    ])

    _create_action(arm_obj, "analyze_scan", [
        (1, {"spine": (5, 0, 0), "head": (10, 8, 0), "upperarm.L": (-42, 14, -12), "forearm.L": (-64, 0, 0)}, (0, 0, 0)),
        (22, {"spine": (7, -6, 0), "head": (6, -10, 0), "upperarm.L": (-46, 16, -14), "forearm.L": (-70, 0, 0), "upperarm.R": (-38, -12, 14), "forearm.R": (-52, 0, 0)}, (0, 0, 0.01)),
        (44, {"spine": (5, 0, 0), "head": (10, 8, 0), "upperarm.L": (-42, 14, -12), "forearm.L": (-64, 0, 0)}, (0, 0, 0)),
    ])

    _create_action(arm_obj, "veto_slam", [
        (1, {"spine": (-6, 0, 0), "upperarm.L": (-110, 0, -24), "upperarm.R": (-110, 0, 24)}, (0, 0, 0.04)),
        (12, {"spine": (20, 0, 0), "chest": (14, 0, 0), "head": (10, 0, 0), "upperarm.L": (-45, 22, -16), "forearm.L": (-62, 0, 0), "upperarm.R": (-45, -22, 16), "forearm.R": (-62, 0, 0)}, (0, -0.05, -0.08)),
        (32, {"spine": (0, 0, 0)}, (0, 0, 0)),
    ])

    _create_action(arm_obj, "victory_leap", [
        (1, {"thigh.L": (-22, 0, 0), "shin.L": (28, 0, 0), "thigh.R": (-22, 0, 0), "shin.R": (28, 0, 0), "spine": (12, 0, 0)}, (0, 0, -0.10)),
        (16, {"thigh.L": (8, 0, -6), "thigh.R": (8, 0, 6), "spine": (-10, 0, 0), "upperarm.L": (-152, 0, -22), "upperarm.R": (-152, 0, 22), "head": (-16, 0, 0)}, (0, 0, 0.34)),
        (34, {"thigh.L": (0, 0, 0), "thigh.R": (0, 0, 0), "spine": (0, 0, 0)}, (0, 0, 0.0)),
    ])


def build_asset(
    out_dir: Path,
    mode: str = "fast",
    texture_res: int = 1024,
    only_lod0: bool = False,
) -> List[ExportResult]:
    reset_scene()
    col = ensure_collection("CanonicalLofiYetiV2")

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

    # Add 12 real glTF Shape Keys across head, eyes, and mouths
    shape_keys = add_twelve_facial_shape_keys(skin_obj, eye_objs, mouth_objs)
    print(f"[YETI_V2] Added {len(shape_keys)} facial morph targets: {shape_keys}")

    arm_obj = _build_armature(col)
    _assign_weights(fur_obj, arm_obj, rigid_head=False)
    _assign_weights(skin_obj, arm_obj, rigid_head=False)
    _assign_weights(horns_obj, arm_obj, rigid_head=True)
    for o in eye_objs:
        _assign_weights(o, arm_obj, rigid_head=True)
    for o in mouth_objs:
        _assign_weights(o, arm_obj, rigid_head=True)

    _bake_eight_actions(arm_obj)
    bake_six_additional_actions(arm_obj)
    print(f"[YETI_V2] Baked {len(bpy.data.actions)} NLA actions onto {arm_obj.name}")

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
    p = argparse.ArgumentParser(description="Build Canonical Lofi Yeti v2 GLB bundle (12 morphs + 14 NLA clips).")
    p.add_argument("--out", default="apps/web/public/models")
    p.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    p.add_argument("--res", type=int, default=2048)
    p.add_argument("--only-lod0", action="store_true")
    return p.parse_args(args_list)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    build_asset(Path(args.out), mode=args.mode, texture_res=args.res, only_lod0=args.only_lod0)
