"""
GLACIER — Blender 4.2 Cycles Renderer for Glacier Igloo verification still & macro ice crystal plate.
Outputs:
  - apps/web/public/arctic/macro_ice_crystal.webp  (refracting blue glacier ice + faint amber bounce)
  - tools/blender-pipeline/renders/previews/glacier_igloo_check.png (QA still verifying our 3D Igloo geometry)
"""

from __future__ import annotations

import math
import os
import random
import bpy
from mathutils import Vector, Euler

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
MODEL_PATH = os.path.join(REPO_ROOT, "apps", "web", "public", "models", "glacier_igloo_lod0.glb")
PREVIEW_OUT = os.path.join(SCRIPT_DIR, "renders", "previews", "glacier_igloo_check.png")
CRYSTAL_OUT = os.path.join(SCRIPT_DIR, "renders", "previews", "macro_ice_crystal.png")


def configure_cycles(samples: int = 32, w: int = 1280, h: int = 720) -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "OPTIX"
        prefs.get_devices()
        gpu_found = False
        for d in prefs.devices:
            if d.type in ("OPTIX", "CUDA"):
                d.use = True
                gpu_found = True
        scene.cycles.device = "GPU" if gpu_found else "CPU"
    except Exception:
        scene.cycles.device = "CPU"
    scene.render.resolution_x = w
    scene.render.resolution_y = h
    scene.render.resolution_percentage = 100
    scene.view_settings.view_transform = "AgX"


def render_igloo_check() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=MODEL_PATH)
    configure_cycles(samples=24, w=960, h=540)

    # Twilight world
    world = bpy.data.worlds.new("TwilightWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.04, 0.08, 0.16, 1.0)
        bg.inputs["Strength"].default_value = 0.85

    # Warm hearth interior point light
    bpy.ops.object.light_add(type="POINT", location=(0.0, -0.15, 0.65))
    hearth = bpy.context.active_object
    hearth.data.energy = 320.0
    hearth.data.color = (1.0, 0.62, 0.24)
    hearth.data.shadow_soft_size = 0.35

    # Cool arctic rim sun
    bpy.ops.object.light_add(type="SUN", location=(-4.0, 5.0, 6.0))
    sun = bpy.context.active_object
    sun.data.energy = 1.6
    sun.data.color = (0.68, 0.83, 1.0)
    sun.rotation_euler = Euler((math.radians(52), 0.0, math.radians(-38)))

    # Camera framed on the arched entrance & dome
    bpy.ops.object.camera_add(location=(4.6, -6.2, 2.15))
    cam = bpy.context.active_object
    direction = Vector((0.0, -0.5, 1.05)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 36
    bpy.context.scene.camera = cam

    os.makedirs(os.path.dirname(PREVIEW_OUT), exist_ok=True)
    bpy.context.scene.render.filepath = PREVIEW_OUT
    bpy.ops.render.render(write_still=True)
    print(f"[GLACIER] Rendered igloo check: {PREVIEW_OUT}")


def render_macro_ice_crystal() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    configure_cycles(samples=36, w=1280, h=720)
    rng = random.Random(901)

    world = bpy.data.worlds.new("MacroWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.03, 0.06, 0.12, 1.0)
        bg.inputs["Strength"].default_value = 0.6

    # Ice material
    mat = bpy.data.materials.new("GlacierCrystal")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = (0.72, 0.89, 0.96, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.12
    bsdf.inputs["IOR"].default_value = 1.31
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = 0.92
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.7

    # Sculpt cluster of natural hexagonal ice prisms
    for i in range(18):
        ang = rng.uniform(0, math.pi * 2)
        dist = rng.uniform(0.0, 2.2)
        h = rng.uniform(0.9, 2.6)
        r = rng.uniform(0.18, 0.52)
        bpy.ops.mesh.primitive_cylinder_add(
            vertices=6,
            radius=r,
            depth=h,
            location=(math.cos(ang) * dist, math.sin(ang) * dist, h * 0.25 - 0.6),
            rotation=(rng.uniform(-0.35, 0.35), rng.uniform(-0.35, 0.35), rng.uniform(0, math.pi)),
        )
        obj = bpy.context.active_object
        obj.data.materials.append(mat)

    # Cool arctic key light + subtle warm amber backlight refraction
    bpy.ops.object.light_add(type="AREA", location=(-3.5, -2.0, 3.2))
    k = bpy.context.active_object
    k.data.energy = 380.0
    k.data.color = (0.62, 0.84, 1.0)
    k.data.size = 4.0

    bpy.ops.object.light_add(type="POINT", location=(2.2, 2.8, 1.1))
    w = bpy.context.active_object
    w.data.energy = 420.0
    w.data.color = (0.98, 0.64, 0.24)
    w.data.shadow_soft_size = 0.6

    bpy.ops.object.camera_add(location=(0.2, -4.6, 1.1))
    cam = bpy.context.active_object
    direction = Vector((0.0, 0.0, 0.35)) - cam.location
    cam.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 50
    bpy.context.scene.camera = cam

    os.makedirs(os.path.dirname(CRYSTAL_OUT), exist_ok=True)
    bpy.context.scene.render.filepath = CRYSTAL_OUT
    bpy.ops.render.render(write_still=True)
    print(f"[GLACIER] Rendered macro crystal: {CRYSTAL_OUT}")


if __name__ == "__main__":
    if os.path.exists(MODEL_PATH):
        render_igloo_check()
    render_macro_ice_crystal()
