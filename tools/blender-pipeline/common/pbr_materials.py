"""Calibrated Blender 4.2 LTS procedural PBR shader node-graph builders.

Every material uses strictly Blender 4.x Principled BSDF socket names:
  - 'Specular IOR Level'
  - 'Transmission Weight'
  - 'Coat Weight' / 'Coat Roughness' / 'Coat IOR'
  - 'Subsurface Weight' / 'Subsurface Scale' / 'Subsurface Radius'
  - 'Sheen Weight' / 'Sheen Roughness' / 'Sheen Tint'
  - 'Emission Color' / 'Emission Strength'
No deprecated Musgrave or MixRGB nodes are used anywhere.

Each shader sets calibrated scalar `default_value` values on the Principled
BSDF sockets *before* linking procedural nodes, so fast-mode glTF export
can cleanly temporarily bypass procedural links and preserve accurate PBR
calibration in real-time Three.js/WebGL2 builds, while full-bake mode runs
Cycles CPU baking across the full procedural node networks.
"""

from __future__ import annotations

from dataclasses import dataclass
from typing import Callable, Dict, Tuple

import bpy


RGBA = Tuple[float, float, float, float]


@dataclass(frozen=True)
class MaterialCalibration:
    """Reference physical parameters mirroring the LOFI CITADEL art bible."""

    name: str
    ior: float
    roughness_min: float
    roughness_max: float
    metallic: float
    base_hex: str
    transmission: float = 0.0
    emission_hex: str = "#000000"
    emission_strength: float = 0.0
    coat_weight: float = 0.0
    coat_roughness: float = 0.05
    subsurface_weight: float = 0.0
    is_glass: bool = False
    is_emissive: bool = False


MATERIAL_PRESETS: Dict[str, MaterialCalibration] = {
    "glacial_ice": MaterialCalibration(
        name="glacial_ice",
        ior=1.31,
        roughness_min=0.06,
        roughness_max=0.14,
        metallic=0.0,
        base_hex="#C7EAFF",
        transmission=0.92,
        coat_weight=0.35,
        coat_roughness=0.04,
        subsurface_weight=0.42,
        is_glass=True,
    ),
    "packed_snow": MaterialCalibration(
        name="packed_snow",
        ior=1.31,
        roughness_min=0.78,
        roughness_max=0.92,
        metallic=0.0,
        base_hex="#DCEAF7",
        subsurface_weight=0.35,
    ),
    "honed_obsidian": MaterialCalibration(
        name="honed_obsidian",
        ior=1.52,
        roughness_min=0.08,
        roughness_max=0.16,
        metallic=0.08,
        base_hex="#0C1420",
        coat_weight=0.25,
        coat_roughness=0.08,
    ),
    "brushed_solar_aluminum": MaterialCalibration(
        name="brushed_solar_aluminum",
        ior=1.50,
        roughness_min=0.26,
        roughness_max=0.38,
        metallic=0.94,
        base_hex="#AEBCCE",
    ),
    "anodized_mystic_gold": MaterialCalibration(
        name="anodized_mystic_gold",
        ior=1.50,
        roughness_min=0.18,
        roughness_max=0.28,
        metallic=0.96,
        base_hex="#F59E0B",
        coat_weight=0.20,
        coat_roughness=0.10,
    ),
    "clean_water": MaterialCalibration(
        name="clean_water",
        ior=1.333,
        roughness_min=0.03,
        roughness_max=0.05,
        metallic=0.0,
        base_hex="#8CECE4",
        transmission=0.95,
        is_glass=True,
    ),
    "lofi_yeti_fur": MaterialCalibration(
        name="lofi_yeti_fur",
        ior=1.40,
        roughness_min=0.72,
        roughness_max=0.86,
        metallic=0.0,
        base_hex="#F5F9FF",
        subsurface_weight=0.22,
    ),
    "lofi_yeti_skin": MaterialCalibration(
        name="lofi_yeti_skin",
        ior=1.44,
        roughness_min=0.42,
        roughness_max=0.56,
        metallic=0.0,
        base_hex="#4D7EAF",
        subsurface_weight=0.18,
    ),
    "lofi_yeti_lips": MaterialCalibration(
        name="lofi_yeti_lips",
        ior=1.46,
        roughness_min=0.26,
        roughness_max=0.38,
        metallic=0.0,
        base_hex="#5E8EC2",
        coat_weight=0.28,
        coat_roughness=0.22,
    ),
    "lofi_yeti_sclera": MaterialCalibration(
        name="lofi_yeti_sclera",
        ior=1.48,
        roughness_min=0.10,
        roughness_max=0.18,
        metallic=0.0,
        base_hex="#FBFDFF",
        coat_weight=0.45,
        coat_roughness=0.08,
    ),
    "lofi_yeti_grillz": MaterialCalibration(
        name="lofi_yeti_grillz",
        ior=2.42,
        roughness_min=0.04,
        roughness_max=0.10,
        metallic=0.96,
        base_hex="#E2F1FF",
        coat_weight=1.0,
        coat_roughness=0.02,
    ),
    "lofi_ink_outline": MaterialCalibration(
        name="lofi_ink_outline",
        ior=1.45,
        roughness_min=0.90,
        roughness_max=0.98,
        metallic=0.0,
        base_hex="#0A1019",
    ),
    "crimson_velvet": MaterialCalibration(
        name="crimson_velvet",
        ior=1.42,
        roughness_min=0.76,
        roughness_max=0.90,
        metallic=0.0,
        base_hex="#991B1B",
        subsurface_weight=0.10,
    ),
    "bone_ivory": MaterialCalibration(
        name="bone_ivory",
        ior=1.48,
        roughness_min=0.34,
        roughness_max=0.48,
        metallic=0.0,
        base_hex="#EAE6DC",
        subsurface_weight=0.20,
    ),
    "walrus_teal": MaterialCalibration(
        name="walrus_teal",
        ior=1.44,
        roughness_min=0.58,
        roughness_max=0.74,
        metallic=0.0,
        base_hex="#1E607A",
    ),
    "lofi_scarf_cobalt": MaterialCalibration(
        name="lofi_scarf_cobalt",
        ior=1.45,
        roughness_min=0.72,
        roughness_max=0.86,
        metallic=0.0,
        base_hex="#1D6FA5",
        subsurface_weight=0.12,
    ),
    "arctic_emission_cobalt": MaterialCalibration(
        name="arctic_emission_cobalt",
        ior=1.45,
        roughness_min=0.12,
        roughness_max=0.20,
        metallic=0.0,
        base_hex="#38BDF8",
        emission_hex="#38BDF8",
        emission_strength=6.5,
        is_emissive=True,
    ),
    "arctic_emission_aqua": MaterialCalibration(
        name="arctic_emission_aqua",
        ior=1.45,
        roughness_min=0.12,
        roughness_max=0.20,
        metallic=0.0,
        base_hex="#2DD4BF",
        emission_hex="#2DD4BF",
        emission_strength=5.8,
        is_emissive=True,
    ),
    "arctic_emission_gold": MaterialCalibration(
        name="arctic_emission_gold",
        ior=1.45,
        roughness_min=0.12,
        roughness_max=0.20,
        metallic=0.0,
        base_hex="#F59E0B",
        emission_hex="#F59E0B",
        emission_strength=6.2,
        is_emissive=True,
    ),
    "arctic_emission_rose": MaterialCalibration(
        name="arctic_emission_rose",
        ior=1.45,
        roughness_min=0.12,
        roughness_max=0.20,
        metallic=0.0,
        base_hex="#F43F5E",
        emission_hex="#F43F5E",
        emission_strength=5.5,
        is_emissive=True,
    ),
    "solar_pv_glass": MaterialCalibration(
        name="solar_pv_glass",
        ior=1.52,
        roughness_min=0.05,
        roughness_max=0.12,
        metallic=0.18,
        base_hex="#0C2142",
        coat_weight=1.0,
        coat_roughness=0.03,
    ),
    "stainless_steel_tank": MaterialCalibration(
        name="stainless_steel_tank",
        ior=1.50,
        roughness_min=0.18,
        roughness_max=0.30,
        metallic=0.96,
        base_hex="#CFD8E3",
    ),
    "brass_fittings": MaterialCalibration(
        name="brass_fittings",
        ior=1.50,
        roughness_min=0.22,
        roughness_max=0.34,
        metallic=0.95,
        base_hex="#CFA24B",
    ),
    "dark_basalt": MaterialCalibration(
        name="dark_basalt",
        ior=1.52,
        roughness_min=0.68,
        roughness_max=0.88,
        metallic=0.02,
        base_hex="#1C2634",
    ),
    "concrete_pad": MaterialCalibration(
        name="concrete_pad",
        ior=1.50,
        roughness_min=0.78,
        roughness_max=0.92,
        metallic=0.0,
        base_hex="#737D8A",
    ),
    "earth_strata_topsoil": MaterialCalibration(
        name="earth_strata_topsoil",
        ior=1.48,
        roughness_min=0.86,
        roughness_max=0.96,
        metallic=0.0,
        base_hex="#6D543D",
    ),
    "earth_strata_clay": MaterialCalibration(
        name="earth_strata_clay",
        ior=1.48,
        roughness_min=0.82,
        roughness_max=0.94,
        metallic=0.0,
        base_hex="#946243",
    ),
    "earth_strata_aquifer": MaterialCalibration(
        name="earth_strata_aquifer",
        ior=1.46,
        roughness_min=0.52,
        roughness_max=0.72,
        metallic=0.0,
        base_hex="#335F73",
    ),
    "insulated_pipe_blue": MaterialCalibration(
        name="insulated_pipe_blue",
        ior=1.46,
        roughness_min=0.36,
        roughness_max=0.48,
        metallic=0.05,
        base_hex="#236E9E",
    ),
    "inverter_enclosure": MaterialCalibration(
        name="inverter_enclosure",
        ior=1.49,
        roughness_min=0.32,
        roughness_max=0.44,
        metallic=0.25,
        base_hex="#D2DAE3",
        coat_weight=0.15,
        coat_roughness=0.20,
    ),
}


def _srgb_channel_to_linear(value: float) -> float:
    if value <= 0.04045:
        return value / 12.92
    return ((value + 0.055) / 1.055) ** 2.4


def hex_to_linear_rgba(hex_color: str, alpha: float = 1.0) -> RGBA:
    """Convert `#RRGGBB` sRGB hex string to Blender linear RGBA tuple."""
    clean = hex_color.lstrip("#")
    if len(clean) != 6:
        raise ValueError(f"Expected 6-digit hex color, got {hex_color!r}")
    r = _srgb_channel_to_linear(int(clean[0:2], 16) / 255.0)
    g = _srgb_channel_to_linear(int(clean[2:4], 16) / 255.0)
    b = _srgb_channel_to_linear(int(clean[4:6], 16) / 255.0)
    return (r, g, b, alpha)


def _set_input(node: bpy.types.Node, name: str, value) -> None:
    socket = node.inputs.get(name)
    if socket is not None:
        socket.default_value = value


def _mix_rgba(
    nodes: bpy.types.Nodes,
    links: bpy.types.NodeLinks,
    blend_type: str = "MIX",
    factor=0.5,
    color_a: RGBA | bpy.types.NodeSocket = (0.0, 0.0, 0.0, 1.0),
    color_b: RGBA | bpy.types.NodeSocket = (1.0, 1.0, 1.0, 1.0),
    location: Tuple[float, float] = (0.0, 0.0),
    clamp_factor: bool = True,
) -> bpy.types.Node:
    """Create a Blender 4.2 ShaderNodeMix configured for RGBA blending."""
    mix = nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.blend_type = blend_type
    mix.clamp_factor = clamp_factor
    mix.clamp_result = False
    mix.location = location

    fac_in = next(s for s in mix.inputs if s.name == "Factor" and s.type == "VALUE")
    a_in = next(s for s in mix.inputs if s.name == "A" and s.type == "RGBA")
    b_in = next(s for s in mix.inputs if s.name == "B" and s.type == "RGBA")

    if isinstance(factor, bpy.types.NodeSocket):
        links.new(factor, fac_in)
    else:
        fac_in.default_value = float(factor)

    if isinstance(color_a, bpy.types.NodeSocket):
        links.new(color_a, a_in)
    else:
        a_in.default_value = color_a

    if isinstance(color_b, bpy.types.NodeSocket):
        links.new(color_b, b_in)
    else:
        b_in.default_value = color_b

    return mix


def _mix_rgba_out(mix_node: bpy.types.Node) -> bpy.types.NodeSocket:
    return next(s for s in mix_node.outputs if s.name == "Result" and s.type == "RGBA")


def _new_material_base(name: str) -> Tuple[bpy.types.Material, bpy.types.Nodes, bpy.types.NodeLinks, bpy.types.Node, bpy.types.Node]:
    mat = bpy.data.materials.get(name)
    if mat is None:
        mat = bpy.data.materials.new(name=name)
    mat.use_nodes = True
    nt = mat.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputMaterial")
    out.location = (620, 0)
    bsdf = nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.location = (260, 0)
    links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat, nodes, links, bsdf, out


def _object_tex_coord(nodes: bpy.types.Nodes, links: bpy.types.NodeLinks, scale: Tuple[float, float, float] = (1.0, 1.0, 1.0), location=(-1100, 0)) -> bpy.types.NodeSocket:
    tc = nodes.new("ShaderNodeTexCoord")
    tc.location = location
    mapping = nodes.new("ShaderNodeMapping")
    mapping.location = (location[0] + 190, location[1])
    mapping.inputs["Scale"].default_value = scale
    links.new(tc.outputs["Object"], mapping.inputs["Vector"])
    return mapping.outputs["Vector"]


def _map_range(
    nodes: bpy.types.Nodes,
    links: bpy.types.NodeLinks,
    value_socket: bpy.types.NodeSocket,
    from_min: float,
    from_max: float,
    to_min: float,
    to_max: float,
    location: Tuple[float, float] = (-200, 0),
    clamp: bool = True,
) -> bpy.types.NodeSocket:
    mr = nodes.new("ShaderNodeMapRange")
    mr.location = location
    mr.clamp = clamp
    mr.inputs["From Min"].default_value = from_min
    mr.inputs["From Max"].default_value = from_max
    mr.inputs["To Min"].default_value = to_min
    mr.inputs["To Max"].default_value = to_max
    links.new(value_socket, mr.inputs["Value"])
    return mr.outputs["Result"]


def _build_glacial_ice(name: str = "glacial_ice") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#C7EAFF"))
    _set_input(bsdf, "Metallic", 0.0)
    _set_input(bsdf, "Roughness", 0.09)
    _set_input(bsdf, "IOR", 1.31)
    _set_input(bsdf, "Specular IOR Level", 0.56)
    _set_input(bsdf, "Transmission Weight", 0.92)
    _set_input(bsdf, "Coat Weight", 0.35)
    _set_input(bsdf, "Coat Roughness", 0.04)
    _set_input(bsdf, "Coat IOR", 1.33)
    _set_input(bsdf, "Subsurface Weight", 0.42)
    _set_input(bsdf, "Subsurface Scale", 0.14)
    _set_input(bsdf, "Subsurface Radius", (0.28, 0.72, 1.0))

    vec = _object_tex_coord(nodes, links, (2.2, 2.2, 2.2), location=(-1200, 0))

    voronoi = nodes.new("ShaderNodeTexVoronoi")
    voronoi.location = (-780, 120)
    voronoi.feature = "DISTANCE_TO_EDGE"
    voronoi.voronoi_dimensions = "3D"
    voronoi.inputs["Scale"].default_value = 3.8
    links.new(vec, voronoi.inputs["Vector"])

    noise = nodes.new("ShaderNodeTexNoise")
    noise.location = (-780, -180)
    noise.noise_dimensions = "3D"
    noise.noise_type = "MULTIFRACTAL"
    noise.inputs["Scale"].default_value = 7.5
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.58
    links.new(vec, noise.inputs["Vector"])

    crack_mask = _map_range(nodes, links, voronoi.outputs["Distance"], 0.0, 0.07, 1.0, 0.0, location=(-520, 180))
    color_mix = _mix_rgba(
        nodes,
        links,
        "MIX",
        crack_mask,
        hex_to_linear_rgba("#9ED7FA"),
        hex_to_linear_rgba("#EBF7FF"),
        location=(-220, 220),
    )
    links.new(_mix_rgba_out(color_mix), bsdf.inputs["Base Color"])

    rough_out = _map_range(nodes, links, noise.outputs["Fac"], 0.25, 0.78, 0.06, 0.14, location=(-260, -20))
    links.new(rough_out, bsdf.inputs["Roughness"])

    bump_cracks = nodes.new("ShaderNodeBump")
    bump_cracks.location = (-240, -260)
    bump_cracks.inputs["Strength"].default_value = 0.22
    bump_cracks.inputs["Distance"].default_value = 0.018
    links.new(crack_mask, bump_cracks.inputs["Height"])

    bump_micro = nodes.new("ShaderNodeBump")
    bump_micro.location = (0, -260)
    bump_micro.inputs["Strength"].default_value = 0.08
    bump_micro.inputs["Distance"].default_value = 0.008
    links.new(noise.outputs["Fac"], bump_micro.inputs["Height"])
    links.new(bump_cracks.outputs["Normal"], bump_micro.inputs["Normal"])
    links.new(bump_micro.outputs["Normal"], bsdf.inputs["Normal"])

    mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "OPAQUE"
    mat["lofi_material_preset"] = name
    return mat


def _build_packed_snow(name: str = "packed_snow") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#DCEAF7"))
    _set_input(bsdf, "Metallic", 0.0)
    _set_input(bsdf, "Roughness", 0.85)
    _set_input(bsdf, "IOR", 1.31)
    _set_input(bsdf, "Specular IOR Level", 0.42)
    _set_input(bsdf, "Subsurface Weight", 0.35)
    _set_input(bsdf, "Subsurface Scale", 0.10)
    _set_input(bsdf, "Subsurface Radius", (0.35, 0.65, 1.0))
    _set_input(bsdf, "Coat Weight", 0.16)
    _set_input(bsdf, "Coat Roughness", 0.12)

    vec = _object_tex_coord(nodes, links, (1.8, 1.8, 1.8), location=(-1240, 0))

    drift_noise = nodes.new("ShaderNodeTexNoise")
    drift_noise.location = (-820, 140)
    drift_noise.noise_dimensions = "3D"
    drift_noise.noise_type = "FBM"
    drift_noise.inputs["Scale"].default_value = 3.2
    drift_noise.inputs["Detail"].default_value = 7.0
    drift_noise.inputs["Roughness"].default_value = 0.62
    links.new(vec, drift_noise.inputs["Vector"])

    glint_voronoi = nodes.new("ShaderNodeTexVoronoi")
    glint_voronoi.location = (-820, -190)
    glint_voronoi.feature = "F1"
    glint_voronoi.voronoi_dimensions = "3D"
    glint_voronoi.inputs["Scale"].default_value = 140.0
    links.new(vec, glint_voronoi.inputs["Vector"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.location = (-560, 280)
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.45

    blue_scatter = _mix_rgba(
        nodes,
        links,
        "MIX",
        ao.outputs["AO"],
        hex_to_linear_rgba("#99BFE0"),
        hex_to_linear_rgba("#EDF4FC"),
        location=(-260, 220),
    )
    links.new(_mix_rgba_out(blue_scatter), bsdf.inputs["Base Color"])

    glint_mask = _map_range(nodes, links, glint_voronoi.outputs["Distance"], 0.0, 0.11, 1.0, 0.0, location=(-540, -180))
    rough_drift = _map_range(nodes, links, drift_noise.outputs["Fac"], 0.25, 0.75, 0.78, 0.92, location=(-540, 20))
    rough_sparkle = _mix_rgba(nodes, links, "MIX", glint_mask, (0.85, 0.85, 0.85, 1.0), (0.08, 0.08, 0.08, 1.0), location=(-280, -60))
    sep = nodes.new("ShaderNodeSeparateColor")
    sep.location = (-40, -60)
    links.new(_mix_rgba_out(rough_sparkle), sep.inputs["Color"])
    links.new(sep.outputs["Red"], bsdf.inputs["Roughness"])

    # Keep gentle sparkle highlight boost on Coat Weight.
    coat_boost = _map_range(nodes, links, glint_mask, 0.0, 1.0, 0.08, 0.88, location=(-260, -240))
    links.new(coat_boost, bsdf.inputs["Coat Weight"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-40, -260)
    bump.inputs["Strength"].default_value = 0.26
    bump.inputs["Distance"].default_value = 0.025
    links.new(drift_noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_honed_obsidian(name: str = "honed_obsidian") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#0C1420"))
    _set_input(bsdf, "Metallic", 0.08)
    _set_input(bsdf, "Roughness", 0.11)
    _set_input(bsdf, "IOR", 1.52)
    _set_input(bsdf, "Specular IOR Level", 0.62)
    _set_input(bsdf, "Coat Weight", 0.25)
    _set_input(bsdf, "Coat Roughness", 0.08)

    vec = _object_tex_coord(nodes, links, (3.2, 3.2, 3.2), location=(-1240, 0))

    scratches = nodes.new("ShaderNodeTexNoise")
    scratches.location = (-820, 80)
    scratches.noise_type = "FBM"
    scratches.inputs["Scale"].default_value = 28.0
    scratches.inputs["Detail"].default_value = 10.0
    scratches.inputs["Roughness"].default_value = 0.72
    scratches.inputs["Distortion"].default_value = 1.6
    links.new(vec, scratches.inputs["Vector"])

    veins = nodes.new("ShaderNodeTexVoronoi")
    veins.location = (-820, -200)
    veins.feature = "DISTANCE_TO_EDGE"
    veins.inputs["Scale"].default_value = 6.5
    links.new(vec, veins.inputs["Vector"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.location = (-560, 260)
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.22

    edge_wear = _map_range(nodes, links, ao.outputs["AO"], 0.45, 0.98, 0.0, 1.0, location=(-320, 240))
    col_mix = _mix_rgba(
        nodes,
        links,
        "MIX",
        edge_wear,
        hex_to_linear_rgba("#060B12"),
        hex_to_linear_rgba("#182538"),
        location=(-80, 220),
    )
    links.new(_mix_rgba_out(col_mix), bsdf.inputs["Base Color"])

    rough = _map_range(nodes, links, scratches.outputs["Fac"], 0.30, 0.75, 0.08, 0.16, location=(-260, 0))
    links.new(rough, bsdf.inputs["Roughness"])

    bevel_node = nodes.new("ShaderNodeBevel")
    bevel_node.location = (-360, -260)
    bevel_node.samples = 4
    bevel_node.inputs["Radius"].default_value = 0.012

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-40, -220)
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.005
    links.new(scratches.outputs["Fac"], bump.inputs["Height"])
    links.new(bevel_node.outputs["Normal"], bump.inputs["Normal"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_brushed_solar_aluminum(name: str = "brushed_solar_aluminum") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#AEBCCE"))
    _set_input(bsdf, "Metallic", 0.94)
    _set_input(bsdf, "Roughness", 0.31)
    _set_input(bsdf, "IOR", 1.50)
    _set_input(bsdf, "Anisotropic", 0.62)
    _set_input(bsdf, "Anisotropic Rotation", 0.25)

    vec = _object_tex_coord(nodes, links, (28.0, 2.5, 2.5), location=(-1200, 0))

    streak = nodes.new("ShaderNodeTexNoise")
    streak.location = (-760, 40)
    streak.noise_type = "FBM"
    streak.inputs["Scale"].default_value = 18.0
    streak.inputs["Detail"].default_value = 12.0
    streak.inputs["Roughness"].default_value = 0.68
    links.new(vec, streak.inputs["Vector"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.location = (-560, 260)
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.18

    col = _mix_rgba(
        nodes,
        links,
        "MIX",
        ao.outputs["AO"],
        hex_to_linear_rgba("#526378"),
        hex_to_linear_rgba("#BDD0E2"),
        location=(-220, 220),
    )
    links.new(_mix_rgba_out(col), bsdf.inputs["Base Color"])

    rough = _map_range(nodes, links, streak.outputs["Fac"], 0.25, 0.78, 0.26, 0.38, location=(-260, -10))
    links.new(rough, bsdf.inputs["Roughness"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-20, -210)
    bump.inputs["Strength"].default_value = 0.06
    bump.inputs["Distance"].default_value = 0.004
    links.new(streak.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_anodized_mystic_gold(name: str = "anodized_mystic_gold") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#F59E0B"))
    _set_input(bsdf, "Metallic", 0.96)
    _set_input(bsdf, "Roughness", 0.22)
    _set_input(bsdf, "Coat Weight", 0.20)
    _set_input(bsdf, "Coat Roughness", 0.10)
    _set_input(bsdf, "Anisotropic", 0.35)

    vec = _object_tex_coord(nodes, links, (10.0, 10.0, 2.0), location=(-1160, 0))
    grain = nodes.new("ShaderNodeTexNoise")
    grain.location = (-740, 20)
    grain.noise_type = "FBM"
    grain.inputs["Scale"].default_value = 24.0
    grain.inputs["Detail"].default_value = 8.0
    grain.inputs["Roughness"].default_value = 0.55
    links.new(vec, grain.inputs["Vector"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.location = (-560, 250)
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.16

    col = _mix_rgba(
        nodes,
        links,
        "MIX",
        ao.outputs["AO"],
        hex_to_linear_rgba("#8A4E04"),
        hex_to_linear_rgba("#FBBF24"),
        location=(-220, 220),
    )
    links.new(_mix_rgba_out(col), bsdf.inputs["Base Color"])

    rough = _map_range(nodes, links, grain.outputs["Fac"], 0.25, 0.78, 0.18, 0.28, location=(-240, -10))
    links.new(rough, bsdf.inputs["Roughness"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-20, -210)
    bump.inputs["Strength"].default_value = 0.04
    bump.inputs["Distance"].default_value = 0.003
    links.new(grain.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_clean_water(name: str = "clean_water") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#8CECE4"))
    _set_input(bsdf, "Metallic", 0.0)
    _set_input(bsdf, "Roughness", 0.03)
    _set_input(bsdf, "IOR", 1.333)
    _set_input(bsdf, "Specular IOR Level", 0.52)
    _set_input(bsdf, "Transmission Weight", 0.95)
    _set_input(bsdf, "Coat Weight", 0.40)
    _set_input(bsdf, "Coat Roughness", 0.02)

    vec = _object_tex_coord(nodes, links, (2.4, 2.4, 2.4), location=(-1200, 0))

    wave_a = nodes.new("ShaderNodeTexWave")
    wave_a.location = (-780, 120)
    wave_a.wave_type = "RINGS"
    wave_a.rings_direction = "Z"
    wave_a.inputs["Scale"].default_value = 4.2
    wave_a.inputs["Distortion"].default_value = 2.6
    wave_a.inputs["Detail"].default_value = 4.0
    links.new(vec, wave_a.inputs["Vector"])

    wave_b = nodes.new("ShaderNodeTexWave")
    wave_b.location = (-780, -160)
    wave_b.wave_type = "BANDS"
    wave_b.bands_direction = "DIAGONAL"
    wave_b.inputs["Scale"].default_value = 9.0
    wave_b.inputs["Distortion"].default_value = 3.8
    wave_b.inputs["Detail"].default_value = 5.0
    links.new(vec, wave_b.inputs["Vector"])

    bump_a = nodes.new("ShaderNodeBump")
    bump_a.location = (-320, -120)
    bump_a.inputs["Strength"].default_value = 0.14
    bump_a.inputs["Distance"].default_value = 0.015
    links.new(wave_a.outputs["Fac"], bump_a.inputs["Height"])

    bump_b = nodes.new("ShaderNodeBump")
    bump_b.location = (-40, -120)
    bump_b.inputs["Strength"].default_value = 0.08
    bump_b.inputs["Distance"].default_value = 0.008
    links.new(wave_b.outputs["Fac"], bump_b.inputs["Height"])
    links.new(bump_a.outputs["Normal"], bump_b.inputs["Normal"])
    links.new(bump_b.outputs["Normal"], bsdf.inputs["Normal"])

    mat.blend_method = "BLEND" if hasattr(mat, "blend_method") else "OPAQUE"
    mat["lofi_material_preset"] = name
    return mat


def _build_lofi_yeti_fur(name: str = "lofi_yeti_fur") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#E5EFFB"))
    _set_input(bsdf, "Metallic", 0.0)
    _set_input(bsdf, "Roughness", 0.72)
    _set_input(bsdf, "IOR", 1.40)
    _set_input(bsdf, "Subsurface Weight", 0.32)
    _set_input(bsdf, "Subsurface Scale", 0.09)
    _set_input(bsdf, "Subsurface Radius", (0.42, 0.72, 1.0))
    _set_input(bsdf, "Sheen Weight", 0.65)
    _set_input(bsdf, "Sheen Roughness", 0.38)
    _set_input(bsdf, "Sheen Tint", hex_to_linear_rgba("#BEE3FF"))

    vec = _object_tex_coord(nodes, links, (6.0, 6.0, 2.2), location=(-1200, 0))
    strands = nodes.new("ShaderNodeTexNoise")
    strands.location = (-760, 80)
    strands.noise_type = "FBM"
    strands.inputs["Scale"].default_value = 26.0
    strands.inputs["Detail"].default_value = 10.0
    strands.inputs["Roughness"].default_value = 0.76
    strands.inputs["Distortion"].default_value = 0.6
    links.new(vec, strands.inputs["Vector"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.location = (-560, 280)
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.25

    col = _mix_rgba(
        nodes,
        links,
        "MIX",
        ao.outputs["AO"],
        hex_to_linear_rgba("#C8DCF2"),
        hex_to_linear_rgba("#F7FAFF"),
        location=(-220, 220),
    )
    links.new(_mix_rgba_out(col), bsdf.inputs["Base Color"])

    rough = _map_range(nodes, links, strands.outputs["Fac"], 0.2, 0.8, 0.68, 0.82, location=(-260, -10))
    links.new(rough, bsdf.inputs["Roughness"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-20, -210)
    bump.inputs["Strength"].default_value = 0.32
    bump.inputs["Distance"].default_value = 0.015
    links.new(strands.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_lofi_yeti_skin(name: str = "lofi_yeti_skin") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#4D7EAF"))
    _set_input(bsdf, "Metallic", 0.0)
    _set_input(bsdf, "Roughness", 0.48)
    _set_input(bsdf, "Subsurface Weight", 0.18)
    _set_input(bsdf, "Subsurface Scale", 0.05)
    _set_input(bsdf, "Subsurface Radius", (0.35, 0.60, 0.95))

    vec = _object_tex_coord(nodes, links, (4.0, 4.0, 4.0), location=(-1120, 0))
    pores = nodes.new("ShaderNodeTexNoise")
    pores.location = (-720, 40)
    pores.inputs["Scale"].default_value = 32.0
    pores.inputs["Detail"].default_value = 6.0
    links.new(vec, pores.inputs["Vector"])

    rough = _map_range(nodes, links, pores.outputs["Fac"], 0.3, 0.75, 0.46, 0.58, location=(-280, -10))
    links.new(rough, bsdf.inputs["Roughness"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-20, -200)
    bump.inputs["Strength"].default_value = 0.08
    bump.inputs["Distance"].default_value = 0.004
    links.new(pores.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_lofi_scarf_cobalt(name: str = "lofi_scarf_cobalt") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#1D6FA5"))
    _set_input(bsdf, "Roughness", 0.78)
    _set_input(bsdf, "Sheen Weight", 0.45)
    _set_input(bsdf, "Sheen Roughness", 0.48)
    _set_input(bsdf, "Sheen Tint", hex_to_linear_rgba("#7DD3FC"))

    vec = _object_tex_coord(nodes, links, (16.0, 16.0, 16.0), location=(-1120, 0))
    weave = nodes.new("ShaderNodeTexWave")
    weave.location = (-720, 40)
    weave.wave_type = "BANDS"
    weave.inputs["Scale"].default_value = 18.0
    weave.inputs["Distortion"].default_value = 0.35
    links.new(vec, weave.inputs["Vector"])

    col = _mix_rgba(
        nodes,
        links,
        "MIX",
        weave.outputs["Fac"],
        hex_to_linear_rgba("#165984"),
        hex_to_linear_rgba("#2B8AC4"),
        location=(-260, 180),
    )
    links.new(_mix_rgba_out(col), bsdf.inputs["Base Color"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-40, -180)
    bump.inputs["Strength"].default_value = 0.22
    bump.inputs["Distance"].default_value = 0.008
    links.new(weave.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_arctic_emission(name: str, color_hex: str, strength: float) -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    lin = hex_to_linear_rgba(color_hex)
    _set_input(bsdf, "Base Color", lin)
    _set_input(bsdf, "Roughness", 0.14)
    _set_input(bsdf, "Metallic", 0.0)
    _set_input(bsdf, "Emission Color", lin)
    _set_input(bsdf, "Emission Strength", strength)

    layer_weight = nodes.new("ShaderNodeLayerWeight")
    layer_weight.location = (-460, -140)
    layer_weight.inputs["Blend"].default_value = 0.35
    power = _map_range(
        nodes,
        links,
        layer_weight.outputs["Facing"],
        0.0,
        1.0,
        strength * 0.78,
        strength * 1.25,
        location=(-180, -140),
    )
    links.new(power, bsdf.inputs["Emission Strength"])

    mat["lofi_material_preset"] = name
    return mat


def _build_solar_pv_glass(name: str = "solar_pv_glass") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#0C2142"))
    _set_input(bsdf, "Metallic", 0.18)
    _set_input(bsdf, "Roughness", 0.08)
    _set_input(bsdf, "IOR", 1.52)
    _set_input(bsdf, "Coat Weight", 1.0)
    _set_input(bsdf, "Coat Roughness", 0.03)
    _set_input(bsdf, "Coat IOR", 1.52)

    tc = nodes.new("ShaderNodeTexCoord")
    tc.location = (-1080, 0)
    brick = nodes.new("ShaderNodeTexBrick")
    brick.location = (-680, 120)
    brick.offset = 0.0
    brick.inputs["Scale"].default_value = 6.0
    brick.inputs["Mortar Size"].default_value = 0.035
    brick.inputs["Mortar Smooth"].default_value = 0.05
    brick.inputs["Brick Width"].default_value = 0.48
    brick.inputs["Row Height"].default_value = 0.32
    brick.inputs["Color1"].default_value = hex_to_linear_rgba("#0A1D3D")
    brick.inputs["Color2"].default_value = hex_to_linear_rgba("#12305C")
    brick.inputs["Mortar"].default_value = hex_to_linear_rgba("#BFD5EB")
    links.new(tc.outputs["Object"], brick.inputs["Vector"])
    links.new(brick.outputs["Color"], bsdf.inputs["Base Color"])

    metallic_grid = _map_range(nodes, links, brick.outputs["Fac"], 0.0, 1.0, 0.16, 0.88, location=(-260, -20))
    links.new(metallic_grid, bsdf.inputs["Metallic"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-20, -220)
    bump.inputs["Strength"].default_value = 0.12
    bump.inputs["Distance"].default_value = 0.004
    links.new(brick.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_stainless_steel_tank(name: str = "stainless_steel_tank") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#CFD8E3"))
    _set_input(bsdf, "Metallic", 0.96)
    _set_input(bsdf, "Roughness", 0.22)
    _set_input(bsdf, "Anisotropic", 0.55)

    vec = _object_tex_coord(nodes, links, (2.0, 2.0, 24.0), location=(-1120, 0))
    lathe = nodes.new("ShaderNodeTexNoise")
    lathe.location = (-720, 40)
    lathe.inputs["Scale"].default_value = 18.0
    lathe.inputs["Detail"].default_value = 8.0
    links.new(vec, lathe.inputs["Vector"])

    rough = _map_range(nodes, links, lathe.outputs["Fac"], 0.25, 0.78, 0.18, 0.30, location=(-240, -10))
    links.new(rough, bsdf.inputs["Roughness"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-20, -200)
    bump.inputs["Strength"].default_value = 0.04
    bump.inputs["Distance"].default_value = 0.002
    links.new(lathe.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_brass_fittings(name: str = "brass_fittings") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#CFA24B"))
    _set_input(bsdf, "Metallic", 0.95)
    _set_input(bsdf, "Roughness", 0.26)

    vec = _object_tex_coord(nodes, links, (8.0, 8.0, 8.0), location=(-1100, 0))
    patina = nodes.new("ShaderNodeTexNoise")
    patina.location = (-700, 40)
    patina.inputs["Scale"].default_value = 12.0
    patina.inputs["Detail"].default_value = 7.0
    links.new(vec, patina.inputs["Vector"])

    col = _mix_rgba(
        nodes,
        links,
        "MIX",
        patina.outputs["Fac"],
        hex_to_linear_rgba("#9A7532"),
        hex_to_linear_rgba("#DFB864"),
        location=(-240, 180),
    )
    links.new(_mix_rgba_out(col), bsdf.inputs["Base Color"])

    rough = _map_range(nodes, links, patina.outputs["Fac"], 0.25, 0.78, 0.22, 0.34, location=(-240, -20))
    links.new(rough, bsdf.inputs["Roughness"])

    mat["lofi_material_preset"] = name
    return mat


def _build_dark_basalt(name: str = "dark_basalt") -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    _set_input(bsdf, "Base Color", hex_to_linear_rgba("#1C2634"))
    _set_input(bsdf, "Metallic", 0.02)
    _set_input(bsdf, "Roughness", 0.78)
    _set_input(bsdf, "IOR", 1.52)

    vec = _object_tex_coord(nodes, links, (2.6, 2.6, 2.6), location=(-1200, 0))

    rock = nodes.new("ShaderNodeTexNoise")
    rock.location = (-780, 110)
    rock.noise_type = "RIDGED_MULTIFRACTAL"
    rock.inputs["Scale"].default_value = 6.2
    rock.inputs["Detail"].default_value = 9.0
    rock.inputs["Roughness"].default_value = 0.68
    links.new(vec, rock.inputs["Vector"])

    grain = nodes.new("ShaderNodeTexVoronoi")
    grain.location = (-780, -170)
    grain.feature = "F1"
    grain.inputs["Scale"].default_value = 24.0
    links.new(vec, grain.inputs["Vector"])

    ao = nodes.new("ShaderNodeAmbientOcclusion")
    ao.location = (-560, 280)
    ao.samples = 8
    ao.inputs["Distance"].default_value = 0.38

    col_rock = _mix_rgba(
        nodes,
        links,
        "MIX",
        rock.outputs["Fac"],
        hex_to_linear_rgba("#121A24"),
        hex_to_linear_rgba("#2D3B4F"),
        location=(-300, 190),
    )
    col_ao = _mix_rgba(
        nodes,
        links,
        "MULTIPLY",
        0.55,
        _mix_rgba_out(col_rock),
        ao.outputs["Color"],
        location=(-40, 200),
    )
    links.new(_mix_rgba_out(col_ao), bsdf.inputs["Base Color"])

    rough = _map_range(nodes, links, grain.outputs["Distance"], 0.1, 0.85, 0.68, 0.88, location=(-260, -20))
    links.new(rough, bsdf.inputs["Roughness"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-20, -220)
    bump.inputs["Strength"].default_value = 0.38
    bump.inputs["Distance"].default_value = 0.03
    links.new(rock.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


def _build_simple_textured_dielectric(name: str, preset: MaterialCalibration, noise_scale: float = 10.0, bump_strength: float = 0.18) -> bpy.types.Material:
    mat, nodes, links, bsdf, _ = _new_material_base(name)
    base_lin = hex_to_linear_rgba(preset.base_hex)
    darker = (base_lin[0] * 0.72, base_lin[1] * 0.72, base_lin[2] * 0.72, 1.0)
    lighter = (min(base_lin[0] * 1.15, 1.0), min(base_lin[1] * 1.15, 1.0), min(base_lin[2] * 1.15, 1.0), 1.0)
    mid_rough = 0.5 * (preset.roughness_min + preset.roughness_max)

    _set_input(bsdf, "Base Color", base_lin)
    _set_input(bsdf, "Metallic", preset.metallic)
    _set_input(bsdf, "Roughness", mid_rough)
    _set_input(bsdf, "IOR", preset.ior)
    _set_input(bsdf, "Coat Weight", preset.coat_weight)
    _set_input(bsdf, "Coat Roughness", preset.coat_roughness)

    vec = _object_tex_coord(nodes, links, (2.2, 2.2, 2.2), location=(-1120, 0))
    noise = nodes.new("ShaderNodeTexNoise")
    noise.location = (-720, 40)
    noise.noise_type = "FBM"
    noise.inputs["Scale"].default_value = noise_scale
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.65
    links.new(vec, noise.inputs["Vector"])

    col = _mix_rgba(nodes, links, "MIX", noise.outputs["Fac"], darker, lighter, location=(-260, 180))
    links.new(_mix_rgba_out(col), bsdf.inputs["Base Color"])

    rough = _map_range(nodes, links, noise.outputs["Fac"], 0.25, 0.75, preset.roughness_min, preset.roughness_max, location=(-260, -10))
    links.new(rough, bsdf.inputs["Roughness"])

    bump = nodes.new("ShaderNodeBump")
    bump.location = (-20, -210)
    bump.inputs["Strength"].default_value = bump_strength
    bump.inputs["Distance"].default_value = 0.015
    links.new(noise.outputs["Fac"], bump.inputs["Height"])
    links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])

    mat["lofi_material_preset"] = name
    return mat


_BUILDERS: Dict[str, Callable[[], bpy.types.Material]] = {
    "glacial_ice": _build_glacial_ice,
    "packed_snow": _build_packed_snow,
    "honed_obsidian": _build_honed_obsidian,
    "brushed_solar_aluminum": _build_brushed_solar_aluminum,
    "anodized_mystic_gold": _build_anodized_mystic_gold,
    "clean_water": _build_clean_water,
    "lofi_yeti_fur": _build_lofi_yeti_fur,
    "lofi_yeti_skin": _build_lofi_yeti_skin,
    "lofi_yeti_lips": lambda: _build_simple_textured_dielectric("lofi_yeti_lips", MATERIAL_PRESETS["lofi_yeti_lips"], 14.0, 0.05),
    "lofi_yeti_sclera": lambda: _build_simple_textured_dielectric("lofi_yeti_sclera", MATERIAL_PRESETS["lofi_yeti_sclera"], 20.0, 0.01),
    "lofi_yeti_grillz": lambda: _build_simple_textured_dielectric("lofi_yeti_grillz", MATERIAL_PRESETS["lofi_yeti_grillz"], 32.0, 0.04),
    "lofi_ink_outline": lambda: _build_simple_textured_dielectric("lofi_ink_outline", MATERIAL_PRESETS["lofi_ink_outline"], 10.0, 0.0),
    "crimson_velvet": lambda: _build_simple_textured_dielectric("crimson_velvet", MATERIAL_PRESETS["crimson_velvet"], 16.0, 0.14),
    "bone_ivory": lambda: _build_simple_textured_dielectric("bone_ivory", MATERIAL_PRESETS["bone_ivory"], 12.0, 0.08),
    "walrus_teal": lambda: _build_simple_textured_dielectric("walrus_teal", MATERIAL_PRESETS["walrus_teal"], 14.0, 0.12),
    "lofi_scarf_cobalt": _build_lofi_scarf_cobalt,
    "arctic_emission_cobalt": lambda: _build_arctic_emission("arctic_emission_cobalt", "#38BDF8", 6.5),
    "arctic_emission_aqua": lambda: _build_arctic_emission("arctic_emission_aqua", "#2DD4BF", 5.8),
    "arctic_emission_gold": lambda: _build_arctic_emission("arctic_emission_gold", "#F59E0B", 6.2),
    "arctic_emission_rose": lambda: _build_arctic_emission("arctic_emission_rose", "#F43F5E", 5.5),
    "solar_pv_glass": _build_solar_pv_glass,
    "stainless_steel_tank": _build_stainless_steel_tank,
    "brass_fittings": _build_brass_fittings,
    "dark_basalt": _build_dark_basalt,
    "concrete_pad": lambda: _build_simple_textured_dielectric("concrete_pad", MATERIAL_PRESETS["concrete_pad"], 14.0, 0.22),
    "earth_strata_topsoil": lambda: _build_simple_textured_dielectric("earth_strata_topsoil", MATERIAL_PRESETS["earth_strata_topsoil"], 10.0, 0.36),
    "earth_strata_clay": lambda: _build_simple_textured_dielectric("earth_strata_clay", MATERIAL_PRESETS["earth_strata_clay"], 8.5, 0.30),
    "earth_strata_aquifer": lambda: _build_simple_textured_dielectric("earth_strata_aquifer", MATERIAL_PRESETS["earth_strata_aquifer"], 12.0, 0.28),
    "insulated_pipe_blue": lambda: _build_simple_textured_dielectric("insulated_pipe_blue", MATERIAL_PRESETS["insulated_pipe_blue"], 16.0, 0.06),
    "inverter_enclosure": lambda: _build_simple_textured_dielectric("inverter_enclosure", MATERIAL_PRESETS["inverter_enclosure"], 20.0, 0.04),
}


def get_or_create_material(preset_name: str) -> bpy.types.Material:
    """Return an existing calibrated material or construct its Blender 4.2 node graph."""
    if preset_name not in _BUILDERS:
        raise KeyError(f"Unknown material preset {preset_name!r}. Valid presets: {sorted(_BUILDERS)}")
    existing = bpy.data.materials.get(preset_name)
    if existing is not None and existing.use_nodes and existing.get("lofi_material_preset") == preset_name:
        return existing
    return _BUILDERS[preset_name]()


def build_all_materials() -> Dict[str, bpy.types.Material]:
    """Build and return the complete calibrated material library dictionary."""
    return {name: get_or_create_material(name) for name in _BUILDERS}


def is_emissive_material(mat: bpy.types.Material | None) -> bool:
    """Return True if the material carries non-zero emission strength."""
    if mat is None or not mat.use_nodes:
        return False
    preset_name = mat.get("lofi_material_preset")
    if isinstance(preset_name, str) and preset_name in MATERIAL_PRESETS:
        return MATERIAL_PRESETS[preset_name].is_emissive
    bsdf = next((n for n in mat.node_tree.nodes if n.bl_idname == "ShaderNodeBsdfPrincipled"), None)
    if bsdf is None:
        return False
    strength = bsdf.inputs.get("Emission Strength")
    return bool(strength and (strength.is_linked or strength.default_value > 0.01))
