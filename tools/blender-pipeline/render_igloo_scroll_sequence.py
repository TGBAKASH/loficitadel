"""
GLACIER — Blender 4.2 Cycles (OptiX GPU) Locked-Camera Scroll-Darkening Igloo Sequence.

Renders 4 matched 1920x1080 keyframes from ONE locked camera angle so the web app can
smoothly cross-fade the full-viewport Igloo background from bright sunlit Arctic daylight
down to deep twilight midnight with warm amber hearth light as the user scrolls:

  - igloo_bg_0_sunlit.png    (0m  — Bright sunlit Arctic snow, soft sky blue horizon)
  - igloo_bg_1_bluehour.png  (-60m — Cool polar blue-hour alpenglow, hearth awakening)
  - igloo_bg_2_dusk.png      (-130m — Deep Arctic dusk, faint sage-cyan aurora ribbon)
  - igloo_bg_3_midnight.png  (-240m — Midnight fjord night, glowing warm amber doorway)

Also writes a tiny JSON metadata file recording the exact normalized screen-space doorway
position so interactive React UI ("Enter Sanctuary Hearth") locks cleanly onto the real igloo.
"""

from __future__ import annotations

import json
import math
import os
import random
import bpy
from bpy_extras.object_utils import world_to_camera_view
from mathutils import Euler, Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
MODEL_PATH = os.path.join(REPO_ROOT, "apps", "web", "public", "models", "glacier_igloo_lod0.glb")
OUT_DIR = os.path.join(SCRIPT_DIR, "renders", "igloo_scroll")
META_OUT = os.path.join(OUT_DIR, "igloo_scroll_meta.json")


def configure_cycles(samples: int = 32, w: int = 1920, h: int = 1080) -> str:
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.samples = samples
    scene.cycles.use_denoising = True
    scene.cycles.max_bounces = 6
    scene.cycles.diffuse_bounces = 3
    scene.cycles.glossy_bounces = 3
    scene.cycles.transmission_bounces = 4
    scene.cycles.transparent_max_bounces = 4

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
    bsdf.inputs["Roughness"].default_value = 0.78
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.35
    if "Subsurface Radius" in bsdf.inputs:
        bsdf.inputs["Subsurface Radius"].default_value = (0.6, 0.8, 1.0)
    if "Specular IOR Level" in bsdf.inputs:
        bsdf.inputs["Specular IOR Level"].default_value = 0.32
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.08
    if "Coat Roughness" in bsdf.inputs:
        bsdf.inputs["Coat Roughness"].default_value = 0.35

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise_macro = nt.nodes.new("ShaderNodeTexNoise")
    noise_macro.inputs["Scale"].default_value = 0.24
    noise_macro.inputs["Detail"].default_value = 5.0
    noise_macro.inputs["Roughness"].default_value = 0.55

    noise_sparkle = nt.nodes.new("ShaderNodeTexNoise")
    noise_sparkle.inputs["Scale"].default_value = 34.0
    noise_sparkle.inputs["Detail"].default_value = 2.0

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.3
    ramp.color_ramp.elements[0].color = (0.72, 0.72, 0.72, 1.0)
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.92, 0.92, 0.92, 1.0)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.16
    bump.inputs["Distance"].default_value = 0.18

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
    ramp.color_ramp.elements[0].position = 0.45
    ramp.color_ramp.elements[0].color = (0.12, 0.16, 0.23, 1.0)  # Slate basalt rock
    ramp.color_ramp.elements[1].position = 0.72
    ramp.color_ramp.elements[1].color = (0.86, 0.91, 0.97, 1.0)  # Wind-packed snow cap

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.35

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


def refine_igloo_materials() -> None:
    """Give imported GLB igloo blocks subtle icy translucency & snow-packed roughness."""
    for mat in bpy.data.materials:
        if not mat.use_nodes:
            continue
        lname = mat.name.lower()
        bsdf = next((n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED"), None)
        if not bsdf:
            continue
        if "ice" in lname or "block" in lname or "igloo" in lname or "snow" in lname:
            bsdf.inputs["Base Color"].default_value = (0.83, 0.91, 0.97, 1.0)
            bsdf.inputs["Roughness"].default_value = 0.32
            bsdf.inputs["IOR"].default_value = 1.31
            if "Subsurface Weight" in bsdf.inputs:
                bsdf.inputs["Subsurface Weight"].default_value = 0.55
            if "Transmission Weight" in bsdf.inputs:
                bsdf.inputs["Transmission Weight"].default_value = 0.42
            if "Coat Weight" in bsdf.inputs:
                bsdf.inputs["Coat Weight"].default_value = 0.35
            if "Coat Roughness" in bsdf.inputs:
                bsdf.inputs["Coat Roughness"].default_value = 0.22


def build_environment(snow_mat: bpy.types.Material, mtn_mat: bpy.types.Material) -> None:
    rng = random.Random(402)

    # Sweeping snow plain with subtle rolling drifts around the igloo base
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=96, y_subdivisions=96, size=140.0, location=(0.0, 0.0, 0.0))
    ground = bpy.context.active_object
    ground.name = "ArcticSnowGround"
    mesh = ground.data
    for v in mesh.vertices:
        dist = math.hypot(v.co.x, v.co.y)
        drift = (
            math.sin(v.co.x * 0.14 + 0.5) * math.cos(v.co.y * 0.11) * 0.65
            + math.sin(v.co.x * 0.045 - v.co.y * 0.055) * 1.4
        )
        # Keep the platform beneath the igloo smooth and gently raised
        blend = min(1.0, max(0.0, (dist - 3.6) / 6.5))
        v.co.z = drift * blend + (0.04 * (1.0 - blend))
        # Subtle snow mound banked right around the igloo footprint
        if 1.9 < dist < 4.5:
            v.co.z += 0.22 * math.exp(-((dist - 2.6) ** 2) / 1.1)
    mesh.update()
    bpy.ops.object.shade_smooth()
    ground.data.materials.append(snow_mat)

    # Background layered glacier mountain range (semi-ring facing the camera)
    ridge_specs = [
        (-42.0, 52.0, 15.0, 22.0, 13.5),
        (-24.0, 48.0, 11.5, 19.0, 11.0),
        (-9.0, 56.0, 17.5, 24.0, 14.5),
        (11.0, 54.0, 13.0, 21.0, 12.2),
        (29.0, 49.0, 16.0, 20.0, 13.0),
        (46.0, 44.0, 12.5, 18.0, 10.5),
        (-62.0, 36.0, 13.0, 17.0, 10.2),
    ]
    for idx, (mx, my, rx, ry, height) in enumerate(ridge_specs):
        bpy.ops.mesh.primitive_grid_add(x_subdivisions=26, y_subdivisions=26, size=1.0, location=(mx, my, -0.5))
        peak = bpy.context.active_object
        peak.name = f"GlacierPeak_{idx}"
        pm = peak.data
        for v in pm.vertices:
            nx = v.co.x * 2.0
            ny = v.co.y * 2.0
            r = math.sqrt(nx * nx + ny * ny)
            ridge = max(0.0, 1.0 - r * 1.12)
            crag = (
                math.sin(nx * 5.2 + idx * 1.7) * math.cos(ny * 4.7 - idx) * 0.14
                + math.sin((nx + ny) * 9.0 + idx) * 0.06
            )
            v.co.x *= rx * 2.0
            v.co.y *= ry * 2.0
            v.co.z = max(-0.2, (ridge ** 1.38) * height + crag * height * ridge)
        pm.update()
        bpy.ops.object.shade_smooth()
        peak.data.materials.append(mtn_mat)

    # Scattered subtle wind-swept snow rocks far off center
    for i in range(12):
        ang = rng.uniform(0.4, math.pi * 0.95)
        dist = rng.uniform(8.5, 19.0)
        sx = math.cos(ang) * dist
        sy = math.sin(ang) * dist
        bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=2, radius=rng.uniform(0.28, 0.72), location=(sx, sy, 0.05))
        rock = bpy.context.active_object
        rock.scale = (rng.uniform(1.0, 1.8), rng.uniform(0.9, 1.4), rng.uniform(0.35, 0.6))
        rock.rotation_euler = (0.0, 0.0, rng.uniform(0.0, math.pi))
        bpy.ops.object.shade_smooth()
        rock.data.materials.append(mtn_mat)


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

    # Soft subtle aurora curtain driven purely by vertical sky + gentle wave
    wave = nt.nodes.new("ShaderNodeTexWave")
    wave.wave_type = "BANDS"
    wave.bands_direction = "X"
    wave.inputs["Scale"].default_value = 1.6
    wave.inputs["Distortion"].default_value = 4.2
    wave.inputs["Detail"].default_value = 2.0

    aurora_mask = nt.nodes.new("ShaderNodeValToRGB")
    aurora_mask.color_ramp.elements[0].position = 0.56
    aurora_mask.color_ramp.elements[0].color = (0.0, 0.0, 0.0, 1.0)
    aurora_mask.color_ramp.elements[1].position = 0.85
    aurora_mask.color_ramp.elements[1].color = (1.0, 1.0, 1.0, 1.0)

    aurora_band = nt.nodes.new("ShaderNodeMapRange")
    aurora_band.clamp = True
    aurora_band.inputs["From Min"].default_value = 0.08
    aurora_band.inputs["From Max"].default_value = 0.42
    aurora_band.inputs["To Min"].default_value = 1.0
    aurora_band.inputs["To Max"].default_value = 0.0

    aurora_str = nt.nodes.new("ShaderNodeMath")
    aurora_str.operation = "MULTIPLY"

    aurora_mix = nt.nodes.new("ShaderNodeMix")
    aurora_mix.data_type = "RGBA"
    aurora_mix.inputs["Factor"].default_value = 0.0
    aurora_mix.inputs["B"].default_value = (0.20, 0.72, 0.68, 1.0)  # Restrained sage-cyan aurora

    nt.links.new(tex_coord.outputs["Generated"], sep.inputs["Vector"])
    nt.links.new(sep.outputs["Z"], ramp.inputs["Fac"])
    nt.links.new(tex_coord.outputs["Generated"], wave.inputs["Vector"])
    nt.links.new(wave.outputs["Fac"], aurora_mask.inputs["Fac"])
    nt.links.new(sep.outputs["Z"], aurora_band.inputs["Value"])
    nt.links.new(aurora_mask.outputs["Color"], aurora_str.inputs[0])
    nt.links.new(aurora_band.outputs["Result"], aurora_str.inputs[1])
    nt.links.new(ramp.outputs["Color"], aurora_mix.inputs["A"])
    nt.links.new(aurora_mix.outputs["Result"], bg.inputs["Color"])
    nt.links.new(bg.outputs["Background"], out.inputs["Surface"])

    # Multiply aurora mask into Factor dynamically via a math node
    aurora_gain = nt.nodes.new("ShaderNodeMath")
    aurora_gain.operation = "MULTIPLY"
    aurora_gain.inputs[1].default_value = 0.0
    nt.links.new(aurora_str.outputs["Value"], aurora_gain.inputs[0])
    nt.links.new(aurora_gain.outputs["Value"], aurora_mix.inputs["Factor"])

    return {"bg": bg, "ramp": ramp, "aurora_gain": aurora_gain}


def add_hearth_and_key_lights() -> dict[str, bpy.types.Object]:
    # Warm amber firelight deep inside the igloo + doorway bounce
    bpy.ops.object.light_add(type="POINT", location=(0.0, -0.1, 0.72))
    hearth = bpy.context.active_object
    hearth.name = "IglooHearth"
    hearth.data.color = (1.0, 0.60, 0.22)
    hearth.data.shadow_soft_size = 0.42

    bpy.ops.object.light_add(type="AREA", location=(0.35, -1.65, 0.52))
    door_bounce = bpy.context.active_object
    door_bounce.name = "DoorWarmBounce"
    door_bounce.data.color = (1.0, 0.66, 0.28)
    door_bounce.data.size = 1.15
    door_bounce.rotation_euler = (Vector((1.2, -3.5, 0.0)) - door_bounce.location).to_track_quat("-Z", "Y").to_euler()

    # Primary Arctic key sun
    bpy.ops.object.light_add(type="SUN", location=(-6.0, 4.0, 8.0))
    sun = bpy.context.active_object
    sun.name = "ArcticSun"
    sun.rotation_euler = Euler((math.radians(66), math.radians(8), math.radians(-42)))

    # Soft cool sky fill opposite sun
    bpy.ops.object.light_add(type="AREA", location=(8.0, -5.0, 6.0))
    fill = bpy.context.active_object
    fill.name = "ArcticFill"
    fill.data.size = 10.0
    fill.data.color = (0.72, 0.86, 1.0)
    fill.rotation_euler = (Vector((0.0, 0.0, 1.0)) - fill.location).to_track_quat("-Z", "Y").to_euler()

    return {"hearth": hearth, "door_bounce": door_bounce, "sun": sun, "fill": fill}


def main() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)
    bpy.ops.wm.read_factory_settings(use_empty=True)
    if os.path.exists(MODEL_PATH):
        bpy.ops.import_scene.gltf(filepath=MODEL_PATH)
        refine_igloo_materials()
    else:
        raise FileNotFoundError(f"Missing GLB: {MODEL_PATH}")

    dev = configure_cycles(samples=28, w=1920, h=1080)
    print(f"[GLACIER] Cycles device: {dev}")

    snow_mat = make_snow_material()
    mtn_mat = make_rock_snow_mountain_material()
    build_environment(snow_mat, mtn_mat)
    world_nodes = setup_world_shader()
    lights = add_hearth_and_key_lights()

    # Place camera so the igloo sits cleanly on the right-center (leaving calm left sky for typography)
    cam_loc = Vector((5.8, -8.8, 2.35))
    igloo_center = Vector((0.0, -0.35, 1.15))
    base_fwd = (igloo_center - cam_loc).normalized()
    right_vec = base_fwd.cross(Vector((0.0, 0.0, 1.0))).normalized()
    target = igloo_center - right_vec * 2.25 + Vector((0.0, 0.0, 0.25))

    bpy.ops.object.camera_add(location=cam_loc)
    cam = bpy.context.active_object
    cam.rotation_euler = (target - cam_loc).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 32
    cam.data.clip_end = 250.0
    bpy.context.scene.camera = cam

    # Record exact normalized doorway screen coordinates (top-left origin for CSS!)
    scene = bpy.context.scene
    door_co = world_to_camera_view(scene, cam, Vector((0.15, -1.65, 0.85)))
    meta = {
        "device": dev,
        "resolution": [1920, 1080],
        "doorwayCssPercent": {
            "x": round(float(door_co.x) * 100.0, 2),
            "y": round((1.0 - float(door_co.y)) * 100.0, 2),
        },
        "frames": [],
    }

    keyframes = [
        {
            "file": "igloo_bg_0_sunlit.png",
            "horizon": (0.86, 0.92, 0.97, 1.0),
            "zenith": (0.48, 0.69, 0.89, 1.0),
            "bg_strength": 1.35,
            "aurora": 0.0,
            "sun_energy": 2.8,
            "sun_color": (1.0, 0.97, 0.92),
            "sun_elev": 62.0,
            "fill_energy": 45.0,
            "hearth_energy": 180.0,
            "door_energy": 25.0,
            "exposure": 0.0,
        },
        {
            "file": "igloo_bg_1_bluehour.png",
            "horizon": (0.42, 0.54, 0.72, 1.0),
            "zenith": (0.12, 0.24, 0.44, 1.0),
            "bg_strength": 0.92,
            "aurora": 0.08,
            "sun_energy": 1.15,
            "sun_color": (0.98, 0.80, 0.68),
            "sun_elev": 76.0,
            "fill_energy": 28.0,
            "hearth_energy": 460.0,
            "door_energy": 95.0,
            "exposure": -0.08,
        },
        {
            "file": "igloo_bg_2_dusk.png",
            "horizon": (0.11, 0.19, 0.34, 1.0),
            "zenith": (0.03, 0.07, 0.17, 1.0),
            "bg_strength": 0.65,
            "aurora": 0.32,
            "sun_energy": 0.38,
            "sun_color": (0.55, 0.72, 0.96),
            "sun_elev": 80.0,
            "fill_energy": 16.0,
            "hearth_energy": 820.0,
            "door_energy": 210.0,
            "exposure": -0.1,
        },
        {
            "file": "igloo_bg_3_midnight.png",
            "horizon": (0.03, 0.08, 0.18, 1.0),
            "zenith": (0.01, 0.03, 0.08, 1.0),
            "bg_strength": 0.42,
            "aurora": 0.48,
            "sun_energy": 0.14,
            "sun_color": (0.48, 0.68, 0.96),
            "sun_elev": 82.0,
            "fill_energy": 8.0,
            "hearth_energy": 1180.0,
            "door_energy": 340.0,
            "exposure": -0.05,
        },
    ]

    for kf in keyframes:
        ramp = world_nodes["ramp"]
        ramp.color_ramp.elements[0].color = kf["horizon"]
        ramp.color_ramp.elements[1].color = kf["zenith"]
        world_nodes["bg"].inputs["Strength"].default_value = kf["bg_strength"]
        world_nodes["aurora_gain"].inputs[1].default_value = kf["aurora"]

        lights["sun"].data.energy = kf["sun_energy"]
        lights["sun"].data.color = kf["sun_color"]
        lights["sun"].rotation_euler = Euler((math.radians(kf["sun_elev"]), math.radians(8), math.radians(-42)))
        lights["fill"].data.energy = kf["fill_energy"]
        lights["hearth"].data.energy = kf["hearth_energy"]
        lights["door_bounce"].data.energy = kf["door_energy"]
        scene.view_settings.exposure = kf["exposure"]

        out_path = os.path.join(OUT_DIR, kf["file"])
        scene.render.filepath = out_path
        bpy.ops.render.render(write_still=True)
        meta["frames"].append(kf["file"])
        print(f"[GLACIER] Rendered {out_path}")

    with open(META_OUT, "w", encoding="utf-8") as fh:
        json.dump(meta, fh, indent=2)
    print(f"[GLACIER] Meta written: {META_OUT}")


if __name__ == "__main__":
    main()
