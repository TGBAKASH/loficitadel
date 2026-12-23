"""Reusable bmesh and Blender 4.2 LTS modeling helpers for LOFI CITADEL.

Enforces clean architectural topology:
  - Weighted bevel modifiers (`segments=3`, `miter_outer='MITER_ARC'`)
  - Boolean cutouts with deterministic cleanup
  - Radial arrays, chamfered pillars, pointed/rounded frost arches
  - Closed-section lofting & lathe/screw profile helpers
  - Normal recalculation, smooth shading by angle (Blender 4.2 safe, NO
    `use_auto_smooth`), triangle counting, grounding, and collection hygiene.
"""

from __future__ import annotations

import math
from typing import Iterable, List, Optional, Sequence, Tuple

import bmesh
import bpy
from mathutils import Matrix, Vector


Vec3 = Tuple[float, float, float]


def ensure_collection(name: str, parent: Optional[bpy.types.Collection] = None, clear: bool = False) -> bpy.types.Collection:
    """Get or create a named collection linked under `parent` (or scene root)."""
    col = bpy.data.collections.get(name)
    if col is None:
        col = bpy.data.collections.new(name)
        target_parent = parent if parent is not None else bpy.context.scene.collection
        target_parent.children.link(col)
    elif clear:
        cleanup_collection(col)
    return col


def cleanup_collection(col: bpy.types.Collection, remove_collection: bool = False) -> None:
    """Delete all objects in a collection and purge orphaned mesh/curve datablocks."""
    objs = list(col.objects)
    for obj in objs:
        data = obj.data
        bpy.data.objects.remove(obj, do_unlink=True)
        if data is not None and data.users == 0:
            if isinstance(data, bpy.types.Mesh):
                bpy.data.meshes.remove(data)
            elif isinstance(data, bpy.types.Armature):
                bpy.data.armatures.remove(data)
            elif isinstance(data, bpy.types.Curve):
                bpy.data.curves.remove(data)
    if remove_collection:
        bpy.data.collections.remove(col)


def reset_scene() -> None:
    """Reset the active Blender scene cleanly for deterministic asset builds."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    scene = bpy.context.scene
    scene.unit_settings.system = "METRIC"
    scene.unit_settings.scale_length = 1.0


def _link_object(obj: bpy.types.Object, collection: Optional[bpy.types.Collection] = None) -> bpy.types.Object:
    target = collection if collection is not None else bpy.context.scene.collection
    if obj.name not in target.objects:
        target.objects.link(obj)
    for col in list(obj.users_collection):
        if col != target:
            col.objects.unlink(obj)
    return obj


def assign_material(obj: bpy.types.Object, mat: bpy.types.Material, slot_index: int = 0) -> None:
    """Assign a material cleanly to an object's material slot."""
    if obj.type != "MESH" or obj.data is None:
        return
    mesh = obj.data
    while len(mesh.materials) <= slot_index:
        mesh.materials.append(None)
    mesh.materials[slot_index] = mat


def recalc_mesh_normals(obj: bpy.types.Object, inside: bool = False) -> None:
    """Recalculate outward-facing normals on a mesh object using bmesh."""
    if obj.type != "MESH" or obj.data is None:
        return
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        if inside:
            bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.data.update()


def apply_smooth_by_angle(obj: bpy.types.Object, angle_deg: float = 35.0, weighted_normals: bool = False) -> None:
    """Blender 4.2-safe smooth shading by crease angle without `use_auto_smooth`.

    Sets smooth shading across polygons and adds sharp-edge splits strictly via
    edge attributes and an optional `EDGE_SPLIT` / `WEIGHTED_NORMAL` modifier so
    it works identically in `--background --factory-startup` without depending
    on bundled Geometry Node asset libraries.
    """
    if obj.type != "MESH" or obj.data is None:
        return
    mesh = obj.data
    n_polys = len(mesh.polygons)
    if n_polys == 0:
        return

    mesh.polygons.foreach_set("use_smooth", [True] * n_polys)

    angle_rad = math.radians(angle_deg)
    bm = bmesh.new()
    try:
        bm.from_mesh(mesh)
        bm.edges.ensure_lookup_table()
        bm.normal_update()
        sharp_count = 0
        for edge in bm.edges:
            if len(edge.link_faces) == 2:
                f0, f1 = edge.link_faces[0], edge.link_faces[1]
                if f0.normal.length > 0.0 and f1.normal.length > 0.0:
                    ang = f0.normal.angle(f1.normal, 0.0)
                    edge.smooth = ang < angle_rad
                    if not edge.smooth:
                        sharp_count += 1
            else:
                edge.smooth = False
        bm.to_mesh(mesh)
    finally:
        bm.free()

    mesh.update()

    if sharp_count > 0:
        split_mod = obj.modifiers.get("AutoEdgeSplit")
        if split_mod is None:
            split_mod = obj.modifiers.new(name="AutoEdgeSplit", type="EDGE_SPLIT")
        split_mod.split_angle = angle_rad
        split_mod.use_edge_angle = True
        split_mod.use_edge_sharp = True

    if weighted_normals and obj.modifiers.get("WeightedNormal") is None:
        wn = obj.modifiers.new(name="WeightedNormal", type="WEIGHTED_NORMAL")
        wn.keep_sharp = True
        wn.weight = 50


def apply_bevel_modifier(
    obj: bpy.types.Object,
    width: float = 0.025,
    segments: int = 3,
    angle_limit_deg: float = 30.0,
    miter_outer: str = "MITER_ARC",
    apply_now: bool = True,
) -> bpy.types.Object:
    """Apply a studio weighted bevel (`segments=3, miter_outer='MITER_ARC'`)."""
    if obj.type != "MESH":
        return obj
    mod = obj.modifiers.new(name="StudioBevel", type="BEVEL")
    mod.width = width
    mod.segments = segments
    mod.limit_method = "ANGLE"
    mod.angle_limit = math.radians(angle_limit_deg)
    mod.miter_outer = miter_outer
    mod.miter_inner = "MITER_SHARP"
    mod.use_clamp_overlap = True
    mod.harden_normals = False
    if apply_now:
        deps = bpy.context.evaluated_depsgraph_get()
        eval_obj = obj.evaluated_get(deps)
        new_mesh = bpy.data.meshes.new_from_object(eval_obj)
        old_mesh = obj.data
        obj.modifiers.remove(mod)
        obj.data = new_mesh
        if old_mesh.users == 0:
            bpy.data.meshes.remove(old_mesh)
        recalc_mesh_normals(obj)
    return obj


def apply_boolean_op(
    target: bpy.types.Object,
    cutter: bpy.types.Object,
    operation: str = "DIFFERENCE",
    solver: str = "EXACT",
    remove_cutter: bool = True,
) -> bpy.types.Object:
    """Execute a boolean cutout/union and bake the result onto `target`."""
    mod = target.modifiers.new(name=f"Bool_{operation}", type="BOOLEAN")
    mod.operation = operation
    mod.solver = solver
    mod.object = cutter

    deps = bpy.context.evaluated_depsgraph_get()
    eval_obj = target.evaluated_get(deps)
    new_mesh = bpy.data.meshes.new_from_object(eval_obj)
    old_mesh = target.data
    target.modifiers.remove(mod)
    target.data = new_mesh
    if old_mesh.users == 0:
        bpy.data.meshes.remove(old_mesh)

    if remove_cutter:
        cutter_data = cutter.data
        bpy.data.objects.remove(cutter, do_unlink=True)
        if cutter_data is not None and cutter_data.users == 0:
            bpy.data.meshes.remove(cutter_data)

    recalc_mesh_normals(target)
    return target


def create_beveled_box(
    name: str,
    size: Vec3,
    location: Vec3 = (0.0, 0.0, 0.0),
    rotation: Vec3 = (0.0, 0.0, 0.0),
    bevel_width: float = 0.02,
    bevel_segments: int = 3,
    material: Optional[bpy.types.Material] = None,
    collection: Optional[bpy.types.Collection] = None,
) -> bpy.types.Object:
    """Build a beveled rectangular solid directly in bmesh."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    try:
        mat_scale = Matrix.Diagonal((size[0], size[1], size[2], 1.0))
        bmesh.ops.create_cube(bm, size=1.0, matrix=mat_scale)
        if bevel_width > 0.0:
            safe_width = min(bevel_width, min(size) * 0.24)
            bmesh.ops.bevel(
                bm,
                geom=list(bm.edges),
                offset=safe_width,
                segments=bevel_segments,
                profile=0.5,
                affect="EDGES",
                clamp_overlap=True,
                miter_outer="ARC",
            )
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
    finally:
        bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    _link_object(obj, collection)
    if material is not None:
        assign_material(obj, material)
    apply_smooth_by_angle(obj, 36.0)
    return obj


def create_cylinder_part(
    name: str,
    radius_bottom: float,
    radius_top: float,
    depth: float,
    segments: int = 32,
    location: Vec3 = (0.0, 0.0, 0.0),
    rotation: Vec3 = (0.0, 0.0, 0.0),
    bevel_width: float = 0.012,
    bevel_segments: int = 3,
    material: Optional[bpy.types.Material] = None,
    collection: Optional[bpy.types.Collection] = None,
    cap_ends: bool = True,
) -> bpy.types.Object:
    """Create a beveled cone/cylinder frustum."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    try:
        bmesh.ops.create_cone(
            bm,
            cap_ends=cap_ends,
            cap_tris=False,
            segments=segments,
            radius1=radius_bottom,
            radius2=radius_top,
            depth=depth,
        )
        if bevel_width > 0.0 and cap_ends:
            cap_edges = [e for e in bm.edges if len(e.link_faces) == 2 and abs(e.link_faces[0].normal.z - e.link_faces[1].normal.z) > 0.45]
            if cap_edges:
                safe_w = min(bevel_width, depth * 0.2, min(radius_bottom, radius_top) * 0.25 if min(radius_bottom, radius_top) > 0 else bevel_width)
                if safe_w > 1e-4:
                    bmesh.ops.bevel(
                        bm,
                        geom=cap_edges,
                        offset=safe_w,
                        segments=bevel_segments,
                        profile=0.5,
                        affect="EDGES",
                        clamp_overlap=True,
                        miter_outer="ARC",
                    )
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
    finally:
        bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    _link_object(obj, collection)
    if material is not None:
        assign_material(obj, material)
    apply_smooth_by_angle(obj, 42.0)
    return obj


def create_torus_ring(
    name: str,
    major_radius: float,
    minor_radius: float,
    major_segments: int = 64,
    minor_segments: int = 18,
    location: Vec3 = (0.0, 0.0, 0.0),
    rotation: Vec3 = (0.0, 0.0, 0.0),
    material: Optional[bpy.types.Material] = None,
    collection: Optional[bpy.types.Collection] = None,
) -> bpy.types.Object:
    """Build a watertight torus ring via procedural bmesh loft."""
    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    try:
        rings: List[List[bmesh.types.BMVert]] = []
        for i in range(major_segments):
            theta = (2.0 * math.pi * i) / major_segments
            ct, st = math.cos(theta), math.sin(theta)
            ring: List[bmesh.types.BMVert] = []
            for j in range(minor_segments):
                phi = (2.0 * math.pi * j) / minor_segments
                cp, sp = math.cos(phi), math.sin(phi)
                r = major_radius + minor_radius * cp
                ring.append(bm.verts.new((r * ct, r * st, minor_radius * sp)))
            rings.append(ring)

        for i in range(major_segments):
            r0 = rings[i]
            r1 = rings[(i + 1) % major_segments]
            for j in range(minor_segments):
                jn = (j + 1) % minor_segments
                bm.faces.new((r0[j], r1[j], r1[jn], r0[jn]))

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
    finally:
        bm.free()

    obj = bpy.data.objects.new(name, mesh)
    obj.location = location
    obj.rotation_euler = rotation
    _link_object(obj, collection)
    if material is not None:
        assign_material(obj, material)
    apply_smooth_by_angle(obj, 55.0)
    return obj


def loft_profiles(
    name: str,
    profiles: Sequence[Sequence[Vec3]],
    closed_ring: bool = True,
    cap_ends: bool = True,
    material: Optional[bpy.types.Material] = None,
    collection: Optional[bpy.types.Collection] = None,
    smooth_angle_deg: float = 42.0,
) -> bpy.types.Object:
    """Loft a smooth mesh skin across a sequence of equal-length 3D cross-sections."""
    if len(profiles) < 2:
        raise ValueError("loft_profiles requires at least 2 cross-section profiles")
    ring_len = len(profiles[0])
    if any(len(p) != ring_len for p in profiles):
        raise ValueError("All loft profiles must contain the same number of points")

    mesh = bpy.data.meshes.new(name)
    bm = bmesh.new()
    try:
        rings: List[List[bmesh.types.BMVert]] = []
        for prof in profiles:
            rings.append([bm.verts.new(pt) for pt in prof])

        seg_count = ring_len if closed_ring else ring_len - 1
        for i in range(len(rings) - 1):
            r0, r1 = rings[i], rings[i + 1]
            for j in range(seg_count):
                jn = (j + 1) % ring_len
                bm.faces.new((r0[j], r0[jn], r1[jn], r1[j]))

        if cap_ends and closed_ring and ring_len >= 3:
            bm.faces.new(tuple(reversed(rings[0])))
            bm.faces.new(tuple(rings[-1]))

        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(mesh)
    finally:
        bm.free()

    obj = bpy.data.objects.new(name, mesh)
    _link_object(obj, collection)
    if material is not None:
        assign_material(obj, material)
    apply_smooth_by_angle(obj, smooth_angle_deg)
    return obj


def screw_profile_mesh(
    name: str,
    rz_points: Sequence[Tuple[float, float]],
    steps: int = 36,
    cap_bottom: bool = True,
    cap_top: bool = True,
    material: Optional[bpy.types.Material] = None,
    collection: Optional[bpy.types.Collection] = None,
    location: Vec3 = (0.0, 0.0, 0.0),
) -> bpy.types.Object:
    """Revolve a 2D (radius, z) profile 360° around the Z axis."""
    if len(rz_points) < 2:
        raise ValueError("screw_profile_mesh requires at least 2 (r, z) points")
    profiles: List[List[Vec3]] = []
    for r, z in rz_points:
        rr = max(r, 0.002)
        ring = []
        for s in range(steps):
            ang = (2.0 * math.pi * s) / steps
            ring.append((rr * math.cos(ang), rr * math.sin(ang), z))
        profiles.append(ring)

    obj = loft_profiles(
        name=name,
        profiles=profiles,
        closed_ring=True,
        cap_ends=cap_bottom and cap_top,
        material=material,
        collection=collection,
        smooth_angle_deg=48.0,
    )
    obj.location = location
    return obj


def create_chamfered_pillar(
    name: str,
    height: float,
    base_width: float = 0.72,
    top_width: float = 0.46,
    sides: int = 8,
    flute_depth: float = 0.04,
    location: Vec3 = (0.0, 0.0, 0.0),
    material: Optional[bpy.types.Material] = None,
    collection: Optional[bpy.types.Collection] = None,
) -> bpy.types.Object:
    """Generate a tapered architectural chamfered pillar with plinth and capital."""
    stations = [
        (0.0, base_width * 0.68, 0.0),
        (0.10 * height, base_width * 0.64, 0.0),
        (0.16 * height, base_width * 0.50, flute_depth),
        (0.84 * height, top_width * 0.50, flute_depth * 0.8),
        (0.90 * height, top_width * 0.62, 0.0),
        (height, top_width * 0.66, 0.0),
    ]
    profiles: List[List[Vec3]] = []
    n_pts = sides * 2
    for z, rad, f_depth in stations:
        ring: List[Vec3] = []
        for k in range(n_pts):
            ang = (2.0 * math.pi * k) / n_pts + math.pi / sides
            r_mod = rad - (f_depth if k % 2 == 1 else 0.0)
            ring.append((r_mod * math.cos(ang), r_mod * math.sin(ang), z))
        profiles.append(ring)

    obj = loft_profiles(name=name, profiles=profiles, closed_ring=True, cap_ends=True, material=material, collection=collection, smooth_angle_deg=32.0)
    obj.location = location
    return obj


def create_chamfered_arch(
    name: str,
    span_width: float = 3.2,
    height: float = 4.2,
    depth: float = 0.65,
    thickness: float = 0.42,
    arch_segments: int = 20,
    pointedness: float = 0.28,
    location: Vec3 = (0.0, 0.0, 0.0),
    rotation: Vec3 = (0.0, 0.0, 0.0),
    material: Optional[bpy.types.Material] = None,
    collection: Optional[bpy.types.Collection] = None,
) -> bpy.types.Object:
    """Create a beveled glacial Gothic/Swiss frost arch centered on the XZ plane."""
    half_span = span_width * 0.5
    spring_z = height * 0.42
    rise_z = height - spring_z

    profiles: List[List[Vec3]] = []
    t_steps = arch_segments + 1
    for i in range(t_steps):
        u = i / arch_segments  # 0 (left foot) -> 1 (right foot)
        theta = math.pi * (1.0 - u)
        # Subtle pointed apex using abs(cos) blend.
        apex_boost = (1.0 - abs(2.0 * u - 1.0)) ** 1.6 * pointedness * rise_z
        cx = half_span * math.cos(theta)
        cz = spring_z + rise_z * math.sin(theta) + apex_boost
        if i == 0:
            cx, cz = -half_span, 0.0
        elif i == t_steps - 1:
            cx, cz = half_span, 0.0

        # Compute normal in XZ plane
        if 0 < i < t_steps - 1:
            nx = math.cos(theta)
            nz = math.sin(theta)
        else:
            nx = -1.0 if i == 0 else 1.0
            nz = 0.0
        norm_len = math.hypot(nx, nz) or 1.0
        nx /= norm_len
        nz /= norm_len

        hw = thickness * 0.5
        hd = depth * 0.5
        cham = min(hw, hd) * 0.28
        # Octagonal chamfered section around centerline point (cx, 0, cz)
        section_2d = [
            (-hw + cham, -hd),
            (hw - cham, -hd),
            (hw, -hd + cham),
            (hw, hd - cham),
            (hw - cham, hd),
            (-hw + cham, hd),
            (-hw, hd - cham),
            (-hw, -hd + cham),
        ]
        ring: List[Vec3] = []
        for s_r, s_y in section_2d:
            ring.append((cx + nx * s_r, s_y, cz + nz * s_r))
        profiles.append(ring)

    obj = loft_profiles(name=name, profiles=profiles, closed_ring=True, cap_ends=True, material=material, collection=collection, smooth_angle_deg=34.0)
    obj.location = location
    obj.rotation_euler = rotation
    return obj


def create_radial_array(
    source_obj: bpy.types.Object,
    count: int,
    radius: float,
    z_offset: float = 0.0,
    phase_rad: float = 0.0,
    face_outward: bool = True,
    collection: Optional[bpy.types.Collection] = None,
    delete_source: bool = True,
) -> List[bpy.types.Object]:
    """Instance or duplicate `source_obj` radially around the world Z axis."""
    target_col = collection if collection is not None else bpy.context.scene.collection
    results: List[bpy.types.Object] = []
    for idx in range(count):
        ang = phase_rad + (2.0 * math.pi * idx) / count
        dup = source_obj.copy()
        dup.data = source_obj.data.copy()
        dup.name = f"{source_obj.name}_{idx:02d}"
        dup.location = (radius * math.cos(ang), radius * math.sin(ang), z_offset)
        dup.rotation_euler = (
            source_obj.rotation_euler.x,
            source_obj.rotation_euler.y,
            source_obj.rotation_euler.z + (ang if face_outward else 0.0),
        )
        _link_object(dup, target_col)
        results.append(dup)

    if delete_source:
        old_data = source_obj.data
        bpy.data.objects.remove(source_obj, do_unlink=True)
        if old_data is not None and old_data.users == 0:
            bpy.data.meshes.remove(old_data)
    return results


def set_object_origin(obj: bpy.types.Object, new_origin: Vec3) -> None:
    """Shift mesh vertices so the object's origin sits at world-space `new_origin`."""
    if obj.type != "MESH" or obj.data is None:
        return
    offset = Vector(new_origin) - obj.location
    local_offset = obj.matrix_world.inverted().to_3x3() @ offset
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        bmesh.ops.translate(bm, verts=bm.verts, vec=-local_offset)
        bm.to_mesh(obj.data)
    finally:
        bm.free()
    obj.location = new_origin
    obj.data.update()


def ground_object_to_z(obj: bpy.types.Object, target_z: float = 0.0) -> None:
    """Translate an object along Z so its world bounding-box bottom rests on `target_z`."""
    bpy.context.view_layer.update()
    corners = [obj.matrix_world @ Vector(corner) for corner in obj.bound_box]
    min_z = min(v.z for v in corners)
    obj.location.z += target_z - min_z


def join_objects(objects: Sequence[bpy.types.Object], name: str, collection: Optional[bpy.types.Collection] = None) -> bpy.types.Object:
    """Safely join multiple mesh objects into a single named mesh without context loss."""
    meshes = [o for o in objects if o is not None and o.type == "MESH"]
    if not meshes:
        raise ValueError("join_objects received no mesh objects")
    if len(meshes) == 1:
        meshes[0].name = name
        return meshes[0]

    bpy.ops.object.select_all(action="DESELECT")
    for obj in meshes:
        obj.select_set(True)
    bpy.context.view_layer.objects.active = meshes[0]
    bpy.ops.object.join()
    joined = bpy.context.view_layer.objects.active
    joined.name = name
    _link_object(joined, collection)
    return joined


def count_triangles(obj_or_objects: bpy.types.Object | Iterable[bpy.types.Object]) -> int:
    """Count total evaluated triangle count for one or more mesh objects."""
    objs = [obj_or_objects] if isinstance(obj_or_objects, bpy.types.Object) else list(obj_or_objects)
    deps = bpy.context.evaluated_depsgraph_get()
    total = 0
    for obj in objs:
        if obj.type != "MESH":
            continue
        eval_obj = obj.evaluated_get(deps)
        mesh = eval_obj.to_mesh()
        try:
            mesh.calc_loop_triangles()
            total += len(mesh.loop_triangles)
        finally:
            eval_obj.to_mesh_clear()
    return total


def triangulate_and_check(obj: bpy.types.Object) -> Tuple[int, int]:
    """Return `(triangle_count, non_manifold_edge_count)` on a mesh without mutating it."""
    if obj.type != "MESH" or obj.data is None:
        return (0, 0)
    bm = bmesh.new()
    try:
        bm.from_mesh(obj.data)
        bm.edges.ensure_lookup_table()
        non_manifold = sum(1 for e in bm.edges if not e.is_manifold)
        bmesh.ops.triangulate(bm, faces=bm.faces)
        tris = len(bm.faces)
        return (tris, non_manifold)
    finally:
        bm.free()
