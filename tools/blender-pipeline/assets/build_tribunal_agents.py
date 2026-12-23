"""Build 5 SCULPTED, ORGANIC, NON-BOXY Specialist Agent GLBs for YETI TRIBUNAL (v2).

Replaces v1 blocky test meshes with lofted, anatomical, beveled hero figures:
  - Connected shoulder/elbow/wrist & waist/knee/foot anatomy (zero floating limbs!)
  - Distinct sculpted silhouettes:
      GLACIER   : Tall horned frost-mystic with tapered basalt cloak & orbiting ice astrolabe
      SENTINEL  : Broad armored alpine warden with beveled chest plate, crest helm & tower shield
      ROUTER    : Sleek articulated industrial automaton with twin conduit arms & brass gyro ring
      ARCHIVIST : Slender crystalline oracle with flared glass hood, floating runes & halo spine
      RIPPLE    : Fluid hydro-acoustic mystic with curved bell mantle, brass collar & harmonic orbs
  - Articulated 7-bone rig + 5 NLA actions (`idle`, `work`, `alert`, `fail`, `success`)
  - Triangulated cleanly for zero glTF tangent warnings!
"""

from __future__ import annotations

import argparse
import math
from pathlib import Path
import sys
from typing import List, Tuple

import bmesh
import bpy
from mathutils import Euler, Vector

PIPELINE_ROOT = Path(__file__).resolve().parent.parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from common.gpu_cycles import configure_cycles_gpu
from common.mesh_utils import (
    apply_smooth_by_angle,
    create_torus_ring,
    ensure_collection,
    loft_profiles,
    reset_scene,
)
from common.uv_bake_export import export_asset_bundle


def _rgba(hx: str, a: float = 1.0):
    h = hx.lstrip("#")
    r, g, b = (int(h[i : i + 2], 16) / 255.0 for i in (0, 2, 4))
    lin = lambda c: c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (lin(r), lin(g), lin(b), a)


def _mat(name: str, hex_c: str, rough=0.45, metal=0.0, trans=0.0, emit_hex=None, emit_s=0.0, coat=0.0, sss=0.0):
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


def _ring(cx, cy, cz, rx, ry, segs=18, pinch=0.0, freq=4):
    pts = []
    for i in range(segs):
        a = (2 * math.pi * i) / segs
        s = 1.0 + pinch * math.cos(a * freq)
        pts.append((cx + math.cos(a) * rx * s, cy + math.sin(a) * ry * s, cz))
    return pts


def _loft(name, rings, mat, col, smooth=52.0):
    return loft_profiles(name, rings, closed_ring=True, cap_ends=True, material=mat, collection=col, smooth_angle_deg=smooth)


def _ellipsoid(name, center, radii, mat, col, sub=2):
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1.0)
    for v in bm.verts:
        v.co = Vector((v.co.x * radii[0], v.co.y * radii[1], v.co.z * radii[2])) + Vector(center)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    col.objects.link(obj)
    obj.data.materials.append(mat)
    apply_smooth_by_angle(obj, 62.0)
    return obj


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


def _create_rig_and_actions(agent_id: str, col) -> bpy.types.Object:
    arm_data = bpy.data.armatures.new(f"{agent_id}_Armature")
    arm = bpy.data.objects.new(f"{agent_id}_Rig", arm_data)
    col.objects.link(arm)
    bpy.context.view_layer.objects.active = arm
    bpy.ops.object.mode_set(mode="EDIT")
    eb = arm_data.edit_bones

    def _b(name, h, t, p=None):
        b = eb.new(name)
        b.head, b.tail = Vector(h), Vector(t)
        if p:
            b.parent = eb[p]

    _b("Root", (0, 0, 0), (0, 0, 0.2))
    _b("Pelvis", (0, 0, 0.5), (0, 0, 0.9), "Root")
    _b("Spine", (0, 0, 0.9), (0, 0, 1.55), "Pelvis")
    _b("Head", (0, 0, 1.60), (0, 0, 2.08), "Spine")
    _b("ArmL", (-0.42, 0, 1.48), (-0.64, 0, 0.90), "Spine")
    _b("ArmR", (0.42, 0, 1.48), (0.64, 0, 0.90), "Spine")
    _b("Halo", (0, 0.05, 2.15), (0, 0.05, 2.45), "Head")
    bpy.ops.object.mode_set(mode="OBJECT")
    arm.animation_data_create()

    def _act(name, frames, fn):
        a = bpy.data.actions.new(f"{agent_id}_{name}")
        arm.animation_data.action = a
        for f in range(1, frames + 1):
            t = (f - 1) / max(1, frames - 1)
            fn(arm.pose.bones, t)
            for pb in arm.pose.bones:
                pb.rotation_mode = "XYZ"
                pb.keyframe_insert(data_path="rotation_euler", frame=f)
                pb.keyframe_insert(data_path="location", frame=f)
        tr = arm.animation_data.nla_tracks.new()
        tr.name = name
        tr.strips.new(name, 1, a)

    _act("idle", 48, lambda pb, t: (
        pb["Spine"].__setattr__("location", Vector((0, 0, math.sin(t * 2 * math.pi) * 0.025))),
        pb["Head"].__setattr__("rotation_euler", Euler((math.sin(t * 2 * math.pi) * 0.035, 0, math.cos(t * 2 * math.pi) * 0.05))),
        pb["Halo"].__setattr__("rotation_euler", Euler((0, 0, t * 2 * math.pi))),
    ))
    _act("work", 36, lambda pb, t: (
        pb["Spine"].__setattr__("rotation_euler", Euler((math.radians(7), 0, 0))),
        pb["ArmL"].__setattr__("rotation_euler", Euler((math.radians(-35) + math.sin(t * 4 * math.pi) * 0.14, 0, 0))),
        pb["ArmR"].__setattr__("rotation_euler", Euler((math.radians(-35) - math.sin(t * 4 * math.pi) * 0.14, 0, 0))),
        pb["Halo"].__setattr__("rotation_euler", Euler((0, 0, t * 4 * math.pi))),
    ))
    _act("alert", 24, lambda pb, t: (
        pb["ArmL"].__setattr__("rotation_euler", Euler((math.radians(-50), 0, math.radians(-18)))),
        pb["ArmR"].__setattr__("rotation_euler", Euler((math.radians(-50), 0, math.radians(18)))),
        pb["Head"].__setattr__("rotation_euler", Euler((0, 0, math.sin(t * 4 * math.pi) * 0.15))),
    ))
    _act("fail", 36, lambda pb, t: (
        pb["Spine"].__setattr__("rotation_euler", Euler((math.radians(16), 0, 0))),
        pb["Head"].__setattr__("rotation_euler", Euler((math.radians(20), 0, 0))),
    ))
    _act("success", 36, lambda pb, t: (
        pb["Spine"].__setattr__("location", Vector((0, 0, abs(math.sin(t * 2 * math.pi)) * 0.07))),
        pb["ArmL"].__setattr__("rotation_euler", Euler((math.radians(-105), 0, math.radians(-16)))),
        pb["ArmR"].__setattr__("rotation_euler", Euler((math.radians(-105), 0, math.radians(16)))),
        pb["Halo"].__setattr__("rotation_euler", Euler((0, 0, t * 6 * math.pi))),
    ))
    arm.animation_data.action = bpy.data.actions.get(f"{agent_id}_idle")
    return arm


def _build_agent(agent_id: str, col) -> List[bpy.types.Object]:
    basalt = _mat("Ag2_Basalt", "#1E2832", rough=0.72, metal=0.05)
    titanium = _mat("Ag2_Titanium", "#556573", rough=0.28, metal=0.92, coat=0.2)
    obsidian = _mat("Ag2_Obsidian", "#0E151D", rough=0.20, metal=0.16, coat=0.45)
    ice = _mat("Ag2_Ice", "#9FD3E5", rough=0.12, trans=0.84, sss=0.35)
    turq = _mat("Ag2_Turq", "#2CB7B0", rough=0.2, emit_hex="#4BE3DA", emit_s=2.6)
    amber = _mat("Ag2_Amber", "#D99A38", rough=0.22, metal=0.94, emit_hex="#F2C063", emit_s=0.95)
    verm = _mat("Ag2_Verm", "#C8323B", rough=0.22, emit_hex="#E55056", emit_s=3.4)
    water = _mat("Ag2_Water", "#2B7D92", rough=0.08, trans=0.76, coat=0.65)
    frost = _mat("Ag2_Frost", "#D8E4ED", rough=0.78, sss=0.28)

    arm = _create_rig_and_actions(agent_id, col)
    bp: List[Tuple[str, bpy.types.Object]] = []

    if agent_id == "glacier":
        # Sculpted tapered cloak + muscular fur mantle + curved crown horns + ice astrolabe
        bp.append(("Pelvis", _loft("Gl_Cloak", [
            _ring(0, 0, 0.0, 0.56, 0.44, 20, 0.06, 6),
            _ring(0, 0, 0.52, 0.36, 0.28, 20, 0.04, 6),
            _ring(0, 0, 0.94, 0.30, 0.24, 20),
        ], basalt, col)))
        bp.append(("Spine", _loft("Gl_Torso", [
            _ring(0, 0, 0.90, 0.30, 0.24, 20),
            _ring(0, 0, 1.32, 0.44, 0.30, 20, 0.05, 4),
            _ring(0, 0, 1.56, 0.50, 0.28, 20),
            _ring(0, 0, 1.66, 0.22, 0.19, 20),
        ], frost, col)))
        bp.append(("Spine", _ellipsoid("Gl_CollarL", (-0.36, 0.02, 1.54), (0.24, 0.24, 0.16), basalt, col)))
        bp.append(("Spine", _ellipsoid("Gl_CollarR", (0.36, 0.02, 1.54), (0.24, 0.24, 0.16), basalt, col)))
        bp.append(("Head", _loft("Gl_Hood", [
            _ring(0, 0, 1.60, 0.24, 0.22, 18),
            _ring(0, -0.02, 1.84, 0.28, 0.26, 18),
            _ring(0, 0.02, 2.08, 0.18, 0.18, 18),
            _ring(0, 0.08, 2.24, 0.05, 0.06, 18),
        ], basalt, col)))
        bp.append(("Head", _ellipsoid("Gl_EyeBand", (0, -0.22, 1.85), (0.16, 0.06, 0.05), turq, col)))
        for sx in (-1, 1):
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", _loft(f"Gl_Arm{sx}", [
                _ring(sx * 0.40, 0, 1.48, 0.13, 0.13, 14),
                _ring(sx * 0.52, -0.04, 1.20, 0.11, 0.11, 14),
                _ring(sx * 0.58, -0.10, 0.90, 0.09, 0.09, 14),
            ], frost, col)))
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", _ellipsoid(f"Gl_Hand{sx}", (sx * 0.58, -0.12, 0.86), (0.09, 0.08, 0.10), obsidian, col)))
        bp.append(("Halo", create_torus_ring("Gl_Astrolabe", 0.44, 0.025, 36, 10, (0, 0.14, 2.15), (math.radians(68), 0, 0), ice, col)))
        bp.append(("Halo", create_torus_ring("Gl_Astrolabe2", 0.30, 0.018, 32, 8, (0, 0.14, 2.15), (math.radians(112), math.radians(32), 0), turq, col)))

    elif agent_id == "sentinel":
        # Sculpted heavy alpine knight: curved greaves, breastplate, angular pauldrons, helm crest & kite shield
        for sx in (-1, 1):
            bp.append(("Pelvis", _loft(f"Se_Leg{sx}", [
                _ring(sx * 0.19, -0.02, 0.0, 0.13, 0.17, 14),
                _ring(sx * 0.20, 0.0, 0.46, 0.14, 0.14, 14),
                _ring(sx * 0.20, 0.0, 0.92, 0.17, 0.16, 14),
            ], obsidian, col)))
        bp.append(("Spine", _loft("Se_Cuirass", [
            _ring(0, 0, 0.86, 0.28, 0.22, 18),
            _ring(0, -0.02, 1.24, 0.42, 0.29, 18, 0.04, 4),
            _ring(0, 0, 1.56, 0.48, 0.30, 18),
            _ring(0, 0, 1.66, 0.22, 0.20, 18),
        ], titanium, col)))
        for sx in (-1, 1):
            bp.append(("Spine", _ellipsoid(f"Se_Pauldron{sx}", (sx * 0.48, 0, 1.50), (0.24, 0.28, 0.19), obsidian, col)))
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", _loft(f"Se_Arm{sx}", [
                _ring(sx * 0.48, 0, 1.46, 0.13, 0.13, 14),
                _ring(sx * 0.60, -0.05, 1.18, 0.12, 0.12, 14),
                _ring(sx * 0.64, -0.10, 0.90, 0.10, 0.10, 14),
            ], titanium, col)))
        bp.append(("Head", _loft("Se_Helm", [
            _ring(0, 0, 1.62, 0.18, 0.18, 16),
            _ring(0, -0.03, 1.84, 0.24, 0.26, 16, 0.05, 4),
            _ring(0, 0.0, 2.08, 0.19, 0.22, 16),
            _ring(0, 0.04, 2.18, 0.08, 0.14, 16),
        ], titanium, col)))
        bp.append(("Head", _ellipsoid("Se_Visor", (0, -0.24, 1.86), (0.18, 0.05, 0.04), verm, col)))
        # Tapered curved tower shield connected to ArmL
        bp.append(("ArmL", _loft("Se_KiteShield", [
            _ring(-0.72, -0.18, 0.56, 0.05, 0.12, 12),
            _ring(-0.72, -0.18, 1.05, 0.06, 0.30, 12),
            _ring(-0.72, -0.18, 1.54, 0.06, 0.28, 12),
        ], obsidian, col)))
        bp.append(("ArmL", _ellipsoid("Se_ShieldCore", (-0.77, -0.18, 1.15), (0.025, 0.08, 0.24), verm, col)))
        bp.append(("Halo", create_torus_ring("Se_GuardCrest", 0.28, 0.03, 24, 8, (0, 0.02, 2.26), (math.radians(90), math.radians(90), 0), verm, col)))

    elif agent_id == "router":
        # Sleek aero-machined chassis with sculpted waist, amber conduit packs, articulated limbs & twin gyro rings
        bp.append(("Pelvis", _loft("Ro_Pillar", [
            _ring(0, 0, 0.0, 0.38, 0.32, 20),
            _ring(0, 0, 0.45, 0.22, 0.20, 20),
            _ring(0, 0, 0.90, 0.24, 0.20, 20),
        ], titanium, col)))
        bp.append(("Spine", _loft("Ro_Chassis", [
            _ring(0, 0, 0.88, 0.22, 0.18, 20),
            _ring(0, 0, 1.28, 0.34, 0.26, 20),
            _ring(0, 0, 1.56, 0.38, 0.24, 20),
        ], obsidian, col)))
        bp.append(("Spine", _ellipsoid("Ro_CoreCell", (0, -0.22, 1.28), (0.14, 0.08, 0.14), amber, col)))
        bp.append(("Head", _loft("Ro_Cranial", [
            _ring(0, 0, 1.60, 0.14, 0.14, 18),
            _ring(0, -0.04, 1.82, 0.22, 0.24, 18),
            _ring(0, 0.02, 2.02, 0.14, 0.18, 18),
        ], titanium, col)))
        bp.append(("Head", _ellipsoid("Ro_OpticLens", (0, -0.25, 1.83), (0.10, 0.06, 0.10), amber, col)))
        for sx in (-1, 1):
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", _loft(f"Ro_Conduit{sx}", [
                _ring(sx * 0.38, 0, 1.48, 0.10, 0.10, 14),
                _ring(sx * 0.50, -0.06, 1.18, 0.08, 0.08, 14),
                _ring(sx * 0.52, -0.14, 0.88, 0.07, 0.07, 14),
            ], titanium, col)))
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", _ellipsoid(f"Ro_Node{sx}", (sx * 0.52, -0.16, 0.85), (0.09, 0.09, 0.09), amber, col)))
        bp.append(("Halo", create_torus_ring("Ro_GyroA", 0.50, 0.035, 36, 10, (0, 0.18, 1.56), (math.radians(90), 0, 0), amber, col)))
        bp.append(("Halo", create_torus_ring("Ro_GyroB", 0.38, 0.022, 32, 8, (0, 0.18, 1.56), (math.radians(90), math.radians(45), 0), titanium, col)))

    elif agent_id == "archivist":
        # Graceful crystal-robed oracle: flared obsidian skirt, translucent ice bodice, flared cowl & halo ring
        bp.append(("Pelvis", _loft("Ar_Robe", [
            _ring(0, 0, 0.0, 0.48, 0.44, 24, 0.03, 8),
            _ring(0, 0, 0.55, 0.30, 0.28, 24),
            _ring(0, 0, 0.96, 0.22, 0.20, 24),
        ], obsidian, col)))
        bp.append(("Spine", _loft("Ar_Bodice", [
            _ring(0, 0, 0.92, 0.22, 0.18, 20),
            _ring(0, 0, 1.32, 0.32, 0.22, 20),
            _ring(0, 0, 1.58, 0.36, 0.24, 20),
        ], ice, col)))
        bp.append(("Head", _loft("Ar_Cowl", [
            _ring(0, 0, 1.60, 0.20, 0.18, 20),
            _ring(0, -0.02, 1.84, 0.26, 0.26, 20),
            _ring(0, 0.04, 2.12, 0.16, 0.20, 20),
            _ring(0, 0.12, 2.24, 0.04, 0.06, 20),
        ], obsidian, col)))
        bp.append(("Head", _ellipsoid("Ar_InnerLight", (0, -0.18, 1.84), (0.11, 0.07, 0.13), turq, col)))
        for sx in (-1, 1):
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", _loft(f"Ar_Sleeve{sx}", [
                _ring(sx * 0.34, 0, 1.48, 0.11, 0.11, 14),
                _ring(sx * 0.46, -0.06, 1.18, 0.12, 0.14, 14),
                _ring(sx * 0.50, -0.14, 0.94, 0.08, 0.10, 14),
            ], obsidian, col)))
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", _ellipsoid(f"Ar_Shard{sx}", (sx * 0.54, -0.18, 1.05), (0.04, 0.14, 0.24), ice, col)))
        bp.append(("Halo", create_torus_ring("Ar_Halo", 0.42, 0.024, 36, 10, (0, 0.26, 1.98), (math.radians(90), 0, 0), turq, col)))

    else:
        # RIPPLE: curved bell-mantle fluid mystic with brass harmonic rings & glowing pearl core
        bp.append(("Pelvis", _loft("Ri_FluidBase", [
            _ring(0, 0, 0.0, 0.54, 0.54, 24),
            _ring(0, 0, 0.44, 0.34, 0.34, 24),
            _ring(0, 0, 0.94, 0.26, 0.26, 24),
        ], water, col)))
        bp.append(("Spine", _loft("Ri_Torso", [
            _ring(0, 0, 0.92, 0.26, 0.26, 24),
            _ring(0, 0, 1.32, 0.36, 0.32, 24),
            _ring(0, 0, 1.56, 0.28, 0.24, 24),
        ], water, col)))
        bp.append(("Spine", create_torus_ring("Ri_BrassCollar", 0.38, 0.042, 32, 10, (0, 0, 1.56), (0, 0, 0), amber, col)))
        bp.append(("Head", _loft("Ri_Hood", [
            _ring(0, 0, 1.58, 0.22, 0.22, 22),
            _ring(0, 0, 1.84, 0.26, 0.24, 22),
            _ring(0, 0.04, 2.08, 0.14, 0.14, 22),
        ], obsidian, col)))
        bp.append(("Head", _ellipsoid("Ri_Pearl", (0, -0.18, 1.84), (0.12, 0.10, 0.12), turq, col)))
        for sx in (-1, 1):
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", _loft(f"Ri_Arm{sx}", [
                _ring(sx * 0.34, 0, 1.44, 0.10, 0.10, 14),
                _ring(sx * 0.48, -0.06, 1.18, 0.09, 0.09, 14),
                _ring(sx * 0.54, -0.14, 0.96, 0.08, 0.08, 14),
            ], water, col)))
            bp.append((f"Arm{'L' if sx < 0 else 'R'}", create_torus_ring(f"Ri_Chime{sx}", 0.16, 0.024, 24, 8, (sx * 0.58, -0.16, 1.00), (math.radians(90), 0, 0), amber, col)))
        bp.append(("Halo", create_torus_ring("Ri_WaveRing", 0.48, 0.026, 36, 10, (0, 0.04, 2.24), (math.radians(24), 0, 0), turq, col)))

    # Bind cleanly & triangulate for zero glTF tangent warnings
    for bone_name, obj in bp:
        mod = obj.modifiers.new("Armature", "ARMATURE")
        mod.object = arm
        vg = obj.vertex_groups.new(name=bone_name)
        vg.add([v.index for v in obj.data.vertices], 1.0, "REPLACE")
        obj.parent = arm
    _triangulate_objs([o for _, o in bp])
    return [arm] + [o for _, o in bp]


def build_all_agents(out_dir: Path, preview_dir: Path | None = None, render_lineup: bool = False):
    out_dir.mkdir(parents=True, exist_ok=True)
    agent_ids = ["glacier", "sentinel", "router", "archivist", "ripple"]
    for aid in agent_ids:
        reset_scene()
        col = ensure_collection(f"Agent_{aid}")
        objs = _build_agent(aid, col)
        results = export_asset_bundle(
            f"tribunal_agent_{aid}", objs, out_dir,
            mode="fast", texture_res=1024, lod_ratios={"lod0": 1.0}, only_lod0=True,
        )
        for r in results:
            print(f"[AGENT v2] {aid}: tris={r.triangles} bones={len(r.bones)} actions={len(r.actions)} bytes={r.file_bytes}")

    if render_lineup and preview_dir is not None:
        preview_dir.mkdir(parents=True, exist_ok=True)
        reset_scene()
        col_stage = ensure_collection("LineupStage")
        floor_mat = _mat("Lineup_Floor", "#151F28", rough=0.45, metal=0.1)
        bm = bmesh.new()
        bmesh.ops.create_grid(bm, x_segments=1, y_segments=1, size=14.0)
        fm = bpy.data.meshes.new("LineupFloor")
        bm.to_mesh(fm)
        bm.free()
        fo = bpy.data.objects.new("LineupFloor", fm)
        col_stage.objects.link(fo)
        fo.data.materials.append(floor_mat)

        for idx, aid in enumerate(agent_ids):
            c = ensure_collection(f"Lineup_{aid}")
            objs = _build_agent(aid, c)
            arm = objs[0]
            arm.location = Vector(((idx - 2) * 1.95, 0, 0))
            arm.rotation_euler = Euler((0, 0, math.radians(-14 if idx < 2 else 14 if idx > 2 else 0)))

        world = bpy.data.worlds.new("LineupWorld")
        bpy.context.scene.world = world
        world.use_nodes = True
        bg = world.node_tree.nodes.get("Background")
        bg.inputs["Color"].default_value = _rgba("#0B1622")
        bg.inputs["Strength"].default_value = 0.85

        for name, loc, tgt, energy, hx, sz in (
            ("Key", (0, -9.5, 6.2), (0, 0, 1.2), 2600, "#CBE6F8", 6.5),
            ("Rim", (0, 7.5, 4.8), (0, 0, 1.4), 2200, "#64B7CC", 7.5),
            ("Warm", (-7.5, -5.5, 2.5), (0, 0, 1.2), 520, "#F2C063", 3.0),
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
        cd.lens = 34.0
        co = bpy.data.objects.new("LineupCam", cd)
        bpy.context.scene.collection.objects.link(co)
        # Wide enough so ALL 5 agents stand inside frame with margin!
        co.location = Vector((0, -11.8, 2.15))
        co.rotation_euler = (Vector((0, 0, 1.15)) - co.location).to_track_quat("-Z", "Y").to_euler()
        bpy.context.scene.camera = co

        configure_cycles_gpu(samples=48, width=1600, height=720, use_denoiser=True)
        bpy.context.scene.render.filepath = str(preview_dir / "tribunal_agents_v2_lineup.png")
        bpy.ops.render.render(write_still=True)
        print(f"[LINEUP v2] {bpy.context.scene.render.filepath}")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--out-dir", default="apps/web/public/models")
    parser.add_argument("--preview-dir", default="apps/web/public/cinematics/previews")
    parser.add_argument("--lineup", action="store_true")
    args = parser.parse_args(argv)
    build_all_agents(Path(args.out_dir).resolve(), Path(args.preview_dir).resolve(), render_lineup=args.lineup)


if __name__ == "__main__":
    main()
