"""Procedural Arctic twilight ridge + overcast softbox strips HDRI studio dome.

Renders an equirectangular Radiance `.hdr` panorama using Cycles CPU so that
glacial ice, honed obsidian, anodized mystic gold, and brushed aluminum catch
calibrated studio reflections in both Blender Cycles and Three.js `PMREMGenerator`.
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys
from typing import Tuple

import bpy


def _srgb_hex_to_linear(hex_color: str) -> Tuple[float, float, float, float]:
    c = hex_color.lstrip("#")
    vals = []
    for i in (0, 2, 4):
        s = int(c[i : i + 2], 16) / 255.0
        vals.append(s / 12.92 if s <= 0.04045 else ((s + 0.055) / 1.055) ** 2.4)
    return (vals[0], vals[1], vals[2], 1.0)


def _add_softbox_strip(
    nodes: bpy.types.Nodes,
    links: bpy.types.NodeLinks,
    dir_socket: bpy.types.NodeSocket,
    target_dir: Tuple[float, float, float],
    width_cos: float,
    color_hex: str,
    intensity: float,
    loc_y: float,
) -> bpy.types.NodeSocket:
    """Create a directional softbox band evaluated against the world ray vector."""
    norm = math.sqrt(sum(x * x for x in target_dir)) or 1.0
    tx, ty, tz = (x / norm for x in target_dir)

    dot = nodes.new("ShaderNodeVectorMath")
    dot.operation = "DOT_PRODUCT"
    dot.location = (-680, loc_y)
    dot.inputs[1].default_value = (tx, ty, tz)
    links.new(dir_socket, dot.inputs[0])

    mask = nodes.new("ShaderNodeMapRange")
    mask.location = (-440, loc_y)
    mask.clamp = True
    mask.inputs["From Min"].default_value = width_cos
    mask.inputs["From Max"].default_value = min(0.999, width_cos + 0.14)
    mask.inputs["To Min"].default_value = 0.0
    mask.inputs["To Max"].default_value = intensity
    links.new(dot.outputs["Value"], mask.inputs["Value"])

    mul = nodes.new("ShaderNodeMix")
    mul.data_type = "RGBA"
    mul.blend_type = "MIX"
    mul.location = (-180, loc_y)
    fac_in = next(s for s in mul.inputs if s.name == "Factor" and s.type == "VALUE")
    a_in = next(s for s in mul.inputs if s.name == "A" and s.type == "RGBA")
    b_in = next(s for s in mul.inputs if s.name == "B" and s.type == "RGBA")
    a_in.default_value = (0.0, 0.0, 0.0, 1.0)
    b_in.default_value = _srgb_hex_to_linear(color_hex)
    links.new(mask.outputs["Result"], fac_in)
    return next(s for s in mul.outputs if s.name == "Result" and s.type == "RGBA")


def build_citadel_hdri_world(scene: bpy.types.Scene | None = None) -> bpy.types.World:
    """Construct the procedural Arctic Swiss studio HDRI world node graph."""
    sc = scene or bpy.context.scene
    world = bpy.data.worlds.get("CitadelStudioWorld")
    if world is None:
        world = bpy.data.worlds.new("CitadelStudioWorld")
    sc.world = world
    world.use_nodes = True

    nt = world.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()

    out = nodes.new("ShaderNodeOutputWorld")
    out.location = (760, 0)
    bg = nodes.new("ShaderNodeBackground")
    bg.location = (520, 0)
    bg.inputs["Strength"].default_value = 1.0
    links.new(bg.outputs["Background"], out.inputs["Surface"])

    tc = nodes.new("ShaderNodeTexCoord")
    tc.location = (-1220, 0)
    sep = nodes.new("ShaderNodeSeparateXYZ")
    sep.location = (-980, 180)
    links.new(tc.outputs["Generated"], sep.inputs["Vector"])

    # Base vertical sky gradient (abyssal slate floor -> cold cobalt horizon -> midnight zenith)
    ramp = nodes.new("ShaderNodeValToRGB")
    ramp.location = (-680, 260)
    cr = ramp.color_ramp
    cr.interpolation = "EASE"
    cr.elements[0].position = 0.0
    cr.elements[0].color = _srgb_hex_to_linear("#07101C")  # ground nadir bounce
    cr.elements[1].position = 0.46
    cr.elements[1].color = _srgb_hex_to_linear("#16324F")  # misty horizon

    e_ridge = cr.elements.new(0.51)
    e_ridge.color = _srgb_hex_to_linear("#2E608E")  # arctic twilight rim band
    e_sky = cr.elements.new(0.68)
    e_sky.color = _srgb_hex_to_linear("#0E2036")
    e_zenith = cr.elements.new(0.95)
    e_zenith.color = _srgb_hex_to_linear("#050A14")

    z_remap = nodes.new("ShaderNodeMapRange")
    z_remap.location = (-840, 260)
    z_remap.inputs["From Min"].default_value = -1.0
    z_remap.inputs["From Max"].default_value = 1.0
    z_remap.inputs["To Min"].default_value = 0.0
    z_remap.inputs["To Max"].default_value = 1.0
    links.new(sep.outputs["Z"], z_remap.inputs["Value"])
    links.new(z_remap.outputs["Result"], ramp.inputs["Fac"])

    # Distant Arctic mountain ridge silhouette noise along horizon band
    ridge_noise = nodes.new("ShaderNodeTexNoise")
    ridge_noise.location = (-980, -40)
    ridge_noise.noise_type = "RIDGED_MULTIFRACTAL"
    ridge_noise.inputs["Scale"].default_value = 7.5
    ridge_noise.inputs["Detail"].default_value = 6.0
    ridge_noise.inputs["Roughness"].default_value = 0.55
    links.new(tc.outputs["Generated"], ridge_noise.inputs["Vector"])

    ridge_height = nodes.new("ShaderNodeMapRange")
    ridge_height.location = (-740, -40)
    ridge_height.inputs["From Min"].default_value = 0.0
    ridge_height.inputs["From Max"].default_value = 1.0
    ridge_height.inputs["To Min"].default_value = -0.02
    ridge_height.inputs["To Max"].default_value = 0.14
    links.new(ridge_noise.outputs["Fac"], ridge_height.inputs["Value"])

    sub = nodes.new("ShaderNodeMath")
    sub.operation = "SUBTRACT"
    sub.location = (-520, -40)
    links.new(sep.outputs["Z"], sub.inputs[0])
    links.new(ridge_height.outputs["Result"], sub.inputs[1])

    ridge_mask = nodes.new("ShaderNodeMapRange")
    ridge_mask.location = (-320, -40)
    ridge_mask.clamp = True
    ridge_mask.inputs["From Min"].default_value = 0.0
    ridge_mask.inputs["From Max"].default_value = 0.035
    ridge_mask.inputs["To Min"].default_value = 1.0
    ridge_mask.inputs["To Max"].default_value = 0.0
    links.new(sub.outputs["Value"], ridge_mask.inputs["Value"])

    sky_with_ridge = nodes.new("ShaderNodeMix")
    sky_with_ridge.data_type = "RGBA"
    sky_with_ridge.blend_type = "MIX"
    sky_with_ridge.location = (-80, 220)
    fac_r = next(s for s in sky_with_ridge.inputs if s.name == "Factor" and s.type == "VALUE")
    a_r = next(s for s in sky_with_ridge.inputs if s.name == "A" and s.type == "RGBA")
    b_r = next(s for s in sky_with_ridge.inputs if s.name == "B" and s.type == "RGBA")
    b_r.default_value = _srgb_hex_to_linear("#091320")
    links.new(ridge_mask.outputs["Result"], fac_r)
    links.new(ramp.outputs["Color"], a_r)
    sky_sock = next(s for s in sky_with_ridge.outputs if s.name == "Result" and s.type == "RGBA")

    # Overcast key softbox (5200K glacial daylight), cobalt rim strip (8500K), warm bounce fill (2800K)
    key_strip = _add_softbox_strip(nodes, links, tc.outputs["Generated"], (0.65, 0.45, 0.62), 0.72, "#F0F7FF", 5.8, -260)
    rim_strip = _add_softbox_strip(nodes, links, tc.outputs["Generated"], (-0.75, -0.35, 0.48), 0.76, "#38BDF8", 4.2, -520)
    fill_strip = _add_softbox_strip(nodes, links, tc.outputs["Generated"], (0.15, -0.82, -0.18), 0.78, "#FFCE9E", 1.35, -780)
    aqua_strip = _add_softbox_strip(nodes, links, tc.outputs["Generated"], (-0.25, 0.85, 0.32), 0.82, "#2DD4BF", 2.2, -1040)

    def _add_rgba(a_sock, b_sock, x: float, y: float):
        add = nodes.new("ShaderNodeMix")
        add.data_type = "RGBA"
        add.blend_type = "ADD"
        add.clamp_factor = False
        add.location = (x, y)
        next(s for s in add.inputs if s.name == "Factor" and s.type == "VALUE").default_value = 1.0
        links.new(a_sock, next(s for s in add.inputs if s.name == "A" and s.type == "RGBA"))
        links.new(b_sock, next(s for s in add.inputs if s.name == "B" and s.type == "RGBA"))
        return next(s for s in add.outputs if s.name == "Result" and s.type == "RGBA")

    acc = _add_rgba(sky_sock, key_strip, 140, 120)
    acc = _add_rgba(acc, rim_strip, 240, 0)
    acc = _add_rgba(acc, fill_strip, 320, -120)
    acc = _add_rgba(acc, aqua_strip, 400, -240)

    links.new(acc, bg.inputs["Color"])
    return world


def render_studio_hdri(
    output_path: Path,
    width: int = 1024,
    height: int = 512,
    samples: int = 12,
) -> Path:
    """Render an equirectangular HDR environment map to `output_path`."""
    output_path.parent.mkdir(parents=True, exist_ok=True)
    scene = bpy.context.scene
    build_citadel_hdri_world(scene)

    cam_data = bpy.data.cameras.new("HdriCam")
    cam_data.type = "PANO"
    if hasattr(cam_data, "panorama_type"):
        cam_data.panorama_type = "EQUIRECTANGULAR"
    elif hasattr(cam_data, "cycles") and hasattr(cam_data.cycles, "panorama_type"):
        cam_data.cycles.panorama_type = "EQUIRECTANGULAR"

    cam_obj = bpy.data.objects.new("HdriCam", cam_data)
    cam_obj.location = (0.0, 0.0, 2.0)
    cam_obj.rotation_euler = (math.pi * 0.5, 0.0, 0.0)
    scene.collection.objects.link(cam_obj)
    scene.camera = cam_obj

    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = False
    scene.render.resolution_x = width
    scene.render.resolution_y = height
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "HDR"
    scene.view_settings.view_transform = "Raw"
    scene.view_settings.exposure = 0.0
    scene.render.filepath = str(output_path)

    bpy.ops.render.render(write_still=True)

    bpy.data.objects.remove(cam_obj, do_unlink=True)
    bpy.data.cameras.remove(cam_data)
    print(f"[hdri] Rendered {width}x{height} HDRI to {output_path} ({output_path.stat().st_size / 1024:.1f} KiB)")
    return output_path


def _parse_args(argv: list[str]) -> argparse.Namespace:
    if "--" in argv:
        argv = argv[argv.index("--") + 1 :]
    else:
        argv = []
    parser = argparse.ArgumentParser(description="Render procedural LOFI CITADEL studio HDRI panorama.")
    parser.add_argument("--out", default="output/env/citadel_studio.hdr", help="Output .hdr path")
    parser.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    parser.add_argument("--width", type=int, default=0)
    parser.add_argument("--height", type=int, default=0)
    parser.add_argument("--samples", type=int, default=0)
    return parser.parse_args(argv)


if __name__ == "__main__":
    args = _parse_args(sys.argv)
    w = args.width or (2048 if args.mode == "full-bake" else 1024)
    h = args.height or (1024 if args.mode == "full-bake" else 512)
    s = args.samples or (24 if args.mode == "full-bake" else 12)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    render_studio_hdri(Path(args.out), width=w, height=h, samples=s)
