"""Heuristic spam/phishing NFT & Cyrillic/Greek homoglyph ticker classifier."""
from __future__ import annotations

import re
from typing import Any, Dict, List


HOMOGLYPH_RE = re.compile(r"[\u0400-\u04FF\u0370-\u03FF]")
TRUSTED_TICKERS_RE = re.compile(r"(lofi|sui|usdc|deep|yeti)", re.IGNORECASE)
PHISHING_RE = re.compile(
    r"(claim[\s\-_]*airdrop|free[\s\-_]*sui|bonus[\s\-_]*voucher|visit\s+https?://|connect\s+to\s+claim)",
    re.IGNORECASE,
)


def classify_spam_item(item: Dict[str, Any]) -> Dict[str, Any]:
    name = str(item.get("displayName", ""))
    desc = str(item.get("description", ""))
    liq = float(item.get("liquidityUsd", 100.0))
    combined = f"{name} {desc}"
    reasons: List[str] = []
    classification = "legitimate"
    confidence = 0.08

    if HOMOGLYPH_RE.search(name) and TRUSTED_TICKERS_RE.search(combined):
        classification = "homoglyph_spam"
        confidence = 0.96
        reasons.append("Mixed Cyrillic/Greek confusable characters impersonating a trusted Sui ticker.")
    if PHISHING_RE.search(combined):
        classification = "phishing_url"
        confidence = max(confidence, 0.93)
        reasons.append("Contains phishing lure or unsolicited claim wording.")
    if liq < 1.0 and classification == "legitimate":
        classification = "zero_liquidity"
        confidence = 0.72
        reasons.append("Sub-$1 DEX liquidity indicates unsolicited dust/bait.")

    return {
        "objectId": str(item.get("objectId", "0x0")),
        "displayName": name,
        "classification": classification,
        "confidence": confidence,
        "reasons": reasons,
        "safeToBurnOrHide": classification != "legitimate",
    }
