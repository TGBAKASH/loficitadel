"""Walrus DAG reasoning trace packager (canonical sorted JSON + SHA-256 digest)."""
from __future__ import annotations

import hashlib
import json
import time
from typing import Any, Dict, List


def package_reasoning_dag(persona: str, steps: List[Dict[str, Any]]) -> Dict[str, Any]:
    now_ms = int(time.time() * 1000)
    normalized: List[Dict[str, Any]] = []
    prev_id = None
    for idx, step in enumerate(steps):
        node_id = f"trace_{idx + 1}"
        normalized.append({
            "id": node_id,
            "parentId": prev_id,
            "persona": persona,
            "stepKind": step.get("stepKind", "synthesize"),
            "label": step.get("label", f"Step {idx + 1}"),
            "detail": step.get("detail", ""),
            "durationMs": float(step.get("durationMs", 1.2)),
            "timestampMs": now_ms + idx,
        })
        prev_id = node_id

    canonical = json.dumps({"version": 1, "persona": persona, "nodes": normalized}, sort_keys=True)
    digest = hashlib.sha256(canonical.encode("utf-8")).hexdigest()
    return {
        "nodes": normalized,
        "dagSha256": digest,
        "walrusPayloadJson": canonical,
    }
