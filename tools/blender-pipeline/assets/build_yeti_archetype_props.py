"""Build TradePort-inspired iconic props & internal X-Ray skeleton (`prop_*_lod0.glb`, `yeti_xray_bones_lod0.glb`).

New canonical props matching `@lofitheyeti` X posts & TradePort Mystic Yetis #17/#282/#1630/#2216/#3080/#3565/#3569/#4796:
  - `prop_lofi_snowboard_lod0.glb`   (classic slanted cobalt snowboard strapped on back!)
  - `prop_diving_helm_lod0.glb`      (vintage brass deep-sea diving helm for Mariner Yeti!)
  - `prop_royal_cape_lod0.glb`       (crimson velvet ermine-trimmed royal cape!)
  - `prop_faceted_mask_lod0.glb`     (brushed-metal angular guardian mask!)
  - `prop_paladin_helm_lod0.glb`     (winged gold paladin helm!)
  - `prop_sui_tea_mug_lod0.glb`      (ceramic SUI TEA mug prop!)
  - `prop_headphones_vibe_lod0.glb`  (chunky Vibe Coder studio headphones!)
  - `prop_iced_sui_chain_lod0.glb`   (chunky gold chain w/ glowing cyan Sui-drop diamond pendant!)
  - `prop_crescent_moon_lod0.glb`    (floating crescent moon halo for Nightcrawler!)
  - `prop_walrus_tee_lod0.glb`       (teal Walrus Protocol chest harness/tee plate!)
  - `prop_snow_goggles_lod0.glb`     (optional forehead-mounted ski goggles!)
  - `yeti_xray_bones_lod0.glb`       (internal ivory skull, spine & ribcage visible inside X-Ray Yeti!)
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys
from typing import List

import bmesh
import bpy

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
    recalc_mesh_normals,
    reset_scene,
)
from common.pbr_materials import get_or_create_material
from common.uv_bake_export import ExportResult, export_asset_bundle


def _mats():
    return {
        n: get_or_create_material(n)
        for n in (
            "honed_obsidian",
            "brushed_solar_aluminum",
            "anodized_mystic_gold",
            "brass_fittings",
            "glacial_ice",
            "packed_snow",
            "lofi_scarf_cobalt",
            "crimson_velvet",
            "bone_ivory",
            "walrus_teal",
            "arctic_emission_cobalt",
            "arctic_emission_aqua",
            "arctic_emission_gold",
            "arctic_emission_rose",
            "clean_water",
        )
    }


def _sphere(name: str, loc, scale, mat, col, subdiv=2):
    m = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=subdiv, radius=1.0)
    for v in bm.verts:
        v.co.x *= scale[0]
        v.co.y *= scale[1]
        v.co.z *= scale[2]
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(m)
    bm.free()
    o = bpy.data.objects.new(name, m)
    o.location = loc
    col.objects.link(o)
    assign_material(o, mat)
    apply_smooth_by_angle(o, 55.0)
    return o


def _export(name: str, parts: List[bpy.types.Object], col, out_dir: Path, mode: str, res: int) -> List[ExportResult]:
    obj = join_objects(parts, name, col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 42.0)
    return export_asset_bundle(name, [obj], out_dir, mode=mode, texture_res=res, lod_ratios={"lod0": 1.0}, only_lod0=True)


def build_asset(out_dir: Path, mode: str = "fast", texture_res: int = 1024, only_lod0: bool = True) -> List[ExportResult]:
    results: List[ExportResult] = []

    # 1. Lofi Snowboard (`prop_lofi_snowboard_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropSnowboard")
    m = _mats()
    parts = [
        create_beveled_box("SB_Deck", (0.42, 0.055, 2.05), (0, 0, 0), (0, math.radians(16), 0), 0.022, 2, m["lofi_scarf_cobalt"], col),
        create_beveled_box("SB_TipTop", (0.38, 0.045, 0.34), (0.31, -0.05, 1.08), (math.radians(-18), math.radians(16), 0), 0.018, 2, m["arctic_emission_cobalt"], col),
        create_beveled_box("SB_TipBot", (0.38, 0.045, 0.34), (-0.31, -0.05, -1.08), (math.radians(18), math.radians(16), 0), 0.018, 2, m["packed_snow"], col),
        create_beveled_box("SB_Stripe", (0.14, 0.062, 1.48), (0, 0, 0), (0, math.radians(16), 0), 0.008, 1, m["packed_snow"], col),
        create_beveled_box("SB_BindA", (0.28, 0.09, 0.14), (0.10, -0.05, 0.36), (0, math.radians(16), 0), 0.01, 1, m["honed_obsidian"], col),
        create_beveled_box("SB_BindB", (0.28, 0.09, 0.14), (-0.10, -0.05, -0.36), (0, math.radians(16), 0), 0.01, 1, m["honed_obsidian"], col),
    ]
    results.extend(_export("prop_lofi_snowboard", parts, col, out_dir, mode, texture_res))

    # 2. Deep-Sea Brass Diving Helm (`prop_diving_helm_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropDivingHelm")
    m = _mats()
    parts = [
        _sphere("DH_Shell", (0, 0, 0.06), (0.43, 0.41, 0.44), m["brass_fittings"], col, 3),
        create_torus_ring("DH_Collar", 0.42, 0.06, 28, 10, (0, 0, -0.32), (0, 0, 0), m["brass_fittings"], col),
        create_torus_ring("DH_PortFront", 0.16, 0.032, 24, 10, (0, -0.40, 0.06), (math.radians(90), 0, 0), m["anodized_mystic_gold"], col),
        create_cylinder_part("DH_GlassFront", 0.14, 0.14, 0.04, 20, (0, -0.41, 0.06), (math.radians(90), 0, 0), 0.004, 1, m["clean_water"], col),
        create_torus_ring("DH_PortL", 0.10, 0.024, 20, 8, (-0.39, -0.10, 0.06), (0, math.radians(90), 0), m["anodized_mystic_gold"], col),
        create_torus_ring("DH_PortR", 0.10, 0.024, 20, 8, (0.39, -0.10, 0.06), (0, math.radians(90), 0), m["anodized_mystic_gold"], col),
        create_beveled_box("DH_GrilleV", (0.025, 0.04, 0.28), (0, -0.43, 0.06), (0, 0, 0), 0.004, 1, m["brass_fittings"], col),
        create_beveled_box("DH_GrilleH", (0.28, 0.04, 0.025), (0, -0.43, 0.06), (0, 0, 0), 0.004, 1, m["brass_fittings"], col),
    ]
    results.extend(_export("prop_diving_helm", parts, col, out_dir, mode, texture_res))

    # 3. Royal Ermine Cape (`prop_royal_cape_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropRoyalCape")
    m = _mats()
    parts = [
        create_beveled_box("RC_Back", (0.96, 0.12, 1.56), (0, 0.34, -0.78), (math.radians(10), 0, 0), 0.045, 2, m["crimson_velvet"], col),
        create_torus_ring("RC_FurCollar", 0.48, 0.095, 28, 12, (0, 0.02, 0.02), (0, 0, 0), m["packed_snow"], col),
        create_beveled_box("RC_Clasp", (0.20, 0.06, 0.12), (0, -0.34, -0.02), (0, 0, 0), 0.015, 2, m["anodized_mystic_gold"], col),
        create_beveled_box("RC_Hem", (1.02, 0.14, 0.16), (0, 0.48, -1.52), (math.radians(10), 0, 0), 0.03, 2, m["packed_snow"], col),
    ]
    results.extend(_export("prop_royal_cape", parts, col, out_dir, mode, texture_res))

    # 4. Faceted Metal Guardian Mask (`prop_faceted_mask_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropFacetedMask")
    m = _mats()
    parts = [
        create_beveled_box("FM_PlateL", (0.22, 0.08, 0.36), (-0.11, -0.34, -0.04), (0, math.radians(-10), math.radians(-16)), 0.015, 1, m["brushed_solar_aluminum"], col),
        create_beveled_box("FM_PlateR", (0.22, 0.08, 0.36), (0.11, -0.34, -0.04), (0, math.radians(10), math.radians(16)), 0.015, 1, m["brushed_solar_aluminum"], col),
        create_beveled_box("FM_Bridge", (0.08, 0.11, 0.30), (0, -0.38, -0.02), (0, 0, 0), 0.01, 1, m["anodized_mystic_gold"], col),
        create_beveled_box("FM_SlitL", (0.13, 0.03, 0.045), (-0.11, -0.39, 0.05), (0, 0, math.radians(-8)), 0.004, 1, m["arctic_emission_cobalt"], col),
        create_beveled_box("FM_SlitR", (0.13, 0.03, 0.045), (0.11, -0.39, 0.05), (0, 0, math.radians(8)), 0.004, 1, m["arctic_emission_cobalt"], col),
    ]
    results.extend(_export("prop_faceted_mask", parts, col, out_dir, mode, texture_res))

    # 5. Winged Gold Paladin Helm (`prop_paladin_helm_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropPaladinHelm")
    m = _mats()
    parts = [
        _sphere("PH_Crown", (0, 0.02, 0.10), (0.40, 0.36, 0.34), m["anodized_mystic_gold"], col, 2),
        create_beveled_box("PH_VisorRim", (0.56, 0.16, 0.08), (0, -0.26, 0.08), (0, 0, 0), 0.015, 1, m["anodized_mystic_gold"], col),
        create_beveled_box("PH_Crest", (0.07, 0.50, 0.16), (0, 0.04, 0.42), (0, 0, 0), 0.015, 1, m["arctic_emission_gold"], col),
    ]
    for sign in (-1, 1):
        for i in range(3):
            parts.append(create_beveled_box(f"PH_Wing_{sign}_{i}", (0.34 - i * 0.06, 0.04, 0.09), (sign * (0.44 + i * 0.05), 0.06, 0.22 + i * 0.10), (0, sign * math.radians(-26 - i * 10), sign * math.radians(-16)), 0.01, 1, m["packed_snow"], col))
    results.extend(_export("prop_paladin_helm", parts, col, out_dir, mode, texture_res))

    # 6. SUI TEA Ceramic Mug (`prop_sui_tea_mug_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropSuiTeaMug")
    m = _mats()
    parts = [
        create_cylinder_part("Mug_Body", 0.11, 0.10, 0.22, 20, (0, 0, 0.11), (0, 0, 0), 0.01, 1, m["packed_snow"], col),
        create_cylinder_part("Mug_Band", 0.113, 0.113, 0.07, 20, (0, 0, 0.11), (0, 0, 0), 0.005, 1, m["arctic_emission_cobalt"], col),
        create_torus_ring("Mug_Handle", 0.068, 0.018, 18, 8, (0.11, 0, 0.11), (math.radians(90), 0, 0), m["packed_snow"], col),
        create_cylinder_part("Mug_Tea", 0.095, 0.095, 0.02, 16, (0, 0, 0.20), (0, 0, 0), 0.002, 1, m["anodized_mystic_gold"], col),
    ]
    results.extend(_export("prop_sui_tea_mug", parts, col, out_dir, mode, texture_res))

    # 7. Vibe Coder Studio Headphones (`prop_headphones_vibe_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropHeadphones")
    m = _mats()
    parts = [
        create_torus_ring("HP_Band", 0.42, 0.038, 32, 12, (0, 0, 0.10), (math.radians(90), 0, 0), m["honed_obsidian"], col),
    ]
    for sign in (-1, 1):
        parts.append(create_cylinder_part(f"HP_Cup_{sign}", 0.135, 0.135, 0.10, 20, (sign * 0.43, -0.02, 0.0), (0, math.radians(90), 0), 0.015, 1, m["honed_obsidian"], col))
        parts.append(create_torus_ring(f"HP_Ring_{sign}", 0.11, 0.016, 20, 8, (sign * 0.485, -0.02, 0.0), (0, math.radians(90), 0), m["arctic_emission_cobalt"], col))
    results.extend(_export("prop_headphones_vibe", parts, col, out_dir, mode, texture_res))

    # 8. Iced Sui-Drop Chain (`prop_iced_sui_chain_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropIcedSuiChain")
    m = _mats()
    parts = [
        create_torus_ring("CH_Loop", 0.30, 0.028, 30, 10, (0, -0.06, 0.18), (math.radians(66), 0, 0), m["anodized_mystic_gold"], col),
        create_cylinder_part("CH_PendantTop", 0.08, 0.012, 0.18, 6, (0, -0.35, -0.02), (math.radians(10), 0, 0), 0.008, 1, m["glacial_ice"], col),
        create_cylinder_part("CH_PendantBot", 0.012, 0.08, 0.11, 6, (0, -0.35, -0.15), (math.radians(10), 0, 0), 0.008, 1, m["arctic_emission_cobalt"], col),
        create_torus_ring("CH_Bezel", 0.10, 0.018, 18, 8, (0, -0.35, -0.08), (math.radians(90), 0, 0), m["anodized_mystic_gold"], col),
    ]
    results.extend(_export("prop_iced_sui_chain", parts, col, out_dir, mode, texture_res))

    # 9. Crescent Moon Halo (`prop_crescent_moon_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropCrescentMoon")
    m = _mats()
    parts = []
    for i in range(13):
        ang = math.radians(-125 + i * 21)
        thick = 0.02 + 0.075 * math.sin((i / 12.0) * math.pi)
        x = math.sin(ang) * 0.56
        z = math.cos(ang) * 0.56
        parts.append(_sphere(f"CM_{i}", (x, 0.25, z), (thick, thick * 0.65, thick), m["arctic_emission_aqua"], col, 1))
    results.extend(_export("prop_crescent_moon", parts, col, out_dir, mode, texture_res))

    # 10. Walrus Protocol Tee Chest Plate (`prop_walrus_tee_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropWalrusTee")
    m = _mats()
    parts = [
        create_beveled_box("WT_Torso", (0.86, 0.64, 0.72), (0, 0, -0.04), (0, 0, 0), 0.06, 2, m["walrus_teal"], col),
        create_torus_ring("WT_Collar", 0.24, 0.04, 24, 8, (0, 0, 0.34), (0, 0, 0), m["packed_snow"], col),
        create_beveled_box("WT_LogoBand", (0.50, 0.04, 0.14), (0, -0.33, 0.06), (0, 0, 0), 0.01, 1, m["arctic_emission_aqua"], col),
    ]
    results.extend(_export("prop_walrus_tee", parts, col, out_dir, mode, texture_res))

    # 11. Forehead Snow Goggles (`prop_snow_goggles_lod0.glb`)
    reset_scene()
    col = ensure_collection("PropSnowGoggles")
    m = _mats()
    parts = [
        create_beveled_box("SG_Frame", (0.50, 0.12, 0.15), (0, -0.34, 0.16), (math.radians(-14), 0, 0), 0.032, 2, m["brushed_solar_aluminum"], col),
        create_beveled_box("SG_Lens", (0.43, 0.07, 0.10), (0, -0.38, 0.16), (math.radians(-14), 0, 0), 0.022, 2, m["arctic_emission_cobalt"], col),
        create_torus_ring("SG_Strap", 0.36, 0.025, 28, 10, (0, 0.0, 0.14), (math.radians(-6), 0, 0), m["honed_obsidian"], col),
    ]
    results.extend(_export("prop_snow_goggles", parts, col, out_dir, mode, texture_res))

    # 12. Internal X-Ray Skeleton (`yeti_xray_bones_lod0.glb`) — visible inside translucent X-Ray Spectral Yeti!
    reset_scene()
    col = ensure_collection("YetiXrayBones")
    m = _mats()
    parts = [
        # Skull
        _sphere("XR_Skull", (0, -0.02, 2.38), (0.24, 0.22, 0.25), m["bone_ivory"], col, 2),
        create_beveled_box("XR_Jaw", (0.24, 0.18, 0.12), (0, -0.09, 2.18), (0, 0, 0), 0.02, 1, m["bone_ivory"], col),
        _sphere("XR_OrbL", (-0.09, -0.20, 2.40), (0.06, 0.04, 0.06), m["arctic_emission_cobalt"], col, 1),
        _sphere("XR_OrbR", (0.09, -0.20, 2.40), (0.06, 0.04, 0.06), m["arctic_emission_cobalt"], col, 1),
        # Spine column
        create_cylinder_part("XR_Spine", 0.055, 0.065, 1.25, 10, (0, 0.08, 1.56), (0, 0, 0), 0.008, 1, m["bone_ivory"], col),
        # Pelvis
        create_torus_ring("XR_Pelvis", 0.19, 0.042, 20, 8, (0, 0.02, 0.96), (0, 0, 0), m["bone_ivory"], col),
    ]
    # 5 glowing ribcage hoops
    for r_i in range(5):
        rz = 1.92 - r_i * 0.13
        rad = 0.24 - abs(r_i - 1.5) * 0.02
        parts.append(create_torus_ring(f"XR_Rib_{r_i}", rad, 0.024, 20, 8, (0, -0.01, rz), (0, 0, 0), m["bone_ivory"], col))
    # Limbs (humerus + radius + femur + tibia)
    for sign in (-1, 1):
        parts.append(create_cylinder_part(f"XR_ArmU_{sign}", 0.038, 0.035, 0.56, 8, (sign * 0.55, 0.0, 1.68), (0, sign * math.radians(28), 0), 0.006, 1, m["bone_ivory"], col))
        parts.append(create_cylinder_part(f"XR_ArmL_{sign}", 0.032, 0.028, 0.54, 8, (sign * 0.77, -0.03, 1.22), (0, sign * math.radians(16), 0), 0.006, 1, m["bone_ivory"], col))
        parts.append(create_cylinder_part(f"XR_Femur_{sign}", 0.045, 0.040, 0.48, 8, (sign * 0.21, 0.01, 0.72), (0, 0, 0), 0.006, 1, m["bone_ivory"], col))
        parts.append(create_cylinder_part(f"XR_Tibia_{sign}", 0.036, 0.032, 0.44, 8, (sign * 0.24, 0.01, 0.30), (0, 0, 0), 0.006, 1, m["bone_ivory"], col))
    results.extend(_export("yeti_xray_bones", parts, col, out_dir, mode, texture_res))

    return results


def _parse_args(argv: List[str]) -> argparse.Namespace:
    args_list = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="output/models")
    p.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    p.add_argument("--res", type=int, default=1024)
    p.add_argument("--only-lod0", action="store_true")
    return p.parse_args(args_list)


if __name__ == "__main__":
    a = _parse_args(sys.argv)
    build_asset(Path(a.out), mode=a.mode, texture_res=a.res, only_lod0=a.only_lod0)
