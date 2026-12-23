# LOFI CITADEL — Blender 4.2 LTS Procedural 3D Asset Pipeline

Generates studio-grade, beveled, UV-unwrapped, LOD0–LOD2 `.glb` assets and an
equirectangular Arctic twilight HDRI panorama for the `LOFI CITADEL` WebGL2 engine.

## Quick Run (Fast Procedural Export — seconds per asset)
```powershell
& "C:\Program Files\Blender Foundation\Blender 4.2\blender.exe" --background --python tools/blender-pipeline/build_all.py -- --mode fast --out "apps/web/public/models"
```

## Full 2K Cycles PBR Bake (Production)
```bash
blender --background --python tools/blender-pipeline/build_all.py -- --mode full-bake --res 2048 --out apps/web/public/models
```

## Verify & Optimize Exported GLBs
```bash
python tools/blender-pipeline/verify_assets.py apps/web/public/models
node tools/blender-pipeline/optimize_assets.mjs apps/web/public/models
```
