"""Build 5 CANONICAL `@lofitheyeti`-inspired Specialist Agent GLBs for YETI TRIBUNAL (v3).

Replaces the v2 abstract armored sentinels with genuine canonical `@lofitheyeti` Yetis
reusing `build_lofi_yeti.py`'s exact sculpted shaggy fur silhouette, peanut face pad,
rounded side ears, temple horns, flame crown tufts, 5-finger hands, and 4-toe feet —
differentiated with X/Twitter Merch & NFT-inspired face-pad colorways + role gear:

  - GLACIER   : Snow white fur + #4D7EAF steel-blue face pad + Chill eyes + Diamond Grillz
                + ice-sage strategist collar & angled orbital halo
  - SENTINEL  : Mist white fur + #B05C74 berry-pink face pad + Matrix shades + Smirk
                + brushed titanium shoulder pauldrons & forearm tower shield
  - ROUTER    : Warm ivory fur + #A5844A gold-tan face pad + Chill eyes + Scouter + Grillz
                + studio DJ headphones & brass chest conduit core
  - ARCHIVIST : Pale frost fur + #766FA1 lavender-slate face pad + Chill + Third Eye + Smirk
                + brass spectacles & hovering etched crystal tablet
  - RIPPLE    : Snow white fur + #4B8E8A sea-teal face pad + Chill eyes + Diamond Grillz
                + droplet chest medallion & twin brass wrist rings
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys
from typing import Dict, List, Tuple

import bmesh
import bpy
from mathutils import Euler, Matrix, Vector

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from assets.build_lofi_yeti import (
    _assign_weights,
    _bake_eight_actions,
    _build_armature,
    _build_eye_variants,
    _build_fur_body,
    _build_horns,
    _build_mouth_variants,
    _build_skin_parts,
    _create_sculpted_ellipsoid,
)
from assets.build_rigged_yetis_v2 import bake_six_additional_actions
from common.gpu_cycles import configure_cycles_gpu
from common.mesh_utils import (
    apply_smooth_by_angle,
    create_beveled_box,
    create_cylinder_part,
    create_torus_ring,
    ensure_collection,
    join_objects,
    recalc_mesh_normals,
    reset_scene,
)
from common.pbr_materials import get_or_create_material
from common.uv_bake_export import export_asset_bundle


def _rgba(hx: str, a: float = 1.0) -> Tuple[float, float, float, float]:
    h = hx.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), a)


def _mat(
    name: str,
    hex_c: str,
    rough: float = 0.52,
    metal: float = 0.0,
    trans: float = 0.0,
    emit_hex: str | None = None,
    emit_s: float = 0.0,
    coat: float = 0.0,
    sss: float = 0.0,
) -> bpy.types.Material:
    m = bpy.data.materials.get(name) or bpy.data.materials.new(name)
    m.use_nodes = True
    bsdf = m.node_tree.nodes.get("Principled BSDF")
    bsdf.inputs["Base Color"].default_value = _rgba(hex_c)
    bsdf.inputs["Roughness"].default_value = rough
    bsdf.inputs["Metallic"].default_value = metal
    bsdf.inputs["Transmission Weight"].default_value = trans
    bsdf.inputs["Coat Weight"].default_value = coat
    bsdf.inputs["Subsurface Weight"].default_value = sss
    if emit_hex and emit_s > 0:
        bsdf.inputs["Emission Color"].default_value = _rgba(emit_hex)
        bsdf.inputs["Emission Strength"].default_value = emit_s
    return m


AGENT_SPECS: Dict[str, dict] = {
    "glacier": {
        "fur": "#EDF2F4",
        "skin": "#4D7EAF",
        "lips": "#355C85",
        "eyes": ["Yeti_Eyes_Chill"],
        "mouth": "Yeti_Mouth_DiamondGrillz",
        "pose": "idle_breathe",
        "accent": "#84ADA4",
    },
    "sentinel": {
        "fur": "#DCE3E8",
        "skin": "#B05C74",
        "lips": "#7E3B4F",
        "eyes": ["Yeti_Eyes_Matrix"],
        "mouth": "Yeti_Mouth_Smirk",
        "pose": "idle_breathe",
        "accent": "#C96A63",
    },
    "router": {
        "fur": "#EFECE5",
        "skin": "#A5844A",
        "lips": "#72582B",
        "eyes": ["Yeti_Eyes_Chill", "Yeti_Eyes_Scouter"],
        "mouth": "Yeti_Mouth_DiamondGrillz",
        "pose": "grillz_flex",
        "accent": "#C99A5B",
    },
    "archivist": {
        "fur": "#E5E9F0",
        "skin": "#766FA1",
        "lips": "#514A75",
        "eyes": ["Yeti_Eyes_Chill", "Yeti_Eyes_ThirdEye"],
        "mouth": "Yeti_Mouth_Smirk",
        "pose": "meditate_think",
        "accent": "#98B6CE",
    },
    "ripple": {
        "fur": "#E9F2F1",
        "skin": "#4B8E8A",
        "lips": "#316360",
        "eyes": ["Yeti_Eyes_Chill"],
        "mouth": "Yeti_Mouth_DiamondGrillz",
        "pose": "idle_breathe",
        "accent": "#6FA88B",
    },
}


def _bind_gear(obj: bpy.types.Object, arm_obj: bpy.types.Object, bone_name: str) -> None:
    vg = obj.vertex_groups.new(name=bone_name)
    vg.add(list(range(len(obj.data.vertices))), 1.0, "REPLACE")
    obj.parent = arm_obj
    mod = obj.modifiers.new(name="Armature", type="ARMATURE")
    mod.object = arm_obj
    mod.use_vertex_groups = True


def _build_role_gear(agent_id: str, spec: dict, col: bpy.types.Collection, mats: Dict[str, bpy.types.Material]) -> List[Tuple[str, bpy.types.Object]]:
    gear: List[Tuple[str, bpy.types.Object]] = []
    titanium = _mat(f"{agent_id}_titanium", "#2D333B", rough=0.34, metal=0.82)
    brass = _mat(f"{agent_id}_brass", "#B79458", rough=0.28, metal=0.88)
    accent = _mat(f"{agent_id}_accent", spec["accent"], rough=0.30, metal=0.25, emit_hex=spec["accent"], emit_s=1.4)
    glass = _mat(f"{agent_id}_glass", "#B9DCE5", rough=0.10, metal=0.05, trans=0.72, coat=0.6)

    if agent_id == "glacier":
        # Strategist collar + subtle floating orbital sage ring
        collar = create_torus_ring("Glacier_Collar", 0.34, 0.042, 32, 10, (0.0, -0.02, 2.08), (0.08, 0.0, 0.0), titanium, col)
        halo = create_torus_ring("Glacier_Halo", 0.56, 0.018, 40, 10, (0.0, 0.08, 3.04), (math.radians(16), math.radians(-8), 0.0), accent, col)
        gear.extend([("chest", collar), ("head", halo)])

    elif agent_id == "sentinel":
        # Beveled dark titanium shoulder pauldrons + compact forearm tower shield
        p_l = _create_sculpted_ellipsoid("Sentinel_Pauldron_L", (-0.54, 0.0, 1.98), (0.20, 0.22, 0.14), 2, None, titanium, col)
        p_r = _create_sculpted_ellipsoid("Sentinel_Pauldron_R", (0.54, 0.0, 1.98), (0.20, 0.22, 0.14), 2, None, titanium, col)
        shield_body = create_beveled_box("Sentinel_Shield", (0.10, 0.42, 0.86), (-0.98, -0.22, 1.24), (0.0, 0.0, -0.95), 0.024, 2, titanium, col)
        shield_bar = create_beveled_box("Sentinel_ShieldBar", (0.03, 0.18, 0.58), (-0.99, -0.28, 1.24), (0.0, 0.0, -0.95), 0.008, 1, accent, col)
        shield = join_objects([shield_body, shield_bar], "Sentinel_TowerShield", col)
        gear.extend([("upperarm.L", p_l), ("upperarm.R", p_r), ("forearm.L", shield)])

    elif agent_id == "router":
        # Studio DJ headphones over rounded ears + amber chest conduit ring
        band = create_torus_ring("Router_Headband", 0.45, 0.028, 32, 10, (0.0, -0.05, 2.40), (math.radians(90), 0.0, 0.0), titanium, col)
        band.scale = (1.02, 1.0, 0.96)
        cup_l = create_cylinder_part("Router_CupL", 0.13, 0.13, 0.09, 20, (-0.49, -0.06, 2.38), (0.0, math.radians(90), 0.0), 0.014, 2, titanium, col)
        cup_r = create_cylinder_part("Router_CupR", 0.13, 0.13, 0.09, 20, (0.49, -0.06, 2.38), (0.0, math.radians(90), 0.0), 0.014, 2, titanium, col)
        trim_l = create_torus_ring("Router_TrimL", 0.125, 0.015, 24, 8, (-0.54, -0.06, 2.38), (0.0, math.radians(90), 0.0), accent, col)
        trim_r = create_torus_ring("Router_TrimR", 0.125, 0.015, 24, 8, (0.54, -0.06, 2.38), (0.0, math.radians(90), 0.0), accent, col)
        phones = join_objects([band, cup_l, cup_r, trim_l, trim_r], "Router_Headphones", col)
        conduit = create_torus_ring("Router_ChestCore", 0.13, 0.026, 28, 10, (0.0, -0.31, 1.72), (math.radians(90), 0.0, 0.0), brass, col)
        conduit_dot = _create_sculpted_ellipsoid("Router_ChestGem", (0.0, -0.32, 1.72), (0.07, 0.04, 0.07), 2, None, accent, col)
        core = join_objects([conduit, conduit_dot], "Router_Core", col)
        gear.extend([("head", phones), ("chest", core)])

    elif agent_id == "archivist":
        # Round brass spectacles + hovering etched crystal proof tablet
        ring_l = create_torus_ring("Arch_SpecL", 0.108, 0.011, 24, 8, (-0.102, -0.422, 2.405), (math.radians(90), 0.0, 0.0), brass, col)
        ring_r = create_torus_ring("Arch_SpecR", 0.108, 0.011, 24, 8, (0.102, -0.422, 2.405), (math.radians(90), 0.0, 0.0), brass, col)
        bridge = create_beveled_box("Arch_Bridge", (0.055, 0.012, 0.014), (0.0, -0.425, 2.415), (0, 0, 0), 0.003, 1, brass, col)
        specs = join_objects([ring_l, ring_r, bridge], "Archivist_Spectacles", col)
        tab_frame = create_beveled_box("Arch_TabFrame", (0.34, 0.032, 0.44), (1.02, -0.26, 1.24), (0.1, 0.0, -0.34), 0.012, 2, titanium, col)
        tab_glass = create_beveled_box("Arch_TabGlass", (0.28, 0.038, 0.36), (1.02, -0.26, 1.24), (0.1, 0.0, -0.34), 0.006, 1, glass, col)
        tablet = join_objects([tab_frame, tab_glass], "Archivist_Tablet", col)
        gear.extend([("head", specs), ("forearm.R", tablet)])

    else:
        # RIPPLE: brass chain + water-drop medallion + twin wrist harmonic rings
        cord = create_torus_ring("Rip_Cord", 0.25, 0.014, 30, 8, (0.0, -0.08, 1.98), (math.radians(48), 0.0, 0.0), brass, col)
        gem_frame = create_torus_ring("Rip_Frame", 0.10, 0.020, 24, 8, (0.0, -0.33, 1.78), (math.radians(90), 0.0, 0.0), brass, col)
        gem = _create_sculpted_ellipsoid("Rip_Drop", (0.0, -0.34, 1.78), (0.068, 0.042, 0.095), 2, None, accent, col)
        medallion = join_objects([cord, gem_frame, gem], "Ripple_Medallion", col)
        wr_l = create_torus_ring("Rip_WristL", 0.18, 0.018, 28, 8, (-0.84, -0.05, 1.00), (0.0, 0.0, 0.0), brass, col)
        wr_r = create_torus_ring("Rip_WristR", 0.18, 0.018, 28, 8, (0.84, -0.05, 1.00), (0.0, 0.0, 0.0), brass, col)
        gear.extend([("chest", medallion), ("forearm.L", wr_l), ("forearm.R", wr_r)])

    return gear


def _triangulate_objs(objs: List[bpy.types.Object]) -> None:
    for o in objs:
        if o.type != "MESH":
            continue
        bm = bmesh.new()
        bm.from_mesh(o.data)
        bmesh.ops.triangulate(bm, faces=bm.faces[:], quad_method="BEAUTY", ngon_method="BEAUTY")
        bm.to_mesh(o.data)
        bm.free()
        o.data.update()


def _build_canonical_specialist(agent_id: str, col: bpy.types.Collection, scale_factor: float = 0.78) -> List[bpy.types.Object]:
    spec = AGENT_SPECS[agent_id]
    mats = {
        "lofi_yeti_fur": _mat(f"{agent_id}_fur", spec["fur"], rough=0.82, sss=0.14),
        "lofi_yeti_skin": _mat(f"{agent_id}_skin", spec["skin"], rough=0.46, sss=0.08),
        "lofi_yeti_lips": _mat(f"{agent_id}_lips", spec["lips"], rough=0.42),
        "lofi_yeti_sclera": get_or_create_material("lofi_yeti_sclera"),
        "lofi_yeti_grillz": get_or_create_material("lofi_yeti_grillz"),
        "honed_obsidian": get_or_create_material("honed_obsidian"),
        "brushed_solar_aluminum": get_or_create_material("brushed_solar_aluminum"),
        "anodized_mystic_gold": get_or_create_material("anodized_mystic_gold"),
        "glacial_ice": get_or_create_material("glacial_ice"),
        "packed_snow": get_or_create_material("packed_snow"),
        "bone_ivory": get_or_create_material("bone_ivory"),
        "arctic_emission_cobalt": get_or_create_material("arctic_emission_cobalt"),
        "arctic_emission_aqua": get_or_create_material("arctic_emission_aqua"),
        "arctic_emission_gold": get_or_create_material("arctic_emission_gold"),
        "arctic_emission_rose": get_or_create_material("arctic_emission_rose"),
    }

    fur_parts = _build_fur_body(col, mats["lofi_yeti_fur"])
    fur_obj = join_objects(fur_parts, f"Yeti_{agent_id}_FurBody", col)
    recalc_mesh_normals(fur_obj)
    apply_smooth_by_angle(fur_obj, 42.0)

    skin_parts = _build_skin_parts(col, mats["lofi_yeti_skin"], mats["honed_obsidian"])
    skin_obj = join_objects(skin_parts, f"Yeti_{agent_id}_SkinParts", col)
    recalc_mesh_normals(skin_obj)
    apply_smooth_by_angle(skin_obj, 54.0)

    horns_obj = _build_horns(col, mats["lofi_yeti_skin"])
    horns_obj.name = f"Yeti_{agent_id}_Horns"

    all_eyes = _build_eye_variants(col, mats)
    kept_eyes: List[bpy.types.Object] = []
    for o in all_eyes:
        if o.name in spec["eyes"]:
            o.name = f"{o.name}_{agent_id}"
            kept_eyes.append(o)
        else:
            bpy.data.objects.remove(o, do_unlink=True)

    all_mouths = _build_mouth_variants(col, mats)
    kept_mouths: List[bpy.types.Object] = []
    for o in all_mouths:
        if o.name == spec["mouth"]:
            o.name = f"{o.name}_{agent_id}"
            kept_mouths.append(o)
        else:
            bpy.data.objects.remove(o, do_unlink=True)

    gear = _build_role_gear(agent_id, spec, col, mats)

    arm_obj = _build_armature(col)
    arm_obj.name = f"Tribunal_{agent_id}_Rig"
    arm_obj.data.name = f"Tribunal_{agent_id}_Armature"

    _assign_weights(fur_obj, arm_obj, rigid_head=False)
    _assign_weights(skin_obj, arm_obj, rigid_head=False)
    _assign_weights(horns_obj, arm_obj, rigid_head=True)
    for o in kept_eyes:
        _assign_weights(o, arm_obj, rigid_head=True)
    for o in kept_mouths:
        _assign_weights(o, arm_obj, rigid_head=True)
    for bone_name, g_obj in gear:
        _bind_gear(g_obj, arm_obj, bone_name)

    _bake_eight_actions(arm_obj)
    bake_six_additional_actions(arm_obj)

    # Apply subtle character scale to match Tribunal War Table proportions (~2.15m)
    arm_obj.scale = Vector((scale_factor, scale_factor, scale_factor))
    bpy.context.view_layer.update()

    meshes = [fur_obj, skin_obj, horns_obj, *kept_eyes, *kept_mouths, *[g for _, g in gear]]
    _triangulate_objs(meshes)

    pose_act = bpy.data.actions.get(spec["pose"]) or bpy.data.actions.get("idle_breathe")
    if pose_act is not None:
        arm_obj.animation_data.action = pose_act
        bpy.context.scene.frame_set(1)
        arm_obj.animation_data.action = None

    return [arm_obj, *meshes]


def build_all_agents(out_dir: Path, preview_dir: Path | None = None, render_lineup: bool = False) -> None:
    out_dir.mkdir(parents=True, exist_ok=True)
    agent_ids = ["glacier", "sentinel", "router", "archivist", "ripple"]
    for aid in agent_ids:
        reset_scene()
        col = ensure_collection(f"Agent_{aid}")
        objs = _build_canonical_specialist(aid, col)
        results = export_asset_bundle(
            f"tribunal_agent_{aid}",
            objs,
            out_dir,
            mode="fast",
            texture_res=1024,
            lod_ratios={"lod0": 1.0},
            only_lod0=True,
        )
        for r in results:
            print(f"[AGENT v3 CANONICAL YETI] {aid}: tris={r.triangles} bones={len(r.bones)} actions={len(r.actions)} bytes={r.file_bytes}")

    if render_lineup and preview_dir is not None:
        preview_dir.mkdir(parents=True, exist_ok=True)
        reset_scene()
        col_stage = ensure_collection("LineupStage")
        floor_mat = _mat("Lineup_Floor", "#141B24", rough=0.72, metal=0.08)
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=18.0)
        fm = bpy.data.meshes.new("LineupFloor")
        bm.to_mesh(fm)
        bm.free()
        fo = bpy.data.objects.new("LineupFloor", fm)
        col_stage.objects.link(fo)
        fo.data.materials.append(floor_mat)

        for idx, aid in enumerate(agent_ids):
            c = ensure_collection(f"Lineup_{aid}")
            objs = _build_canonical_specialist(aid, c, scale_factor=0.78)
            arm = objs[0]
            arm.location = Vector(((idx - 2) * 2.15, 0.0, 0.0))
            arm.rotation_euler = Euler((0.0, 0.0, math.radians(-10 if idx < 2 else 10 if idx > 2 else 0)))
            act = bpy.data.actions.get(AGENT_SPECS[aid]["pose"]) or bpy.data.actions.get("idle_breathe")
            if act is not None:
                arm.animation_data.action = act

        bpy.context.scene.frame_set(12)

        world = bpy.data.worlds.new("LineupWorld")
        bpy.context.scene.world = world
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        # Astra 6 Tribunal Chamber palette: walls #202A36, floor #141B24
        bg.inputs["Color"].default_value = _rgba("#202A36")
        bg.inputs["Strength"].default_value = 0.78

        # Astra 6 Lighting Rig: Key #FFE8C7 (3200K), Fill #6F8FB5, Rim #4D7EAF, Practical #B05C74
        for name, loc, tgt, energy, hx, sz in (
            ("Key", (4.5, -8.8, 5.8), (0.0, 0.0, 1.15), 2400, "#FFE8C7", 6.5),
            ("Fill", (-6.5, -5.2, 3.0), (0.0, 0.0, 1.15), 1100, "#6F8FB5", 6.0),
            ("Rim", (0.0, 7.2, 4.4), (0.0, 0.0, 1.35), 2000, "#4D7EAF", 8.0),
            ("Practical", (-8.0, -2.5, 2.2), (0.0, 0.0, 1.15), 620, "#B05C74", 3.2),
        ):
            ld = bpy.data.lights.new(name, type="AREA")
            ld.energy = energy
            ld.color = _rgba(hx)[:3]
            ld.size = sz
            lo = bpy.data.objects.new(name, ld)
            bpy.context.scene.collection.objects.link(lo)
            lo.location = Vector(loc)
            lo.rotation_euler = (Vector(tgt) - lo.location).to_track_quat("-Z", "Y").to_euler()

        cd = bpy.data.cameras.new("LineupCam")
        cd.lens = 36.0
        co = bpy.data.objects.new("LineupCam", cd)
        bpy.context.scene.collection.objects.link(co)
        co.location = Vector((0.0, -12.6, 1.85))
        co.rotation_euler = (Vector((0.0, 0.0, 1.05)) - co.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.camera = co

        configure_cycles_gpu(samples=40, width=1600, height=700, use_denoiser=True)
        bpy.context.scene.render.filepath = str(preview_dir / "tribunal_agents_v2_lineup.png")
        bpy.ops.render.render(write_still=True)
        print(f"[LINEUP v3 CANONICAL YETIS] {bpy.context.scene.render.filepath}")


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", default="apps/web/public/models")
    parser.add_argument("--preview-dir", default="apps/web/public/cinematics/previews")
    parser.add_argument("--lineup", action="store_true")
    args = parser.parse_args(argv)
    build_all_agents(Path(args.out_dir).resolve(), Path(args.preview_dir).resolve(), render_lineup=args.lineup)


if __name__ == "__main__":
    main()
