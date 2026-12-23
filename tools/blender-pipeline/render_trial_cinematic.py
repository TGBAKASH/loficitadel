"""THE TRIAL BEGINS — 12-Second, 24 FPS (288-frame) Blender Cycles OptiX Cinematic.

Storyboard:
  0–2s  (F001–048): Sweeping 24mm exterior approach toward the Glacial Noir fortress
  2–4s  (F049–096): Glide through monumental icy North Gate into Tribunal Chamber
  4–6s  (F097–144): Vaulted chamber reveal framing all 5 distinct specialist alcoves
  6–8s  (F145–192): Approach golden TEE cradle & Execution Spire as agents awaken
  8–10s (F193–240): ATTACK — Deep vermilion mutation pulse flares across table & spire
  10–12s(F241–288): INTERCEPT — Vermilion extinguished, amber TEE seal & turquoise triumph!

Features:
  - Resumable frame sequence (`use_overwrite = False` + `progress.json`)
  - Renders 4x3 Keyframe Contact Sheet (`contact_sheet.png`) for mandatory visual QA
  - Renders 2 true 4K (`3840x2160`) hero stills (`trial_hero_exterior_4k.png`, `trial_hero_intercept_4k.png`)
  - Encodes final VP9 WebM (`the_trial_begins.webm`) using Blender 4.2 built-in libavcodec!

Flags after `--`:
  --preview-only  Render 12-frame contact sheet + 2 4K stills only (fast QA check!)
  --render-seq    Render full 288-frame 1920x1080 sequence (resumable!) + VP9 WebM
  --samples N     Cycles OptiX samples per frame (default: 24 for seq, 64 for 4K stills)
"""

from __future__ import annotations

import argparse
import json
import math
from pathlib import Path
import sys
import time

import bpy
from mathutils import Vector

PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from common.gpu_cycles import configure_cycles_gpu, configure_webm_vp9


def _load_or_build_base(blend_path: Path):
    if blend_path.exists():
        bpy.ops.wm.open_mainfile(filepath=str(blend_path))
    else:
        raise FileNotFoundError(f"Run build_tribunal_chamber.py first: missing {blend_path}")


def _append_yeti_and_agents(models_dir: Path):
    """Import real sculpted GLBs into the cinematic scene on grounded plinths."""
    # Import the 5 distinct Tribunal specialist agents standing in front of their alcoves
    specs = [
        ("glacier", 126.0, 4.95),
        ("archivist", 172.0, 4.95),
        ("ripple", 214.0, 4.95),
        ("router", 54.0, 4.95),
        ("sentinel", 8.0, 4.95),
    ]
    for aid, deg, rad in specs:
        glb = models_dir / f"tribunal_agent_{aid}_lod0.glb"
        if not glb.exists():
            continue
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(glb))
        added = [o for o in bpy.data.objects if o not in before]
        roots = [o for o in added if o.parent is None]
        ang = math.radians(deg)
        for r in roots:
            r.location = Vector((math.cos(ang) * rad, math.sin(ang) * rad, 0.02))
            # Face inward toward central War Table (0, 0)
            r.rotation_euler = (0.0, 0.0, ang + math.pi * 0.5)
            r.scale = Vector((0.92, 0.92, 0.92))

    # Import canonical sculpted Hero Yeti approaching from the south entrance facing North Gate
    yeti_glb = models_dir / "lofi_yeti_lod0.glb"
    if yeti_glb.exists():
        before = set(bpy.data.objects)
        bpy.ops.import_scene.gltf(filepath=str(yeti_glb))
        added = [o for o in bpy.data.objects if o not in before]
        # Hide duplicate alternate eye/mouth meshes to keep clean canonical DP look
        for o in added:
            if o.type == "MESH" and any(k in o.name for k in ("Eyes_Cosmic", "Eyes_ThirdEye", "Eyes_Matrix", "Eyes_Scouter", "Mouth_Smirk", "Mouth_IceBreath", "Mouth_Zipper", "Mouth_Bone")):
                o.hide_render = True
                o.hide_viewport = True
        roots = [o for o in added if o.parent is None]
        for r in roots:
            r.location = Vector((-2.05, -4.4, 0.05))
            r.rotation_euler = (0.0, 0.0, math.radians(-18.0))
            r.scale = Vector((0.82, 0.82, 0.82))
            if r.type == "ARMATURE" and r.animation_data:
                r.animation_data.use_nla = False
                idle = next((a for a in bpy.data.actions if "idle_breathe" in a.name), None)
                if idle:
                    r.animation_data.action = idle


def _animate_cinematic():
    scene = bpy.context.scene
    scene.frame_start = 1
    scene.frame_end = 288
    scene.render.fps = 24

    # Animated Camera + Aim Target Empty for silky spline cinematography
    cam = bpy.data.objects.get("TribunalCam")
    if cam is None:
        cd = bpy.data.cameras.new("TribunalCam")
        cam = bpy.data.objects.new("TribunalCam", cd)
        scene.collection.objects.link(cam)
    scene.camera = cam

    aim = bpy.data.objects.get("CamAim")
    if aim is None:
        aim = bpy.data.objects.new("CamAim", None)
        scene.collection.objects.link(aim)

    trk = cam.constraints.new("TRACK_TO")
    trk.target = aim
    trk.track_axis = "TRACK_NEGATIVE_Z"
    trk.up_axis = "UP_Y"

    # Keyframes: (frame, cam_loc, aim_loc, lens_mm)
    keys = [
        (1,   (0.0, 29.0, 12.5),  (0.0, 6.0, 4.2),  24.0),  # Exterior alpine fortress establishing
        (48,  (0.0, 18.2, 6.2),   (0.0, 2.0, 2.8),  24.0),  # Approaching monumental icy gate
        (96,  (0.8, 7.6, 4.4),    (0.0, -0.5, 2.0), 26.0),  # Inside North Gate glide
        (144, (6.8, -8.2, 4.6),   (-0.4, 0.6, 1.8), 28.0),  # Wide reveal of 5 alcoves + Hero Yeti
        (192, (0.0, -9.8, 3.2),   (0.0, 0.4, 2.2),  35.0),  # Hero Yeti & Spire lock-on
        (240, (-3.6, -7.2, 3.1),  (0.0, 0.0, 2.1),  40.0),  # Vermilion attack tension close-up
        (288, (0.0, -11.4, 3.4),  (0.0, 1.2, 2.2),  26.0),  # Triumphant resolved Tribunal frame
    ]
    for f, cloc, aloc, lens in keys:
        cam.location = Vector(cloc)
        cam.data.lens = lens
        cam.keyframe_insert(data_path="location", frame=f)
        cam.data.keyframe_insert(data_path="lens", frame=f)
        aim.location = Vector(aloc)
        aim.keyframe_insert(data_path="location", frame=f)

    # Subtle levitation & slow rotation on central Execution Crystal
    cryst = bpy.data.objects.get("Execution_Crystal")
    if cryst:
        for f, z_off, rz in ((1, 0.0, 0.0), (144, 0.14, math.pi), (220, 0.28, math.pi * 1.6), (288, 0.08, math.pi * 2.0)):
            cryst.location = Vector((0, 0, z_off))
            cryst.rotation_euler = (0, 0, rz)
            cryst.keyframe_insert(data_path="location", frame=f)
            cryst.keyframe_insert(data_path="rotation_euler", frame=f)

    # Animated Threat / Intercept practical light placed cleanly ABOVE spire (zero white sphere blown-out inside crystal!)
    ld = bpy.data.lights.new("Attack_Intercept_Light", type="POINT")
    ld.shadow_soft_size = 0.20
    lo = bpy.data.objects.new("Attack_Intercept_Light", ld)
    scene.collection.objects.link(lo)
    lo.location = Vector((0.0, -1.65, 3.85))

    light_keys = [
        (1,   0.0,   (0.18, 0.80, 0.78)),
        (170, 50.0,  (0.18, 0.80, 0.78)),
        (195, 380.0, (0.95, 0.12, 0.16)),   # Attack enters! Rich Deep Vermilion
        (228, 520.0, (0.95, 0.08, 0.12)),   # Peak attack tension (no white blowout)
        (246, 360.0, (0.95, 0.68, 0.20)),   # SENTINEL intercept -> Amber TEE Seal
        (288, 220.0, (0.24, 0.84, 0.78)),   # Verified glacier turquoise calm
    ]
    for f, energy, col in light_keys:
        ld.energy = energy
        ld.color = col
        ld.keyframe_insert(data_path="energy", frame=f)
        ld.keyframe_insert(data_path="color", frame=f)

    # Animate all bezier curves cleanly
    for act in bpy.data.actions:
        for fc in act.fcurves:
            for kp in fc.keyframe_points:
                kp.interpolation = "BEZIER"
                kp.handle_left_type = "AUTO_CLAMPED"
                kp.handle_right_type = "AUTO_CLAMPED"


def _build_contact_sheet(frame_paths: list[Path], out_path: Path):
    try:
        from PIL import Image
    except ImportError:
        print("[CONTACT SHEET] PIL not available inside Blender Python — skipping PNG stitch.")
        return
    imgs = [Image.open(p).convert("RGB") for p in frame_paths if p.exists()]
    if not imgs:
        return
    cols, rows = 4, 3
    tw, th = 480, 270
    sheet = Image.new("RGB", (cols * tw, rows * th), (10, 18, 26))
    for i, im in enumerate(imgs[: cols * rows]):
        r, c = divmod(i, cols)
        sheet.paste(im.resize((tw, th), Image.Resampling.LANCZOS), (c * tw, r * th))
    sheet.save(out_path)
    print(f"[CONTACT SHEET] Saved {out_path}")


def _assemble_webm(frames_dir: Path, webm_out: Path, fps: int = 24):
    scene = bpy.context.scene
    scene.sequence_editor_clear()
    scene.sequence_editor_create()
    seq = scene.sequence_editor
    pngs = sorted(frames_dir.glob("trial_*.png"))
    if not pngs:
        print("[WEBM] No frames found — skipping assembly.")
        return
    strip = seq.sequences.new_image("TrialFrames", str(pngs[0]), channel=1, frame_start=1)
    for p in pngs[1:]:
        strip.elements.append(p.name)
    scene.frame_start = 1
    scene.frame_end = len(pngs)
    configure_webm_vp9(str(webm_out), fps=fps, width=1280, height=720)
    bpy.ops.render.render(animation=True)
    print(f"[WEBM] Encoded {webm_out} ({len(pngs)} frames @ {fps}fps)")


def main():
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    parser = argparse.ArgumentParser()
    parser.add_argument("--blend", default="tools/blender-pipeline/scenes/tribunal_chamber.blend")
    parser.add_argument("--models-dir", default="apps/web/public/models")
    parser.add_argument("--out-dir", default="apps/web/public/cinematics")
    parser.add_argument("--preview-only", action="store_true")
    parser.add_argument("--render-seq", action="store_true")
    parser.add_argument("--samples", type=int, default=20)
    parser.add_argument("--width", type=int, default=1280)
    parser.add_argument("--height", type=int, default=720)
    args = parser.parse_args(argv)

    out_dir = Path(args.out_dir).resolve()
    frames_dir = out_dir / "frames"
    stills_dir = out_dir / "stills"
    previews_dir = out_dir / "previews"
    for d in (frames_dir, stills_dir, previews_dir):
        d.mkdir(parents=True, exist_ok=True)

    _load_or_build_base(Path(args.blend).resolve())
    _append_yeti_and_agents(Path(args.models_dir).resolve())
    _animate_cinematic()

    scene = bpy.context.scene
    scene.render.use_overwrite = False

    if args.preview_only:
        configure_cycles_gpu(samples=32, width=1280, height=720, use_denoiser=True, motion_blur=False)
        kf = [1, 24, 48, 72, 96, 120, 144, 168, 196, 224, 248, 288]
        paths = []
        for f in kf:
            scene.frame_set(f)
            p = previews_dir / f"trial_kf_{f:03d}.png"
            scene.render.filepath = str(p)
            scene.render.use_overwrite = True
            bpy.ops.render.render(write_still=True)
            paths.append(p)
        _build_contact_sheet(paths, previews_dir / "trial_contact_sheet.png")

        # 2 true 4K hero stills (3840x2160)
        configure_cycles_gpu(samples=48, width=3840, height=2160, use_denoiser=True, motion_blur=False)
        for label, f in (("exterior", 18), ("intercept", 224)):
            scene.frame_set(f)
            sp = stills_dir / f"trial_hero_{label}_4k.png"
            scene.render.filepath = str(sp)
            bpy.ops.render.render(write_still=True)
            print(f"[4K STILL] {sp}")
        return

    if args.render_seq:
        t0 = time.time()
        configure_cycles_gpu(samples=args.samples, width=args.width, height=args.height, use_denoiser=True, motion_blur=True)
        scene.render.filepath = str(frames_dir / "trial_")
        scene.render.use_file_extension = True
        scene.render.use_overwrite = False
        rendered_now = 0
        for f in range(1, 289):
            fp = frames_dir / f"trial_{f:04d}.png"
            if fp.exists():
                continue
            scene.frame_set(f)
            scene.render.filepath = str(fp)
            bpy.ops.render.render(write_still=True)
            rendered_now += 1
            if rendered_now % 24 == 0 or f == 288:
                elapsed = time.time() - t0
                (frames_dir / "progress.json").write_text(json.dumps({
                    "frame": f, "total": 288, "rendered_now": rendered_now,
                    "elapsed_s": round(elapsed, 2), "avg_s_per_frame": round(elapsed / max(1, rendered_now), 3),
                }, indent=2))
        _assemble_webm(frames_dir, out_dir / "the_trial_begins.webm", fps=24)


if __name__ == "__main__":
    main()
