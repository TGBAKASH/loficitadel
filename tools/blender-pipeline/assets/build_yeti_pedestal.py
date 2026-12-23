"""Build Mystic Yeti 4-tier holographic pedestals & YetiPass chassis tablet."""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys
from typing import Dict, List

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


TIER_SPECS = {
    "og": {"accent": "arctic_emission_cobalt", "trim": "brushed_solar_aluminum", "pillars": 4, "crown": False},
    "sage": {"accent": "arctic_emission_aqua", "trim": "brushed_solar_aluminum", "pillars": 6, "crown": False},
    "legend": {"accent": "arctic_emission_cobalt", "trim": "anodized_mystic_gold", "pillars": 8, "crown": True},
    "mystic": {"accent": "arctic_emission_gold", "trim": "anodized_mystic_gold", "pillars": 10, "crown": True},
}


def _build_pedestal(tier: str, col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> bpy.types.Object:
    spec = TIER_SPECS[tier]
    parts: List[bpy.types.Object] = []
    sides = 8 if tier in ("og", "sage") else 12
    parts.append(create_cylinder_part(f"Ped_{tier}_Base", 2.15, 1.92, 0.34, sides, (0, 0, 0.17), (0, 0, 0), 0.045, 3, mats["dark_basalt"], col))
    parts.append(create_cylinder_part(f"Ped_{tier}_Plinth", 1.72, 1.56, 0.48, sides, (0, 0, 0.56), (0, 0, 0), 0.04, 3, mats["honed_obsidian"], col))
    parts.append(create_torus_ring(f"Ped_{tier}_GlowBase", 1.88, 0.042, 48, 12, (0, 0, 0.36), (0, 0, 0), mats[spec["accent"]], col))
    parts.append(create_torus_ring(f"Ped_{tier}_TopTrim", 1.54, 0.05, 48, 12, (0, 0, 0.81), (0, 0, 0), mats[spec["trim"]], col))
    parts.append(create_cylinder_part(f"Ped_{tier}_Lens", 1.24, 1.18, 0.08, 24, (0, 0, 0.81), (0, 0, 0), 0.015, 2, mats["glacial_ice"], col))

    fin = create_beveled_box(f"Ped_{tier}_Fin", (0.16, 0.12, 1.02), (0, 0, 0), (0, math.radians(-14.0), 0), 0.018, 2, mats[spec["trim"]], col)
    parts.extend(create_radial_array(fin, int(spec["pillars"]), 1.66, 0.58, 0.0, True, col, True))

    if spec["crown"]:
        parts.append(create_torus_ring(f"Ped_{tier}_Halo", 1.75, 0.045, 56, 12, (0, 0, 3.65), (math.radians(8.0), 0, 0), mats[spec["trim"]], col))
        parts.append(create_torus_ring(f"Ped_{tier}_HaloGlow", 1.75, 0.028, 56, 10, (0, 0, 3.65), (math.radians(8.0), 0, 0), mats[spec["accent"]], col))
        spire = create_cylinder_part(f"Ped_{tier}_Spire", 0.09, 0.02, 0.52, 6, (0, 0, 0), (0, 0, 0), 0.008, 1, mats[spec["trim"]], col)
        parts.extend(create_radial_array(spire, 8 if tier == "legend" else 12, 1.74, 3.92, 0.0, True, col, True))

    joined = join_objects(parts, f"YetiPedestal_{tier}", col)
    recalc_mesh_normals(joined)
    apply_smooth_by_angle(joined, 38.0)
    return joined


def _build_yetipass_slab(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> bpy.types.Object:
    parts: List[bpy.types.Object] = []
    parts.append(create_beveled_box("YetiPass_Body", (1.62, 0.12, 2.38), (0, 0, 1.25), (0, 0, 0), 0.04, 3, mats["honed_obsidian"], col))
    parts.append(create_beveled_box("YetiPass_GoldFrame", (1.72, 0.08, 2.48), (0, 0.01, 1.25), (0, 0, 0), 0.032, 3, mats["anodized_mystic_gold"], col))
    parts.append(create_beveled_box("YetiPass_GlassPlate", (1.42, 0.04, 2.12), (0, -0.068, 1.25), (0, 0, 0), 0.012, 2, mats["glacial_ice"], col))
    parts.append(create_beveled_box("YetiPass_HeaderStrip", (1.16, 0.025, 0.08), (0, -0.085, 2.14), (0, 0, 0), 0.008, 1, mats["arctic_emission_cobalt"], col))
    parts.append(create_beveled_box("YetiPass_ChipInlay", (0.28, 0.025, 0.22), (-0.42, -0.085, 1.62), (0, 0, 0), 0.01, 2, mats["anodized_mystic_gold"], col))
    joined = join_objects(parts, "YetiPass_Slab", col)
    recalc_mesh_normals(joined)
    apply_smooth_by_angle(joined, 38.0)
    return joined


def build_asset(out_dir: Path, mode: str = "fast", texture_res: int = 2048, only_lod0: bool = True) -> List[ExportResult]:
    results: List[ExportResult] = []
    mat_names = [
        "dark_basalt",
        "honed_obsidian",
        "brushed_solar_aluminum",
        "anodized_mystic_gold",
        "glacial_ice",
        "arctic_emission_cobalt",
        "arctic_emission_aqua",
        "arctic_emission_gold",
    ]
    for tier in ("og", "sage", "legend", "mystic"):
        reset_scene()
        col = ensure_collection(f"YetiPedestal_{tier}")
        mats = {n: get_or_create_material(n) for n in mat_names}
        obj = _build_pedestal(tier, col, mats)
        results.extend(
            export_asset_bundle(
                asset_name=f"yeti_pedestal_{tier}",
                objects=[obj],
                out_dir=out_dir,
                mode=mode,
                texture_res=texture_res,
                lod_ratios={"lod0": 1.0},
                only_lod0=True,
            )
        )

    reset_scene()
    col = ensure_collection("YetiPassSlab")
    mats = {n: get_or_create_material(n) for n in mat_names}
    slab = _build_yetipass_slab(col, mats)
    results.extend(
        export_asset_bundle(
            asset_name="yetipass_slab",
            objects=[slab],
            out_dir=out_dir,
            mode=mode,
            texture_res=texture_res,
            lod_ratios={"lod0": 1.0},
            only_lod0=True,
        )
    )
    return results


def _parse_args(argv: List[str]) -> argparse.Namespace:
    args_list = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser(description="Build Yeti pedestals & YetiPass GLBs.")
    p.add_argument("--out", default="output/models")
    p.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    p.add_argument("--res", type=int, default=2048)
    p.add_argument("--only-lod0", action="store_true")
    return p.parse_args(args_list)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    build_asset(Path(args.out), mode=args.mode, texture_res=args.res, only_lod0=args.only_lod0)
