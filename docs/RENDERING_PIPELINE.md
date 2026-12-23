# RENDERING PIPELINE — Blender 4.2 Cycles OptiX & Three.js Runtime

## Verified Workstation Hardware
- **GPU:** `NVIDIA GeForce RTX 4050 Laptop GPU` (`6,141 MiB` VRAM, Driver `610.91`)
- **Blender:** `4.2.2 LTS` (`C:\Program Files\Blender Foundation\Blender 4.2\blender.exe`)
- **Verified Backends:** `OPTIX` ✅, `CUDA` ✅, `HIP` ✅
- **Built-in Video Encoding:** `FFMPEG` ✅, `WEBM` ✅, `VP9` ✅ *(no external `ffmpeg.exe` required!)*

## Offline Hero Rendering (`THE TRIAL BEGINS`)
- **Resolution:** `1920 × 1080` @ `24 FPS` (`288` frames = `12.0s`), plus selected `3840 × 2160` hero stills.
- **Engine:** Cycles GPU (`OPTIX`), adaptive sampling, OpenImageDenoise / OptiX denoiser, `AgX` view transform (`Medium High Contrast`), motion blur (`0.35` shutter), clamped indirect light (`4.0`) to eliminate fireflies.
- **Resumable Queue Design:**
  1. Render PNG image sequence into `apps/web/public/cinematics/frames/trial_####.png` with `use_overwrite = False` so interrupted runs resume at the exact next missing frame.
  2. Emit JSON progress manifest (`progress.json`) tracking rendered frames, elapsed time, and avg s/frame.
  3. Generate contact sheet grids (`4×3` / `6×4` via Python `PIL` or Blender compositor) for mandatory visual QA (clipping, camera flow, character deformation, lighting flicker) **before** approving final VP9 WebM encoding.
  4. Assemble final `the_trial_begins.webm` (`VP9`, `good` quality, `crf 24`) directly through Blender VSE sequencer.

## Real-Time GLB Asset Pipeline
1. Construct scene/character in `tools/blender-pipeline/assets/build_*.py` using proper beveled architecture, smooth-by-angle normals, clean hierarchy, and named PBR materials.
2. Pack UVs cleanly (`pack_and_unwrap_uvs`) and bake `2K` PBR maps (`BaseColor`, OpenGL `Normal`, packed `ORM` = AO/Roughness/Metallic, `Emissive`) on **RTX 4050 OptiX GPU** (`gpu_cycles.py`).
3. Generate `LOD0` (hero/interactive), `LOD1` (mid-range), and `LOD2` (far/mobile) variants where justified.
4. Export `.glb` + `.meta.json` sidecar recording tri counts, bounds, bones, actions, and baked maps.
5. Optimize with `tools/blender-pipeline/optimize_assets.mjs` (glTF Transform + Meshopt where compatible).
6. Validate via `verify_assets.py` + live browser inspection across desktop (`1440×900`) and mobile (`390×844`).

## Three.js Interactive Quality Profiles
- **Ultra:** Full `2K` textures, soft shadow maps, bloom (`threshold 1.2`, low strength `0.22`), HDRI PMREM.
- **Balanced:** Standard DPR cap (`1.5`), selective bloom, 1024 shadow map.
- **Performance / Smooth:** Direct render (post-processing off), reduced particle count.
- **Mobile:** DPR cap `1.25`, simplified shadows, wider portrait camera framing.
- **Reduced Motion:** Pauses continuous camera drift & particle storms while keeping all interactive tribunal controls active.
