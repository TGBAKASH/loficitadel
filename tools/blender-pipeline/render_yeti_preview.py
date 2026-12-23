"""Render fast orthographic/perspective preview shots of canonical `lofi_yeti_lod0.glb`.

Lets us inspect the actual sculpted head, face pad, heavy-lidded eyes, nostril dots,
thick lips, diamond grillz, horns, ears, crown spikes, and full-body proportions
directly against the uploaded `@lofitheyeti` reference screenshots!
"""

from __future__ import annotations

import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

OUT_DIR = Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("preview_out")
GLB_PATH = Path(sys.argv[sys.argv.index("--") + 2]) if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 2 else Path("apps/web/public/models/lofi_yeti_lod0.glb")

OUT_DIR.mkdir(parents=True, exist_ok=True)

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=str(GLB_PATH))

# Show ONLY canonical DP state (hide alternate eye/mouth variants for close-up inspection!)
hide_prefixes = (
    "Yeti_Eyes_Cosmic",
    "Yeti_Eyes_ThirdEye",
    "Yeti_Eyes_Matrix",
    "Yeti_Eyes_Scouter",
    "Yeti_Mouth_Smirk",
    "Yeti_Mouth_IceBreath",
    "Yeti_Mouth_Zipper",
    "Yeti_Mouth_Bone",
)
for obj in bpy.data.objects:
    if any(obj.name.startswith(p) for p in hide_prefixes):
        obj.hide_render = True
        obj.hide_viewport = True

scene = bpy.context.scene
scene.render.engine = "BLENDER_WORKBENCH"
scene.render.resolution_x = 768
scene.render.resolution_y = 768
scene.render.image_settings.file_format = "PNG"

# Vivid blue backdrop matching `@lofitheyeti` DP for instant comparison!
world = bpy.data.worlds.new("PreviewWorld")
scene.world = world
scene.display.shading.light = "STUDIO"
scene.display.shading.color_type = "MATERIAL"
scene.display.shading.show_cavity = True
scene.display.shading.show_object_outline = True
scene.display.shading.object_outline_color = (0.04, 0.06, 0.10)
scene.display.shading.background_type = "VIEWPORT"
scene.display.shading.background_color = (0.05, 0.38, 0.68)


def render_view(name: str, loc, target, ortho_scale: float | None = None):
    cam_data = bpy.data.cameras.new(name)
    if ortho_scale is not None:
        cam_data.type = "ORTHO"
        cam_data.ortho_scale = ortho_scale
    else:
        cam_data.lens = 50.0
    cam_obj = bpy.data.objects.new(name, cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector(loc)
    direction = Vector(target) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj
    out_file = OUT_DIR / f"{name}.png"
    scene.render.filepath = str(out_file)
    bpy.ops.render.render(write_still=True)
    print(f"[PREVIEW] Rendered {out_file}")


# Ensure neutral idle_breathe action for close-up anatomy inspection (not random NLA track!)
arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
if arm and arm.animation_data:
    idle_act = next((a for a in bpy.data.actions if "idle_breathe" in a.name), None)
    if idle_act:
        arm.animation_data.action = idle_act
        scene.frame_set(1)

# After glTF import into Blender, asset faces -Y in Blender (height Z 0..2.94m)
render_view("yeti_head_front", (0.0, -3.2, 2.38), (0.0, -0.05, 2.38), ortho_scale=1.22)
render_view("yeti_head_3q", (1.6, -2.5, 2.48), (0.0, -0.05, 2.38), ortho_scale=1.32)
render_view("yeti_full_front", (0.0, -6.5, 1.48), (0.0, 0.0, 1.48), ortho_scale=3.25)

# Also render grillz_flex pose preview if available!
if arm and arm.animation_data:
    flex_act = next((a for a in bpy.data.actions if "grillz_flex" in a.name), None)
    if flex_act:
        arm.animation_data.action = flex_act
        scene.frame_set(12)
        render_view("yeti_grillz_flex", (0.25, -4.4, 2.15), (0.0, 0.0, 2.15), ortho_scale=2.25)
