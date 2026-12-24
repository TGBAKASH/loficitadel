"""Run Blender 4.2 Cycles 2K PBR texture bake & asset build for hero assets.

Invoked via:
  "C:\Program Files\Blender Foundation\Blender 4.2\blender.exe" -b -P tools/blender-pipeline/bake_environments_ktx2.py -- --out apps/web/public/models --res 2048
"""

from __future__ import annotations

import argparse
from pathlib import Path
import sys

PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from assets.build_rigged_yetis_v2 import build_asset as build_yeti_v2
from assets.build_tribunal_agents import build_all_agents
from assets.build_citadel_sanctuary import build_asset as build_sanctuary


def main() -> None:
    argv = sys.argv[sys.argv.index("--") + 1 :] if "--" in sys.argv else []
    p = argparse.ArgumentParser()
    p.add_argument("--out", default="apps/web/public/models")
    p.add_argument("--res", type=int, default=2048)
    p.add_argument("--fast", action="store_true")
    p.add_argument("--with-sanctuary", action="store_true")
    args = p.parse_args(argv)

    out_dir = Path(args.out).resolve()
    mode = "fast" if args.fast else "full-bake"

    print(f"[BAKE] Building Canonical Lofi Yeti v2 ({mode}, {args.res}px)...")
    yeti_results = build_yeti_v2(out_dir=out_dir, mode=mode, texture_res=args.res)
    for r in yeti_results:
        print(f"  -> {r.lod}: {r.triangles} tris, {len(r.actions)} actions, {len(r.baked_textures)} bakes, {r.file_bytes} bytes")

    print("[BAKE] Building 5 Tribunal Specialist Agents v3 (14 NLA clips each)...")
    build_all_agents(out_dir=out_dir, preview_dir=None, render_lineup=False)

    if args.with_sanctuary:
        print(f"[BAKE] Building Citadel Sanctuary ({mode}, {args.res}px)...")
        build_sanctuary(out_dir=out_dir, mode="fast", texture_res=args.res)


if __name__ == "__main__":
    main()
