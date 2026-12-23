"""Structural Move capability diff auditor comparing v1 vs v2 audits."""
from __future__ import annotations

from typing import Any, Dict


def diff_move_audits(before: Dict[str, Any], after: Dict[str, Any]) -> Dict[str, Any]:
    before_caps = {f"{f['module']}::{f['capability']}" for f in before.get("findings", [])}
    after_caps = {f"{f['module']}::{f['capability']}" for f in after.get("findings", [])}
    score_delta = int(after.get("overallScore", 0)) - int(before.get("overallScore", 0))
    added = sorted(after_caps - before_caps)
    removed = sorted(before_caps - after_caps)
    return {
        "scoreDelta": score_delta,
        "addedCapabilities": added,
        "removedCapabilities": removed,
        "regressionDetected": score_delta < 0 or any("DenyCap" in c or "MintCap" in c for c in added),
    }
