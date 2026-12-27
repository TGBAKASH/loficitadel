"""
GLACIER — Blender Cycles Transparent @lofitheyeti Run-Cycle Loader Renderer.

Imports the canonical rigged `lofi_yeti_lod0.glb` (showing ONLY canonical chill eyes
+ diamond grillz grin), builds a snappy 24-frame running cycle on `LofiYetiRig`,
renders 24 crisp transparent RGBA frames (224x224) on Cycles OptiX GPU, and uses
Pillow (system Python post-step) or Blender directly to output frames ready for
`convert_yeti_runner_webp.py`.
"""

from __future__ import annotations

import math
import os
import bpy
from mathutils import Euler, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
_RAW_YETI = os.path.join(os.environ.get("TEMP", ""), "glacier_raw_glbs", "lofi_yeti_lod0.glb")
YETI_GLB = _RAW_YETI if os.path.exists(_RAW_YETI) else os.path.join(REPO_ROOT, "apps", "web", "public", "models", "lofi_yeti_lod0.glb")
OUT_DIR = os.path.join(SCRIPT_DIR, "renders", "yeti_runner")

KEEP_VISIBLE = {
    "Yeti_FurBody",
    "Yeti_SkinParts",
    "Yeti_Horns",
    "Yeti_Eyes_Chill",
    "Yeti_Mouth_Smirk",
}


def configure_cycles(samples: int = 16, size: int = 256) -> str:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.adaptive_threshold = 0.04
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 4
    scene.cycles.diffuse_bounces = 2
    scene.cycles.glossy_bounces = 2

    used = "CPU"
    try:
        prefs = bpy.context.preferences.addons["cycles"].preferences
        prefs.compute_device_type = "OPTIX"
        prefs.get_devices()
        gpu = False
        for d in prefs.devices:
            if d.type == "OPTIX":
                d.use = True
                gpu = True
            else:
                d.use = False
        if not gpu:
            prefs.compute_device_type = "CUDA"
            prefs.get_devices()
            for d in prefs.devices:
                if d.type == "CUDA":
                    d.use = True
                    gpu = True
        scene.cycles.device = "GPU" if gpu else "CPU"
        used = "OPTIX/CUDA" if gpu else "CPU"
    except Exception:
        scene.cycles.device = "CPU"

    scene.render.resolution_x = size
    scene.render.resolution_y = size
    scene.render.resolution_percentage = 100
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    try:
        scene.view_settings.look = "AgX - Medium High Contrast"
    except Exception:
        pass
    scene.view_settings.exposure = 0.15
    return used


def build_run_action(arm_obj: bpy.types.Object) -> bpy.types.Action:
    act = bpy.data.actions.new(name="glacier_run_cycle")
    arm_obj.animation_data_create()
    arm_obj.animation_data.action = act

    # Clear any NLA strips so our run cycle drives the rig cleanly
    for tr in list(arm_obj.animation_data.nla_tracks):
        arm_obj.animation_data.nla_tracks.remove(tr)

    pbones = arm_obj.pose.bones
    frames = 24
    bpy.context.scene.frame_start = 1
    bpy.context.scene.frame_end = frames

    for f in range(1, frames + 1):
        phase = ((f - 1) / frames) * 2.0 * math.pi
        s = math.sin(phase)
        c = math.cos(phase)
        bounce = abs(math.sin(phase)) * 0.16

        poses = {
            "pelvis": (0.0, 0.0, 6.0 * s),
            "spine": (14.0 + 3.0 * abs(s), 0.0, -7.0 * s),
            "chest": (5.0, 0.0, -6.0 * s),
            "neck": (-8.0, 0.0, 4.0 * s),
            "head": (-9.0 + 3.0 * c, 0.0, 4.0 * s),
            "thigh.L": (-46.0 * s - 4.0, 0.0, -4.0),
            "shin.L": (max(8.0, 56.0 * (-s) + 18.0), 0.0, 0.0),
            "foot.L": (18.0 * s, 0.0, 0.0),
            "thigh.R": (46.0 * s - 4.0, 0.0, 4.0),
            "shin.R": (max(8.0, 56.0 * s + 18.0), 0.0, 0.0),
            "foot.R": (-18.0 * s, 0.0, 0.0),
            "upperarm.L": (42.0 * s - 6.0, 0.0, -14.0),
            "forearm.L": (-62.0 - 14.0 * max(0.0, -s), 0.0, 0.0),
            "upperarm.R": (-42.0 * s - 6.0, 0.0, 14.0),
            "forearm.R": (-62.0 - 14.0 * max(0.0, s), 0.0, 0.0),
        }

        for pb in pbones:
            pb.rotation_mode = "XYZ"
            rot = poses.get(pb.name, (0.0, 0.0, 0.0))
            pb.rotation_euler = Euler((math.radians(rot[0]), math.radians(rot[1]), math.radians(rot[2])), "XYZ")
            pb.keyframe_insert(data_path="rotation_euler", frame=f)

        pelvis = pbones.get("pelvis")
        if pelvis:
            pelvis.location = Vector((0.0, 0.0, bounce - 0.04))
            pelvis.keyframe_insert(data_path="location", frame=f)

    return act


def add_studio_lights() -> None:
    world = bpy.data.worlds.new("RunnerWorld")
    bpy.context.scene.world = world
    world.use_nodes = True
    bg = world.node_tree.nodes.get("Background")
    if bg:
        bg.inputs["Color"].default_value = (0.76, 0.88, 0.98, 1.0)
        bg.inputs["Strength"].default_value = 0.72

    bpy.ops.object.light_add(type="AREA", location=(4.2, -3.6, 4.4))
    key = bpy.context.active_object
    key.data.energy = 260.0
    key.data.size = 3.2
    key.data.color = (1.0, 0.98, 0.94)
    key.rotation_euler = (Vector((0.0, 0.0, 1.35)) - key.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.light_add(type="AREA", location=(-4.0, 3.2, 3.2))
    rim = bpy.context.active_object
    rim.data.energy = 210.0
    rim.data.size = 2.6
    rim.data.color = (0.58, 0.84, 1.0)
    rim.rotation_euler = (Vector((0.0, 0.0, 1.45)) - rim.location).to_track_quat("-Z", "Y").to_euler()

    bpy.ops.object.light_add(type="AREA", location=(0.0, 1.5, -0.5))
    bounce = bpy.context.active_object
    bounce.data.energy = 55.0
    bounce.data.size = 3.5
    bounce.data.color = (0.88, 0.94, 1.0)
    bounce.rotation_euler = (Vector((0.0, 0.0, 1.2)) - bounce.location).to_track_quat("-Z", "Y").to_euler()


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.ops.import_scene.gltf(filepath=YETI_GLB)

    arm_obj = None
    for obj in list(bpy.data.objects):
        if obj.type == "ARMATURE":
            arm_obj = obj
        elif obj.type == "MESH":
            if obj.name not in KEEP_VISIBLE:
                obj.hide_render = True
                obj.hide_viewport = True

    if arm_obj is None:
        raise RuntimeError("No armature found in lofi_yeti_lod0.glb")

    # Face right (3/4 runner profile for crisp readable running loader)
    arm_obj.rotation_euler = Euler((0.0, 0.0, math.radians(-68.0)))

    # Soften overly metallic baked roughness slightly for a clean stylized hero read
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if bsdf and "Roughness" in bsdf.inputs and not bsdf.inputs["Roughness"].is_linked:
            bsdf.inputs["Roughness"].default_value = 0.58

    build_run_action(arm_obj)
    add_studio_lights()

    # Camera placed at 3/4 side angle so the Yeti sprints energetically toward the right!
    cam_loc = Vector((4.85, -3.35, 1.55))
    bpy.ops.object.camera_add(location=cam_loc)
    cam = bpy.context.active_object
    cam.rotation_euler = (Vector((0.0, 0.0, 1.38)) - cam_loc).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 50.0
    bpy.context.scene.camera = cam

    dev = configure_cycles(samples=14, size=256)
    print(f"[YETI RUNNER] Cycles device: {dev}")

    scene = bpy.context.scene
    for f in range(1, 25):
        scene.frame_set(f)
        out_path = os.path.join(OUT_DIR, f"yeti_run_{f:02d}.png")
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)

    print(f"[YETI RUNNER] Rendered 24 transparent frames to {OUT_DIR}")


if __name__ == "__main__":
    main()
