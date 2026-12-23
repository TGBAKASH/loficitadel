"""Build DeepBook, Yeti Shield, Walrus, Wellspring & YETI SQUAD prop GLB bundles (10 GLBs)."""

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
    create_chamfered_pillar,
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


def _mats():
    return {
        n: get_or_create_material(n)
        for n in (
            "dark_basalt",
            "honed_obsidian",
            "brushed_solar_aluminum",
            "anodized_mystic_gold",
            "brass_fittings",
            "glacial_ice",
            "solar_pv_glass",
            "arctic_emission_cobalt",
            "arctic_emission_aqua",
            "arctic_emission_gold",
            "arctic_emission_rose",
        )
    }


def _export(name, parts, col, out_dir, mode, res):
    obj = join_objects(parts, name, col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 38.0)
    return export_asset_bundle(name, [obj], out_dir, mode=mode, texture_res=res, lod_ratios={"lod0": 1.0}, only_lod0=True)


def build_asset(out_dir: Path, mode: str = "fast", texture_res: int = 1024, only_lod0: bool = True) -> List[ExportResult]:
    results: List[ExportResult] = []

    # 1. DeepBook Terminal Dais
    reset_scene()
    col = ensure_collection("DeepBookDais")
    m = _mats()
    parts = [
        create_beveled_box("Db_FrameNorth", (17.4, 0.55, 0.42), (0, 6.6, 0.1), (0, 0, 0), 0.04, 2, m["honed_obsidian"], col),
        create_beveled_box("Db_FrameSouth", (17.4, 0.55, 0.42), (0, -6.6, 0.1), (0, 0, 0), 0.04, 2, m["honed_obsidian"], col),
        create_beveled_box("Db_FrameWest", (0.55, 13.7, 0.42), (-8.5, 0, 0.1), (0, 0, 0), 0.04, 2, m["arctic_emission_aqua"], col),
        create_beveled_box("Db_FrameEast", (0.55, 13.7, 0.42), (8.5, 0, 0.1), (0, 0, 0), 0.04, 2, m["arctic_emission_gold"], col),
        create_beveled_box("Db_FloorPlate", (16.8, 12.8, 0.22), (0, 0, -0.11), (0, 0, 0), 0.03, 2, m["dark_basalt"], col),
    ]
    results.extend(_export("deepbook_terminal_dais", parts, col, out_dir, mode, texture_res))

    # 2. DeepBook Whale Monolith
    reset_scene()
    col = ensure_collection("DeepBookWhaleMonolith")
    m = _mats()
    parts = [
        create_cylinder_part("Whale_Base", 0.55, 0.42, 0.35, 6, (0, 0, 0.18), (0, 0, 0), 0.03, 2, m["dark_basalt"], col),
        create_chamfered_pillar("Whale_Spire", 4.8, 0.34, 0.18, 6, 0.025, (0, 0, 0.35), m["honed_obsidian"], col),
        create_torus_ring("Whale_Collar", 0.34, 0.035, 24, 8, (0, 0, 4.35), (0, 0, 0), m["anodized_mystic_gold"], col),
        create_cylinder_part("Whale_Cap", 0.24, 0.04, 0.65, 6, (0, 0, 5.45), (0, 0, 0), 0.015, 1, m["glacial_ice"], col),
    ]
    results.extend(_export("deepbook_whale_monolith", parts, col, out_dir, mode, texture_res))

    # 3. Shield Scanner Ring
    reset_scene()
    col = ensure_collection("ShieldScannerRing")
    m = _mats()
    parts = [
        create_torus_ring("Shield_RingOuter", 4.8, 0.14, 60, 14, (0, 0, 0), (math.radians(90.0), 0, 0), m["honed_obsidian"], col),
        create_torus_ring("Shield_RingGlow", 4.62, 0.038, 60, 10, (0, 0, 0), (math.radians(90.0), 0, 0), m["arctic_emission_cobalt"], col),
        create_torus_ring("Shield_RingInner", 4.15, 0.08, 48, 12, (0, 0, 0), (math.radians(24.0), math.radians(18.0), 0), m["anodized_mystic_gold"], col),
    ]
    results.extend(_export("shield_scanner_ring", parts, col, out_dir, mode, texture_res))

    # 4. Shield Sentinel Drone
    reset_scene()
    col = ensure_collection("ShieldSentinelDrone")
    m = _mats()
    parts = [
        create_beveled_box("ScanDrone_Body", (0.62, 0.72, 0.32), (0, 0, 0), (0, 0, 0), 0.05, 2, m["honed_obsidian"], col),
        create_cylinder_part("ScanDrone_Lens", 0.16, 0.12, 0.16, 16, (0, -0.36, 0), (math.radians(90.0), 0, 0), 0.01, 1, m["arctic_emission_cobalt"], col),
        create_beveled_box("ScanDrone_WingL", (0.48, 0.24, 0.05), (-0.48, 0.05, 0), (0, 0, math.radians(-14.0)), 0.01, 1, m["brushed_solar_aluminum"], col),
        create_beveled_box("ScanDrone_WingR", (0.48, 0.24, 0.05), (0.48, 0.05, 0), (0, 0, math.radians(14.0)), 0.01, 1, m["brushed_solar_aluminum"], col),
    ]
    results.extend(_export("shield_sentinel_drone", parts, col, out_dir, mode, texture_res))

    # 5. Walrus Server Node Rack
    reset_scene()
    col = ensure_collection("WalrusNodeRack")
    m = _mats()
    parts = [
        create_beveled_box("Rack_Chassis", (0.58, 0.44, 1.48), (0, 0, 0.74), (0, 0, 0), 0.035, 2, m["honed_obsidian"], col),
        create_beveled_box("Rack_TopCap", (0.64, 0.50, 0.12), (0, 0, 1.50), (0, 0, 0), 0.02, 2, m["brushed_solar_aluminum"], col),
        create_beveled_box("Rack_Base", (0.68, 0.52, 0.14), (0, 0, 0.07), (0, 0, 0), 0.02, 2, m["dark_basalt"], col),
        create_beveled_box("Rack_StatusStrip", (0.38, 0.04, 0.09), (0, -0.23, 1.24), (0, 0, 0), 0.008, 1, m["arctic_emission_aqua"], col),
    ]
    for z in (0.38, 0.62, 0.86, 1.04):
        parts.append(create_beveled_box(f"Rack_Fin_{z}", (0.44, 0.06, 0.08), (0, -0.21, z), (0, 0, 0), 0.008, 1, m["brushed_solar_aluminum"], col))
    results.extend(_export("walrus_node_rack", parts, col, out_dir, mode, texture_res))

    # 6. Walrus Quilt Bundle Cube
    reset_scene()
    col = ensure_collection("WalrusQuiltCube")
    m = _mats()
    parts = [create_beveled_box("Quilt_Frame", (1.24, 1.24, 1.24), (0, 0, 0.62), (0, 0, 0), 0.06, 2, m["anodized_mystic_gold"], col)]
    for x in (-0.32, 0.32):
        for y in (-0.32, 0.32):
            for z in (0.30, 0.94):
                parts.append(create_beveled_box(f"Quilt_Cell_{x}_{y}_{z}", (0.48, 0.48, 0.48), (x, y, z), (0, 0, 0), 0.04, 2, m["glacial_ice"], col))
    results.extend(_export("walrus_quilt_cube", parts, col, out_dir, mode, texture_res))

    # 7. Wellspring Village Brass Water Jugs
    reset_scene()
    col = ensure_collection("WellVillageJug")
    m = _mats()
    parts = [
        create_cylinder_part("Jug_BodyA", 0.22, 0.26, 0.34, 18, (-0.28, 0, 0.17), (0, 0, 0), 0.04, 2, m["brass_fittings"], col),
        create_cylinder_part("Jug_NeckA", 0.20, 0.10, 0.22, 18, (-0.28, 0, 0.44), (0, 0, 0), 0.02, 2, m["brass_fittings"], col),
        create_cylinder_part("Jug_BodyB", 0.18, 0.22, 0.28, 18, (0.28, 0.12, 0.14), (0, 0, 0), 0.035, 2, m["anodized_mystic_gold"], col),
        create_cylinder_part("Jug_NeckB", 0.16, 0.09, 0.18, 18, (0.28, 0.12, 0.36), (0, 0, 0), 0.015, 2, m["anodized_mystic_gold"], col),
    ]
    results.extend(_export("well_village_jug", parts, col, out_dir, mode, texture_res))

    # 8. Wellspring Telemetry Satellite
    reset_scene()
    col = ensure_collection("WellSatelliteNode")
    m = _mats()
    parts = [
        create_beveled_box("Sat_Core", (0.28, 0.28, 0.28), (0, 0, 0), (0, 0, 0), 0.03, 2, m["anodized_mystic_gold"], col),
        create_beveled_box("Sat_PanelL", (0.58, 0.24, 0.03), (-0.48, 0, 0), (0, 0, 0), 0.006, 1, m["solar_pv_glass"], col),
        create_beveled_box("Sat_PanelR", (0.58, 0.24, 0.03), (0.48, 0, 0), (0, 0, 0), 0.006, 1, m["solar_pv_glass"], col),
        create_cylinder_part("Sat_Dish", 0.14, 0.03, 0.14, 16, (0, -0.18, 0), (math.radians(90.0), 0, 0), 0.008, 1, m["arctic_emission_aqua"], col),
    ]
    results.extend(_export("well_satellite_node", parts, col, out_dir, mode, texture_res))

    # 9. YETI SQUAD 5-Station Holographic War Table (CENTERPIECE!)
    reset_scene()
    col = ensure_collection("SquadWarTable")
    m = _mats()
    parts = [
        create_cylinder_part("WarTable_Foot", 2.95, 2.2, 0.36, 10, (0, 0, 0.18), (0, 0, 0), 0.05, 3, m["dark_basalt"], col),
        create_cylinder_part("WarTable_Column", 1.35, 1.55, 0.85, 10, (0, 0, 0.78), (0, 0, 0), 0.04, 2, m["brushed_solar_aluminum"], col),
        create_cylinder_part("WarTable_Deck", 4.15, 4.35, 0.32, 10, (0, 0, 1.32), (0, 0, 0), 0.06, 3, m["honed_obsidian"], col),
        create_torus_ring("WarTable_GoldRim", 4.32, 0.065, 60, 12, (0, 0, 1.48), (0, 0, 0), m["anodized_mystic_gold"], col),
        create_torus_ring("WarTable_HoloRing", 2.65, 0.048, 60, 12, (0, 0, 1.50), (0, 0, 0), m["arctic_emission_cobalt"], col),
        create_cylinder_part("WarTable_CoreLens", 1.25, 1.05, 0.12, 24, (0, 0, 1.48), (0, 0, 0), 0.02, 2, m["glacial_ice"], col),
    ]
    station = create_torus_ring("WarTable_Station", 0.56, 0.045, 28, 10, (0, 0, 0), (0, 0, 0), m["arctic_emission_aqua"], col)
    parts.extend(create_radial_array(station, 5, 3.45, 1.50, 0.0, True, col, True))
    results.extend(_export("squad_war_table", parts, col, out_dir, mode, texture_res))

    # 10. YETI SQUAD Specialist Drone Avatar (instanced x5 with unique crew colors!)
    reset_scene()
    col = ensure_collection("SquadDroneAvatar")
    m = _mats()
    parts = [
        create_cylinder_part("Drone_Shell", 0.44, 0.38, 0.46, 14, (0, 0, 0.24), (0, 0, 0), 0.06, 3, m["honed_obsidian"], col),
        create_beveled_box("Drone_Visor", (0.58, 0.16, 0.18), (0, -0.34, 0.26), (0, 0, 0), 0.03, 2, m["glacial_ice"], col),
        create_torus_ring("Drone_StatusHalo", 0.52, 0.042, 36, 10, (0, 0, 0.62), (0, 0, 0), m["arctic_emission_cobalt"], col),
        create_cylinder_part("Drone_Antenna", 0.035, 0.015, 0.38, 10, (0, 0.16, 0.64), (0, 0, 0), 0.005, 1, m["anodized_mystic_gold"], col),
        create_beveled_box("Drone_FinL", (0.28, 0.12, 0.22), (-0.48, 0.06, 0.24), (0, 0, math.radians(-18.0)), 0.02, 2, m["brushed_solar_aluminum"], col),
        create_beveled_box("Drone_FinR", (0.28, 0.12, 0.22), (0.48, 0.06, 0.24), (0, 0, math.radians(18.0)), 0.02, 2, m["brushed_solar_aluminum"], col),
        create_cylinder_part("Drone_Thruster", 0.24, 0.12, 0.16, 14, (0, 0, -0.02), (0, 0, 0), 0.02, 2, m["arctic_emission_aqua"], col),
    ]
    results.extend(_export("squad_drone_avatar", parts, col, out_dir, mode, texture_res))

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
