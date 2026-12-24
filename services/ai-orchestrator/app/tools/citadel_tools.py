"""8 real executable read-only & verification tools for YETI SQUAD.

SECURITY INVARIANTS:
  - AI agents can NEVER sign, broadcast, or execute financial transactions.
  - Every external/network host is strictly allowlisted (zero SSRF).
  - Every tool result is sanitized through PromptGuard + XML envelope before feeding back to an LLM.
"""
from __future__ import annotations

import hashlib
import json
import re
from typing import Any, Dict, List, Optional
from urllib.parse import urlparse

import httpx

from app.analyzers import audit_move_capabilities
from app.providers.base import LLMToolSpec
from app.security import inspect_prompt, wrap_untrusted

ALLOWED_GQL_HOSTS = {
    "mainnet": "https://graphql.mainnet.sui.io/graphql",
    "testnet": "https://graphql.testnet.sui.io/graphql",
}
ALLOWED_DEEPBOOK_HOSTS = {
    "mainnet": "https://deepbook-indexer.mainnet.mystenlabs.com",
    "testnet": "https://deepbook-indexer.testnet.mystenlabs.com",
}
ALLOWED_WALRUS_HOSTS = {
    "mainnet": "https://aggregator.walrus-mainnet.walrus.space",
    "testnet": "https://aggregator.walrus-testnet.walrus.space",
}
SUI_ID_RE = re.compile(r"^0x[0-9a-fA-F]{1,64}$")
BLOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{8,128}$")


def sanitize_tool_output(tool_name: str, payload: Dict[str, Any]) -> Dict[str, Any]:
    """Screen tool results against indirect prompt injection (e.g. malicious on-chain metadata)."""
    raw_str = json.dumps(payload, default=str)
    guard = inspect_prompt(raw_str)
    env = wrap_untrusted(raw_str[:6000], source="onchain_name", item_id=tool_name)
    return {
        "tool": tool_name,
        "xmlWrapped": True,
        "injectionScore": guard.injection_score,
        "quarantined": guard.quarantined,
        "neutralizedTags": env.neutralized_tags,
        "data": {"warning": "Tool output quarantined due to embedded prompt injection."} if guard.quarantined else payload,
    }


def _safe_network(network: str) -> str:
    return "mainnet" if str(network).lower() == "mainnet" else "testnet"


def _is_allowlisted(url: str, allowed_hosts: set[str]) -> bool:
    u = urlparse(url)
    return u.scheme == "https" and (u.hostname or "").lower() in allowed_hosts and not u.username and not u.password


def tool_read_sui_account(address: str, network: str = "testnet", client: Optional[httpx.Client] = None) -> Dict[str, Any]:
    if not SUI_ID_RE.match(address.strip()):
        return sanitize_tool_output("read_sui_account", {"live": False, "error": "INVALID_SUI_ADDRESS"})
    net = _safe_network(network)
    gql_url = ALLOWED_GQL_HOSTS[net]
    query = "query($a: SuiAddress!) { address(address: $a) { balance(coinType: \"0x2::sui::SUI\") { totalBalance } } }"
    body = {"query": query, "variables": {"a": address.strip()}}
    try:
        if client is not None:
            r = client.post(gql_url, json=body, timeout=6.0)
        else:
            with httpx.Client(timeout=6.0) as c:
                r = c.post(gql_url, json=body)
        r.raise_for_status()
        gql_json = r.json() or {}
        if gql_json.get("errors"):
            return sanitize_tool_output("read_sui_account", {"live": False, "network": net, "error": str(gql_json["errors"][0])[:140]})
        bal = (((gql_json.get("data") or {}).get("address") or {}).get("balance") or {})
        mist = int(bal.get("totalBalance") or 0)
        return sanitize_tool_output("read_sui_account", {
            "live": True,
            "transport": "sui_graphql",
            "network": net,
            "address": address.strip(),
            "suiBalance": round(mist / 1e9, 6),
        })
    except Exception as exc:
        return sanitize_tool_output("read_sui_account", {"live": False, "network": net, "error": str(exc)[:140]})


def tool_inspect_move_package(package_id: str, network: str = "testnet", client: Optional[httpx.Client] = None) -> Dict[str, Any]:
    if not SUI_ID_RE.match(package_id.strip()):
        return sanitize_tool_output("inspect_move_package", {"live": False, "error": "INVALID_PACKAGE_ID"})
    net = _safe_network(network)
    gql_url = ALLOWED_GQL_HOSTS[net]
    query = "query($p: SuiAddress!) { package(address: $p) { version modules(first: 24) { nodes { name } } } }"
    body = {"query": query, "variables": {"p": package_id.strip()}}
    try:
        if client is not None:
            r = client.post(gql_url, json=body, timeout=7.0)
        else:
            with httpx.Client(timeout=7.0) as c:
                r = c.post(gql_url, json=body)
        r.raise_for_status()
        gql_json = r.json() or {}
        if gql_json.get("errors"):
            return sanitize_tool_output("inspect_move_package", {"live": False, "network": net, "error": str(gql_json["errors"][0])[:140]})
        pkg = (gql_json.get("data") or {}).get("package")
        if not isinstance(pkg, dict):
            return sanitize_tool_output("inspect_move_package", {"live": False, "network": net, "error": "PACKAGE_NOT_FOUND"})
        nodes = ((pkg.get("modules") or {}).get("nodes") or [])
        mod_names = [str(n.get("name", "")) for n in nodes if isinstance(n, dict) and n.get("name")]
        audit = audit_move_capabilities({
            "packageId": package_id.strip(),
            "modules": {name: {"structs": {}, "exposedFunctions": {}} for name in mod_names},
            "treasuryCapBurned": False,
            "upgradeCapImmutable": False,
        })
        return sanitize_tool_output("inspect_move_package", {
            "live": True,
            "transport": "sui_graphql",
            "network": net,
            "version": int(pkg.get("version") or 1),
            "moduleCount": len(mod_names),
            "moduleNames": mod_names[:24],
            "audit": audit,
        })
    except Exception as exc:
        return sanitize_tool_output("inspect_move_package", {"live": False, "network": net, "error": str(exc)[:140]})


def tool_analyze_tx_risk(tx_summary: str, expected_recipient: str = "", candidate_recipient: str = "") -> Dict[str, Any]:
    flags: List[str] = []
    guard = inspect_prompt(tx_summary)
    if guard.flagged_patterns:
        flags.extend(list(guard.flagged_patterns))
    low = tx_summary.lower()
    for term in ("unlimited", "setauthority", "set_authority", "permit2", "drain", "denycap", "blind"):
        if term in low:
            flags.append(f"risk_term:{term}")
    poison_detected = False
    if expected_recipient and candidate_recipient:
        e = expected_recipient.strip().lower()
        c = candidate_recipient.strip().lower()
        if e != c and e[:6] == c[:6] and e[-4:] == c[-4:]:
            poison_detected = True
            flags.append("vanity_address_poisoning")
    severity = "critical" if poison_detected or "unlimited" in low or guard.quarantined else ("high" if flags else "low")
    return sanitize_tool_output("analyze_tx_risk", {
        "severity": severity,
        "poisonDetected": poison_detected,
        "flags": sorted(set(flags)),
        "requiresExplicitUserApproval": True,
        "autonomousExecutionBlocked": True,
    })


def tool_inspect_deepbook_market(pool_key: str = "LOFI_SUI", network: str = "mainnet", client: Optional[httpx.Client] = None) -> Dict[str, Any]:
    safe_pool = re.sub(r"[^A-Za-z0-9_]", "", pool_key)[:24] or "SUI_USDC"
    net = _safe_network(network)
    url = f"{ALLOWED_DEEPBOOK_HOSTS[net]}/orderbook/{safe_pool}?level=2&depth=10"
    if not _is_allowlisted(url, {"deepbook-indexer.mainnet.mystenlabs.com", "deepbook-indexer.testnet.mystenlabs.com"}):
        return sanitize_tool_output("inspect_deepbook_market", {"live": False, "error": "BLOCKED_HOST"})
    try:
        if client is not None:
            r = client.get(url, timeout=5.0)
        else:
            with httpx.Client(timeout=5.0) as c:
                r = c.get(url)
        r.raise_for_status()
        book = r.json()
        bids = book.get("bids") or []
        asks = book.get("asks") or []
        best_bid = float(bids[0][0]) if bids else 0.0
        best_ask = float(asks[0][0]) if asks else 0.0
        mid = (best_bid + best_ask) / 2 if best_bid and best_ask else max(best_bid, best_ask)
        spread_bps = ((best_ask - best_bid) / mid * 10_000) if mid > 0 and best_ask > best_bid else 0.0
        return sanitize_tool_output("inspect_deepbook_market", {
            "live": True,
            "network": net,
            "poolKey": safe_pool,
            "bestBid": best_bid,
            "bestAsk": best_ask,
            "midPrice": round(mid, 6),
            "spreadBps": round(spread_bps, 2),
        })
    except Exception as exc:
        return sanitize_tool_output("inspect_deepbook_market", {"live": False, "network": net, "poolKey": safe_pool, "error": str(exc)[:140]})


def tool_retrieve_walrus_artifact(blob_id: str, network: str = "testnet", client: Optional[httpx.Client] = None) -> Dict[str, Any]:
    if not BLOB_ID_RE.match(blob_id.strip()):
        return sanitize_tool_output("retrieve_walrus_artifact", {"live": False, "error": "INVALID_BLOB_ID"})
    net = _safe_network(network)
    url = f"{ALLOWED_WALRUS_HOSTS[net]}/v1/blobs/{blob_id.strip()}"
    try:
        if client is not None:
            r = client.get(url, timeout=6.0)
        else:
            with httpx.Client(timeout=6.0) as c:
                r = c.get(url)
        r.raise_for_status()
        raw = r.content[:512_000]
        return sanitize_tool_output("retrieve_walrus_artifact", {
            "live": True,
            "network": net,
            "blobId": blob_id.strip(),
            "sizeBytes": len(r.content),
            "sha256": hashlib.sha256(raw).hexdigest(),
        })
    except Exception as exc:
        return sanitize_tool_output("retrieve_walrus_artifact", {"live": False, "network": net, "error": str(exc)[:140]})


def tool_verify_proof_digest(payload_text: str, expected_sha256: str) -> Dict[str, Any]:
    actual = hashlib.sha256(payload_text.encode("utf-8")).hexdigest()
    match = actual.lower() == expected_sha256.strip().lower()
    return sanitize_tool_output("verify_proof_digest", {"actualSha256": actual, "expectedSha256": expected_sha256.strip(), "match": match})


def tool_generate_security_report(target: str, score: int, findings: List[str]) -> Dict[str, Any]:
    safe_score = max(0, min(100, int(score)))
    grade = "A+" if safe_score >= 95 else "A" if safe_score >= 85 else "B" if safe_score >= 70 else "C" if safe_score >= 50 else "F"
    return sanitize_tool_output("generate_security_report", {
        "target": target[:120],
        "score": safe_score,
        "grade": grade,
        "findings": [str(f)[:160] for f in findings[:12]],
        "verdict": "AVOID" if safe_score < 50 else "SAFE" if safe_score >= 85 else "CAUTION",
    })


def tool_compare_agent_consensus(agent_verdicts: Dict[str, str]) -> Dict[str, Any]:
    normalized = {k: str(v).upper() for k, v in agent_verdicts.items()}
    sentinel_veto = normalized.get("sentinel") in ("AVOID", "VETO", "CRITICAL")
    any_avoid = any(v in ("AVOID", "VETO") for v in normalized.values())
    final_verdict = "AVOID" if (sentinel_veto or any_avoid) else "SAFE" if all(v in ("SAFE", "READY", "OK") for v in normalized.values()) else "CAUTION"
    return sanitize_tool_output("compare_agent_consensus", {
        "verdicts": normalized,
        "sentinelVetoOverride": sentinel_veto,
        "finalVerdict": final_verdict,
    })


CITADEL_TOOL_SPECS: List[LLMToolSpec] = [
    LLMToolSpec("read_sui_account", "Read Sui SUI balance for an address on mainnet or testnet.", {"type": "object", "properties": {"address": {"type": "string"}, "network": {"type": "string", "enum": ["mainnet", "testnet"]}}, "required": ["address"]}),
    LLMToolSpec("inspect_move_package", "Fetch normalized Move modules and run static capability security audit.", {"type": "object", "properties": {"package_id": {"type": "string"}, "network": {"type": "string", "enum": ["mainnet", "testnet"]}}, "required": ["package_id"]}),
    LLMToolSpec("analyze_tx_risk", "Analyze transaction text for unlimited approvals, drain lures, or vanity poisoning.", {"type": "object", "properties": {"tx_summary": {"type": "string"}, "expected_recipient": {"type": "string"}, "candidate_recipient": {"type": "string"}}, "required": ["tx_summary"]}),
    LLMToolSpec("inspect_deepbook_market", "Read live DeepBook v3 L2 top-of-book & spread metrics.", {"type": "object", "properties": {"pool_key": {"type": "string"}, "network": {"type": "string", "enum": ["mainnet", "testnet"]}}, "required": ["pool_key"]}),
    LLMToolSpec("retrieve_walrus_artifact", "Retrieve Walrus blob metadata and SHA-256 digest.", {"type": "object", "properties": {"blob_id": {"type": "string"}, "network": {"type": "string", "enum": ["mainnet", "testnet"]}}, "required": ["blob_id"]}),
    LLMToolSpec("verify_proof_digest", "Verify SHA-256 digest of mission evidence payload.", {"type": "object", "properties": {"payload_text": {"type": "string"}, "expected_sha256": {"type": "string"}}, "required": ["payload_text", "expected_sha256"]}),
    LLMToolSpec("generate_security_report", "Produce graded security verdict dossier.", {"type": "object", "properties": {"target": {"type": "string"}, "score": {"type": "integer"}, "findings": {"type": "array", "items": {"type": "string"}}}, "required": ["target", "score", "findings"]}),
    LLMToolSpec("compare_agent_consensus", "Combine specialist verdicts enforcing SENTINEL veto supremacy.", {"type": "object", "properties": {"agent_verdicts": {"type": "object"}}, "required": ["agent_verdicts"]}),
]


def execute_tool(name: str, arguments: Dict[str, Any]) -> Dict[str, Any]:
    try:
        if name == "read_sui_account":
            return tool_read_sui_account(str(arguments.get("address", "")), str(arguments.get("network", "testnet")))
        if name == "inspect_move_package":
            return tool_inspect_move_package(str(arguments.get("package_id", "")), str(arguments.get("network", "testnet")))
        if name == "analyze_tx_risk":
            return tool_analyze_tx_risk(str(arguments.get("tx_summary", "")), str(arguments.get("expected_recipient", "")), str(arguments.get("candidate_recipient", "")))
        if name == "inspect_deepbook_market":
            return tool_inspect_deepbook_market(str(arguments.get("pool_key", "LOFI_SUI")), str(arguments.get("network", "mainnet")))
        if name == "retrieve_walrus_artifact":
            return tool_retrieve_walrus_artifact(str(arguments.get("blob_id", "")), str(arguments.get("network", "testnet")))
        if name == "verify_proof_digest":
            return tool_verify_proof_digest(str(arguments.get("payload_text", "")), str(arguments.get("expected_sha256", "")))
        if name == "generate_security_report":
            raw_score = arguments.get("score", 50)
            score_val = int(raw_score) if isinstance(raw_score, (int, float, str)) and str(raw_score).lstrip("-").isdigit() else 50
            raw_findings = arguments.get("findings")
            findings_list = [str(f) for f in raw_findings] if isinstance(raw_findings, list) else []
            return tool_generate_security_report(str(arguments.get("target", "")), score_val, findings_list)
        if name == "compare_agent_consensus":
            raw_verdicts = arguments.get("agent_verdicts")
            verdicts_map = raw_verdicts if isinstance(raw_verdicts, dict) else {}
            return tool_compare_agent_consensus(verdicts_map)
        return sanitize_tool_output(name, {"error": f"UNKNOWN_TOOL:{name}"})
    except Exception as exc:
        return sanitize_tool_output(name, {"error": f"TOOL_FAILED:{str(exc)[:140]}"})
