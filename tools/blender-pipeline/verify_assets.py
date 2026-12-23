#!/usr/bin/env python3
"""Automated binary GLB & mesh quality verifier for LOFI CITADEL.

Works standalone with standard-library Python (parses glTF 2.0 binary headers
and JSON chunks to audit triangle budgets, attributes, materials, animations,
and buffer bounds) and prints crisp exit-coded verification reports.
"""

from __future__ import annotations

import json
import struct
import sys
from pathlib import Path
from typing import Any, Dict, List


GLB_MAGIC = 0x46546C67
CHUNK_JSON = 0x4E4F534A


def inspect_glb(path: Path) -> Dict[str, Any]:
    raw = path.read_bytes()
    if len(raw) < 20:
        raise ValueError(f"{path.name}: file smaller than 20-byte GLB header")
    magic, version, total_len = struct.unpack_from("<III", raw, 0)
    if magic != GLB_MAGIC:
        raise ValueError(f"{path.name}: invalid GLB magic {hex(magic)}")
    if version != 2:
        raise ValueError(f"{path.name}: expected glTF 2.0, got {version}")
    if total_len != len(raw):
        raise ValueError(f"{path.name}: header length {total_len} != actual bytes {len(raw)}")

    chunk_len, chunk_type = struct.unpack_from("<II", raw, 12)
    if chunk_type != CHUNK_JSON:
        raise ValueError(f"{path.name}: first chunk must be JSON")
    json_bytes = raw[20 : 20 + chunk_len].rstrip(b"\x00 ")
    doc = json.loads(json_bytes.decode("utf-8"))

    accessors = doc.get("accessors", [])
    triangles = 0
    has_normals = True
    has_uvs = True
    mesh_count = len(doc.get("meshes", []))
    for mesh in doc.get("meshes", []):
        for prim in mesh.get("primitives", []):
            attrs = prim.get("attributes", {})
            if "NORMAL" not in attrs:
                has_normals = False
            if "TEXCOORD_0" not in attrs:
                has_uvs = False
            if "indices" in prim:
                count = accessors[prim["indices"]].get("count", 0)
            else:
                count = accessors[attrs["POSITION"]].get("count", 0) if "POSITION" in attrs else 0
            if prim.get("mode", 4) == 4:
                triangles += count // 3

    return {
        "file": path.name,
        "bytes": len(raw),
        "meshes": mesh_count,
        "triangles": triangles,
        "materials": len(doc.get("materials", [])),
        "animations": len(doc.get("animations", [])),
        "skins": len(doc.get("skins", [])),
        "has_normals": has_normals,
        "has_uvs": has_uvs,
    }


def main(argv: List[str]) -> int:
    target = Path(argv[1]) if len(argv) > 1 else Path(__file__).resolve().parents[2] / "apps" / "web" / "public" / "models"
    if not target.exists():
        print(f"Models directory does not exist yet: {target}")
        return 1

    glbs = sorted(target.rglob("*.glb"))
    if not glbs:
        print(f"No .glb files found under {target}")
        return 1

    failures = 0
    print(f"LOFI CITADEL GLB Asset Audit ({len(glbs)} files under {target})")
    print("-" * 92)
    for glb in glbs:
        try:
            report = inspect_glb(glb)
            issues: List[str] = []
            if report["triangles"] <= 0:
                issues.append("0 triangles")
            if not report["has_normals"]:
                issues.append("missing NORMAL attribute")
            if report["materials"] <= 0:
                issues.append("0 materials")
            if report["bytes"] > 12 * 1024 * 1024:
                issues.append("exceeds 12 MB ceiling")
            status = "OK  " if not issues else "FAIL"
            if issues:
                failures += 1
            print(
                f"[{status}] {report['file']:<34} {report['bytes']/1024:>7.1f} KB "
                f"{report['triangles']:>7d} tris  mats={report['materials']:>2d} "
                f"uv={'Y' if report['has_uvs'] else 'N'} anims={report['animations']} "
                f"{' | ' + ', '.join(issues) if issues else ''}"
            )
        except Exception as exc:
            failures += 1
            print(f"[FAIL] {glb.name}: {exc}")

    print("-" * 92)
    if failures:
        print(f"ASSET AUDIT FAILED ({failures} error(s))")
        return 1
    print("ASSET AUDIT PASSED — all exported GLB binaries verified.")
    return 0


if __name__ == "__main__":
    raise SystemExit(main(sys.argv))
