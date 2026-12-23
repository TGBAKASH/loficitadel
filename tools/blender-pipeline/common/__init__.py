"""Shared Blender 4.2 LTS pipeline helpers for LOFI CITADEL.

Provides calibrated procedural PBR shader builders, bmesh architectural
modeling utilities, UV packing / Cycles 2K baking / LOD / glTF 2.0 export,
and procedural Arctic twilight HDRI studio panorama generation.
"""

from __future__ import annotations

from .pbr_materials import (
    MATERIAL_PRESETS,
    build_all_materials,
    get_or_create_material,
    hex_to_linear_rgba,
    is_emissive_material,
)
from .mesh_utils import (
    apply_bevel_modifier,
    apply_boolean_op,
    apply_smooth_by_angle,
    assign_material,
    cleanup_collection,
    count_triangles,
    create_beveled_box,
    create_chamfered_arch,
    create_chamfered_pillar,
    create_cylinder_part,
    create_radial_array,
    create_torus_ring,
    ensure_collection,
    ground_object_to_z,
    join_objects,
    loft_profiles,
    recalc_mesh_normals,
    set_object_origin,
    triangulate_and_check,
)
from .uv_bake_export import (
    ExportResult,
    asset_metadata_dict,
    bake_material_textures,
    compute_object_bounds,
    export_asset_bundle,
    export_glb,
    generate_lod_copy,
    pack_and_unwrap_uvs,
)
from .hdri_studio import (
    build_citadel_hdri_world,
    render_studio_hdri,
)

__all__ = [
    "ExportResult",
    "MATERIAL_PRESETS",
    "apply_bevel_modifier",
    "apply_boolean_op",
    "apply_smooth_by_angle",
    "asset_metadata_dict",
    "assign_material",
    "bake_material_textures",
    "build_all_materials",
    "build_citadel_hdri_world",
    "cleanup_collection",
    "compute_object_bounds",
    "count_triangles",
    "create_beveled_box",
    "create_chamfered_arch",
    "create_chamfered_pillar",
    "create_cylinder_part",
    "create_radial_array",
    "create_torus_ring",
    "ensure_collection",
    "export_asset_bundle",
    "export_glb",
    "generate_lod_copy",
    "get_or_create_material",
    "ground_object_to_z",
    "hex_to_linear_rgba",
    "is_emissive_material",
    "join_objects",
    "loft_profiles",
    "pack_and_unwrap_uvs",
    "recalc_mesh_normals",
    "render_studio_hdri",
    "set_object_origin",
    "triangulate_and_check",
]
