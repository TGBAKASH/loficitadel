"""Build Glacial Trials 4 elemental shrine pylons & hex battlefloor tile."""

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


ELEMENTS = {
    "cryo": ("arctic_emission_cobalt", "glacial_ice", 6),
    "gale": ("arctic_emission_aqua", "brushed_solar_aluminum", 8),
    "tectonic": ("arctic_emission_gold", "dark_basalt", 4),
    "aurora": ("arctic_emission_aqua", "glacial_ice", 10),
}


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
    for elem, (glow, accent, sides) in ELEMENTS.items():
        reset_scene()
        col = ensure_collection(f"ArenaShrine_{elem}")
        mats = {n: get_or_create_material(n) for n in mat_names}
        parts = [
            create_cylinder_part(f"Shrine_{elem}_Base", 0.95, 0.72, 0.44, sides, (0, 0, 0.22), (0, 0, 0), 0.04, 2, mats["dark_basalt"], col),
            create_chamfered_pillar(f"Shrine_{elem}_Shaft", 3.4, 0.56, 0.34, sides, 0.03, (0, 0, 0.44), mats["honed_obsidian"], col),
            create_torus_ring(f"Shrine_{elem}_Ring", 0.62, 0.045, 32, 10, (0, 0, 2.95), (math.radians(18.0 if elem == "gale" else 0.0), 0, 0), mats["anodized_mystic_gold"], col),
            create_cylinder_part(f"Shrine_{elem}_Core", 0.26, 0.05, 0.95, 6, (0, 0, 4.35), (0, 0, 0), 0.02, 2, mats[accent], col),
            create_beveled_box(f"Shrine_{elem}_Rune", (0.14, 0.44, 1.8), (0, 0, 1.95), (0, 0, 0), 0.015, 2, mats[glow], col),
        ]
        joined = join_objects(parts, f"ArenaShrine_{elem}", col)
        recalc_mesh_normals(joined)
        apply_smooth_by_angle(joined, 38.0)
        results.extend(
            export_asset_bundle(
                asset_name=f"arena_shrine_{elem}",
                objects=[joined],
                out_dir=out_dir,
                mode=mode,
                texture_res=texture_res,
                lod_ratios={"lod0": 1.0},
                only_lod0=True,
            )
        )

    reset_scene()
    col = ensure_collection("ArenaTile")
    mats = {n: get_or_create_material(n) for n in mat_names}
    tile_parts = [
        create_cylinder_part("ArenaTile_Base", 1.15, 1.12, 0.22, 6, (0, 0, 0.11), (0, 0, 0), 0.035, 2, mats["dark_basalt"], col),
        create_cylinder_part("ArenaTile_Cap", 1.04, 1.02, 0.06, 6, (0, 0, 0.24), (0, 0, 0), 0.018, 2, mats["glacial_ice"], col),
    ]
    tile = join_objects(tile_parts, "ArenaTile_Hex", col)
    recalc_mesh_normals(tile)
    apply_smooth_by_angle(tile, 38.0)
    results.extend(
        export_asset_bundle(
            asset_name="arena_tile",
            objects=[tile],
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
    p = argparse.ArgumentParser(description="Build Glacial Trials elemental shrine GLBs.")
    p.add_argument("--out", default="output/models")
    p.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    p.add_argument("--res", type=int, default=2048)
    p.add_argument("--only-lod0", action="store_true")
    return p.parse_args(args_list)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    build_asset(Path(args.out), mode=args.mode, texture_res=args.res, only_lod0=args.only_lod0)
