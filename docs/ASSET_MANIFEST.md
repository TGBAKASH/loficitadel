# ASSET MANIFEST — LOFI CITADEL & PROJECT ASCENSION

## Verified Baseline (`apps/web/public/models/` — Pre-Ascension)
- **55 GLBs** (`47` LOD0 + `8` LOD1/LOD2), `29 / 55` baked at `1024px` PBR (`citadel_studio.hdr` `2.44 MB`).
- Rigged Hero Yeti: `lofi_yeti_lod{0,1,2}.glb` (20 bones, 8 NLA actions, modular face/eyes/mouth meshes).
- Existing hero posters: `entrance_poster.png`, `flurry_hero_poster.png`.
- Existing Runway WebP looks: `look-1..6-{640,1080}.webp`.

## Ascension Production Assets (Updated Automatically by Build Scripts)

| Asset | File | Tris | Verts / Bytes | Rig / Actions | Status |
| :--- | :--- | :---: | :---: | :---: | :--- |
| **Tribunal Chamber (v2)** | `apps/web/public/models/tribunal_chamber_lod0.glb` | `25,620` | `13,076` / `1.42 MB` | static monument (cleanly triangulated, 0 tangent warns) | **Inspected & Ready** |
| **GLACIER Agent (v2)** | `apps/web/public/models/tribunal_agent_glacier_lod0.glb` | `2,204` | `1,122` / `193 KB` | `7` bones / `5` actions (`idle, work, alert, fail, success`) | **Inspected & Ready** |
| **SENTINEL Agent (v2)** | `apps/web/public/models/tribunal_agent_sentinel_lod0.glb` | `1,356` | `700` / `143 KB` | `7` bones / `5` actions (`idle, work, alert, fail, success`) | **Inspected & Ready** |
| **ROUTER Agent (v2)** | `apps/web/public/models/tribunal_agent_router_lod0.glb` | `2,048` | `1,042` / `181 KB` | `7` bones / `5` actions (`idle, work, alert, fail, success`) | **Inspected & Ready** |
| **ARCHIVIST Agent (v2)** | `apps/web/public/models/tribunal_agent_archivist_lod0.glb` | `1,532` | `782` / `146 KB` | `7` bones / `5` actions (`idle, work, alert, fail, success`) | **Inspected & Ready** |
| **RIPPLE Agent (v2)** | `apps/web/public/models/tribunal_agent_ripple_lod0.glb` | `2,776` | `1,400` / `223 KB` | `7` bones / `5` actions (`idle, work, alert, fail, success`) | **Inspected & Ready** |
| **Clay & Lit Previews** | `apps/web/public/cinematics/previews/tribunal_v2_*.png` | — | `1280×720` OptiX Denoised | — | **Inspected & Approved** |
| **4K Hero Stills** | `apps/web/public/cinematics/stills/trial_hero_{exterior,intercept}_4k.png` | — | `3840×2160` Cycles OptiX | — | **Inspected & Approved** |
| **THE TRIAL BEGINS** | `apps/web/public/cinematics/the_trial_begins.webm` | — | `1280×720` 24fps VP9 (`10.82 MB`) | `288` frames (12.0s; raw `371.6 MB` frames kept in gitignored `tools/blender-pipeline/renders/frames/`) | **Completed & Approved** |
