"""
GLACIER — Blender 4.2 Cycles (OptiX GPU) 240-Frame 3D Igloo + @lofitheyeti Scroll Cinema.

Features:
  - Imports real `glacier_igloo_lod0.glb` (64 beveled refractive ice blocks, hearth core)
    AND canonical rigged `lofi_yeti_lod0.glb` (chill eyes + diamond grillz only, standing
    warmly beside the glowing doorway with subtle breathing & head turn).
  - Smooth continuous 3D camera dolly push-in + gentle orbital glide across 240 frames:
      001-060: Bright sunlit Arctic ridge (left sky open for Hero typography!)
      061-125: Golden/blue-hour approach, sun dipping low, hearth waking through ice
      126-185: Deep indigo twilight, warm hearth spilling across snow & @lofitheyeti
      186-240: Midnight Arctic sanctuary with softly rippling teal-emerald aurora ribbon
  - Subtle animated wind-blown snow particles drifting across the ridge.
  - CLI options:
      -- --preview            (renders ONLY frames 1, 80, 160, 240 for fast QA)
      -- --frames 240 --width 1440 --height 810 --samples 20
"""

from __future__ import annotations

import argparse
import json
import math
import os
import random
import sys
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
_RAW_IGLOO = os.path.join(os.environ.get("TEMP", ""), "glacier_raw_glbs", "glacier_igloo_lod0.glb")
_RAW_YETI = os.path.join(os.environ.get("TEMP", ""), "glacier_raw_glbs", "lofi_yeti_lod0.glb")
IGLOO_PATH = _RAW_IGLOO if os.path.exists(_RAW_IGLOO) else os.path.join(REPO_ROOT, "apps", "web", "public", "models", "glacier_igloo_lod0.glb")
YETI_PATH = _RAW_YETI if os.path.exists(_RAW_YETI) else os.path.join(REPO_ROOT, "apps", "web", "public", "models", "lofi_yeti_lod0.glb")
OUT_DIR = os.path.join(SCRIPT_DIR, "renders", "igloo_scroll_240")
PUBLIC_FRAMES_DIR = os.path.join(REPO_ROOT, "apps", "web", "public", "arctic", "frames")

YETI_KEEP_VISIBLE = {
    "Yeti_FurBody",
    "Yeti_SkinParts",
    "Yeti_Horns",
    "Yeti_Eyes_Chill",
    "Yeti_Mouth_Smirk",
}


def clamp01(v: float) -> float:
    return 0.0 if v < 0.0 else (1.0 if v > 1.0 else v)


def smoothstep(e0: float, e1: float, x: float) -> float:
    t = clamp01((x - e0) / max(1e-6, e1 - e0))
    return t * t * (3.0 - 2.0 * t)


def lerp(a: float, b: float, t: float) -> float:
    return a + (b - a) * t


def lerp_rgba(a, b, t: float):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(4))


def lerp_rgb(a, b, t: float):
    return tuple(a[i] + (b[i] - a[i]) * t for i in range(3))


def multi_stop(stops, t: float):
    """Interpolate [(pos, value), ...] cleanly across 0..1."""
    if t <= stops[0][0]:
        return stops[0][1]
    for i in range(len(stops) - 1):
        p0, v0 = stops[i]
        p1, v1 = stops[i + 1]
        if t <= p1:
            u = smoothstep(p0, p1, t)
            if isinstance(v0, (int, float)):
                return lerp(v0, v1, u)
            if len(v0) == 4:
                return lerp_rgba(v0, v1, u)
            return lerp_rgb(v0, v1, u)
    return stops[-1][1]


def configure_cycles(samples: int, w: int, h: int) -> str:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.035
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 5
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 4
    scene.render.use_persistent_data = True

    used_device = "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "OPTIX"
        prefs.get_devices()
        gpu_found = False
        for d in prefs.devices:
            if d.type == "OPTIX":
                d.use = True
                gpu_found = True
            else:
                d.use = False
        if not gpu_found:
            prefs.compute_device_type = "CUDA"
            prefs.get_devices()
            for d in prefs.devices:
                if d.type == "CUDA":
                    d.use = True
                    gpu_found = True
        scene.cycles.device = "GPU" if gpu_found else "CPU"
        used_device = "OPTIX/CUDA GPU" if gpu_found else "CPU"
    except Exception:
        scene.cycles.device = "CPU"

    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGB"
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        scene.view_settings.look = "None"
    return used_device


def make_snow_material(name: str = "ArcticSnow") -> bpy.types.Material:
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.91, 0.94, 0.98, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.72
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.38
    if "Subsurface Radius" in bsdf.inputs:
        bsdf.inputs["Subsurface Radius"].default_value = (0.55, 0.78, 1.0)
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.12
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = 0.30

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise_macro = nt.nodes.new("ShaderNodeTexNoise")
    noise_macro.inputs["Scale"].default_value = 0.25
    noise_macro.inputs["Detail"].default_value = 5.0
    noise_macro.inputs["Roughness"].default_value = 0.55

    noise_sparkle = nt.nodes.new("ShaderNodeTexNoise")
    noise_sparkle.inputs["Scale"].default_value = 38.0
    noise_sparkle.inputs["Detail"].default_value = 2.0

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.32
    ramp.color_ramp.elements[0].color = (0.64, 0.64, 0.64, 1.0)
    ramp.color_ramp.elements[1].position = 0.74
    ramp.color_ramp.elements[1].color = (0.90, 0.90, 0.90, 1.0)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.18
    bump.inputs["Distance"].default_value = 0.16

    nt.links.new(tex_coord.outputs["Object"], noise_macro.inputs["Vector"])
    nt.links.new(tex_coord.outputs["Object"], noise_sparkle.inputs["Vector"])
    nt.links.new(noise_macro.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(noise_sparkle.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_rock_snow_mountain_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("GlacierMountain")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()
    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Roughness"].default_value = 0.84

    geom = nt.nodes.new("ShaderNodeNewGeometry")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 0.45
    noise.inputs["Detail"].default_value = 6.0

    mix_val = nt.nodes.new("ShaderNodeMath")
    mix_val.operation = "ADD"
    mul_noise = nt.nodes.new("ShaderNodeMath")
    mul_noise.operation = "MULTIPLY"
    mul_noise.inputs[1].default_value = 0.42

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.44
    ramp.color_ramp.elements[0].color = (0.11, 0.15, 0.22, 1.0)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.87, 0.92, 0.98, 1.0)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.36

    nt.links.new(geom.outputs["Normal"], sep.inputs["Vector"])
    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], mul_noise.inputs[0])
    nt.links.new(sep.outputs["Z"], mix_val.inputs[0])
    nt.links.new(mul_noise.outputs["Value"], mix_val.inputs[1])
    nt.links.new(mix_val.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def refine_igloo_materials() -> bpy.types.Material | None:
    hearth_mat = None
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        lname = mat.name.lower()
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        if "hearth" in lname or "amber" in lname:
            hearth_mat = mat
            bsdf.inputs["Base Color"].default_value = (1.0, 0.56, 0.16, 1.0)
            if "Emission Color" in bsdf.inputs:
                bsdf.inputs["Emission Color"].default_value = (1.0, 0.54, 0.14, 1.0)
            if "Emission Strength" in bsdf.inputs:
                bsdf.inputs["Emission Strength"].default_value = 8.0
        elif "ice" in lname or "block" in lname:
            bsdf.inputs["Base Color"].default_value = (0.78, 0.89, 0.96, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.24
            bsdf.inputs["IOR"].default_value = 1.31
            if "Subsurface Weight" in bsdf.inputs:
                bsdf.inputs["Subsurface Weight"].default_value = 0.45
            if "Transmission Weight" in bsdf.inputs:
                bsdf.inputs["Transmission Weight"].default_value = 0.62
            if "Coat Weight" in bsdf.inputs:
                bsdf.inputs["Coat Weight"].default_value = 0.45
            if "Coat Roughness" in bsdf.inputs:
                bsdf.inputs["Coat Roughness"].default_value = 0.16
        elif "snow" in lname:
            bsdf.inputs["Base Color"].default_value = (0.90, 0.94, 0.98, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.72
    return hearth_mat


def import_yeti_beside_igloo() -> tuple[bpy.types.Object | None, bpy.types.PoseBone | None]:
    before = set(bpy.data.objects)
    if not os.path.exists(YETI_PATH):
        return None, None
    bpy.ops.import_scene.gltf(filepath=YETI_PATH)
    new_objs = [o for o in bpy.data.objects if o not in before]
    arm_obj = None
    for obj in new_objs:
        if obj.type == "ARMATURE":
            arm_obj = obj
        elif obj.type == "MESH" and obj.name not in YETI_KEEP_VISIBLE:
            obj.hide_render = True
            obj.hide_viewport = True

    if arm_obj is None:
        return None, None

    # Clear NLA so we control breathing/head-turn smoothly per frame
    if arm_obj.animation_data:
        for tr in list(arm_obj.animation_data.nla_tracks):
            arm_obj.animation_data.nla_tracks.remove(tr)
        arm_obj.animation_data.action = None

    # Position canonical @lofitheyeti standing calmly beside the right edge of the archway
    arm_obj.location = Vector((2.55, -2.55, 0.04))
    arm_obj.rotation_euler = Euler((0.0, 0.0, math.radians(-28.0)))
    arm_obj.scale = Vector((0.68, 0.68, 0.68))

    # Reset every pose bone to relaxed neutral stance (zero stuck raised arm from imported clip!)
    for pb in arm_obj.pose.bones:
        pb.rotation_mode = "XYZ"
        pb.rotation_euler = Euler((0.0, 0.0, 0.0), "XYZ")
        pb.location = Vector((0.0, 0.0, 0.0))
    for side, sgn in (("L", -1.0), ("R", 1.0)):
        ua = arm_obj.pose.bones.get(f"upperarm.{side}")
        if ua:
            ua.rotation_euler = Euler((math.radians(4.0), 0.0, math.radians(6.0 * sgn)), "XYZ")
        fa = arm_obj.pose.bones.get(f"forearm.{side}")
        if fa:
            fa.rotation_euler = Euler((math.radians(-8.0), 0.0, 0.0), "XYZ")

    head_bone = arm_obj.pose.bones.get("head")
    if head_bone:
        head_bone.rotation_mode = "XYZ"
    return arm_obj, head_bone


def _ground_z(x: float, y: float) -> float:
    dist = math.hypot(x, y)
    drift = (
        math.sin(x * 0.14 + 0.5) * math.cos(y * 0.11) * 0.62
        + math.sin(x * 0.045 - y * 0.055) * 1.35
    )
    blend = min(1.0, max(0.0, (dist - 4.2) / 7.0))
    z = drift * blend + (0.02 * (1.0 - blend))
    if 2.1 < dist < 4.8:
        z += 0.18 * math.exp(-((dist - 2.9) ** 2) / 1.2)
    return z


def build_environment(snow_mat: bpy.types.Material, mtn_mat: bpy.types.Material) -> list[tuple[bpy.types.Object, Vector, float]]:
    rng = random.Random(402)

    bpy.ops.mesh.primitive_grid_add(x_subdivisions=112, y_subdivisions=112, size=240.0, location=(0.0, 0.0, 0.0))
    ground = bpy.context.active_object
    ground.name = "ArcticSnowGround"
    mesh = ground.data
    for v in mesh.vertices:
        v.co.z = _ground_z(v.co.x, v.co.y)
    mesh.update()
    bpy.ops.object.shade_smooth()
    ground.data.materials.append(snow_mat)

    ridge_specs = [
        (-54.0, 62.0, 26.0, 30.0, 14.5),
        (-28.0, 58.0, 22.0, 28.0, 12.2),
        (-6.0, 66.0, 30.0, 32.0, 16.5),
        (19.0, 62.0, 24.0, 28.0, 13.8),
        (44.0, 56.0, 28.0, 30.0, 15.0),
        (68.0, 48.0, 24.0, 26.0, 12.0),
        (-78.0, 44.0, 22.0, 24.0, 11.5),
    ]
    for idx, (mx, my, rx, ry, height) in enumerate(ridge_specs):
        bpy.ops.mesh.primitive_grid_add(x_subdivisions=28, y_subdivisions=28, size=1.0, location=(mx, my, -3.2))
        peak = bpy.context.active_object
        peak.name = f"GlacierPeak_{idx}"
        pm = peak.data
        for v in pm.vertices:
            nx = v.co.x * 2.0
            ny = v.co.y * 2.0
            r = math.sqrt(nx * nx + ny * ny)
            ridge = max(0.0, 1.0 - r * 0.92)
            crag = (
                math.sin(nx * 3.8 + idx * 1.7) * math.cos(ny * 3.4 - idx) * 0.08
                + math.sin((nx - ny) * 6.0 + idx) * 0.04
            )
            v.co.x *= rx * 2.0
            v.co.y *= ry * 2.0
            v.co.z = max(-0.5, (ridge ** 1.75) * (height + 3.2) + crag * height * ridge)
        pm.update()
        bpy.ops.object.shade_smooth()
        peak.data.materials.append(mtn_mat)

    for i in range(8):
        ang = rng.uniform(0.65, math.pi * 0.85)
        dist = rng.uniform(11.0, 19.0)
        sx = math.cos(ang) * dist
        sy = math.sin(ang) * dist
        sz = _ground_z(sx, sy) - 0.14
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=rng.uniform(0.32, 0.68), location=(sx, sy, sz))
        rock = bpy.context.active_object
        rock.scale = (rng.uniform(1.1, 1.7), rng.uniform(0.9, 1.4), rng.uniform(0.32, 0.52))
        rock.rotation_euler = (0.0, 0.0, rng.uniform(0.0, math.pi))
        bpy.ops.object.shade_smooth()
        rock.data.materials.append(mtn_mat)

    # Subtle drifting snow crystals in the foreground air
    flake_mat = bpy.data.materials.new("SnowFlake")
    flake_mat.use_nodes = True
    bsdf = flake_mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.94, 0.97, 1.0, 1.0)
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (0.90, 0.95, 1.0, 1.0)
        if "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = 0.65

    flakes: list[tuple[bpy.types.Object, Vector, float]] = []
    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=1, radius=0.022, location=(0, 0, -20))
    proto_mesh = bpy.context.active_object.data
    proto_mesh.materials.append(flake_mat)
    bpy.data.objects.remove(bpy.context.active_object, do_unlink=True)

    for i in range(42):
        obj = bpy.data.objects.new(f"SnowFlake_{i:02d}", proto_mesh)
        base = Vector((rng.uniform(-4.5, 6.2), rng.uniform(-7.5, 2.5), rng.uniform(0.4, 4.4)))
        obj.location = base.copy()
        sc = rng.uniform(0.55, 1.45)
        obj.scale = (sc, sc, sc)
        bpy.context.collection.objects.link(obj)
        flakes.append((obj, base, rng.uniform(0.0, math.pi * 2.0)))

    return flakes


def setup_world_shader() -> dict[str, bpy.types.Node]:
    world = bpy.data.worlds.new("GlacierSkyWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputWorld")
    bg = nt.nodes.new("ShaderNodeBackground")
    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    sep = nt.nodes.new("ShaderNodeSeparateXYZ")

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.0
    ramp.color_ramp.elements[1].position = 0.42

    mapping = nt.nodes.new("ShaderNodeMapping")
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = 0.85
    wave.inputs["Distortion"].default_value = 6.4
    wave.inputs["Detail"].default_value = 2.5

    aurora_mask = nt.nodes.new("ShaderNodeValToRGB")
    aurora_mask.color_ramp.elements[0].position = 0.28
    aurora_mask.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    aurora_mask.color_ramp.elements[1].position = 0.92
    aurora_mask.color_ramp.elements[1].color = (0.90, 0.90, 0.90, 1.0)

    aurora_band = nt.nodes.new("ShaderNodeMapRange")
    aurora_band.clamp = True
    aurora_band.inputs["From Min"].default_value = 0.07
    aurora_band.inputs["From Max"].default_value = 0.44
    aurora_band.inputs["To Min"].default_value = 1.0
    aurora_band.inputs["To Max"].default_value = 0.0

    aurora_str = nt.nodes.new("ShaderNodeMath")
    aurora_str.operation = "MULTIPLY"

    aurora_gain = nt.nodes.new("ShaderNodeMath")
    aurora_gain.operation = "MULTIPLY"
    aurora_gain.inputs[1].default_value = 0.0

    aurora_mix = nt.nodes.new("ShaderNodeMix")
    aurora_mix.data_type = "RGBA"
    aurora_mix.inputs["B"].default_value = (0.16, 0.78, 0.68, 1.0)

    nt.links.new(tex_coord.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(tex_coord.outputs["Generated"], mapping.inputs["Vector"])
    nt.links.new(mapping.outputs["Vector"], wave.inputs["Vector"])
    nt.links.new(wave.outputs["Fac"], aurora_mask.inputs["Fac"])
    nt.links.new(sep.outputs["Z"], aurora_band.inputs["Value"])
    nt.links.new(aurora_mask.outputs["Color"], aurora_str.inputs[0])
    nt.links.new(aurora_band.outputs["Result"], aurora_str.inputs[1])
    nt.links.new(aurora_str.outputs["Value"], aurora_gain.inputs[0])
    nt.links.new(aurora_gain.outputs["Value"], aurora_mix.inputs["Factor"])
    nt.links.new(ramp.outputs["Color"], aurora_mix.inputs["A"])
    nt.links.new(aurora_mix.outputs["Result"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    return {"bg": bg, "ramp": ramp, "aurora_gain": aurora_gain, "aurora_map": mapping}


def add_hearth_and_key_lights() -> dict[str, bpy.types.Object]:
    bpy.ops.object.light_add(type="POINT", location=(0.0, -0.1, 0.76))
    hearth = bpy.context.active_object
    hearth.name = "IglooHearth"
    hearth.data.color = (1.0, 0.56, 0.18)
    hearth.data.shadow_soft_size = 0.44

    bpy.ops.object.light_add(type="AREA", location=(0.45, -1.75, 0.62))
    door_bounce = bpy.context.active_object
    door_bounce.name = "DoorWarmBounce"
    door_bounce.data.color = (1.0, 0.64, 0.25)
    door_bounce.data.size = 1.25
    door_bounce.rotation_euler = (Vector((1.8, -3.5, 0.2)) - door_bounce.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.light_add(type="SUN", location=(-6.0, 4.0, 8.0))
    sun = bpy.context.active_object
    sun.name = "ArcticSun"

    bpy.ops.object.light_add(type="AREA", location=(8.0, -5.0, 6.0))
    fill = bpy.context.active_object
    fill.name = "ArcticFill"
    fill.data.size = 10.0
    fill.data.color = (0.72, 0.86, 1.0)
    fill.rotation_euler = (Vector((0.0, 0.0, 1.0)) - fill.location).to_track_quat("-Z", "Y").to_euler()

    # Soft lantern rim on @lofitheyeti so he stays crisp even at midnight
    bpy.ops.object.light_add(type="POINT", location=(1.85, -2.15, 1.25))
    yeti_rim = bpy.context.active_object
    yeti_rim.name = "YetiWarmLantern"
    yeti_rim.data.color = (1.0, 0.68, 0.34)
    yeti_rim.data.shadow_soft_size = 0.55

    return {"hearth": hearth, "door_bounce": door_bounce, "sun": sun, "fill": fill, "yeti_rim": yeti_rim}


def apply_state(
    t: float,
    cam: bpy.types.Object,
    world_nodes: dict[str, bpy.types.Node],
    lights: dict[str, bpy.types.Object],
    hearth_mat: bpy.types.Material | None,
    yeti_arm: bpy.types.Object | None,
    yeti_head: bpy.types.PoseBone | None,
    flakes: list[tuple[bpy.types.Object, Vector, float]],
) -> None:
    # Smooth 3D dolly push-in + subtle orbital arc (left sky calm at t=0, glowing doorway close at t=1)
    u = smoothstep(0.0, 1.0, t)
    cam_pos = Vector((
        lerp(6.2, 4.45, u) + math.sin(u * math.pi) * 0.55,
        lerp(-9.6, -7.85, u),
        lerp(2.48, 1.88, u),
    ))
    igloo_center = Vector((0.50, -0.45, 1.15))
    base_fwd = (igloo_center - cam_pos).normalized()
    right_vec = base_fwd.cross(Vector((0.0, 0.0, 1.0))).normalized()
    left_shift = lerp(2.25, 0.82, u)
    target = igloo_center - right_vec * left_shift + Vector((0.0, 0.0, lerp(0.28, 0.05, u)))

    cam.location = cam_pos
    cam.rotation_euler = (target - cam_pos).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = lerp(31.0, 36.5, u)

    horizon = multi_stop([
        (0.00, (0.87, 0.93, 0.98, 1.0)),
        (0.32, (0.58, 0.68, 0.84, 1.0)),
        (0.58, (0.14, 0.23, 0.40, 1.0)),
        (0.84, (0.04, 0.09, 0.20, 1.0)),
        (1.00, (0.02, 0.06, 0.15, 1.0)),
    ], t)
    zenith = multi_stop([
        (0.00, (0.50, 0.72, 0.92, 1.0)),
        (0.32, (0.20, 0.34, 0.56, 1.0)),
        (0.58, (0.04, 0.09, 0.22, 1.0)),
        (0.84, (0.01, 0.04, 0.11, 1.0)),
        (1.00, (0.01, 0.02, 0.07, 1.0)),
    ], t)

    ramp = world_nodes["ramp"]
    ramp.color_ramp.elements[0].color = horizon
    ramp.color_ramp.elements[1].color = zenith
    world_nodes["bg"].inputs["Strength"].default_value = multi_stop([
        (0.00, 1.38), (0.35, 0.96), (0.65, 0.62), (1.00, 0.42),
    ], t)
    world_nodes["aurora_gain"].inputs[1].default_value = multi_stop([
        (0.00, 0.0), (0.38, 0.05), (0.65, 0.34), (1.00, 0.58),
    ], t)
    world_nodes["aurora_map"].inputs["Location"].default_value = (t * 0.55, math.sin(t * 4.0) * 0.08, 0.0)

    lights["sun"].data.energy = multi_stop([(0.00, 2.85), (0.35, 1.25), (0.65, 0.36), (1.00, 0.14)], t)
    lights["sun"].data.color = multi_stop([
        (0.00, (1.0, 0.97, 0.93)),
        (0.35, (0.99, 0.80, 0.64)),
        (0.68, (0.58, 0.74, 0.96)),
        (1.00, (0.46, 0.66, 0.96)),
    ], t)
    sun_elev = multi_stop([(0.00, 61.0), (0.35, 76.0), (0.68, 81.0), (1.00, 83.0)], t)
    lights["sun"].rotation_euler = Euler((math.radians(sun_elev), math.radians(8.0), math.radians(-42.0)))

    lights["fill"].data.energy = multi_stop([(0.00, 48.0), (0.40, 28.0), (0.72, 16.0), (1.00, 11.0)], t)
    hearth_flicker = 1.0 + math.sin(t * 28.0) * 0.04 + math.cos(t * 17.0) * 0.025
    lights["hearth"].data.energy = multi_stop([(0.00, 120.0), (0.35, 220.0), (0.68, 340.0), (1.00, 440.0)], t) * hearth_flicker
    lights["door_bounce"].data.energy = multi_stop([(0.00, 18.0), (0.35, 45.0), (0.68, 78.0), (1.00, 108.0)], t) * hearth_flicker
    lights["yeti_rim"].data.energy = multi_stop([(0.00, 10.0), (0.45, 26.0), (1.00, 48.0)], t) * hearth_flicker

    if hearth_mat and hearth_mat.use_nodes:
        bsdf = next((n for n in hearth_mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf and "Emission Strength" in bsdf.inputs:
            bsdf.inputs["Emission Strength"].default_value = multi_stop([(0.0, 3.0), (0.5, 5.2), (1.0, 6.8)], t) * hearth_flicker

    bpy.context.scene.view_settings.exposure = multi_stop([(0.00, 0.0), (0.40, -0.05), (0.75, -0.08), (1.00, -0.02)], t)

    # Gentle living breathing & head turn on @lofitheyeti
    if yeti_arm:
        pelvis = yeti_arm.pose.bones.get("pelvis")
        if pelvis:
            pelvis.location = Vector((0.0, 0.0, math.sin(t * 4.0 * math.pi) * 0.02))
        if yeti_head:
            yeti_head.rotation_euler = Euler((math.radians(-4.0 + math.sin(t * 2.0 * math.pi) * 3.0), 0.0, math.radians(-8.0 + math.sin(t * math.pi) * 16.0)))

    # Drifting snow particles wrapping softly in front of the ridge
    for obj, base, seed in flakes:
        dy = -((t * 3.6 + seed * 0.3) % 4.2) + 2.1
        dx = math.sin(t * 6.0 + seed) * 0.35 + (t * 0.8)
        dz = -((t * 2.4 + seed * 0.5) % 3.6) + 1.8
        obj.location = Vector((base.x + dx * 0.5, base.y + dy * 0.3, max(0.15, base.z + dz * 0.35)))


def parse_args() -> argparse.Namespace:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--frames", type=int, default=240)
    p.add_argument("--width", type=int, default=1440)
    p.add_argument("--height", type=int, default=810)
    p.add_argument("--samples", type=int, default=20)
    p.add_argument("--preview", action="store_true")
    p.add_argument("--start", type=int, default=1)
    p.add_argument("--end", type=int, default=0)
    return p.parse_args(argv)


def main() -> None:
    args = parse_args()
    os.makedirs(OUT_DIR, exist_ok=True)
    os.makedirs(PUBLIC_FRAMES_DIR, exist_ok=True)

    bpy.ops.wm.read_factory_settings(use_empty=True)
    if not os.path.exists(IGLOO_PATH):
        raise FileNotFoundError(f"Missing GLB: {IGLOO_PATH}")
    bpy.ops.import_scene.gltf(filepath=IGLOO_PATH)
    hearth_mat = refine_igloo_materials()
    yeti_arm, yeti_head = import_yeti_beside_igloo()

    dev = configure_cycles(samples=args.samples, w=args.width, h=args.height)
    print(f"[GLACIER 240] Device={dev} Res={args.width}x{args.height} Samples={args.samples} Yeti={'OK' if yeti_arm else 'MISSING'}")

    snow_mat = make_snow_material()
    mtn_mat = make_rock_snow_mountain_material()
    flakes = build_environment(snow_mat, mtn_mat)
    world_nodes = setup_world_shader()
    lights = add_hearth_and_key_lights()

    bpy.ops.object.camera_add(location=(6.2, -9.6, 2.48))
    cam = bpy.context.active_object
    cam.data.clip_end = 260.0
    bpy.context.scene.camera = cam

    total = max(4, args.frames)
    if args.preview:
        indices = [1, round(total * 0.33), round(total * 0.66), total]
    else:
        s = max(1, args.start)
        e = min(total, args.end if args.end > 0 else total)
        indices = list(range(s, e + 1))

    scene = bpy.context.scene

    # Record doorway coordinates at t=0 for the anchored Igloo trigger pill
    apply_state(0.0, cam, world_nodes, lights, hearth_mat, yeti_arm, yeti_head, flakes)
    door_co = world_to_camera_view(scene, cam, Vector((0.20, -1.65, 0.85)))
    meta = {
        "device": dev,
        "totalFrames": total,
        "resolution": [args.width, args.height],
        "doorwayCssPercent": {
            "x": round(float(door_co.x) * 100.0, 2),
            "y": round((1.0 - float(door_co.y)) * 100.0, 2),
        },
        "hasYeti": yeti_arm is not None,
    }
    with open(os.path.join(PUBLIC_FRAMES_DIR, "meta.json"), "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)

    for idx in indices:
        t = (idx - 1) / max(1, total - 1)
        apply_state(t, cam, world_nodes, lights, hearth_mat, yeti_arm, yeti_head, flakes)
        out_name = f"preview_{idx:04d}.png" if args.preview else f"frame_{idx:04d}.png"
        out_path = os.path.join(OUT_DIR, out_name)
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        if args.preview or idx == 1 or idx % 20 == 0 or idx == total:
            print(f"[GLACIER 240] Rendered {out_name} (t={t:.3f})", flush=True)

    print(f"[GLACIER 240] Done ({len(indices)} frames).")


if __name__ == "__main__":
    main()
