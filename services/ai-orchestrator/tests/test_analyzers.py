from app.analyzers import audit_move_capabilities, classify_spam_item, compute_holder_clusters, diff_move_audits


def test_move_auditor_burned_treasury_scores_high():
    res = audit_move_capabilities({
        "packageId": "0xf22da9a24ad027cccb5f2d496cbe91de953d363513db08a3a734d361c7c17503",
        "treasuryCapBurned": True,
        "upgradeCapImmutable": True,
        "modules": {"LOFI": {"structs": {"TreasuryCap": {}}}},
    })
    assert res["overallScore"] == 100
    assert res["grade"] == "A+"


def test_move_auditor_flags_unmitigated_deny_cap():
    res = audit_move_capabilities({
        "packageId": "0x1234",
        "modules": {"bad": {"structs": {"DenyCapV2": {}, "MintCap": {}}}},
    })
    assert res["denyCapPresent"] is True
    assert res["overallScore"] <= 50


def test_gini_and_shared_funder_cluster():
    holders = [
        {"address": "0x1", "balance": 50, "funder": "0xF"},
        {"address": "0x2", "balance": 20, "funder": "0xF"},
        {"address": "0x3", "balance": 20, "funder": "0xF"},
        {"address": "0x4", "balance": 10, "funder": "0xG"},
    ]
    report = compute_holder_clusters("0x2::sui::SUI", holders)
    assert 0.0 <= report["giniCoefficient"] <= 1.0
    assert any(c["suspicious"] for c in report["clusters"])


def test_cyrillic_homoglyph_spam_detection():
    # Uses Cyrillic 'О' (\u041e) masquerading as Latin 'O' in LOFI
    res = classify_spam_item({"objectId": "0x9", "displayName": "L\u041eFI Reward", "description": "Claim airdrop"})
    assert res["classification"] in ("homoglyph_spam", "phishing_url")
    assert res["safeToBurnOrHide"] is True


def test_diff_auditor_detects_regression():
    before = {"overallScore": 100, "findings": []}
    after = {"overallScore": 70, "findings": [{"module": "c", "capability": "DenyCap"}]}
    diff = diff_move_audits(before, after)
    assert diff["regressionDetected"] is True
    assert diff["scoreDelta"] == -30
