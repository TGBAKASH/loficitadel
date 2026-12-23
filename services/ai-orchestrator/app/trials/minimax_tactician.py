"""Adaptive 3-tier elemental Yeti tactician (Cryo, Gale, Tectonic, Aurora)."""
from __future__ import annotations

from typing import Dict, List


STANCES = ("Cryo", "Gale", "Tectonic", "Aurora")
# Win matrix: +1 player wins, 0 draw, -1 opponent wins
PAYOFF: Dict[str, Dict[str, int]] = {
    "Cryo": {"Cryo": 0, "Gale": 1, "Tectonic": 1, "Aurora": -1},
    "Gale": {"Cryo": -1, "Gale": 0, "Tectonic": 1, "Aurora": -1},
    "Tectonic": {"Cryo": -1, "Gale": -1, "Tectonic": 0, "Aurora": 1},
    "Aurora": {"Cryo": 1, "Gale": 1, "Tectonic": -1, "Aurora": 0},
}


def predict_distribution(history: List[str]) -> Dict[str, float]:
    counts = {s: 1.0 for s in STANCES}
    for idx, move in enumerate(history[-8:]):
        if move in counts:
            # Recency weighting
            counts[move] += 0.65 + idx * 0.18
    total = sum(counts.values())
    return {s: round(counts[s] / total, 4) for s in STANCES}


def choose_ai_move(
    difficulty: str,
    player_history: List[str],
    seed: int = 42,
    boss_bias: str | None = None,
) -> Dict[str, object]:
    dist = predict_distribution(player_history)
    ev: Dict[str, float] = {}
    for stance in STANCES:
        bias_bonus = 0.08 if boss_bias and stance == boss_bias else 0.0
        ev[stance] = sum(PAYOFF[stance][opp] * prob for opp, prob in dist.items()) + bias_bonus

    ranked = sorted(STANCES, key=lambda s: ev[s], reverse=True)
    if difficulty in ("initiate", "scout"):
        pick = boss_bias if (boss_bias in STANCES and (seed + len(player_history)) % 2 == 0) else STANCES[(seed + len(player_history)) % len(STANCES)]
        rationale = f"Scout sparring highlights elemental matchups ({pick} favored)."
    elif difficulty == "tactician":
        pick = ranked[0] if (seed + len(player_history)) % 4 != 0 else ranked[1]
        rationale = f"Tactician counter-weights predicted player tendency with {pick} (EV={ev[pick]:+.2f})."
    else:
        pick = ranked[0]
        rationale = f"Grandmaster maximizes expected payoff via recency-weighted minimax (EV={ev[pick]:+.2f})."

    return {
        "difficulty": difficulty,
        "stance": pick,
        "expectedValues": {k: round(v, 4) for k, v in ev.items()},
        "predictedPlayerDistribution": dist,
        "rationale": rationale,
    }


def coach_player(player_history: List[str], opponent_history: List[str], round_num: int) -> Dict[str, object]:
    opp_dist = predict_distribution(opponent_history)
    best = max(
        STANCES,
        key=lambda s: sum(PAYOFF[s][opp] * prob for opp, prob in opp_dist.items()),
    )
    confidence = round(max(0.35, min(0.92, sum(max(0, PAYOFF[best][o]) * opp_dist[o] for o in STANCES) + 0.25)), 2)
    return {
        "round": round_num,
        "recommendedStance": best,
        "confidence": confidence,
        "simpleTip": f"Round {round_num}: try {best} — it beats the opponent's most likely habits.",
        "quantRationale": f"Best response against posterior {opp_dist} across {len(opponent_history)} observed turns.",
        "opponentDistribution": opp_dist,
    }
