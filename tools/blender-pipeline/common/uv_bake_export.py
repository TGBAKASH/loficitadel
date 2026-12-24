"""UV projection/packing, Cycles 2K PBR texture baking, LOD generation & glTF export.

Supports two execution modes:
  - `fast`: Skips multi-minute Cycles shader baking. Temporarily bypasses non-image
    procedural node links feeding Principled BSDF sockets so Blender's glTF 2.0
    exporter writes our exact calibrated scalar PBR parameters (`baseColorFactor`,
    `metallicFactor`, `roughnessFactor`, `emissiveFactor`, `KHR_materials_transmission`,
    `KHR_materials_clearcoat`, `KHR_materials_ior`) into compact real `.glb` files
    in seconds!
  - `full-bake`: Runs Smart UV unwrap + pack (`uv_pack_islands`), Cycles CPU bakes
    `BaseColor`, `Normal` (OpenGL), `ORM` (packed AO / Roughness / Metallic via
    `numpy`), `Emissive`, and `Thickness` maps at `resolution` (default `2048`),
    rewires a clean glTF-native Principled BSDF texture graph, and exports `.glb`.
"""

from __future__ import annotations

from dataclasses import dataclass, field
import json
import os
from pathlib import Path
from typing import Dict, List, Optional, Sequence, Tuple

import bpy
from mathutils import Vector
import numpy as np

from .mesh_utils import count_triangles


@dataclass
class ExportResult:
    """Metadata emitted for each exported `.glb` asset variant."""

    asset: str
    lod: str
    path: str
    triangles: int
    vertices: int
    file_bytes: int
    bounds_min: List[float]
    bounds_max: List[float]
    size: List[float]
    materials: List[str]
    bones: List[str] = field(default_factory=list)
    actions: List[str] = field(default_factory=list)
    baked_textures: Dict[str, str] = field(default_factory=dict)


def _select_only(objects: Sequence[bpy.types.Object]) -> None:
    bpy.ops.object.select_all(action="DESELECT")
    for obj in objects:
        if obj.name in bpy.data.objects:
            obj.select_set(True)
    if objects:
        bpy.context.view_layer.objects.active = objects[0]


def _ensure_uv_layer(mesh: bpy.types.Mesh, name: str = "UVMap") -> bpy.types.MeshUVLoopLayer:
    uv = mesh.uv_layers.get(name)
    if uv is None:
        uv = mesh.uv_layers.new(name=name)
    mesh.uv_layers.active = uv
    uv.active_render = True
    return uv


def pack_and_unwrap_uvs(
    objects: Sequence[bpy.types.Object],
    angle_limit_deg: float = 66.0,
    island_margin: float = 0.008,
    pack_margin: float = 0.006,
) -> None:
    """Apply Smart UV Project + zero-overlap island packing across mesh objects."""
    meshes = [o for o in objects if o.type == "MESH" and o.data is not None and len(o.data.polygons) > 0]
    if not meshes:
        return

    for obj in meshes:
        _ensure_uv_layer(obj.data, "UVMap")

    _select_only(meshes)
    bpy.ops.object.mode_set(mode="EDIT")
    try:
        bpy.ops.mesh.select_all(action="SELECT")
        bpy.ops.uv.smart_project(
            angle_limit=float(np.deg2rad(angle_limit_deg)),
            margin_method="SCALED",
            island_margin=island_margin,
            area_weight=0.0,
            correct_aspect=True,
            scale_to_bounds=False,
        )
        bpy.ops.uv.pack_islands(margin=pack_margin, rotate=True)
    except RuntimeError:
        # Fallback: project per-object when multi-object edit mode fails on empty islands.
        bpy.ops.object.mode_set(mode="OBJECT")
        for obj in meshes:
            _select_only([obj])
            bpy.ops.object.mode_set(mode="EDIT")
            bpy.ops.mesh.select_all(action="SELECT")
            bpy.ops.uv.smart_project(
                angle_limit=float(np.deg2rad(angle_limit_deg)),
                island_margin=island_margin,
                scale_to_bounds=True,
            )
            bpy.ops.object.mode_set(mode="OBJECT")
        return
    finally:
        if bpy.context.active_object and bpy.context.active_object.mode != "OBJECT":
            bpy.ops.object.mode_set(mode="OBJECT")


def _configure_cycles_cpu(samples: int = 24) -> None:
    try:
        from .gpu_cycles import configure_cycles_gpu
        configure_cycles_gpu(samples=samples, width=1024, height=1024, use_denoiser=True)
    except Exception:
        scene = bpy.context.scene
        scene.render.engine = "CYCLES"
        scene.cycles.device = "CPU"
        scene.cycles.samples = samples
    scene = bpy.context.scene
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.04
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2
    scene.cycles.transmission_bounces = 4
    scene.render.bake.margin = 8
    scene.render.bake.margin_type = "EXTEND"
    scene.render.bake.use_clear = True


def _create_bake_image(name: str, res: int, non_color: bool = False, alpha: bool = False) -> bpy.types.Image:
    existing = bpy.data.images.get(name)
    if existing is not None:
        bpy.data.images.remove(existing)
    img = bpy.data.images.new(name=name, width=res, height=res, alpha=alpha, float_buffer=False)
    img.colorspace_settings.name = "Non-Color" if non_color else "sRGB"
    return img


def _attach_bake_target(mat: bpy.types.Material, img: bpy.types.Image) -> bpy.types.Node:
    nt = mat.node_tree
    tex_node = nt.nodes.new("ShaderNodeTexImage")
    tex_node.name = "__LOFI_BAKE_TARGET__"
    tex_node.image = img
    for n in nt.nodes:
        n.select = False
    tex_node.select = True
    nt.nodes.active = tex_node
    return tex_node


def _remove_bake_targets(materials: Sequence[bpy.types.Material]) -> None:
    for mat in materials:
        if not mat.use_nodes:
            continue
        target = mat.node_tree.nodes.get("__LOFI_BAKE_TARGET__")
        if target is not None:
            mat.node_tree.nodes.remove(target)


def _bake_scalar_channel_via_emit(
    meshes: Sequence[bpy.types.Object],
    materials: Sequence[bpy.types.Material],
    socket_name: str,
    image: bpy.types.Image,
    default_val: float = 0.5,
) -> np.ndarray:
    """Temporarily route a Principled BSDF scalar input into Emission and bake it."""
    saved_links: List[Tuple[bpy.types.Material, bpy.types.NodeSocket, bpy.types.NodeSocket, bpy.types.Node]] = []
    temp_nodes: List[Tuple[bpy.types.Material, bpy.types.Node]] = []

    for mat in materials:
        if not mat.use_nodes:
            continue
        nt = mat.node_tree
        out = next((n for n in nt.nodes if n.bl_idname == "ShaderNodeOutputMaterial"), None)
        bsdf = next((n for n in nt.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled"), None)
        if out is None or bsdf is None:
            continue

        surface_in = out.inputs["Surface"]
        if surface_in.is_linked:
            orig_from = surface_in.links[0].from_socket
            saved_links.append((mat, orig_from, surface_in, out))

        emit = nt.nodes.new("ShaderNodeEmission")
        temp_nodes.append((mat, emit))
        sock = bsdf.inputs.get(socket_name)
        if sock is not None and sock.is_linked:
            nt.links.new(sock.links[0].from_socket, emit.inputs["Color"])
        elif sock is not None:
            v = float(sock.default_value)
            emit.inputs["Color"].default_value = (v, v, v, 1.0)
        else:
            emit.inputs["Color"].default_value = (default_val, default_val, default_val, 1.0)

        nt.links.new(emit.outputs["Emission"], surface_in)
        _attach_bake_target(mat, image)

    try:
        _select_only(meshes)
        bpy.ops.object.bake(type="EMIT")
    finally:
        _remove_bake_targets(materials)
        for mat, orig_from, surface_in, _out in saved_links:
            mat.node_tree.links.new(orig_from, surface_in)
        for mat, emit in temp_nodes:
            if emit.name in mat.node_tree.nodes:
                mat.node_tree.nodes.remove(emit)

    arr = np.empty(image.size[0] * image.size[1] * 4, dtype=np.float32)
    image.pixels.foreach_get(arr)
    return arr.reshape((image.size[1], image.size[0], 4))


def _save_image_png(image: bpy.types.Image, out_path: Path) -> str:
    out_path.parent.mkdir(parents=True, exist_ok=True)
    image.filepath_raw = str(out_path)
    image.file_format = "PNG"
    image.save()
    return str(out_path)


def bake_material_textures(
    asset_name: str,
    objects: Sequence[bpy.types.Object],
    tex_dir: Path,
    resolution: int = 2048,
    samples: int = 16,
    rewire_for_export: bool = True,
) -> Dict[str, str]:
    """Bake BaseColor, OpenGL Normal, packed ORM (AO/Rough/Metal), Emissive & Thickness."""
    meshes = [o for o in objects if o.type == "MESH" and o.data is not None and len(o.data.polygons) > 0]
    if not meshes:
        return {}

    materials: List[bpy.types.Material] = []
    seen = set()
    for obj in meshes:
        for slot in obj.material_slots:
            if slot.material and slot.material.name not in seen and slot.material.use_nodes:
                seen.add(slot.material.name)
                materials.append(slot.material)
    if not materials:
        return {}

    tex_dir.mkdir(parents=True, exist_ok=True)
    _configure_cycles_cpu(samples=samples)
    _select_only(meshes)

    baked_paths: Dict[str, str] = {}

    # 1. BaseColor (DIFFUSE COLOR pass only — zero direct/indirect lighting bake)
    img_col = _create_bake_image(f"{asset_name}_BaseColor", resolution, non_color=False)
    for m in materials:
        _attach_bake_target(m, img_col)
    bpy.context.scene.render.bake.use_pass_direct = False
    bpy.context.scene.render.bake.use_pass_indirect = False
    bpy.context.scene.render.bake.use_pass_color = True
    bpy.ops.object.bake(type="DIFFUSE")
    _remove_bake_targets(materials)
    baked_paths["baseColor"] = _save_image_png(img_col, tex_dir / f"{asset_name}_basecolor.png")

    # 2. Normal (Tangent-space OpenGL +Y)
    img_norm = _create_bake_image(f"{asset_name}_Normal", resolution, non_color=True)
    for m in materials:
        _attach_bake_target(m, img_norm)
    bpy.context.scene.render.bake.normal_space = "TANGENT"
    bpy.context.scene.render.bake.normal_r = "POS_X"
    bpy.context.scene.render.bake.normal_g = "POS_Y"
    bpy.context.scene.render.bake.normal_b = "POS_Z"
    bpy.ops.object.bake(type="NORMAL")
    _remove_bake_targets(materials)
    baked_paths["normal"] = _save_image_png(img_norm, tex_dir / f"{asset_name}_normal.png")

    # 3. AO -> ORM.R
    img_ao = _create_bake_image(f"{asset_name}_AO", resolution, non_color=True)
    for m in materials:
        _attach_bake_target(m, img_ao)
    bpy.ops.object.bake(type="AO")
    _remove_bake_targets(materials)
    ao_arr = np.empty(resolution * resolution * 4, dtype=np.float32)
    img_ao.pixels.foreach_get(ao_arr)
    ao_r = ao_arr.reshape((resolution, resolution, 4))[:, :, 0]

    # 4. Roughness -> ORM.G, Metallic -> ORM.B
    img_rough = _create_bake_image(f"{asset_name}_RoughTmp", resolution, non_color=True)
    rough_g = _bake_scalar_channel_via_emit(meshes, materials, "Roughness", img_rough, 0.5)[:, :, 0]
    img_metal = _create_bake_image(f"{asset_name}_MetalTmp", resolution, non_color=True)
    metal_b = _bake_scalar_channel_via_emit(meshes, materials, "Metallic", img_metal, 0.0)[:, :, 0]

    img_orm = _create_bake_image(f"{asset_name}_ORM", resolution, non_color=True)
    orm = np.ones((resolution, resolution, 4), dtype=np.float32)
    orm[:, :, 0] = np.clip(ao_r, 0.0, 1.0)
    orm[:, :, 1] = np.clip(rough_g, 0.0, 1.0)
    orm[:, :, 2] = np.clip(metal_b, 0.0, 1.0)
    img_orm.pixels.foreach_set(orm.ravel())
    baked_paths["orm"] = _save_image_png(img_orm, tex_dir / f"{asset_name}_orm.png")

    # 5. Emissive
    img_emit = _create_bake_image(f"{asset_name}_Emissive", resolution, non_color=False)
    for m in materials:
        _attach_bake_target(m, img_emit)
    bpy.ops.object.bake(type="EMIT")
    _remove_bake_targets(materials)
    baked_paths["emissive"] = _save_image_png(img_emit, tex_dir / f"{asset_name}_emissive.png")

    # 6. Thickness (inverted AO proxy for Beer-Lambert subsurface transmission thickness map)
    img_thick = _create_bake_image(f"{asset_name}_Thickness", resolution, non_color=True)
    thick = np.ones((resolution, resolution, 4), dtype=np.float32)
    t_val = np.clip(1.0 - ao_r * 0.65, 0.08, 1.0)
    thick[:, :, 0] = t_val
    thick[:, :, 1] = t_val
    thick[:, :, 2] = t_val
    img_thick.pixels.foreach_set(thick.ravel())
    baked_paths["thickness"] = _save_image_png(img_thick, tex_dir / f"{asset_name}_thickness.png")

    # Clean temporary images
    for tmp in (img_ao, img_rough, img_metal):
        bpy.data.images.remove(tmp)

    if rewire_for_export:
        _rewire_baked_gltf_material(asset_name, meshes, img_col, img_norm, img_orm, img_emit)

    return baked_paths


def _rewire_baked_gltf_material(
    asset_name: str,
    meshes: Sequence[bpy.types.Object],
    img_col: bpy.types.Image,
    img_norm: bpy.types.Image,
    img_orm: bpy.types.Image,
    img_emit: bpy.types.Image,
) -> bpy.types.Material:
    """Create one clean glTF-native Principled BSDF graph consuming baked maps."""
    mat = bpy.data.materials.new(name=f"{asset_name}_BakedPBR")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    out.location = (520, 0)
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (200, 0)
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])

    def _img_node(img: bpy.types.Image, y: float) -> bpy.types.Node:
        n = nt.nodes.new("ShaderNodeTexImage")
        n.image = img
        n.location = (-360, y)
        return n

    tex_col = _img_node(img_col, 260)
    nt.links.new(tex_col.outputs["Color"], bsdf.inputs["Base Color"])

    tex_orm = _img_node(img_orm, 20)
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    sep.location = (-80, 20)
    nt.links.new(tex_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    tex_norm = _img_node(img_norm, -240)
    nmap = nt.nodes.new("ShaderNodeNormalMap")
    nmap.location = (-80, -240)
    nmap.inputs["Strength"].default_value = 1.0
    nt.links.new(tex_norm.outputs["Color"], nmap.inputs["Color"])
    nt.links.new(nmap.outputs["Normal"], bsdf.inputs["Normal"])

    tex_emit = _img_node(img_emit, -480)
    nt.links.new(tex_emit.outputs["Color"], bsdf.inputs["Emission Color"])
    bsdf.inputs["Emission Strength"].default_value = 1.0

    for obj in meshes:
        obj.data.materials.clear()
        obj.data.materials.append(mat)
    return mat


def _bypass_procedural_links_for_fast_gltf(objects: Sequence[bpy.types.Object]) -> List[Tuple[bpy.types.Material, bpy.types.NodeSocket, bpy.types.NodeSocket]]:
    """Temporarily unlink non-image procedural nodes so glTF exports scalar calibration."""
    saved: List[Tuple[bpy.types.Material, bpy.types.NodeSocket, bpy.types.NodeSocket]] = []
    seen = set()
    gltf_inputs = {
        "Base Color",
        "Metallic",
        "Roughness",
        "IOR",
        "Specular IOR Level",
        "Transmission Weight",
        "Coat Weight",
        "Coat Roughness",
        "Emission Color",
        "Emission Strength",
        "Normal",
    }
    for obj in objects:
        if obj.type != "MESH":
            continue
        for slot in obj.material_slots:
            mat = slot.material
            if mat is None or mat.name in seen or not mat.use_nodes:
                continue
            seen.add(mat.name)
            bsdf = next((n for n in mat.node_tree.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled"), None)
            if bsdf is None:
                continue
            for sock_name in gltf_inputs:
                sock = bsdf.inputs.get(sock_name)
                if sock is None or not sock.is_linked:
                    continue
                for lnk in list(sock.links):
                    # Preserve direct Image Texture links for baked materials.
                    if lnk.from_node.bl_idname == "ShaderNodeTexImage":
                        continue
                    saved.append((mat, lnk.from_socket, sock))
                    mat.node_tree.links.remove(lnk)
    return saved


def _restore_procedural_links(saved: Sequence[Tuple[bpy.types.Material, bpy.types.NodeSocket, bpy.types.NodeSocket]]) -> None:
    for mat, from_sock, to_sock in saved:
        if mat.name in bpy.data.materials and mat.use_nodes:
            mat.node_tree.links.new(from_sock, to_sock)


def generate_lod_copy(
    source_objects: Sequence[bpy.types.Object],
    ratio: float,
    suffix: str,
) -> List[bpy.types.Object]:
    """Duplicate objects (including parent armatures) and decimate meshes cleanly."""
    temp_col = bpy.data.collections.new(f"__LOD_{suffix}")
    bpy.context.scene.collection.children.link(temp_col)
    mapping: Dict[bpy.types.Object, bpy.types.Object] = {}
    copies: List[bpy.types.Object] = []

    for obj in source_objects:
        dup = obj.copy()
        if obj.data is not None:
            dup.data = obj.data.copy()
        dup.name = f"{obj.name}_{suffix}"
        temp_col.objects.link(dup)
        mapping[obj] = dup
        copies.append(dup)

    # Remap parent and Armature modifier references to the duplicated armature.
    for src, dup in mapping.items():
        if src.parent in mapping:
            dup.parent = mapping[src.parent]
            dup.parent_type = src.parent_type
            dup.parent_bone = src.parent_bone
        for mod in dup.modifiers:
            if mod.type == "ARMATURE" and mod.object in mapping:
                mod.object = mapping[mod.object]

    for dup in copies:
        if dup.type != "MESH" or dup.data is None or len(dup.data.polygons) < 16 or dup.data.shape_keys is not None:
            continue
        dec = dup.modifiers.new(name=f"Decimate_{suffix}", type="DECIMATE")
        dec.decimate_type = "COLLAPSE"
        dec.ratio = max(0.05, min(1.0, float(ratio)))
        dec.use_collapse_triangulate = False

        # Apply decimate without destroying Armature modifier
        has_armature = any(m.type == "ARMATURE" for m in dup.modifiers)
        if not has_armature:
            deps = bpy.context.evaluated_depsgraph_get()
            eval_obj = dup.evaluated_get(deps)
            new_mesh = bpy.data.meshes.new_from_object(eval_obj)
            old_mesh = dup.data
            dup.modifiers.clear()
            dup.data = new_mesh
            if old_mesh.users == 0:
                bpy.data.meshes.remove(old_mesh)
        else:
            # Keep Armature intact while applying only Decimate via modifier_apply.
            _select_only([dup])
            try:
                bpy.ops.object.modifier_apply(modifier=dec.name)
            except RuntimeError:
                pass

    return copies


def _cleanup_lod_copies(copies: Sequence[bpy.types.Object]) -> None:
    cols = set()
    for obj in copies:
        cols.update(c for c in obj.users_collection if c.name.startswith("__LOD_"))
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Armature):
                bpy.data.armatures.remove(data)
    for col in cols:
        if len(col.objects) == 0:
            bpy.data.collections.remove(col)


def compute_object_bounds(objects: Sequence[bpy.types.Object]) -> Tuple[List[float], List[float], List[float]]:
    """Compute world-space axis-aligned bounding box across mesh objects."""
    bpy.context.view_layer.update()
    pts: List[Vector] = []
    for obj in objects:
        if obj.type != "MESH":
            continue
        for corner in obj.bound_box:
            pts.append(obj.matrix_world @ Vector(corner))
    if not pts:
        return ([0.0, 0.0, 0.0], [0.0, 0.0, 0.0], [0.0, 0.0, 0.0])
    bmin = [round(min(p[i] for p in pts), 5) for i in range(3)]
    bmax = [round(max(p[i] for p in pts), 5) for i in range(3)]
    size = [round(bmax[i] - bmin[i], 5) for i in range(3)]
    return (bmin, bmax, size)


def export_glb(
    objects: Sequence[bpy.types.Object],
    filepath: Path,
    apply_modifiers: bool = True,
    fast_mode_bypass_procedural: bool = True,
    export_animations: bool = True,
) -> Path:
    """Export selected objects cleanly to binary glTF 2.0 (`.glb`)."""
    filepath.parent.mkdir(parents=True, exist_ok=True)
    _select_only(objects)

    has_armature = any(o.type == "ARMATURE" for o in objects)
    saved_links = _bypass_procedural_links_for_fast_gltf(objects) if fast_mode_bypass_procedural else []
    try:
        bpy.ops.export_scene.gltf(
            filepath=str(filepath),
            export_format="GLB",
            use_selection=True,
            export_apply=apply_modifiers and not has_armature,
            export_texcoords=True,
            export_normals=True,
            export_tangents=True,
            export_yup=True,
            export_materials="EXPORT",
            export_animations=export_animations,
            export_skins=has_armature,
            export_morph=True,
            export_morph_normal=True,
            export_all_influences=False,
            export_def_bones=True,
            export_nla_strips=True,
            export_optimize_animation_size=True,
        )
    finally:
        if saved_links:
            _restore_procedural_links(saved_links)
    return filepath


def asset_metadata_dict(
    asset_name: str,
    lod_label: str,
    glb_path: Path,
    objects: Sequence[bpy.types.Object],
    baked_textures: Optional[Dict[str, str]] = None,
) -> ExportResult:
    """Collect triangle, material, bounds, bone, action and file-size metadata."""
    meshes = [o for o in objects if o.type == "MESH"]
    tris = count_triangles(meshes)
    verts = sum(len(o.data.vertices) for o in meshes if o.data is not None)
    bmin, bmax, size = compute_object_bounds(meshes)

    mat_names = sorted(
        {
            slot.material.name
            for o in meshes
            for slot in o.material_slots
            if slot.material is not None
        }
    )
    bones: List[str] = []
    actions: List[str] = []
    for o in objects:
        if o.type == "ARMATURE" and o.data is not None:
            bones.extend(b.name for b in o.data.bones)
    actions = sorted(a.name for a in bpy.data.actions)

    return ExportResult(
        asset=asset_name,
        lod=lod_label,
        path=str(glb_path).replace("\\", "/"),
        triangles=int(tris),
        vertices=int(verts),
        file_bytes=int(glb_path.stat().st_size if glb_path.exists() else 0),
        bounds_min=bmin,
        bounds_max=bmax,
        size=size,
        materials=mat_names,
        bones=bones,
        actions=actions,
        baked_textures=baked_textures or {},
    )


def export_asset_bundle(
    asset_name: str,
    objects: Sequence[bpy.types.Object],
    out_dir: Path,
    mode: str = "fast",
    texture_res: int = 2048,
    lod_ratios: Optional[Dict[str, float]] = None,
    only_lod0: bool = False,
    filename_template: str = "{asset}_{lod}.glb",
) -> List[ExportResult]:
    """Full UV-pack, optional Cycles bake, LOD0-LOD2 decimation, GLB + JSON export."""
    out_dir.mkdir(parents=True, exist_ok=True)
    ratios = lod_ratios if lod_ratios is not None else {"lod0": 1.0, "lod1": 0.42, "lod2": 0.16}
    if only_lod0:
        ratios = {"lod0": 1.0}

    pack_and_unwrap_uvs(objects)

    baked_textures: Dict[str, str] = {}
    if mode == "full-bake":
        tex_dir = out_dir / "textures" / asset_name
        baked_textures = bake_material_textures(
            asset_name=asset_name,
            objects=objects,
            tex_dir=tex_dir,
            resolution=texture_res,
            samples=16,
            rewire_for_export=True,
        )

    results: List[ExportResult] = []
    for lod_label, ratio in ratios.items():
        if lod_label == "lod0" or abs(ratio - 1.0) < 1e-4:
            export_objs = list(objects)
            cleanup_needed = False
        else:
            export_objs = generate_lod_copy(objects, ratio=ratio, suffix=lod_label)
            cleanup_needed = True

        try:
            glb_name = filename_template.format(asset=asset_name, lod=lod_label)
            glb_path = out_dir / glb_name
            export_glb(
                objects=export_objs,
                filepath=glb_path,
                apply_modifiers=True,
                fast_mode_bypass_procedural=(mode != "full-bake"),
                export_animations=any(o.type == "ARMATURE" for o in export_objs),
            )
            meta = asset_metadata_dict(
                asset_name=asset_name,
                lod_label=lod_label,
                glb_path=glb_path,
                objects=export_objs,
                baked_textures=baked_textures if lod_label == "lod0" else {},
            )
            meta_path = glb_path.with_suffix(".meta.json")
            meta_path.write_text(json.dumps(meta.__dict__, indent=2), encoding="utf-8")
            results.append(meta)
            print(
                f"[export] {glb_name}: {meta.triangles} tris, {meta.vertices} verts, "
                f"{meta.file_bytes / 1024:.1f} KiB"
            )
        finally:
            if cleanup_needed:
                _cleanup_lod_copies(export_objs)

    return results
