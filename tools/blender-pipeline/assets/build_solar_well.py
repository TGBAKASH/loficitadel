"""Build Lofi Foundation Pakistan Solar Water Well cutaway diorama (`solar_well_lod{0,1,2}.glb`)."""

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
    create_torus_ring,
    ensure_collection,
    join_objects,
    recalc_mesh_normals,
    reset_scene,
)
from common.pbr_materials import get_or_create_material
from common.uv_bake_export import ExportResult, export_asset_bundle


def build_asset(out_dir: Path, mode: str = "fast", texture_res: int = 2048, only_lod0: bool = False) -> List[ExportResult]:
    reset_scene()
    col = ensure_collection("SolarWellDiorama")
    mats: Dict[str, bpy.types.Material] = {
        "dark_basalt": get_or_create_material("dark_basalt"),
        "honed_obsidian": get_or_create_material("honed_obsidian"),
        "brushed_solar_aluminum": get_or_create_material("brushed_solar_aluminum"),
        "stainless_steel_tank": get_or_create_material("stainless_steel_tank"),
        "brass_fittings": get_or_create_material("brass_fittings"),
        "solar_pv_glass": get_or_create_material("solar_pv_glass"),
        "clean_water": get_or_create_material("clean_water"),
        "anodized_mystic_gold": get_or_create_material("anodized_mystic_gold"),
        "arctic_emission_aqua": get_or_create_material("arctic_emission_aqua"),
    }

    parts: List[bpy.types.Object] = []

    # Cutaway concrete slab & underground strata revealing aquifer borehole (calibrated non-blooming basin)
    parts.append(create_beveled_box("Well_GroundSlab", (8.2, 6.2, 0.42), (0, 0, -0.21), (0, 0, 0), 0.05, 3, mats["dark_basalt"], col))
    parts.append(create_beveled_box("Well_StrataUpper", (3.6, 5.4, 1.35), (-2.1, 0, -1.1), (0, 0, 0), 0.04, 2, mats["honed_obsidian"], col))
    parts.append(create_beveled_box("Well_AquiferFloor", (7.8, 5.2, 0.18), (0, 0, -2.42), (0, 0, 0), 0.02, 1, mats["dark_basalt"], col))
    parts.append(create_beveled_box("Well_AquiferPool", (7.6, 5.0, 0.48), (0, 0, -2.1), (0, 0, 0), 0.04, 2, mats["clean_water"], col))
    for strip_y in (-2.42, 2.42):
        parts.append(create_beveled_box(f"Well_AquiferAccent_{strip_y}", (7.0, 0.10, 0.05), (0, strip_y, -1.86), (0, 0, 0), 0.01, 1, mats["arctic_emission_aqua"], col))

    # Borehole casing & submersible solar pump
    parts.append(create_cylinder_part("Well_BoreholePipe", 0.14, 0.14, 3.3, 18, (-1.8, 0.2, -0.65), (0, 0, 0), 0.01, 2, mats["stainless_steel_tank"], col))
    parts.append(create_cylinder_part("Well_SubmersiblePump", 0.24, 0.24, 0.68, 16, (-1.8, 0.2, -1.85), (0, 0, 0), 0.02, 2, mats["brass_fittings"], col))
    parts.append(create_torus_ring("Well_PumpCollar", 0.26, 0.035, 24, 10, (-1.8, 0.2, -1.55), (0, 0, 0), mats["arctic_emission_aqua"], col))

    # Sloped Solar PV Array truss (65,000 L/day clean water benchmark cluster)
    for i, x_off in enumerate((-2.85, -1.65, -0.45)):
        parts.append(create_cylinder_part(f"Well_PvLegFront_{i}", 0.06, 0.06, 1.5, 10, (x_off, -1.65, 0.75), (0, 0, 0), 0.008, 1, mats["brushed_solar_aluminum"], col))
        parts.append(create_cylinder_part(f"Well_PvLegBack_{i}", 0.06, 0.06, 2.35, 10, (x_off, -0.35, 1.18), (0, 0, 0), 0.008, 1, mats["brushed_solar_aluminum"], col))
        parts.append(create_beveled_box(f"Well_PvFrame_{i}", (1.12, 1.72, 0.08), (x_off, -1.0, 1.98), (math.radians(31.0), 0, 0), 0.015, 2, mats["brushed_solar_aluminum"], col))
        parts.append(create_beveled_box(f"Well_PvPanel_{i}", (1.02, 1.62, 0.04), (x_off, -1.0, 2.04), (math.radians(31.0), 0, 0), 0.008, 1, mats["solar_pv_glass"], col))

    # Solar Inverter cabinet
    parts.append(create_beveled_box("Well_InverterBox", (0.65, 0.42, 0.92), (-0.45, 0.65, 0.46), (0, 0, 0), 0.03, 2, mats["brushed_solar_aluminum"], col))
    parts.append(create_beveled_box("Well_InverterStrip", (0.38, 0.04, 0.08), (-0.45, 0.43, 0.72), (0, 0, 0), 0.006, 1, mats["arctic_emission_aqua"], col))

    # Dual stainless filtration tanks + UV sterilization chamber
    for idx, x_off in enumerate((0.65, 1.55)):
        parts.append(create_cylinder_part(f"Well_FilterTank_{idx}", 0.36, 0.36, 1.65, 22, (x_off, 0.65, 0.85), (0, 0, 0), 0.045, 3, mats["stainless_steel_tank"], col))
        parts.append(create_torus_ring(f"Well_FilterBandTop_{idx}", 0.37, 0.028, 28, 10, (x_off, 0.65, 1.48), (0, 0, 0), mats["brass_fittings"], col))
        parts.append(create_torus_ring(f"Well_FilterBandBot_{idx}", 0.37, 0.028, 28, 10, (x_off, 0.65, 0.28), (0, 0, 0), mats["brass_fittings"], col))

    parts.append(create_cylinder_part("Well_UvChamber", 0.14, 0.14, 1.15, 18, (2.25, 0.65, 1.05), (0, 0, 0), 0.02, 2, mats["arctic_emission_aqua"], col))

    # Elevated gravity tower & overhead water tank
    for sx in (-0.7, 0.7):
        for sy in (-0.7, 0.7):
            parts.append(create_beveled_box(f"Well_TowerLeg_{sx}_{sy}", (0.14, 0.14, 3.2), (2.7 + sx, -0.75 + sy, 1.6), (0, 0, 0), 0.015, 2, mats["brushed_solar_aluminum"], col))
    parts.append(create_beveled_box("Well_TowerDeck", (1.78, 1.78, 0.14), (2.7, -0.75, 3.2), (0, 0, 0), 0.025, 2, mats["dark_basalt"], col))
    parts.append(create_cylinder_part("Well_GravityTank", 0.78, 0.78, 1.55, 28, (2.7, -0.75, 4.05), (0, 0, 0), 0.06, 3, mats["stainless_steel_tank"], col))
    parts.append(create_torus_ring("Well_TankRingGold", 0.80, 0.04, 36, 10, (2.7, -0.75, 4.55), (0, 0, 0), mats["anodized_mystic_gold"], col))
    parts.append(create_cylinder_part("Well_TankWaterBand", 0.79, 0.79, 0.16, 28, (2.7, -0.75, 4.02), (0, 0, 0), 0.01, 1, mats["arctic_emission_aqua"], col))

    # Community brass tap stand & drainage basin
    parts.append(create_beveled_box("Well_TapWall", (1.95, 0.28, 1.15), (1.15, -1.85, 0.58), (0, 0, 0), 0.03, 2, mats["dark_basalt"], col))
    parts.append(create_beveled_box("Well_DrainBasin", (2.15, 0.88, 0.26), (1.15, -2.35, 0.13), (0, 0, 0), 0.025, 2, mats["honed_obsidian"], col))
    parts.append(create_beveled_box("Well_BasinWater", (1.88, 0.62, 0.06), (1.15, -2.35, 0.24), (0, 0, 0), 0.01, 1, mats["clean_water"], col))
    for i, tx in enumerate((0.55, 1.15, 1.75)):
        parts.append(create_cylinder_part(f"Well_TapSpout_{i}", 0.04, 0.04, 0.34, 12, (tx, -2.12, 0.84), (math.radians(90.0), 0, 0), 0.006, 1, mats["brass_fittings"], col))
        parts.append(create_cylinder_part(f"Well_TapStream_{i}", 0.018, 0.012, 0.56, 10, (tx, -2.28, 0.55), (0, 0, 0), 0.002, 1, mats["clean_water"], col))

    joined = join_objects(parts, "SolarWell_Diorama", col)
    recalc_mesh_normals(joined)
    apply_smooth_by_angle(joined, 38.0)

    return export_asset_bundle(
        asset_name="solar_well",
        objects=[joined],
        out_dir=out_dir,
        mode=mode,
        texture_res=texture_res,
        lod_ratios={"lod0": 1.0, "lod1": 0.45, "lod2": 0.18},
        only_lod0=only_lod0,
    )


def _parse_args(argv: List[str]) -> argparse.Namespace:
    args_list = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser(description="Build Pakistan Solar Water Well cutaway GLB bundle.")
    p.add_argument("--out", default="output/models")
    p.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    p.add_argument("--res", type=int, default=2048)
    p.add_argument("--only-lod0", action="store_true")
    return p.parse_args(args_list)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    build_asset(Path(args.out), mode=args.mode, texture_res=args.res, only_lod0=args.only_lod0)
