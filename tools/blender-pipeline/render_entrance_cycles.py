"""Render Cycles hero posters using our real GLB assets & baked studio HDRI."""
from __future__ import annotations

from pathlib import Path
import sys

import bpy
from mathutils import Vector

OUT_DIR = (Path(sys.argv[sys.argv.index("--") + 1]) if "--" in sys.argv else Path("apps/web/public/cinematics")).resolve()
MODELS_DIR = (Path(sys.argv[sys.argv.index("--") + 2]) if "--" in sys.argv and len(sys.argv) > sys.argv.index("--") + 2 else Path("apps/web/public/models")).resolve()
HDRI_PATH = (MODELS_DIR.parent / "env" / "citadel_studio.hdr").resolve()

OUT_DIR.mkdir(parents=True, exist_ok=True)


def setup_cycles_world() -> None:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 40
    scene.cycles.sample_clamp_indirect = 2.5
    scene.cycles.use_adaptive_sampling = True
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = "AgX"

    world = bpy.data.worlds.new("CitadelCyclesWorld")
    scene.world = world
    world.use_nodes = True
    nt = world.node_tree
    nodes = nt.nodes
    links = nt.links
    nodes.clear()
    out = nodes.new("ShaderNodeOutputWorld")
    bg = nodes.new("ShaderNodeBackground")
    bg.inputs["Strength"].default_value = 0.85
    if HDRI_PATH.exists():
        env = nodes.new("ShaderNodeTexEnvironment")
        env.image = bpy.data.images.load(str(HDRI_PATH))
        links.new(env.outputs["Color"], bg.inputs["Color"])
    else:
        bg.inputs["Color"].default_value = (0.02, 0.05, 0.09, 1.0)
    links.new(bg.outputs["Background"], out.inputs["Surface"])


def add_area_light(name: str, loc, target, energy: float, color, size: float = 4.0) -> None:
    ld = bpy.data.lights.new(name, type="AREA")
    ld.energy = energy
    ld.color = color
    ld.size = size
    lo = bpy.data.objects.new(name, ld)
    bpy.context.scene.collection.objects.link(lo)
    lo.location = Vector(loc)
    lo.rotation_euler = (Vector(target) - lo.location).to_track_quat("-Z", "Y").to_euler()


def point_camera(loc, target, lens: float = 32.0):
    cd = bpy.data.cameras.new("HeroCam")
    cd.lens = lens
    co = bpy.data.objects.new("HeroCam", cd)
    bpy.context.scene.collection.objects.link(co)
    co.location = Vector(loc)
    co.rotation_euler = (Vector(target) - co.location).to_track_quat("-Z", "Y").to_euler()
    bpy.context.scene.camera = co


def _raycast_surface_z(x: float, y: float, skip_prefixes: tuple[str, ...], fallback_z: float) -> float:
    depsgraph = bpy.context.evaluated_depsgraph_get()
    origin = Vector((x, y, 25.0))
    direction = Vector((0.0, 0.0, -1.0))
    best_z = None
    for obj in bpy.data.objects:
        if obj.type != "MESH" or obj.hide_render:
            continue
        if any(obj.name.startswith(p) for p in skip_prefixes):
            continue
        inv = obj.matrix_world.inverted()
        o_local = inv @ origin
        d_local = (inv.to_3x3() @ direction).normalized()
        hit, loc, _norm, _idx = obj.ray_cast(o_local, d_local, distance=60.0)
        if hit:
            world_hit = obj.matrix_world @ loc
            # Ignore tall dome roofs well above floor level
            if -2.0 <= world_hit.z <= 4.0:
                if best_z is None or world_hit.z > best_z:
                    best_z = world_hit.z
    return best_z if best_z is not None else fallback_z


def _place_yeti_flush(x: float, y: float, fallback_z: float) -> float:
    bpy.context.view_layer.update()
    floor_z = _raycast_surface_z(x, y, ("Yeti_", "Aegis_", "aegis_"), fallback_z)
    for obj in bpy.data.objects:
        if obj.type == "ARMATURE":
            if obj.animation_data:
                obj.animation_data.use_nla = False
                idle = next((a for a in bpy.data.actions if "idle_breathe" in a.name), None)
                if idle:
                    obj.animation_data.action = idle
                    bpy.context.scene.frame_set(1)
            obj.location = Vector((x, y, 0.0))
            bpy.context.view_layer.update()
            # Measure actual evaluated world min Z across all visible Yeti meshes
            min_z = None
            for m in bpy.data.objects:
                if m.type == "MESH" and not m.hide_render and m.name.startswith("Yeti_"):
                    for corner in m.bound_box:
                        wz = (m.matrix_world @ Vector(corner)).z
                        if min_z is None or wz < min_z:
                            min_z = wz
            if min_z is not None:
                obj.location.z = floor_z - min_z - 0.008
            else:
                obj.location.z = floor_z
            bpy.context.view_layer.update()
            print(f"[CYCLES] Yeti placed flush at ({x}, {y}, {obj.location.z:.3f}) on floor_z={floor_z:.3f}")
    return floor_z


def render_entrance_poster() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_cycles_world()
    for name in ("citadel_sanctuary_lod0.glb", "aegis_lattice_dome_lod0.glb", "lofi_yeti_lod0.glb"):
        glb = MODELS_DIR / name
        if glb.exists():
            bpy.ops.import_scene.gltf(filepath=str(glb))

    # Hide alternate face variants on hero Yeti
    hide_prefixes = ("Yeti_Eyes_Cosmic", "Yeti_Eyes_ThirdEye", "Yeti_Eyes_Matrix", "Yeti_Eyes_Scouter", "Yeti_Mouth_Smirk", "Yeti_Mouth_IceBreath", "Yeti_Mouth_Zipper", "Yeti_Mouth_Bone")
    for obj in bpy.data.objects:
        if any(obj.name.startswith(p) for p in hide_prefixes):
            obj.hide_render = True

    floor_z = _place_yeti_flush(0.0, -2.2, 1.35)
    add_area_light("KeyLight", (7, -10, 12), (0, 0, floor_z + 1.6), 900.0, (0.94, 0.97, 1.0), 6.0)
    add_area_light("RimCobalt", (-9, 8, 9), (0, 0, floor_z + 1.6), 680.0, (0.22, 0.74, 0.97), 5.0)
    add_area_light("BounceWarm", (6, -6, 3.2), (0, 0, floor_z + 1.1), 180.0, (1.0, 0.80, 0.62), 3.0)

    scene = bpy.context.scene
    scene.render.resolution_x = 1280
    scene.render.resolution_y = 720
    scene.render.image_settings.file_format = "PNG"
    point_camera((4.8, -16.2, floor_z + 4.8), (0.0, 0.0, floor_z + 1.55), lens=30.0)
    out = OUT_DIR / "entrance_poster.png"
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    print(f"[CYCLES] Rendered {out}")


def render_flurry_hero_poster() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)
    setup_cycles_world()
    for name in ("yeti_pedestal_og_lod0.glb", "lofi_yeti_lod0.glb"):
        glb = MODELS_DIR / name
        if glb.exists():
            bpy.ops.import_scene.gltf(filepath=str(glb))

    hide_prefixes = ("Yeti_Eyes_Cosmic", "Yeti_Eyes_ThirdEye", "Yeti_Eyes_Matrix", "Yeti_Eyes_Scouter", "Yeti_Mouth_Smirk", "Yeti_Mouth_IceBreath", "Yeti_Mouth_Zipper", "Yeti_Mouth_Bone")
    for obj in bpy.data.objects:
        if any(obj.name.startswith(p) for p in hide_prefixes):
            obj.hide_render = True

    floor_z = _place_yeti_flush(0.0, 0.0, 1.09)
    add_area_light("KeyPortrait", (3.4, -5.6, floor_z + 3.8), (0, 0, floor_z + 1.4), 360.0, (0.95, 0.98, 1.0), 3.2)
    add_area_light("RimAqua", (-3.8, 3.2, floor_z + 3.2), (0, 0, floor_z + 1.4), 290.0, (0.18, 0.83, 0.75), 2.5)
    add_area_light("FillGold", (2.8, 2.0, floor_z + 1.6), (0, 0, floor_z + 1.2), 110.0, (0.96, 0.62, 0.04), 2.0)

    scene = bpy.context.scene
    scene.render.resolution_x = 1024
    scene.render.resolution_y = 1024
    scene.render.image_settings.file_format = "PNG"
    point_camera((1.65, -6.2, floor_z + 2.05), (0.0, 0.0, floor_z + 1.3), lens=46.0)
    out = OUT_DIR / "flurry_hero_poster.png"
    scene.render.filepath = str(out)
    bpy.ops.render.render(write_still=True)
    print(f"[CYCLES] Rendered {out}")


if __name__ == "__main__":
    render_entrance_poster()
    render_flurry_hero_poster()
