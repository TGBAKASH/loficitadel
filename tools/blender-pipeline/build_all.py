"""Orchestrator building all LOFI CITADEL Blender 4.2 assets & studio HDRI."""

from __future__ import annotations

import argparse
from dataclasses import asdict, is_dataclass
import json
from pathlib import Path
import sys
import time
from typing import Dict, List

PIPELINE_ROOT = Path(__file__).resolve().parent
if str(PIPELINE_ROOT) not in sys.path:
    sys.path.insert(0, str(PIPELINE_ROOT))

from assets import (
    build_aegis_pqc,
    build_arena_shrines,
    build_citadel_expansion,
    build_citadel_sanctuary,
    build_flurry_stages,
    build_lofi_yeti,
    build_solar_well,
    build_walrus_vault,
    build_yeti_archetype_props,
    build_yeti_pedestal,
    build_yeti_props,
)
from common.hdri_studio import render_studio_hdri
from common.uv_bake_export import ExportResult


BUILDERS = {
    "lofi_yeti": build_lofi_yeti.build_asset,
    "citadel_sanctuary": build_citadel_sanctuary.build_asset,
    "walrus_vault": build_walrus_vault.build_asset,
    "yeti_pedestal": build_yeti_pedestal.build_asset,
    "solar_well": build_solar_well.build_asset,
    "arena_shrines": build_arena_shrines.build_asset,
    "yeti_props": build_yeti_props.build_asset,
    "yeti_archetype_props": build_yeti_archetype_props.build_asset,
    "flurry_stages": build_flurry_stages.build_asset,
    "citadel_expansion": build_citadel_expansion.build_asset,
    "aegis_pqc": build_aegis_pqc.build_asset,
}


def _serialize_result(res: object) -> Dict[str, object]:
    if is_dataclass(res):
        data = asdict(res)
        return {k: (str(v) if isinstance(v, Path) else v) for k, v in data.items()}
    return {"value": str(res)}


def main(argv: List[str]) -> int:
    args_list = argv[argv.index("--") + 1 :] if "--" in argv else []
    parser = argparse.ArgumentParser(description="Build all LOFI CITADEL Blender 4.2 assets.")
    parser.add_argument("--out", default="apps/web/public/models")
    parser.add_argument("--mode", choices=["fast", "full-bake"], default="fast")
    parser.add_argument("--res", type=int, default=1024)
    parser.add_argument("--only-lod0", action="store_true")
    parser.add_argument("--skip-hdri", action="store_true")
    parser.add_argument("--assets", nargs="*", default=list(BUILDERS.keys()))
    args = parser.parse_args(args_list)

    out_dir = Path(args.out).resolve()
    out_dir.mkdir(parents=True, exist_ok=True)
    started = time.time()
    all_results: List[Dict[str, object]] = []

    if not args.skip_hdri:
        hdri_path = out_dir.parent / "env" / "citadel_studio.hdr"
        hdri_path.parent.mkdir(parents=True, exist_ok=True)
        w = 1024 if args.mode == "fast" else 2048
        h = w // 2
        render_studio_hdri(hdri_path, width=w, height=h)

    for name in args.assets:
        builder = BUILDERS.get(name)
        if builder is None:
            print(f"[WARN] Unknown asset target: {name}")
            continue
        print(f"[BUILD] {name} (mode={args.mode}, res={args.res})")
        t0 = time.time()
        exported: List[ExportResult] = builder(
            out_dir=out_dir,
            mode=args.mode,
            texture_res=args.res,
            only_lod0=args.only_lod0,
        )
        dt = time.time() - t0
        print(f"[DONE ] {name} -> {len(exported)} GLB file(s) in {dt:.1f}s")
        for res in exported:
            all_results.append(_serialize_result(res))

    manifest_path = out_dir / "blender_build_manifest.json"
    manifest_path.write_text(
        json.dumps(
            {
                "mode": args.mode,
                "elapsedSeconds": round(time.time() - started, 2),
                "exports": all_results,
            },
            indent=2,
        ),
        encoding="utf-8",
    )
    print(f"[COMPLETE] Wrote {manifest_path} ({len(all_results)} exports)")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
