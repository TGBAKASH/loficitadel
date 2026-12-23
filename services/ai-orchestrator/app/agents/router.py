"""4-persona deterministic Citadel AI Copilot planner."""
from __future__ import annotations

import uuid
from typing import Any, Dict, List

from app.security import inspect_prompt, wrap_untrusted
from app.traces import package_reasoning_dag


PERSONAS = ("auditor", "strategist", "chronicler", "creative_director")


def run_copilot_chat(
    persona: str,
    mode: str,
    message: str,
    context: Dict[str, Any] | None = None,
) -> Dict[str, Any]:
    safe_persona = persona if persona in PERSONAS else "auditor"
    safe_mode = "pro" if mode == "pro" else "simple"
    env = wrap_untrusted(message, source="user_query", item_id="chat")
    guard = inspect_prompt(message)
    warnings: List[str] = []
    tool_calls: List[Dict[str, Any]] = []
    dry_run_required = False

    if guard.quarantined or guard.injection_score >= 0.55:
        warnings.append(
            f"Input quarantined by PromptGuard (score={guard.injection_score:.2f}, rules={', '.join(guard.flagged_patterns)})."
        )
        dag = package_reasoning_dag(safe_persona, [
            {"stepKind": "ingest", "label": "Envelope Wrap", "detail": f"Wrapped {len(message)} chars inside XML untrusted envelope."},
            {"stepKind": "sanitize", "label": "PromptGuard Quarantine", "detail": f"Blocked unsafe instruction score={guard.injection_score:.2f}."},
        ])
        return {
            "responseId": f"resp_{uuid.uuid4().hex[:12]}",
            "persona": safe_persona,
            "mode": safe_mode,
            "answer": (
                "I quarantined that instruction because it looked like an unsafe override, key request, or blind transfer command. "
                "Lofi Citadel never skips dry-run simulations or exposes private keys."
            ),
            "toolCalls": [],
            "trace": dag["nodes"],
            "dryRunRequired": False,
            "traceBlobReadyJson": dag["walrusPayloadJson"],
            "warnings": warnings,
        }

    lower = env.sanitized_content.lower()
    if safe_persona == "auditor":
        tool_calls.append({
            "id": f"tc_{uuid.uuid4().hex[:8]}",
            "tool": "audit_package",
            "arguments": {"target": "0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503"},
            "requiresDryRunGate": False,
        })
        answer = (
            "As Yeti Shield Auditor: $LOFI has a fixed 1B supply with its TreasuryCap permanently burned and zero DenyCap freeze risk — grade A+ (100/100). "
            "Always run the Balance-Diff Firewall before signing any unknown Move contract."
            if safe_mode == "simple"
            else "Auditor verdict: LOFI::LOFI pkg 0xf22d…7503 scores 100/100 (A+). TreasuryCap burned, DenyCap absent, UpgradeCap immutable. Recommend anchoring full normalized ABI diff to Walrus."
        )
    elif safe_persona == "strategist":
        wants_swap = any(k in lower for k in ("swap", "dust", "forge", "trade", "buy", "sell", "route"))
        if wants_swap:
            dry_run_required = True
            tool_calls.append({
                "id": f"tc_{uuid.uuid4().hex[:8]}",
                "tool": "build_dust_forge_dry_run",
                "arguments": {"poolKey": "LOFI_SUI", "waterSplitBps": 200},
                "requiresDryRunGate": True,
            })
        else:
            tool_calls.append({
                "id": f"tc_{uuid.uuid4().hex[:8]}",
                "tool": "quote_deepbook_route",
                "arguments": {"poolKey": "LOFI_SUI", "size": 10000},
                "requiresDryRunGate": False,
            })
        answer = (
            "DeepBook v3 currently shows the tightest spread and lowest fee (5 bps) for $LOFI/SUI. "
            "You can sweep small dust coins into $LOFI with a 2% clean-water split — preview the exact balance diff first before signing."
            if safe_mode == "simple"
            else "Strategist quote: DeepBook v3 CLOB fee=5bps vs Cetus=25bps, Bluefin=15bps. DustForge dry-run blueprint enforces impact_split_bps ∈ [100,500] and min_routed_floor slippage assertion."
        )
    elif safe_persona == "chronicler":
        tool_calls.append({
            "id": f"tc_{uuid.uuid4().hex[:8]}",
            "tool": "query_foundation_impact",
            "arguments": {"siteId": (context or {}).get("siteId", "pk-thar")},
            "requiresDryRunGate": False,
        })
        answer = (
            "Lofi Foundation has raised $230K+ and brought clean water to 25,000+ people across 12 wells in Pakistan, Nigeria, Ghana, Niger, and Puerto Rico — including 6 solar facilities delivering 65,000 L/day."
            if safe_mode == "simple"
            else "Chronicler telemetry: treasury 0xb1a9…69c supports 6 solar facilities (65,000 L/day; pk-thar hub 38,000 L/day serving 11,400 residents). Certificates bind directly to Walrus blobs via water_steward::steward_badge."
        )
    else:
        tool_calls.append({
            "id": f"tc_{uuid.uuid4().hex[:8]}",
            "tool": "generate_flurry_brief",
            "arguments": {"stage": "GlacierPeak", "lensMm": "50"},
            "requiresDryRunGate": False,
        })
        answer = (
            "Flurry Studio preset ready: GlacierPeak stage, 50mm portrait lens, icy cobalt rim light, celebrate_water pose with live Foundation water-liters telemetry overlay. Export as crisp 4K PNG or WebM turntable!"
            if safe_mode == "simple"
            else "Creative brief: stage=GlacierPeak, fov~39.6deg (50mm equiv), key=5200K/2.6, rim=8500K/1.8, bounce=2800K/0.45, DOF=f/2.8, overlay=water_liters+lofi_spot."
        )

    steps = [
        {"stepKind": "ingest", "label": "Ingest & XML Wrap", "detail": f"sha256={env.sha256[:12]} neutralized_tags={env.neutralized_tags}"},
        {"stepKind": "sanitize", "label": "PromptGuard Check", "detail": f"score={guard.injection_score:.2f} safe"},
        {"stepKind": "tool_call", "label": f"Plan {tool_calls[0]['tool']}", "detail": f"dryRunGate={dry_run_required}"},
        {"stepKind": "synthesize", "label": f"{safe_persona} Response", "detail": f"mode={safe_mode}"},
    ]
    if dry_run_required:
        steps.append({"stepKind": "dry_run_gate", "label": "Dry-Run Firewall Gate", "detail": "Requires user wallet simulation approval."})

    dag = package_reasoning_dag(safe_persona, steps)
    return {
        "responseId": f"resp_{uuid.uuid4().hex[:12]}",
        "persona": safe_persona,
        "mode": safe_mode,
        "answer": answer,
        "toolCalls": tool_calls,
        "trace": dag["nodes"],
        "dryRunRequired": dry_run_required,
        "traceBlobReadyJson": dag["walrusPayloadJson"],
        "warnings": warnings,
    }
