"""Render 6 studio-grade transparent-alpha LOFI Yeti Runway portraits using Blender 4.2 Cycles.

Clean editorial poses (NO arms covering face, NO floating/clipping props!), rich deep
albedo tones tuned for AgX, subtle dark-espresso Freestyle ink contours, tighter portrait
framing, and real sculpted `prop_*_lod0.glb` accessories.
"""

from __future__ import annotations

import math
from pathlib import Path
import sys

import bpy
from mathutils import Vector

REPO_ROOT = Path(__file__).resolve().parents[2]
MODELS_DIR = REPO_ROOT / "apps" / "web" / "public" / "models"
OUT_DIR = REPO_ROOT / "apps" / "web" / "public" / "runway"
OUT_DIR.mkdir(parents=True, exist_ok=True)


LOOK_SPECS = [
    {
        "id": 1,
        "name": "The City Classic",
        "action": "grillz_flex",
        "frame": 8,
        "yaw_deg": -6,
        "eyes": "Yeti_Eyes_Chill",
        "mouth": "Yeti_Mouth_DiamondGrillz",
        "fur": (0.91, 0.90, 0.88, 1.0),
        "fur_rough": 0.72,
        "fur_emit": (0.0, 0.0, 0.0, 1.0),
        "fur_emit_str": 0.0,
        "skin": (0.24, 0.44, 0.65, 1.0),
        "horn": (0.18, 0.31, 0.47, 1.0),
        "rim_color": (1.0, 0.88, 0.66),
        "props": [],
    },
    {
        "id": 2,
        "name": "Vibe Coder",
        "action": "idle_breathe",
        "frame": 1,
        "yaw_deg": 10,
        "eyes": "Yeti_Eyes_Chill",
        "mouth": "Yeti_Mouth_Smirk",
        "fur": (0.90, 0.89, 0.86, 1.0),
        "fur_rough": 0.70,
        "fur_emit": (0.0, 0.0, 0.0, 1.0),
        "fur_emit_str": 0.0,
        "skin": (0.26, 0.46, 0.64, 1.0),
        "horn": (0.78, 0.59, 0.24, 1.0),
        "rim_color": (1.0, 0.84, 0.50),
        "props": [
            ("prop_headphones_vibe_lod0.glb", (0.0, -0.02, 2.34), (1.04, 1.04, 1.04), (0.0, 0.0, 0.0), None),
            ("prop_iced_sui_chain_lod0.glb", (0.0, -0.35, 1.76), (0.94, 0.94, 0.94), (math.radians(8), 0.0, 0.0), None),
        ],
    },
    {
        "id": 3,
        "name": "Volcanic Inferno",
        "action": "grillz_flex",
        "frame": 6,
        "yaw_deg": -10,
        "eyes": "Yeti_Eyes_Cosmic",
        "mouth": "Yeti_Mouth_DiamondGrillz",
        "fur": (0.76, 0.16, 0.03, 1.0),
        "fur_rough": 0.56,
        "fur_emit": (0.95, 0.28, 0.04, 1.0),
        "fur_emit_str": 0.28,
        "skin": (0.78, 0.34, 0.07, 1.0),
        "horn": (0.10, 0.06, 0.04, 1.0),
        "rim_color": (1.0, 0.55, 0.18),
        "props": [
            ("prop_crown_frost_lod0.glb", (0.0, -0.02, 2.58), (0.82, 0.82, 0.82), (0.0, 0.0, 0.0), (0.92, 0.58, 0.12, 1.0)),
        ],
    },
    {
        "id": 4,
        "name": "Glitch Snowboard",
        "action": "idle_breathe",
        "frame": 1,
        "yaw_deg": 14,
        "eyes": "Yeti_Eyes_Matrix",
        "mouth": "Yeti_Mouth_Smirk",
        "fur": (0.055, 0.06, 0.078, 1.0),
        "fur_rough": 0.62,
        "fur_emit": (0.06, 0.09, 0.14, 1.0),
        "fur_emit_str": 0.08,
        "skin": (0.28, 0.45, 0.60, 1.0),
        "horn": (0.82, 0.65, 0.28, 1.0),
        "rim_color": (0.78, 0.90, 1.0),
        "props": [
            ("prop_snow_goggles_lod0.glb", (0.0, -0.25, 2.52), (1.02, 1.02, 1.02), (math.radians(-10), 0.0, 0.0), None),
            ("prop_lofi_snowboard_lod0.glb", (0.50, 0.32, 1.56), (0.98, 0.98, 0.98), (0.0, math.radians(-26), math.radians(8)), None),
        ],
    },
    {
        "id": 5,
        "name": "Prophecy Paladin",
        "action": "shield_alert",
        "frame": 8,
        "yaw_deg": -8,
        "eyes": "Yeti_Eyes_Chill",
        "mouth": "Yeti_Mouth_Smirk",
        "fur": (0.90, 0.89, 0.84, 1.0),
        "fur_rough": 0.66,
        "fur_emit": (0.0, 0.0, 0.0, 1.0),
        "fur_emit_str": 0.0,
        "skin": (0.23, 0.39, 0.54, 1.0),
        "horn": (0.76, 0.58, 0.24, 1.0),
        "rim_color": (0.50, 0.88, 0.65),
        "props": [
            ("prop_paladin_helm_lod0.glb", (0.0, -0.02, 2.48), (1.08, 1.08, 1.08), (0.0, 0.0, 0.0), None),
            ("prop_royal_cape_lod0.glb", (0.0, 0.05, 2.02), (1.08, 1.08, 1.06), (0.0, 0.0, 0.0), (0.08, 0.26, 0.18, 1.0)),
            ("prop_cryo_staff_lod0.glb", (-0.86, -0.18, 1.18), (0.90, 0.90, 0.90), (0.0, math.radians(8), 0.0), None),
        ],
    },
    {
        "id": 6,
        "name": "Cryo Sovereign",
        "action": "grillz_flex",
        "frame": 8,
        "yaw_deg": 6,
        "eyes": "Yeti_Eyes_Chill",
        "mouth": "Yeti_Mouth_DiamondGrillz",
        "fur": (0.89, 0.80, 0.60, 1.0),
        "fur_rough": 0.46,
        "fur_emit": (0.86, 0.66, 0.24, 1.0),
        "fur_emit_str": 0.10,
        "skin": (0.22, 0.36, 0.52, 1.0),
        "horn": (0.88, 0.69, 0.26, 1.0),
        "rim_color": (1.0, 0.86, 0.48),
        "props": [
            ("prop_crown_frost_lod0.glb", (0.0, -0.02, 2.62), (0.88, 0.88, 0.88), (0.0, 0.0, 0.0), (0.88, 0.67, 0.24, 1.0)),
            ("prop_aurora_wings_lod0.glb", (0.0, 0.36, 1.72), (1.16, 1.16, 1.16), (0.0, 0.0, 0.0), (0.82, 0.64, 0.26, 1.0)),
            ("prop_iced_sui_chain_lod0.glb", (0.0, -0.35, 1.76), (0.96, 0.96, 0.96), (math.radians(8), 0.0, 0.0), None),
        ],
    },
]


def make_mat(name: str, base_rgba, rough: float = 0.6, metal: float = 0.0, emit_rgba=None, emit_str: float = 0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = base_rgba
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.42
    if emit_rgba is not None and emit_str > 0.0:
        bsdf.inputs["Emission Color"].default_value = emit_rgba
        bsdf.inputs["Emission Strength"].default_value = emit_str
    return mat


def apply_mat_override(obj: bpy.types.Object, mat: bpy.types.Material):
    if obj.type != "MESH":
        return
    obj.data.materials.clear()
    obj.data.materials.append(mat)


def add_area_light(name: str, loc, target, energy: float, size: float, color=(1.0, 1.0, 1.0)):
    data = bpy.data.lights.new(name, type="AREA")
    data.energy = energy
    data.size = size
    data.color = color
    obj = bpy.data.objects.new(name, data)
    bpy.context.scene.collection.objects.link(obj)
    obj.location = Vector(loc)
    direction = Vector(target) - obj.location
    obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    return obj


def render_look(spec: dict):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 24
    scene.cycles.use_denoising = True
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.max_bounces = 4
    scene.render.resolution_x = 640
    scene.render.resolution_y = 1138
    scene.render.film_transparent = True
    scene.render.image_settings.file_format = "PNG"
    scene.render.image_settings.color_mode = "RGBA"
    scene.view_settings.view_transform = "AgX"
    scene.view_settings.look = "AgX - Medium High Contrast"

    # Crisp dark editorial Freestyle outline
    scene.render.use_freestyle = True
    scene.render.line_thickness = 1.2
    vl = scene.view_layers[0]
    if not vl.freestyle_settings.linesets:
        vl.freestyle_settings.linesets.new("Ink")
    ls = vl.freestyle_settings.linesets[0]
    ls.select_silhouette = True
    ls.select_crease = True
    ls.select_border = True
    vl.freestyle_settings.crease_angle = math.radians(122)
    if ls.linestyle is None:
        ls.linestyle = bpy.data.linestyles.new("InkStyle")
    ls.linestyle.color = (0.04, 0.03, 0.025)
    ls.linestyle.alpha = 0.88

    world = bpy.data.worlds.new("StudioWorld")
    scene.world = world
    world.use_nodes = True
    bg = next(n for n in world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs["Color"].default_value = (0.12, 0.10, 0.08, 1.0)
    bg.inputs["Strength"].default_value = 0.35

    bpy.ops.import_scene.gltf(filepath=str(MODELS_DIR / "lofi_yeti_lod0.glb"))

    arm = next((o for o in bpy.data.objects if o.type == "ARMATURE"), None)
    if arm:
        arm.rotation_euler.z = math.radians(spec["yaw_deg"])
        if arm.animation_data:
            act = next((a for a in bpy.data.actions if spec["action"] in a.name), None)
            if act:
                arm.animation_data.action = act
                scene.frame_set(spec["frame"])

    fur_mat = make_mat(f"Fur_{spec['id']}", spec["fur"], rough=spec["fur_rough"], metal=0.0, emit_rgba=spec["fur_emit"], emit_str=spec["fur_emit_str"])
    skin_mat = make_mat(f"Skin_{spec['id']}", spec["skin"], rough=0.46, metal=0.04)
    horn_mat = make_mat(f"Horn_{spec['id']}", spec["horn"], rough=0.35, metal=0.45)

    for obj in list(bpy.data.objects):
        if obj.name.startswith("Yeti_Eyes_") and not obj.name.startswith(spec["eyes"]):
            obj.hide_render = True
            obj.hide_viewport = True
        elif obj.name.startswith("Yeti_Mouth_") and not obj.name.startswith(spec["mouth"]):
            obj.hide_render = True
            obj.hide_viewport = True
        elif obj.name.startswith("Yeti_FurBody"):
            apply_mat_override(obj, fur_mat)
        elif obj.name.startswith("Yeti_SkinParts"):
            apply_mat_override(obj, skin_mat)
        elif obj.name.startswith("Yeti_Horns"):
            apply_mat_override(obj, horn_mat)

    for prop_file, loc, scale, rot, tint in spec["props"]:
        prop_path = MODELS_DIR / prop_file
        if not prop_path.exists():
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(prop_path))
        new_objs = [o for o in bpy.data.objects if o not in before]
        holder = bpy.data.objects.new(f"Holder_{prop_file}", None)
        scene.collection.objects.link(holder)
        holder.location = Vector(loc)
        holder.scale = Vector(scale)
        holder.rotation_euler = rot
        for o in new_objs:
            if o.parent is None:
                o.parent = holder
            if tint is not None and o.type == "MESH":
                pmat = make_mat(f"PropTint_{prop_file}_{spec['id']}", tint, rough=0.32, metal=0.55)
                apply_mat_override(o, pmat)

    # Rich editorial 3-point warm studio lighting
    add_area_light("Key", (2.6, -4.2, 3.5), (0.0, 0.0, 1.5), energy=420.0, size=2.4, color=(1.0, 0.96, 0.90))
    add_area_light("Fill", (-3.2, -3.5, 2.2), (0.0, 0.0, 1.3), energy=150.0, size=3.2, color=(0.82, 0.87, 0.95))
    add_area_light("Rim", (-1.8, 3.6, 3.1), (0.0, 0.0, 1.7), energy=520.0, size=2.0, color=spec["rim_color"])
    add_area_light("RimGold", (2.4, 3.2, 2.4), (0.0, 0.0, 1.4), energy=280.0, size=1.8, color=(1.0, 0.84, 0.48))

    # Tighter editorial portrait camera (fills ~80% vertical frame)
    cam_data = bpy.data.cameras.new("RunwayCam")
    cam_data.lens = 58.0
    cam_data.sensor_width = 36.0
    cam_obj = bpy.data.objects.new("RunwayCam", cam_data)
    scene.collection.objects.link(cam_obj)
    cam_obj.location = Vector((0.0, -6.5, 1.52))
    direction = Vector((0.0, 0.0, 1.50)) - cam_obj.location
    cam_obj.rotation_euler = direction.to_track_quat("-Z", "Y").to_euler()
    scene.camera = cam_obj

    out_png = OUT_DIR / f"raw_look_{spec['id']}.png"
    scene.render.filepath = str(out_png)
    bpy.ops.render.render(write_still=True)
    print(f"[RUNWAY] Rendered {out_png} ({spec['name']})")


def main():
    selected = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
    only_ids = {int(s) for s in selected if s.isdigit()}
    for spec in LOOK_SPECS:
        if only_ids and spec["id"] not in only_ids:
            continue
        render_look(spec)


if __name__ == "__main__":
    main()
