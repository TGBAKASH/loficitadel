"""
GLACIER — Blender 4.2 Signature Interactive Ice-Block Igloo Generator (`build_glacier_igloo.py`).

Produces:
  - apps/web/public/models/glacier_igloo_lod0.glb  (full beveled 64-block spiral dome + tunnel + snow drift + hearth)
  - apps/web/public/models/glacier_igloo_lod1.glb  (lightweight laptop/mobile LOD)

Features:
  - 64 individually placed spiral-laid beveled ice blocks with deterministic thickness/tilt variation
  - Arched barrel-vault entrance tunnel with voussoir ice-arch stones
  - Sculpted wind-drifted compacted snow collar around the base
  - Interior warm hearth lantern stone + amber glowing ember core mesh (named `Igloo_HearthCore` so Three.js drives live hover/enter warmth!)
  - Named ice block material (`Mat_GlacierIceBlock`) & snow base (`Mat_CompactedSnow`) so custom GLSL hearth-refraction shaders attach cleanly in R3F
"""

from __future__ import annotations

import math
import os
import random
import sys

import bpy
import bmesh
from mathutils import Vector, Euler, Matrix

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", "..", ".."))
OUT_DIR = os.path.join(REPO_ROOT, "apps", "web", "public", "models")


def reset_scene() -> None:
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_ice_block_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("Mat_GlacierIceBlock")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.76, 0.89, 0.96, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.22
    bsdf.inputs["IOR"].default_value = 1.31
    if "Transmission Weight" in bsdf.inputs:
        bsdf.inputs["Transmission Weight"].default_value = 0.62
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = 0.45
        bsdf.inputs["Coat Roughness"].default_value = 0.14
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.25

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 6.5
    noise.inputs["Detail"].default_value = 8.0
    noise.inputs["Roughness"].default_value = 0.62

    ramp = nt.nodes.new("ShaderNodeValToRGB")
    ramp.color_ramp.elements[0].position = 0.28
    ramp.color_ramp.elements[0].color = (0.14, 0.14, 0.14, 1.0)
    ramp.color_ramp.elements[1].position = 0.78
    ramp.color_ramp.elements[1].color = (0.42, 0.42, 0.42, 1.0)

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.18
    bump.inputs["Distance"].default_value = 0.04

    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Roughness"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_snow_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("Mat_CompactedSnow")
    mat.use_nodes = True
    nt = mat.node_tree
    nt.nodes.clear()

    out = nt.nodes.new("ShaderNodeOutputMaterial")
    bsdf = nt.nodes.new("ShaderNodeBsdfPrincipled")
    bsdf.inputs["Base Color"].default_value = (0.91, 0.94, 0.98, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.74
    if "Subsurface Weight" in bsdf.inputs:
        bsdf.inputs["Subsurface Weight"].default_value = 0.35

    tex_coord = nt.nodes.new("ShaderNodeTexCoord")
    noise = nt.nodes.new("ShaderNodeTexNoise")
    noise.inputs["Scale"].default_value = 14.0
    noise.inputs["Detail"].default_value = 6.0

    bump = nt.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value = 0.12
    bump.inputs["Distance"].default_value = 0.03

    nt.links.new(tex_coord.outputs["Object"], noise.inputs["Vector"])
    nt.links.new(noise.outputs["Fac"], bump.inputs["Height"])
    nt.links.new(bump.outputs["Normal"], bsdf.inputs["Normal"])
    nt.links.new(bsdf.outputs["BSDF"], out.inputs["Surface"])
    return mat


def make_hearth_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("Mat_IglooHearthAmber")
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.96, 0.68, 0.28, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.35
        if "Emission Color" in bsdf.inputs:
            bsdf.inputs["Emission Color"].default_value = (0.98, 0.62, 0.20, 1.0)
            bsdf.inputs["Emission Strength"].default_value = 14.0
    return mat


def make_stone_material() -> bpy.types.Material:
    mat = bpy.data.materials.new("Mat_BasaltStone")
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes.get("Principled BSDF")
    if bsdf:
        bsdf.inputs["Base Color"].default_value = (0.14, 0.17, 0.22, 1.0)
        bsdf.inputs["Roughness"].default_value = 0.85
    return mat


def build_beveled_block(
    bm: bmesh.types.BMesh,
    center: Vector,
    rot_mat: Matrix,
    sx: float,
    sy: float,
    sz: float,
    bevel_width: float,
    bevel_segs: int,
) -> None:
    sub = bmesh.new()
    bmesh.ops.create_cube(sub, size=1.0)
    bmesh.ops.scale(sub, vec=(sx, sy, sz), verts=sub.verts)
    bmesh.ops.bevel(
        sub,
        geom=list(sub.edges),
        offset=bevel_width,
        segments=bevel_segs,
        affect="EDGES",
        clamp_overlap=True,
    )
    xform = Matrix.Translation(center) @ rot_mat.to_4x4()
    bmesh.ops.transform(sub, matrix=xform, verts=sub.verts)
    # Copy geometry into target bmesh
    vert_map = {}
    for v in sub.verts:
        vert_map[v.index] = bm.verts.new(v.co)
    for f in sub.faces:
        try:
            bm.faces.new([vert_map[v.index] for v in f.verts])
        except ValueError:
            pass
    sub.free()


def build_igloo_dome_and_tunnel(lod: int, rng: random.Random) -> bpy.types.Object:
    """Build 64-block spiral catenary dome + arched entrance tunnel facing +Y (or +Z in glTF)."""
    bevel_segs = 2 if lod == 0 else 1
    bm = bmesh.new()

    base_radius = 2.35
    dome_height = 2.18
    # 6 overlapping horizontal rings + keystone cap (~70 tight ice bricks)
    ring_specs = [
        (-0.04, 0.22, 18),
        (0.18, 0.41, 16),
        (0.37, 0.59, 13),
        (0.55, 0.75, 11),
        (0.71, 0.88, 8),
        (0.84, 0.98, 5),
    ]

    tunnel_half_angle = math.radians(24.0)
    tunnel_axis_angle = math.radians(-90.0)  # Opening faces -Y in Blender (+Z? wait: -Y in Blender maps to +Z in glTF Y-up!)

    for r_idx, (t0, t1, count) in enumerate(ring_specs):
        t_mid = 0.5 * (t0 + t1)
        phi = t_mid * (math.pi * 0.48)
        # Slightly pointed catenary profile for real Inuit igloo proportions
        rad = base_radius * math.cos(phi) ** 0.88
        z = dome_height * math.sin(phi) ** 0.94

        arc_step = (2.0 * math.pi) / count
        block_height = (t1 - t0) * dome_height * 1.38
        block_width = rad * arc_step * 1.08
        block_depth = 0.42 - r_idx * 0.024

        for i in range(count):
            theta = i * arc_step + (r_idx % 2) * (arc_step * 0.5)
            # Leave arched doorway cutout on rings 0..1 facing -Y
            diff = (theta - tunnel_axis_angle + math.pi) % (2.0 * math.pi) - math.pi
            if r_idx == 0 and abs(diff) < tunnel_half_angle:
                continue
            if r_idx == 1 and abs(diff) < tunnel_half_angle * 0.72:
                continue

            jitter_d = rng.uniform(-0.022, 0.028)
            jitter_z = rng.uniform(-0.014, 0.014)
            cx = (rad + jitter_d) * math.cos(theta)
            cy = (rad + jitter_d) * math.sin(theta)
            cz = z + jitter_z

            # Outward normal tilted slightly inward following dome slope
            tangent_h = Vector((-math.sin(theta), math.cos(theta), 0.0)).normalized()
            radial = Vector((math.cos(theta), math.sin(theta), 0.0))
            inward_tilt = phi * 0.88
            out_n = (radial * math.cos(inward_tilt) + Vector((0, 0, math.sin(inward_tilt)))).normalized()
            up_v = out_n.cross(tangent_h).normalized()

            rot_mat = Matrix((
                (tangent_h.x, out_n.x, up_v.x),
                (tangent_h.y, out_n.y, up_v.y),
                (tangent_h.z, out_n.z, up_v.z),
            ))
            # Subtle per-block pitch irregularity for handcrafted ice aesthetic
            rot_mat = rot_mat @ Euler((rng.uniform(-0.025, 0.025), rng.uniform(-0.02, 0.02), rng.uniform(-0.015, 0.015))).to_matrix()

            build_beveled_block(
                bm,
                Vector((cx, cy, cz)),
                rot_mat,
                sx=block_width,
                sy=block_depth + rng.uniform(-0.02, 0.03),
                sz=block_height,
                bevel_width=0.022,
                bevel_segs=bevel_segs,
            )

    # Keystone crown cap block
    cap_mat = Euler((0.0, 0.0, rng.uniform(0.0, math.pi))).to_matrix()
    build_beveled_block(
        bm,
        Vector((0.0, 0.0, dome_height + 0.02)),
        cap_mat,
        sx=0.68,
        sy=0.68,
        sz=0.22,
        bevel_width=0.04,
        bevel_segs=bevel_segs,
    )

    # Barrel-vault arched entrance tunnel extending along -Y
    arch_radius = 0.88
    arch_center_z = 0.14
    arch_blocks = 9
    for row in range(3):
        ty = -2.02 - row * 0.44
        for j in range(arch_blocks):
            ang = math.pi * (j / (arch_blocks - 1))  # 0 (right) -> pi (left)
            ax = arch_radius * math.cos(ang)
            az = arch_center_z + (arch_radius * 1.12) * math.sin(ang)
            out_n = Vector((math.cos(ang), 0.0, math.sin(ang))).normalized()
            fwd = Vector((0.0, 1.0, 0.0))
            tan = fwd.cross(out_n).normalized()
            rm = Matrix((
                (tan.x, out_n.x, fwd.x),
                (tan.y, out_n.y, fwd.y),
                (tan.z, out_n.z, fwd.z),
            ))
            build_beveled_block(
                bm,
                Vector((ax, ty, az)),
                rm,
                sx=0.36 + rng.uniform(-0.015, 0.02),
                sy=0.26 + rng.uniform(-0.02, 0.025),
                sz=0.41,
                bevel_width=0.028,
                bevel_segs=bevel_segs,
            )

    mesh = bpy.data.meshes.new(f"Igloo_Blocks_LOD{lod}")
    bm.to_mesh(mesh)
    bm.free()

    for poly in mesh.polygons:
        poly.use_smooth = False

    obj = bpy.data.objects.new(f"Igloo_Blocks_LOD{lod}", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(make_ice_block_material())
    return obj


def build_snow_base_mound(lod: int) -> bpy.types.Object:
    """Organic compacted snow mound & drifted apron around the igloo base."""
    segs = 64 if lod == 0 else 36
    rings = 18 if lod == 0 else 10
    bpy.ops.mesh.primitive_grid_add(x_subdivisions=segs, y_subdivisions=segs, size=10.8, location=(0.0, -0.35, 0.0))
    obj = bpy.context.active_object
    obj.name = f"Igloo_SnowBase_LOD{lod}"

    mesh = obj.data
    for v in mesh.vertices:
        x, y, _ = v.co
        d = math.hypot(x, y)
        # Gentle ridge mound + wind ripples
        ridge = 0.28 * math.exp(-((d - 2.45) ** 2) / 1.45)
        tunnel_clear = math.exp(-((x) ** 2) / 0.85) * (1.0 if y < -1.1 else 0.0)
        ripple = 0.06 * math.sin(x * 0.9 + y * 0.45) + 0.04 * math.cos(y * 1.4 - x * 0.35)
        edge_drop = -0.38 * max(0.0, (d - 3.6) / 2.2) ** 1.6
        # Collar snow right against lower ice blocks (skip doorway path!)
        v.co.z = max(-0.55, (ridge * (1.0 - 0.82 * tunnel_clear)) + ripple * min(1.0, d * 0.35) + edge_drop - 0.04)

    for poly in mesh.polygons:
        poly.use_smooth = True

    obj.data.materials.append(make_snow_material())
    return obj


def build_interior_hearth() -> list[bpy.types.Object]:
    """Basalt hearth ring + glowing warm amber core seated cleanly inside the igloo."""
    bpy.ops.mesh.primitive_cylinder_add(vertices=18, radius=0.46, depth=0.14, location=(0.0, 0.15, 0.05))
    ring = bpy.context.active_object
    ring.name = "Igloo_HearthRing"
    ring.data.materials.append(make_stone_material())

    bpy.ops.mesh.primitive_ico_sphere_add(subdivisions=3, radius=0.22, location=(0.0, 0.15, 0.24))
    core = bpy.context.active_object
    core.name = "Igloo_HearthCore"
    core.data.materials.append(make_hearth_material())
    return [ring, core]


def export_glb(path: str) -> None:
    os.makedirs(os.path.dirname(path), exist_ok=True)
    bpy.ops.export_scene.gltf(
        filepath=path,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_yup=True,
        export_materials="EXPORT",
        export_texcoords=True,
        export_normals=True,
    )
    size_kb = os.path.getsize(path) / 1024.0
    print(f"[GLACIER IGLOO] Exported {path} ({size_kb:.1f} KB)")


def build_lod(lod: int) -> None:
    reset_scene()
    rng = random.Random(4207)
    build_igloo_dome_and_tunnel(lod=lod, rng=rng)
    build_snow_base_mound(lod=lod)
    build_interior_hearth()
    out_path = os.path.join(OUT_DIR, f"glacier_igloo_lod{lod}.glb")
    export_glb(out_path)


if __name__ == "__main__":
    build_lod(0)
    build_lod(1)
