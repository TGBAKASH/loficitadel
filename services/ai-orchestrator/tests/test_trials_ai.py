from app.trials import PAYOFF, STANCES, choose_ai_move, coach_player


def test_payoff_matrix_antisymmetric():
    for a in STANCES:
        for b in STANCES:
            assert PAYOFF[a][b] == -PAYOFF[b][a]


def test_all_difficulties_return_valid_stance():
    for tier in ("initiate", "tactician", "grandmaster"):
        move = choose_ai_move(tier, ["Cryo", "Cryo", "Gale"], seed=7)
        assert move["stance"] in STANCES
        total = sum(move["predictedPlayerDistribution"].values())
        assert abs(total - 1.0) < 0.01


def test_coach_recommends_counter():
    tip = coach_player(["Cryo"], ["Tectonic", "Tectonic", "Tectonic"], round_num=4)
    assert tip["recommendedStance"] in ("Cryo", "Gale")
    assert 0.35 <= tip["confidence"] <= 0.92
