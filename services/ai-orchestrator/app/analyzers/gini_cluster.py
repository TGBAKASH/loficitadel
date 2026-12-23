"""Holder concentration math (Gini coefficient, HHI, shared-funder clusters)."""
from __future__ import annotations

from collections import defaultdict
from typing import Any, Dict, List


def compute_gini(balances: List[float]) -> float:
    clean = sorted(b for b in balances if b > 0)
    n = len(clean)
    if n == 0:
        return 0.0
    total = sum(clean)
    if total <= 0:
        return 0.0
    weighted = sum((idx + 1) * val for idx, val in enumerate(clean))
    return max(0.0, min(1.0, (2.0 * weighted) / (n * total) - (n + 1.0) / n))


def compute_hhi(balances: List[float]) -> float:
    clean = [b for b in balances if b > 0]
    total = sum(clean)
    if total <= 0:
        return 0.0
    return max(0.0, min(10000.0, sum(((b / total) * 100.0) ** 2 for b in clean)))


def compute_holder_clusters(coin_type: str, holders: List[Dict[str, Any]]) -> Dict[str, Any]:
    balances = [float(h.get("balance", 0.0)) for h in holders]
    total = sum(b for b in balances if b > 0) or 1.0
    sorted_desc = sorted((b for b in balances if b > 0), reverse=True)
    top10_pct = (sum(sorted_desc[:10]) / total) * 100.0

    groups: Dict[str, List[Dict[str, Any]]] = defaultdict(list)
    for h in holders:
        key = str(h.get("funder") or str(h.get("address", ""))[:10])
        groups[key].append(h)

    clusters = []
    for idx, (funder, members) in enumerate(groups.items(), start=1):
        share = (sum(float(m.get("balance", 0.0)) for m in members) / total) * 100.0
        clusters.append({
            "clusterId": f"cluster-{idx}",
            "sharedFunder": funder,
            "memberCount": len(members),
            "combinedSharePct": round(share, 2),
            "suspicious": len(members) >= 3 and share >= 8.0,
            "addresses": [str(m.get("address", "")) for m in members],
        })

    return {
        "coinType": coin_type,
        "totalHoldersSampled": len(holders),
        "giniCoefficient": round(compute_gini(balances), 4),
        "hhiIndex": round(compute_hhi(balances), 1),
        "top10SharePct": round(min(100.0, top10_pct), 2),
        "clusters": clusters,
    }
