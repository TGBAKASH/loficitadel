"""Build the Grand Glacial Citadel Sanctuary (`citadel_sanctuary_lod{0,1,2}.glb`).

Architectural layout (Arctic Swiss brutalism meets Himalayan sanctuary):
  - Multi-tiered octagonal/circular dark-basalt foundation plinth with chamfered
    stepped packed-snow terrace rings.
  - 5 radial beveled frost arches aligned at 72° intervals pointing toward the
    5 Citadel districts (Walrus Archive, Mystic Yetis Vault, DeepBook Glacier,
    Wellspring Globe, Yeti Shield).
  - Recessed cobalt/aqua emissive light coves tucked beneath terrace overhangs.
  - 5 cantilevered beveled bridge walkways extending outward with gold handrails
    and anchor bollards.
  - Central monolithic cryo obelisk carved in honed obsidian & glacial crystal
    capped with a floating gold-framed levitating apex capstone.
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys
from typing import Dict, List

import bmesh
import bpy

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from common.mesh_utils import (
    apply_smooth_by_angle,
    assign_material,
    create_beveled_box,
    create_chamfered_arch,
    create_chamfered_pillar,
    create_cylinder_part,
    create_radial_array,
    create_torus_ring,
    ensure_collection,
    join_objects,
    loft_profiles,
    recalc_mesh_normals,
    reset_scene,
)
from common.pbr_materials import get_or_create_material
from common.uv_bake_export import ExportResult, export_asset_bundle


def _build_terraced_plinth(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[bpy.types.Object]:
    parts: List[bpy.types.Object] = []

    # Outer dark basalt foundation drum (20-sided Swiss architectural ring)
    parts.append(create_cylinder_part("Sanctuary_BasaltTier0", 14.8, 14.2, 1.35, 20, (0, 0, -0.68), (0, 0, 0), 0.14, 3, mats["dark_basalt"], col))
    # Packed alpine snow terrace cap ring
    parts.append(create_cylinder_part("Sanctuary_SnowTier0", 14.0, 13.7, 0.24, 20, (0, 0, 0.10), (0, 0, 0), 0.06, 3, mats["packed_snow"], col))

    # Recessed emissive light cove beneath tier 1
    parts.append(create_torus_ring("Sanctuary_CoveGlowOuter", 10.6, 0.09, 60, 12, (0, 0, 0.28), (0, 0, 0), mats["arctic_emission_cobalt"], col))

    # Mid basalt terrace
    parts.append(create_cylinder_part("Sanctuary_BasaltTier1", 10.8, 10.2, 0.72, 20, (0, 0, 0.56), (0, 0, 0), 0.09, 3, mats["dark_basalt"], col))
    parts.append(create_cylinder_part("Sanctuary_SnowTier1", 9.95, 9.75, 0.18, 20, (0, 0, 0.99), (0, 0, 0), 0.05, 3, mats["packed_snow"], col))

    # Inner sanctuary dais + gold inlay hairline rings
    parts.append(create_torus_ring("Sanctuary_CoveGlowInner", 5.8, 0.075, 48, 12, (0, 0, 1.12), (0, 0, 0), mats["arctic_emission_aqua"], col))
    parts.append(create_cylinder_part("Sanctuary_ObsidianDais", 5.9, 5.45, 0.48, 10, (0, 0, 1.32), (0, 0, math.pi / 10.0), 0.07, 3, mats["honed_obsidian"], col))
    parts.append(create_torus_ring("Sanctuary_GoldTrimRing", 5.48, 0.045, 50, 12, (0, 0, 1.56), (0, 0, 0), mats["anodized_mystic_gold"], col))
    parts.append(create_torus_ring("Sanctuary_OuterGoldTrim", 10.22, 0.05, 60, 12, (0, 0, 0.92), (0, 0, 0), mats["anodized_mystic_gold"], col))

    # Clean reflecting pool annular ring between inner dais and outer terrace
    pool_mesh = bpy.data.meshes.new("Sanctuary_MirrorPool")
    bm = bmesh.new()
    segs = 60
    r_in, r_out, z = 6.1, 8.7, 1.09
    inner_verts = [bm.verts.new((r_in * math.cos(2 * math.pi * i / segs), r_in * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)]
    outer_verts = [bm.verts.new((r_out * math.cos(2 * math.pi * i / segs), r_out * math.sin(2 * math.pi * i / segs), z)) for i in range(segs)]
    for i in range(segs):
        j = (i + 1) % segs
        bm.faces.new((inner_verts[i], outer_verts[i], outer_verts[j], inner_verts[j]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(pool_mesh)
    bm.free()
    pool_obj = bpy.data.objects.new("Sanctuary_MirrorPool", pool_mesh)
    col.objects.link(pool_obj)
    assign_material(pool_obj, mats["clean_water"])
    apply_smooth_by_angle(pool_obj, 60.0)
    parts.append(pool_obj)

    # Outer stepped retaining bollards (20 radial facets)
    bollard = create_chamfered_pillar("Sanctuary_RimBollard", 1.15, 0.44, 0.30, 6, 0.02, (0, 0, 0), mats["honed_obsidian"], col)
    parts.extend(create_radial_array(bollard, 10, 13.4, 0.20, math.pi / 10.0, True, col, True))

    return parts


def _build_district_arches_and_bridges(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[bpy.types.Object]:
    parts: List[bpy.types.Object] = []
    accent_mats = [
        mats["arctic_emission_cobalt"],
        mats["arctic_emission_gold"],
        mats["arctic_emission_aqua"],
        mats["arctic_emission_cobalt"],
        mats["arctic_emission_aqua"],
    ]

    for idx in range(5):
        ang = (2.0 * math.pi * idx) / 5.0
        ca, sa = math.cos(ang), math.sin(ang)

        # Monumental beveled frost arch standing on Tier 1 rim
        arch_r = 10.15
        arch = create_chamfered_arch(
            name=f"Sanctuary_FrostArch_{idx}",
            span_width=3.6,
            height=5.2,
            depth=0.92,
            thickness=0.56,
            arch_segments=20,
            pointedness=0.34,
            location=(arch_r * ca, arch_r * sa, 1.02),
            rotation=(0.0, 0.0, ang + math.pi * 0.5),
            material=mats["glacial_ice"],
            collection=col,
        )
        parts.append(arch)

        # Honed obsidian base flanking pilasters framing each frost arch
        for sign in (-1.0, 1.0):
            perp_x, perp_y = -sa * 1.85 * sign, ca * 1.85 * sign
            pil = create_chamfered_pillar(
                name=f"Sanctuary_ArchPilaster_{idx}_{'L' if sign < 0 else 'R'}",
                height=3.05,
                base_width=0.92,
                top_width=0.68,
                sides=8,
                flute_depth=0.05,
                location=(arch_r * ca + perp_x, arch_r * sa + perp_y, 0.96),
                material=mats["honed_obsidian"],
                collection=col,
            )
            parts.append(pil)

            cap = create_beveled_box(
                name=f"Sanctuary_ArchLight_{idx}_{'L' if sign < 0 else 'R'}",
                size=(0.18, 0.18, 1.45),
                location=((arch_r + 0.36) * ca + perp_x * 0.98, (arch_r + 0.36) * sa + perp_y * 0.98, 2.25),
                rotation=(0.0, 0.0, ang),
                bevel_width=0.03,
                bevel_segments=2,
                material=accent_mats[idx],
                collection=col,
            )
            parts.append(cap)

        # Keystone emissive district beacon tucked inside arch apex
        beacon = create_beveled_box(
            name=f"Sanctuary_ArchKeystone_{idx}",
            size=(0.48, 0.42, 0.62),
            location=(arch_r * ca, arch_r * sa, 6.28),
            rotation=(0.0, 0.0, ang),
            bevel_width=0.08,
            bevel_segments=3,
            material=accent_mats[idx],
            collection=col,
        )
        parts.append(beacon)

        # Cantilevered beveled bridge walkway extending from dais across mirror pool to arch
        walkway = create_beveled_box(
            name=f"Sanctuary_Bridge_{idx}",
            size=(11.8, 2.35, 0.28),
            location=(11.2 * ca, 11.2 * sa, 1.15),
            rotation=(0.0, 0.0, ang),
            bevel_width=0.05,
            bevel_segments=3,
            material=mats["dark_basalt"],
            collection=col,
        )
        parts.append(walkway)

        # Recessed illuminated walkway edge strips + brushed aluminum handrails
        for sign in (-1.0, 1.0):
            perp_x, perp_y = -sa * 1.12 * sign, ca * 1.12 * sign
            strip = create_beveled_box(
                name=f"Sanctuary_BridgeGlow_{idx}_{'L' if sign < 0 else 'R'}",
                size=(11.2, 0.08, 0.06),
                location=(11.2 * ca + perp_x, 11.2 * sa + perp_y, 1.29),
                rotation=(0.0, 0.0, ang),
                bevel_width=0.015,
                bevel_segments=2,
                material=accent_mats[idx],
                collection=col,
            )
            parts.append(strip)

            rail = create_beveled_box(
                name=f"Sanctuary_BridgeRail_{idx}_{'L' if sign < 0 else 'R'}",
                size=(8.2, 0.075, 0.075),
                location=(13.2 * ca + perp_x, 13.2 * sa + perp_y, 2.02),
                rotation=(0.0, 0.0, ang),
                bevel_width=0.018,
                bevel_segments=2,
                material=mats["brushed_solar_aluminum"],
                collection=col,
            )
            parts.append(rail)

            # Vertical railing stanchions
            for r_step in (9.6, 12.2, 14.8, 17.0):
                post = create_cylinder_part(
                    name=f"Sanctuary_RailPost_{idx}_{'L' if sign < 0 else 'R'}_{int(r_step)}",
                    radius_bottom=0.04,
                    radius_top=0.032,
                    depth=0.78,
                    segments=10,
                    location=(r_step * ca + perp_x, r_step * sa + perp_y, 1.66),
                    bevel_width=0.005,
                    bevel_segments=1,
                    material=mats["anodized_mystic_gold"],
                    collection=col,
                )
                parts.append(post)

        # Stepped access stairs bridging inner dais to walkway
        for step_i in range(3):
            sr = 5.45 - step_i * 0.48
            sz = 1.18 + step_i * 0.13
            parts.append(
                create_beveled_box(
                    name=f"Sanctuary_Stair_{idx}_{step_i}",
                    size=(0.52, 2.4 - step_i * 0.15, 0.14),
                    location=(sr * ca, sr * sa, sz),
                    rotation=(0.0, 0.0, ang),
                    bevel_width=0.02,
                    bevel_segments=2,
                    material=mats["packed_snow"],
                    collection=col,
                )
            )

    return parts


def _build_central_obelisk(col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[bpy.types.Object]:
    parts: List[bpy.types.Object] = []

    # Stepped altar pedestal
    parts.append(create_cylinder_part("Obelisk_BaseA", 2.45, 2.18, 0.48, 8, (0, 0, 1.80), (0, 0, math.pi / 8.0), 0.06, 3, mats["dark_basalt"], col))
    parts.append(create_cylinder_part("Obelisk_BaseB", 1.72, 1.48, 0.42, 8, (0, 0, 2.24), (0, 0, math.pi / 8.0), 0.05, 3, mats["honed_obsidian"], col))
    parts.append(create_torus_ring("Obelisk_BaseGlow", 1.56, 0.055, 48, 12, (0, 0, 2.45), (0, 0, 0), mats["arctic_emission_cobalt"], col))

    # Tapered octagonal obsidian obelisk shaft with chamfered crystal core ribs
    shaft_profiles = []
    for z, r in [(2.45, 1.05), (4.2, 0.86), (6.5, 0.68), (8.2, 0.56)]:
        ring = []
        for k in range(8):
            a = (2.0 * math.pi * k) / 8.0 + math.pi / 8.0
            ring.append((r * math.cos(a), r * math.sin(a), z))
        shaft_profiles.append(ring)
    parts.append(loft_profiles("Obelisk_Shaft", shaft_profiles, True, True, mats["honed_obsidian"], col, 28.0))

    # 4 vertical recessed glacial crystal & emissive inlay blades
    for k in range(4):
        ang = (math.pi * 0.5 * k)
        ca, sa = math.cos(ang), math.sin(ang)
        parts.append(
            create_beveled_box(
                name=f"Obelisk_CrystalFin_{k}",
                size=(0.18, 0.34, 4.95),
                location=(0.82 * ca, 0.82 * sa, 5.25),
                rotation=(0.0, math.radians(-5.2), ang),
                bevel_width=0.03,
                bevel_segments=2,
                material=mats["glacial_ice"],
                collection=col,
            )
        )
        parts.append(
            create_beveled_box(
                name=f"Obelisk_RuneStrip_{k}",
                size=(0.08, 0.09, 4.10),
                location=(0.91 * ca, 0.91 * sa, 5.20),
                rotation=(0.0, math.radians(-5.2), ang),
                bevel_width=0.015,
                bevel_segments=2,
                material=mats["arctic_emission_cobalt"],
                collection=col,
            )
        )

    # Floating mystic-gold halo gimbal cradling levitating pyramidion capstone
    parts.append(create_torus_ring("Obelisk_CapstoneRingA", 1.15, 0.055, 48, 12, (0, 0, 9.20), (math.radians(16.0), math.radians(12.0), 0), mats["anodized_mystic_gold"], col))
    parts.append(create_torus_ring("Obelisk_CapstoneRingB", 0.92, 0.04, 40, 12, (0, 0, 9.25), (math.radians(-22.0), math.radians(14.0), 0), mats["brushed_solar_aluminum"], col))

    # Double-pyramid levitating cryo capstone crystal
    cap_mesh = bpy.data.meshes.new("Obelisk_FloatingCapstone")
    bm = bmesh.new()
    top = bm.verts.new((0, 0, 1.15))
    bot = bm.verts.new((0, 0, -0.78))
    mid = [bm.verts.new((0.62 * math.cos(2 * math.pi * k / 6), 0.62 * math.sin(2 * math.pi * k / 6), 0.0)) for k in range(6)]
    for k in range(6):
        kn = (k + 1) % 6
        bm.faces.new((mid[k], mid[kn], top))
        bm.faces.new((mid[kn], mid[k], bot))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(cap_mesh)
    bm.free()
    cap_obj = bpy.data.objects.new("Obelisk_FloatingCapstone", cap_mesh)
    cap_obj.location = (0, 0, 9.25)
    col.objects.link(cap_obj)
    assign_material(cap_obj, mats["glacial_ice"])
    apply_smooth_by_angle(cap_obj, 18.0)
    parts.append(cap_obj)

    parts.append(create_cylinder_part("Obelisk_CapstoneCore", 0.24, 0.04, 0.85, 6, (0, 0, 9.25), (0, 0, 0), 0.01, 1, mats["arctic_emission_aqua"], col))
    return parts


def build_asset(
    out_dir: Path,
    mode: str = "fast",
    texture_res: int = 2048,
    only_lod0: bool = False,
) -> List[ExportResult]:
    """Construct and export the Grand Glacial Citadel Sanctuary GLB bundle."""
    reset_scene()
    col = ensure_collection("CitadelSanctuary")

    mats = {
        "dark_basalt": get_or_create_material("dark_basalt"),
        "packed_snow": get_or_create_material("packed_snow"),
        "honed_obsidian": get_or_create_material("honed_obsidian"),
        "glacial_ice": get_or_create_material("glacial_ice"),
        "clean_water": get_or_create_material("clean_water"),
        "brushed_solar_aluminum": get_or_create_material("brushed_solar_aluminum"),
        "anodized_mystic_gold": get_or_create_material("anodized_mystic_gold"),
        "arctic_emission_cobalt": get_or_create_material("arctic_emission_cobalt"),
        "arctic_emission_aqua": get_or_create_material("arctic_emission_aqua"),
        "arctic_emission_gold": get_or_create_material("arctic_emission_gold"),
        "arctic_emission_rose": get_or_create_material("arctic_emission_rose"),
    }

    parts: List[bpy.types.Object] = []
    parts.extend(_build_terraced_plinth(col, mats))
    parts.extend(_build_district_arches_and_bridges(col, mats))
    parts.extend(_build_central_obelisk(col, mats))

    joined = join_objects(parts, "CitadelSanctuary_Mesh", col)
    recalc_mesh_normals(joined)
    apply_smooth_by_angle(joined, 38.0)

    return export_asset_bundle(
        asset_name="citadel_sanctuary",
        objects=[joined],
        out_dir=out_dir,
        mode=mode,
        texture_res=texture_res,
        lod_ratios={"lod0": 1.0, "lod1": 0.40, "lod2": 0.16},
        only_lod0=only_lod0,
    )


def _parse_args(argv: List[str]) -> argparse.Namespace:
    args_list = argv[argv.index("--") + 1 :] if "--" in argv else []
    p = argparse.ArgumentParser(description="Build Citadel Sanctuary GLB bundle.")
    p.add_argument("--out", default="output/models")
    p.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    p.add_argument("--res", type=int, default=2048)
    p.add_argument("--only-lod0", action="store_true")
    return p.parse_args(args_list)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    build_asset(Path(args.out), mode=args.mode, texture_res=args.res, only_lod0=args.only_lod0)
