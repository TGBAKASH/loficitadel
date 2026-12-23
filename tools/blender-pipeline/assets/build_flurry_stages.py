"""Build 3 sculpted Flurry Studio photo-booth stages (`stage_*_lod0.glb`)."""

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
            "glacial_ice",
            "solar_pv_glass",
            "packed_snow",
            "arctic_emission_cobalt",
            "arctic_emission_aqua",
            "arctic_emission_gold",
        )
    }


def _export(name, parts, col, out_dir, mode, res):
    obj = join_objects(parts, name, col)
    recalc_mesh_normals(obj)
    apply_smooth_by_angle(obj, 38.0)
    return export_asset_bundle(name, [obj], out_dir, mode=mode, texture_res=res, lod_ratios={"lod0": 1.0}, only_lod0=True)


def build_asset(out_dir: Path, mode: str = "fast", texture_res: int = 1024, only_lod0: bool = True) -> List[ExportResult]:
    results: List[ExportResult] = []

    # 1. Tokyo Alley Stage (layered arctic cyber-lantern alley, zero neon pink!)
    reset_scene()
    col = ensure_collection("StageTokyoAlley")
    m = _mats()
    parts = [
        create_beveled_box("Tokyo_StreetDeck", (13.0, 12.0, 0.34), (0, -0.4, -0.17), (0, 0, 0), 0.04, 2, m["honed_obsidian"], col),
        create_beveled_box("Tokyo_CurbLeft", (1.2, 11.4, 0.16), (-5.2, -0.4, 0.08), (0, 0, 0), 0.02, 1, m["packed_snow"], col),
        create_beveled_box("Tokyo_CurbRight", (1.2, 11.4, 0.16), (5.2, -0.4, 0.08), (0, 0, 0), 0.02, 1, m["packed_snow"], col),
    ]
    for sx in (-3.6, 3.6):
        parts.append(create_chamfered_pillar(f"Tokyo_GatePillar_{sx}", 5.6, 0.5, 0.38, 8, 0.025, (sx, -3.2, 0.0), m["dark_basalt"], col))
        parts.append(create_beveled_box(f"Tokyo_Facade_{sx}", (2.1, 8.2, 7.2), (sx * 1.48, -1.6, 3.6), (0, 0, 0), 0.06, 2, m["dark_basalt"], col))
        parts.append(create_beveled_box(f"Tokyo_TowerRear_{sx}", (2.8, 3.0, 9.8), (sx * 1.15, -5.8, 4.9), (0, 0, 0), 0.06, 2, m["honed_obsidian"], col))
        parts.append(create_beveled_box(f"Tokyo_Canopy_{sx}", (1.3, 6.2, 0.16), (sx * 1.12, -1.2, 2.55), (0, 0, 0), 0.02, 1, m["brushed_solar_aluminum"], col))
        for lz in (1.6, 3.1, 4.5):
            parts.append(create_beveled_box(f"Tokyo_Lantern_{sx}_{lz}", (0.36, 0.36, 0.58), (sx * 0.92, -2.5, lz), (0, 0, 0), 0.02, 1, m["arctic_emission_gold"] if lz < 3 else m["arctic_emission_cobalt"], col))
        for wy in (1.8, 3.8, 5.8):
            parts.append(create_beveled_box(f"Tokyo_SignStrip_{sx}_{wy}", (0.08, 1.4, 0.22), (sx * 1.18, -3.2, wy), (0, 0, 0), 0.01, 1, m["arctic_emission_aqua"], col))
    parts.append(create_beveled_box("Tokyo_BeamTop", (9.6, 0.62, 0.50), (0, -3.2, 5.4), (0, 0, 0), 0.04, 2, m["honed_obsidian"], col))
    parts.append(create_beveled_box("Tokyo_BeamCap", (10.6, 0.85, 0.22), (0, -3.2, 5.82), (0, 0, 0), 0.03, 1, m["packed_snow"], col))
    parts.append(create_beveled_box("Tokyo_BeamGlow", (6.8, 0.14, 0.08), (0, -2.86, 5.22), (0, 0, 0), 0.01, 1, m["arctic_emission_aqua"], col))
    parts.append(create_beveled_box("Tokyo_DrainLineL", (0.12, 10.6, 0.04), (-1.4, -0.5, 0.01), (0, 0, 0), 0.01, 1, m["arctic_emission_cobalt"], col))
    parts.append(create_beveled_box("Tokyo_DrainLineR", (0.12, 10.6, 0.04), (1.4, -0.5, 0.01), (0, 0, 0), 0.01, 1, m["arctic_emission_cobalt"], col))
    results.extend(_export("stage_tokyo_alley", parts, col, out_dir, mode, texture_res))

    # 2. Solar Ridge Stage (tiered terrace + solar battery banks + mountain monoliths)
    reset_scene()
    col = ensure_collection("StageSolarRidge")
    m = _mats()
    parts = [
        create_cylinder_part("Ridge_Terrace", 6.8, 6.2, 0.42, 16, (0, 0, -0.21), (0, 0, 0), 0.05, 2, m["dark_basalt"], col),
        create_cylinder_part("Ridge_SnowCap", 5.8, 5.5, 0.08, 16, (0, 0, 0.02), (0, 0, 0), 0.02, 1, m["packed_snow"], col),
        create_torus_ring("Ridge_AquaTrack", 4.6, 0.055, 48, 10, (0, 0, 0.06), (0, 0, 0), m["arctic_emission_aqua"], col),
        create_beveled_box("Ridge_BatteryBank", (2.6, 1.0, 1.3), (0, -4.4, 0.65), (0, 0, 0), 0.04, 2, m["brushed_solar_aluminum"], col),
        create_beveled_box("Ridge_BatteryStrip", (2.1, 0.06, 0.14), (0, -3.88, 0.88), (0, 0, 0), 0.01, 1, m["arctic_emission_gold"], col),
    ]
    for i, x in enumerate((-3.4, 3.4)):
        parts.append(create_beveled_box(f"Ridge_PvFrame_{i}", (2.6, 1.9, 0.12), (x, -3.1, 2.2), (math.radians(34.0), 0, math.radians(-18 * (1 if x > 0 else -1))), 0.02, 2, m["brushed_solar_aluminum"], col))
        parts.append(create_beveled_box(f"Ridge_PvPanel_{i}", (2.4, 1.7, 0.04), (x, -3.05, 2.28), (math.radians(34.0), 0, math.radians(-18 * (1 if x > 0 else -1))), 0.01, 1, m["solar_pv_glass"], col))
        parts.append(create_cylinder_part(f"Ridge_PvPost_{i}", 0.12, 0.12, 2.1, 12, (x, -3.2, 1.05), (0, 0, 0), 0.01, 1, m["brushed_solar_aluminum"], col))
        parts.append(create_chamfered_pillar(f"Ridge_Peak_{i}", 5.8, 1.9, 0.35, 6, 0.04, (x * 1.45, -5.8, 0.0), m["honed_obsidian"], col))
    results.extend(_export("stage_solar_ridge", parts, col, out_dir, mode, texture_res))

    # 3. Lunar Deck Stage (observatory viewport rings + flanking console pillars)
    reset_scene()
    col = ensure_collection("StageLunarDeck")
    m = _mats()
    parts = [
        create_cylinder_part("Lunar_Deck", 6.4, 5.9, 0.38, 28, (0, 0, -0.19), (0, 0, 0), 0.05, 2, m["brushed_solar_aluminum"], col),
        create_cylinder_part("Lunar_InnerPad", 4.6, 4.4, 0.08, 24, (0, 0, 0.04), (0, 0, 0), 0.02, 1, m["honed_obsidian"], col),
        create_torus_ring("Lunar_ViewportArc", 4.9, 0.22, 56, 14, (0, -0.7, 2.8), (math.radians(90.0), 0, 0), m["honed_obsidian"], col),
        create_torus_ring("Lunar_ViewportOuter", 5.8, 0.12, 56, 10, (0, -1.6, 2.9), (math.radians(90.0), 0, 0), m["dark_basalt"], col),
        create_torus_ring("Lunar_ViewportGlow", 4.68, 0.055, 56, 10, (0, -0.7, 2.8), (math.radians(90.0), 0, 0), m["arctic_emission_cobalt"], col),
        create_torus_ring("Lunar_DeckTrimGold", 5.4, 0.055, 56, 10, (0, 0, 0.04), (0, 0, 0), m["anodized_mystic_gold"], col),
    ]
    for sx in (-3.8, 3.8):
        parts.append(create_chamfered_pillar(f"Lunar_Pillar_{sx}", 4.2, 0.36, 0.24, 6, 0.02, (sx, -2.8, 0.0), m["dark_basalt"], col))
        parts.append(create_beveled_box(f"Lunar_Beacon_{sx}", (0.16, 0.16, 1.8), (sx, -2.6, 2.4), (0, 0, 0), 0.01, 1, m["arctic_emission_aqua"], col))
    results.extend(_export("stage_lunar_deck", parts, col, out_dir, mode, texture_res))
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
