"""Build the Walrus Archive Cryo-Containment Vault (`walrus_vault_lod{0,1,2}.glb`).

Architectural features:
  - Heavy octagonal basalt & honed-obsidian cryo floor plinth with recessed
    equatorial light track.
  - Suspended outer cryo-containment ring braced by 8 chamfered collector
    pylons echoing Red Stuff 2D erasure-coding shard racks.
  - 3 nested obsidian & anodized-gold precision gimbal rings pivoted on brass
    trunnions surrounding the central Blob Crystal socket.
  - 8 radially aimed emitter lenses focusing cobalt/aqua beams inward toward the
    floating crystal mounting cradle.
"""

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


def _build_vault_base(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[bpy.types.Object]:
    parts: List[bpy.types.Object] = []
    parts.append(create_cylinder_part("Vault_FloorBase", 6.4, 6.0, 0.56, 16, (0, 0, 0.28), (0, 0, 0), 0.08, 3, mats["dark_basalt"], col))
    parts.append(create_cylinder_part("Vault_ObsidianDeck", 5.65, 5.45, 0.18, 16, (0, 0, 0.64), (0, 0, 0), 0.04, 3, mats["honed_obsidian"], col))
    parts.append(create_torus_ring("Vault_DeckGlowInner", 2.35, 0.048, 48, 12, (0, 0, 0.74), (0, 0, 0), mats["arctic_emission_cobalt"], col))
    parts.append(create_torus_ring("Vault_DeckGlowOuter", 4.92, 0.055, 64, 12, (0, 0, 0.73), (0, 0, 0), mats["arctic_emission_aqua"], col))

    # Central octagonal crystal socket pedestal
    parts.append(create_cylinder_part("Vault_SocketBase", 1.85, 1.38, 0.62, 8, (0, 0, 1.04), (0, 0, math.pi / 8), 0.06, 3, mats["honed_obsidian"], col))
    parts.append(create_torus_ring("Vault_SocketGoldRim", 1.36, 0.048, 36, 12, (0, 0, 1.35), (0, 0, 0), mats["anodized_mystic_gold"], col))
    parts.append(create_cylinder_part("Vault_EmitterWell", 1.08, 0.92, 0.16, 16, (0, 0, 1.34), (0, 0, 0), 0.02, 2, mats["glacial_ice"], col))
    parts.append(create_cylinder_part("Vault_SocketCore", 0.56, 0.42, 0.22, 16, (0, 0, 1.38), (0, 0, 0), 0.015, 2, mats["arctic_emission_cobalt"], col))

    # 8 recessed socket clamp fins cradling the floating crystal
    fin = create_beveled_box("Vault_SocketClamp", (0.28, 0.12, 0.72), (0, 0, 0), (0, math.radians(-24.0), 0), 0.022, 2, mats["brushed_solar_aluminum"], col)
    parts.extend(create_radial_array(fin, 8, 1.24, 1.56, 0.0, True, col, True))
    return parts


def _build_collector_pylons(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[bpy.types.Object]:
    parts: List[bpy.types.Object] = []
    ring_z = 3.95
    # Heavy suspended cryo-containment ring + brushed-aluminum cooling collars
    parts.append(create_torus_ring("Vault_ContainRingMain", 4.65, 0.26, 72, 18, (0, 0, ring_z), (0, 0, 0), mats["honed_obsidian"], col))
    parts.append(create_torus_ring("Vault_ContainRingGoldTop", 4.65, 0.055, 72, 12, (0, 0, ring_z + 0.25), (0, 0, 0), mats["anodized_mystic_gold"], col))
    parts.append(create_torus_ring("Vault_ContainRingGoldBot", 4.65, 0.055, 72, 12, (0, 0, ring_z - 0.25), (0, 0, 0), mats["anodized_mystic_gold"], col))
    parts.append(create_torus_ring("Vault_ContainGlow", 4.38, 0.045, 72, 12, (0, 0, ring_z), (0, 0, 0), mats["arctic_emission_aqua"], col))

    # Overhead stabilizer crown ring suspended above the gimbal
    parts.append(create_torus_ring("Vault_CrownRing", 3.45, 0.16, 60, 14, (0, 0, 6.95), (0, 0, 0), mats["brushed_solar_aluminum"], col))
    parts.append(create_torus_ring("Vault_CrownGold", 3.45, 0.04, 60, 10, (0, 0, 7.10), (0, 0, 0), mats["anodized_mystic_gold"], col))

    for i in range(8):
        ang = (2.0 * math.pi * i) / 8.0
        ca, sa = math.cos(ang), math.sin(ang)

        # Cantilevered chamfered collector pylon
        px, py = 5.05 * ca, 5.05 * sa
        parts.append(
            create_chamfered_pillar(
                name=f"Vault_Pylon_{i}",
                height=5.9,
                base_width=0.72,
                top_width=0.44,
                sides=8,
                flute_depth=0.04,
                location=(px, py, 0.68),
                material=mats["dark_basalt"],
                collection=col,
            )
        )

        # Upper strut curving inward toward overhead crown ring
        parts.append(
            create_beveled_box(
                name=f"Vault_UpperStrut_{i}",
                size=(1.85, 0.24, 0.26),
                location=(4.22 * ca, 4.22 * sa, 6.62),
                rotation=(0.0, math.radians(22.0), ang),
                bevel_width=0.035,
                bevel_segments=2,
                material=mats["honed_obsidian"],
                collection=col,
            )
        )

        # Vertical emissive sliver indicator on inner face (representing Red Stuff parity)
        emit_mat = mats["arctic_emission_cobalt"] if i % 2 == 0 else mats["arctic_emission_aqua"]
        parts.append(
            create_beveled_box(
                name=f"Vault_PylonSliverGlow_{i}",
                size=(0.075, 0.14, 3.65),
                location=(4.70 * ca, 4.70 * sa, 3.35),
                rotation=(0.0, 0.0, ang),
                bevel_width=0.015,
                bevel_segments=2,
                material=emit_mat,
                collection=col,
            )
        )

        # Aimed emitter lens housing pointing directly at crystal center (0, 0, 3.95)
        parts.append(
            create_cylinder_part(
                name=f"Vault_EmitterBarrel_{i}",
                radius_bottom=0.22,
                radius_top=0.16,
                depth=0.68,
                segments=18,
                location=(4.12 * ca, 4.12 * sa, ring_z),
                rotation=(0.0, math.pi * 0.5, ang),
                bevel_width=0.02,
                bevel_segments=2,
                material=mats["brass_fittings"],
                collection=col,
            )
        )
        parts.append(
            create_cylinder_part(
                name=f"Vault_EmitterLens_{i}",
                radius_bottom=0.135,
                radius_top=0.135,
                depth=0.08,
                segments=18,
                location=(3.78 * ca, 3.78 * sa, ring_z),
                rotation=(0.0, math.pi * 0.5, ang),
                bevel_width=0.012,
                bevel_segments=2,
                material=mats["glacial_ice"],
                collection=col,
            )
        )
        parts.append(
            create_cylinder_part(
                name=f"Vault_EmitterDiode_{i}",
                radius_bottom=0.07,
                radius_top=0.07,
                depth=0.05,
                segments=14,
                location=(3.82 * ca, 3.82 * sa, ring_z),
                rotation=(0.0, math.pi * 0.5, ang),
                bevel_width=0.005,
                bevel_segments=1,
                material=emit_mat,
                collection=col,
            )
        )

    return parts


def _build_gimbal_arms(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[bpy.types.Object]:
    """Build 3 nested obsidian & gold precision gimbal rings with brass trunnions."""
    parts: List[bpy.types.Object] = []
    center_z = 3.95

    # Outer gimbal ring tilted 18°
    parts.append(create_torus_ring("Vault_GimbalOuter", 3.10, 0.11, 64, 16, (0, 0, center_z), (math.radians(18.0), math.radians(12.0), 0), mats["honed_obsidian"], col))
    parts.append(create_torus_ring("Vault_GimbalOuterTrim", 3.10, 0.032, 64, 10, (0, 0, center_z), (math.radians(18.0), math.radians(12.0), 0), mats["anodized_mystic_gold"], col))

    # Mid gimbal ring rotated cross-axis
    parts.append(create_torus_ring("Vault_GimbalMid", 2.48, 0.085, 56, 14, (0, 0, center_z), (math.radians(-42.0), math.radians(32.0), math.radians(18.0)), mats["brushed_solar_aluminum"], col))
    parts.append(create_torus_ring("Vault_GimbalMidGlow", 2.40, 0.025, 56, 10, (0, 0, center_z), (math.radians(-42.0), math.radians(32.0), math.radians(18.0)), mats["arctic_emission_cobalt"], col))

    # Inner fast-spin anodized gold gimbal ring
    parts.append(create_torus_ring("Vault_GimbalInner", 1.88, 0.068, 48, 14, (0, 0, center_z), (math.radians(68.0), math.radians(-24.0), math.radians(40.0)), mats["anodized_mystic_gold"], col))

    # Brass pivot trunnion axles connecting outer ring to containment frame
    for sign in (-1.0, 1.0):
        parts.append(
            create_cylinder_part(
                name=f"Vault_Trunnion_{'L' if sign < 0 else 'R'}",
                radius_bottom=0.11,
                radius_top=0.11,
                depth=1.42,
                segments=16,
                location=(sign * 3.72, 0.0, center_z),
                rotation=(0.0, math.pi * 0.5, 0.0),
                bevel_width=0.015,
                bevel_segments=2,
                material=mats["brass_fittings"],
                collection=col,
            )
        )
        parts.append(
            create_beveled_box(
                name=f"Vault_TrunnionCollar_{'L' if sign < 0 else 'R'}",
                size=(0.24, 0.42, 0.42),
                location=(sign * 3.10, 0.0, center_z),
                bevel_width=0.04,
                bevel_segments=2,
                material=mats["anodized_mystic_gold"],
                collection=col,
            )
        )

    # Central translucent socket placeholder prism (replaced/animated at runtime by BlobCrystalMesh)
    parts.append(
        create_cylinder_part(
            name="Vault_CrystalSocketHalo",
            radius_bottom=0.45,
            radius_top=0.04,
            depth=1.08,
            segments=6,
            location=(0, 0, center_z + 0.52),
            bevel_width=0.01,
            bevel_segments=1,
            material=mats["glacial_ice"],
            collection=col,
        )
    )
    parts.append(
        create_cylinder_part(
            name="Vault_CrystalSocketHaloBot",
            radius_bottom=0.04,
            radius_top=0.45,
            depth=0.92,
            segments=6,
            location=(0, 0, center_z - 0.48),
            bevel_width=0.01,
            bevel_segments=1,
            material=mats["glacial_ice"],
            collection=col,
        )
    )
    return parts


def build_asset(
    out_dir: Path,
    mode: str = "fast",
    texture_res: int = 2048,
    only_lod0: bool = False,
) -> List[ExportResult]:
    """Construct and export the Walrus Archive Cryo-Containment Vault GLB bundle."""
    reset_scene()
    col = ensure_collection("WalrusVault")

    mats = {
        "dark_basalt": get_or_create_material("dark_basalt"),
        "honed_obsidian": get_or_create_material("honed_obsidian"),
        "brushed_solar_aluminum": get_or_create_material("brushed_solar_aluminum"),
        "anodized_mystic_gold": get_or_create_material("anodized_mystic_gold"),
        "brass_fittings": get_or_create_material("brass_fittings"),
        "glacial_ice": get_or_create_material("glacial_ice"),
        "arctic_emission_cobalt": get_or_create_material("arctic_emission_cobalt"),
        "arctic_emission_aqua": get_or_create_material("arctic_emission_aqua"),
    }

    parts: List[bpy.types.Object] = []
    parts.extend(_build_vault_base(col, mats))
    parts.extend(_build_collector_pylons(col, mats))
    parts.extend(_build_gimbal_arms(col, mats))

    joined = join_objects(parts, "WalrusVault_Mesh", col)
    recalc_mesh_normals(joined)
    apply_smooth_by_angle(joined, 38.0)

    return export_asset_bundle(
        asset_name="walrus_vault",
        objects=[joined],
        out_dir=out_dir,
        mode=mode,
        texture_res=texture_res,
        lod_ratios={"lod0": 1.0, "lod1": 0.42, "lod2": 0.16},
        only_lod0=only_lod0,
    )


def _parse_args(argv: List[str]) -> argparse.Namespace:
    args_list = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser(description="Build Walrus Archive Vault GLB bundle.")
    p.add_argument("--out", default="output/models")
    p.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    p.add_argument("--res", type=int, default=2048)
    p.add_argument("--only-lod0", action="store_true")
    return p.parse_args(args_list)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    build_asset(Path(args.out), mode=args.mode, texture_res=args.res, only_lod0=args.only_lod0)
