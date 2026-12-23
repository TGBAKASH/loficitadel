"""Static Move bytecode capability scoring rules (zero arbitrary RPC URLs)."""
from __future__ import annotations

from typing import Any, Dict, List


CAP_WEIGHTS: Dict[str, tuple[str, int]] = {
    "TreasuryCap": ("high", 28),
    "DenyCap": ("critical", 30),
    "UpgradeCap": ("medium", 14),
    "AdminCap": ("medium", 10),
    "MintCap": ("high", 24),
    "Publisher": ("info", 2),
}


def _grade(score: int) -> str:
    if score >= 95:
        return "A+"
    if score >= 85:
        return "A"
    if score >= 70:
        return "B"
    if score >= 55:
        return "C"
    if score >= 40:
        return "D"
    return "F"


def audit_move_capabilities(payload: Dict[str, Any]) -> Dict[str, Any]:
    package_id = str(payload.get("packageId", "0x0"))
    modules: Dict[str, Any] = payload.get("modules") or {}
    treasury_burned = bool(payload.get("treasuryCapBurned", False))
    upgrade_immutable = bool(payload.get("upgradeCapImmutable", False))

    score = 100
    findings: List[Dict[str, Any]] = []
    deny_cap = False
    admin_count = 0
    priv_entries = 0

    for mod_name, mod_body in modules.items():
        if not isinstance(mod_body, dict):
            continue
        structs = mod_body.get("structs") or {}
        for s_name in structs.keys():
            for needle, (severity, penalty) in CAP_WEIGHTS.items():
                if needle in s_name:
                    mitigated = (
                        (needle == "TreasuryCap" and treasury_burned)
                        or (needle == "UpgradeCap" and upgrade_immutable)
                    )
                    if needle == "DenyCap":
                        deny_cap = True
                    if needle == "AdminCap":
                        admin_count += 1
                    if not mitigated:
                        score -= penalty
                    findings.append({
                        "module": mod_name,
                        "capability": s_name,
                        "kind": needle,
                        "severity": "safe" if mitigated else severity,
                        "penalty": 0 if mitigated else penalty,
                        "mitigated": mitigated,
                    })
                    break
        exposed = mod_body.get("exposedFunctions") or {}
        for fn_name, fn_meta in exposed.items():
            if isinstance(fn_meta, dict) and fn_meta.get("isEntry"):
                lower = fn_name.lower()
                if any(tok in lower for tok in ("mint", "freeze", "deny", "pause", "upgrade", "withdraw")):
                    priv_entries += 1

    if priv_entries > 4:
        score -= min(18, (priv_entries - 4) * 3)
    score = max(0, min(100, score))
    grade = _grade(score)

    return {
        "packageId": package_id,
        "overallScore": score,
        "grade": grade,
        "treasuryCapBurned": treasury_burned,
        "denyCapPresent": deny_cap,
        "upgradeCapImmutable": upgrade_immutable,
        "adminCapCount": admin_count,
        "privilegedEntryCount": priv_entries,
        "totalModules": len(modules),
        "findings": findings,
        "summarySimple": (
            f"Safety grade {grade} ({score}/100): "
            + ("No active freeze or mint risk detected." if score >= 85 else "Review privileged capabilities before signing.")
        ),
        "summaryPro": f"modules={len(modules)} findings={len(findings)} denyCap={deny_cap} privEntries={priv_entries} score={score}",
    }
