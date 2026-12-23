"""Build 5 modular Blender 4.2 Yeti bone-socket props (`prop_*_lod0.glb`)."""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys
from typing import List

import bpy

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from common.mesh_utils import (
    apply_smooth_by_angle,
    create_beveled_box,
    create_cylinder_part,
    create_radial_array,
    create_torus_ring,
    ensure_collection,
    join_objects,
    recalc_mesh_normals,
    reset_scene,
)
from common.pbr_materials import get_or_create_material
from common.uv_bake_export import ExportResult, export_asset_bundle


def _mat_dict():
    return {
        n: get_or_create_material(n)
        for n in (
            "dark_basalt",
            "honed_obsidian",
            "brushed_solar_aluminum",
            "anodized_mystic_gold",
            "glacial_ice",
            "solar_pv_glass",
            "arctic_emission_cobalt",
            "arctic_emission_aqua",
            "arctic_emission_gold",
        )
    }


def _export_single(name: str, parts: List[bpy.types.Object], col, out_dir: Path, mode: str, res: int) -> List[ExportResult]:
    obj = join_objects(parts, name, col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 38.0)
    return export_asset_bundle(name, [obj], out_dir, mode=mode, texture_res=res, lod_ratios={"lod0": 1.0}, only_lod0=True)


def build_asset(out_dir: Path, mode: str = "fast", texture_res: int = 1024, only_lod0: bool = True) -> List[ExportResult]:
    results: List[ExportResult] = []

    # 1. Crown of Frost
    reset_scene()
    col = ensure_collection("PropCrownFrost")
    m = _mat_dict()
    parts = [
        create_torus_ring("Crown_Band", 0.30, 0.042, 32, 12, (0, 0, 0.04), (0, 0, 0), m["anodized_mystic_gold"], col),
        create_torus_ring("Crown_InnerGlow", 0.28, 0.018, 32, 8, (0, 0, 0.075), (0, 0, 0), m["arctic_emission_cobalt"], col),
    ]
    spire = create_cylinder_part("Crown_Spire", 0.048, 0.008, 0.22, 6, (0, 0, 0), (0, 0, 0), 0.004, 1, m["glacial_ice"], col)
    parts.extend(create_radial_array(spire, 6, 0.295, 0.16, 0.0, True, col, True))
    parts.append(create_cylinder_part("Crown_CenterPeak", 0.065, 0.01, 0.34, 6, (0, -0.295, 0.22), (math.radians(-8.0), 0, 0), 0.006, 1, m["anodized_mystic_gold"], col))
    results.extend(_export_single("prop_crown_frost", parts, col, out_dir, mode, texture_res))

    # 2. Walrus Helm
    reset_scene()
    col = ensure_collection("PropWalrusHelm")
    m = _mat_dict()
    parts = [
        create_cylinder_part("Helm_Shell", 0.36, 0.28, 0.34, 12, (0, 0, 0.06), (0, 0, 0), 0.03, 2, m["honed_obsidian"], col),
        create_beveled_box("Helm_Visor", (0.48, 0.14, 0.14), (0, -0.29, 0.02), (0, 0, 0), 0.02, 2, m["arctic_emission_aqua"], col),
        create_beveled_box("Helm_Crest", (0.08, 0.44, 0.14), (0, 0.02, 0.24), (0, 0, 0), 0.018, 2, m["anodized_mystic_gold"], col),
    ]
    for sign in (-1, 1):
        parts.append(create_cylinder_part(f"Helm_Tusk_{sign}", 0.045, 0.012, 0.32, 8, (sign * 0.28, -0.22, -0.06), (math.radians(32.0), sign * math.radians(18.0), 0), 0.005, 1, m["glacial_ice"], col))
    results.extend(_export_single("prop_walrus_helm", parts, col, out_dir, mode, texture_res))

    # 3. Cryo Staff
    reset_scene()
    col = ensure_collection("PropCryoStaff")
    m = _mat_dict()
    parts = [
        create_cylinder_part("Staff_Shaft", 0.032, 0.04, 1.85, 12, (0, 0, 0.92), (0, 0, 0), 0.005, 1, m["honed_obsidian"], col),
        create_torus_ring("Staff_GripGold", 0.044, 0.012, 18, 8, (0, 0, 0.85), (0, 0, 0), m["anodized_mystic_gold"], col),
        create_torus_ring("Staff_HeadRing", 0.19, 0.022, 24, 10, (0, 0, 1.98), (math.radians(90.0), 0, 0), m["anodized_mystic_gold"], col),
        create_cylinder_part("Staff_CrystalTop", 0.11, 0.015, 0.26, 6, (0, 0, 2.08), (0, 0, 0), 0.008, 1, m["arctic_emission_cobalt"], col),
        create_cylinder_part("Staff_CrystalBot", 0.015, 0.11, 0.20, 6, (0, 0, 1.85), (0, 0, 0), 0.008, 1, m["glacial_ice"], col),
    ]
    results.extend(_export_single("prop_cryo_staff", parts, col, out_dir, mode, texture_res))

    # 4. Solar Vest
    reset_scene()
    col = ensure_collection("PropSolarVest")
    m = _mat_dict()
    parts = [
        create_beveled_box("Vest_Core", (0.72, 0.44, 0.56), (0, 0, 0), (0, 0, 0), 0.04, 2, m["brushed_solar_aluminum"], col),
        create_beveled_box("Vest_PvPlateL", (0.24, 0.06, 0.34), (-0.18, -0.22, 0.04), (0, 0, 0), 0.01, 1, m["solar_pv_glass"], col),
        create_beveled_box("Vest_PvPlateR", (0.24, 0.06, 0.34), (0.18, -0.22, 0.04), (0, 0, 0), 0.01, 1, m["solar_pv_glass"], col),
        create_cylinder_part("Vest_BadgeCore", 0.08, 0.08, 0.05, 16, (0, -0.24, 0.12), (math.radians(90.0), 0, 0), 0.006, 1, m["arctic_emission_aqua"], col),
    ]
    results.extend(_export_single("prop_solar_vest", parts, col, out_dir, mode, texture_res))

    # 5. Aurora Wings
    reset_scene()
    col = ensure_collection("PropAuroraWings")
    m = _mat_dict()
    parts = [
        create_beveled_box("Wings_Hub", (0.24, 0.14, 0.34), (0, 0.12, 0), (0, 0, 0), 0.025, 2, m["anodized_mystic_gold"], col),
    ]
    for sign in (-1, 1):
        for i in range(3):
            parts.append(
                create_beveled_box(
                    f"Wing_Blade_{sign}_{i}",
                    (0.76 - i * 0.14, 0.04, 0.14),
                    (sign * (0.44 - i * 0.04), 0.16 + i * 0.03, 0.22 - i * 0.18),
                    (0, sign * math.radians(-22 + i * 18), sign * math.radians(-14)),
                    0.01,
                    1,
                    m["arctic_emission_cobalt"] if i == 0 else m["arctic_emission_aqua"] if i == 1 else m["glacial_ice"],
                    col,
                )
            )
    results.extend(_export_single("prop_aurora_wings", parts, col, out_dir, mode, texture_res))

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
