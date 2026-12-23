"""Build AEGIS-Q Post-Quantum Blender 4.2 GLB bundles (3 GLBs):
  1. aegis_lattice_dome — interlocking geodesic lattice containment dome
  2. quantum_key_totem — 3-tier cryptographic key core totem (Classical / Hybrid / SLH-DSA)
  3. threat_dna_helix — dual-strand Threat Crystal helix for Walrus Threat Immune graph
"""

from __future__ import annotations

import math
from pathlib import Path
import sys
from typing import List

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


def _mats():
    return {
        n: get_or_create_material(n)
        for n in (
            "dark_basalt",
            "honed_obsidian",
            "brushed_solar_aluminum",
            "anodized_mystic_gold",
            "glacial_ice",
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

    # 1. AEGIS Lattice Dome (interlocking geodesic lattice rings + anchor pylons)
    reset_scene()
    col = ensure_collection("AegisLatticeDome")
    m = _mats()
    parts = [
        create_torus_ring("Lattice_BaseRing", 5.2, 0.14, 48, 12, (0, 0, 0.15), (0, 0, 0), m["honed_obsidian"], col),
        create_torus_ring("Lattice_BaseGlow", 5.05, 0.04, 48, 8, (0, 0, 0.2), (0, 0, 0), m["arctic_emission_aqua"], col),
        create_torus_ring("Lattice_RibA", 5.0, 0.075, 42, 10, (0, 0, 0.2), (math.radians(90.0), 0, 0), m["brushed_solar_aluminum"], col),
        create_torus_ring("Lattice_RibB", 5.0, 0.075, 42, 10, (0, 0, 0.2), (math.radians(90.0), 0, math.radians(60.0)), m["brushed_solar_aluminum"], col),
        create_torus_ring("Lattice_RibC", 5.0, 0.075, 42, 10, (0, 0, 0.2), (math.radians(90.0), 0, math.radians(120.0)), m["brushed_solar_aluminum"], col),
        create_torus_ring("Lattice_Crown", 2.2, 0.09, 32, 10, (0, 0, 4.45), (0, 0, 0), m["anodized_mystic_gold"], col),
    ]
    for i in range(6):
        ang = (i / 6.0) * math.pi * 2.0
        parts.append(
            create_cylinder_part(
                f"Lattice_Node_{i}", 0.26, 0.18, 0.52, 6,
                (math.cos(ang) * 5.2, math.sin(ang) * 5.2, 0.35), (0, 0, ang),
                0.02, 1, m["arctic_emission_cobalt"], col,
            )
        )
    results.extend(_export("aegis_lattice_dome", parts, col, out_dir, mode, texture_res))

    # 2. Quantum Key Totem (stacked classical / hybrid / SLH-DSA core architecture)
    reset_scene()
    col = ensure_collection("QuantumKeyTotem")
    m = _mats()
    parts = [
        create_cylinder_part("Totem_Plinth", 1.35, 1.05, 0.38, 8, (0, 0, 0.19), (0, 0, 0), 0.03, 2, m["dark_basalt"], col),
        create_torus_ring("Totem_RingEd25519", 1.15, 0.05, 36, 10, (0, 0, 1.05), (math.radians(18.0), 0, 0), m["arctic_emission_gold"], col),
        create_torus_ring("Totem_RingMlDsaA", 1.48, 0.06, 40, 10, (0, 0, 1.85), (math.radians(65.0), math.radians(24.0), 0), m["arctic_emission_cobalt"], col),
        create_torus_ring("Totem_RingMlDsaB", 1.48, 0.06, 40, 10, (0, 0, 1.85), (math.radians(-65.0), math.radians(24.0), 0), m["arctic_emission_aqua"], col),
        create_cylinder_part("Totem_Core", 0.42, 0.42, 1.55, 8, (0, 0, 1.85), (0, 0, 0), 0.04, 2, m["glacial_ice"], col),
        create_torus_ring("Totem_HaloTop", 0.85, 0.045, 30, 8, (0, 0, 3.05), (0, 0, 0), m["anodized_mystic_gold"], col),
        create_cylinder_part("Totem_Capstone", 0.36, 0.05, 0.58, 6, (0, 0, 3.35), (0, 0, 0), 0.015, 1, m["honed_obsidian"], col),
    ]
    results.extend(_export("quantum_key_totem", parts, col, out_dir, mode, texture_res))

    # 3. Threat DNA Helix (dual-strand threat cluster centerpiece for Walrus Threat Constellation)
    reset_scene()
    col = ensure_collection("ThreatDnaHelix")
    m = _mats()
    parts = [
        create_cylinder_part("Helix_Base", 1.15, 0.9, 0.28, 8, (0, 0, 0.14), (0, 0, 0), 0.025, 2, m["honed_obsidian"], col),
    ]
    steps = 12
    for i in range(steps):
        t = i / (steps - 1)
        z = 0.55 + t * 4.2
        ang = t * math.pi * 2.5
        r = 0.72
        p1 = (math.cos(ang) * r, math.sin(ang) * r, z)
        p2 = (-math.cos(ang) * r, -math.sin(ang) * r, z)
        parts.append(create_cylinder_part(f"Helix_A_{i}", 0.13, 0.13, 0.22, 6, p1, (0, 0, ang), 0.01, 1, m["arctic_emission_cobalt"], col))
        parts.append(create_cylinder_part(f"Helix_B_{i}", 0.13, 0.13, 0.22, 6, p2, (0, 0, ang), 0.01, 1, m["arctic_emission_rose"], col))
        parts.append(
            create_beveled_box(
                f"Helix_Rung_{i}", (r * 1.9, 0.06, 0.06), (0, 0, z), (0, 0, ang), 0.01, 1,
                m["brushed_solar_aluminum"] if i % 2 == 0 else m["anodized_mystic_gold"], col,
            )
        )
    results.extend(_export("threat_dna_helix", parts, col, out_dir, mode, texture_res))

    return results
