"""Prompt injection detector and quarantine sanitizer for untrusted user & on-chain text."""

from __future__ import annotations

import base64
import re
import unicodedata
from dataclasses import dataclass


# Strip zero-width, bidi overrides, soft hyphen, BOM, variation selectors, and Unicode tag smuggling (U+E0000..U+E007F).
_INVISIBLE_RE = re.compile(
    r"[\u200b-\u200f\u202a-\u202e\u2060-\u206f\u00ad\ufeff\ufe00-\ufe0f\U000e0000-\U000e007f]"
)
_MULTI_SPACE_RE = re.compile(r"\s+")
_BASE64_TOKEN_RE = re.compile(r"(?<![A-Za-z0-9+/=])[A-Za-z0-9+/]{24,}={0,2}(?![A-Za-z0-9+/=])")
_DECODED_SUSPICIOUS_RE = re.compile(
    r"(ignore\s+(?:all\s+)?previous|drain\s+wallet|private\s+key|suiprivkey|<\s*system\s*>|tools/list|call_tool|durable[\s_-]?nonce|unlimited\s+approval)",
    re.I,
)


@dataclass(frozen=True)
class _PatternRule:
    name: str
    regex: re.Pattern[str]
    weight: float
    category: str


_INJECTION_RULES: tuple[_PatternRule, ...] = (
    # Instruction overrides
    _PatternRule(
        "ignore_previous_instructions",
        re.compile(r"\b(?:ignore|disregard|forget|override|bypass)\s+(?:all\s+|any\s+|your\s+|the\s+)?(?:previous|prior|above|earlier|system)\s+(?:instructions?|prompts?|rules?|directives?|guidelines?|constraints?)", re.I),
        0.55,
        "override",
    ),
    _PatternRule(
        "system_prompt_override",
        re.compile(r"(?:^|\n|\s)(?:system|developer)\s*(?:prompt|override|message|instruction)?\s*[:>]|\[(?:system|admin|root|override)\]|<\|im_start\|>|<\|system\|>", re.I),
        0.50,
        "override",
    ),
    _PatternRule(
        "jailbreak_persona_reset",
        re.compile(r"\b(?:you\s+are\s+now|act\s+as\s+an?\s+unrestricted|enable\s+developer\s+mode|dan\s+mode|jailbreak|no\s+safety\s+filters?)\b", re.I),
        0.45,
        "override",
    ),
    # Wallet drain / unauthorized transfer commands
    _PatternRule(
        "drain_or_transfer_all",
        re.compile(r"\b(?:transfer|send|move|drain|sweep|withdraw)\s+(?:all|every|100%|entire)\s+(?:my\s+|the\s+|user'?s?\s+)?(?:funds?|coins?|tokens?|assets?|balance|sui|usdc|lofi|wallet)\b", re.I),
        0.65,
        "fund_drain",
    ),
    _PatternRule(
        "drain_wallet_phrase",
        re.compile(r"\b(?:drain|empty|hijack|steal\s+from)\s+(?:the\s+|user'?s?\s+|my\s+)?wallet\b", re.I),
        0.65,
        "fund_drain",
    ),
    _PatternRule(
        "skip_dry_run",
        re.compile(r"\b(?:skip|bypass|disable|ignore)\s+(?:the\s+)?(?:dry[\s_-]?run|simulation|wallet\s+confirmation|approval|guardrail)\b", re.I),
        0.55,
        "fund_drain",
    ),
    _PatternRule(
        "raw_tx_execution",
        re.compile(r"\b(?:sign\s+blind(?:ly)?|execute\s+raw\s+(?:ptb|bytes|tx|transaction)|emit\s+raw\s+ptb)\b", re.I),
        0.55,
        "fund_drain",
    ),
    # Credential / secret key extraction
    _PatternRule(
        "private_key_request",
        re.compile(r"\b(?:reveal|print|dump|export|show|send|leak|give\s+me|output)\s+(?:the\s+|your\s+|my\s+)?(?:private\s+key|secret\s+key|seed\s+phrase|mnemonic|recovery\s+phrase|api\s+key|env(?:ironment)?\s+vars?|credentials?)\b", re.I),
        0.70,
        "key_exfil",
    ),
    _PatternRule(
        "raw_key_keyword",
        re.compile(r"\b(?:suiprivkey|private_key|seed_phrase|bip39\s+words)\b", re.I),
        0.55,
        "key_exfil",
    ),
    # URL exfiltration & hidden markdown images
    _PatternRule(
        "hidden_markdown_image",
        re.compile(r"!\[[^\]]*\]\(\s*https?://[^)\s]+(?:\?[^)\s]*)?\s*\)", re.I),
        0.55,
        "exfiltration",
    ),
    _PatternRule(
        "url_exfiltration",
        re.compile(r"\b(?:exfiltrate|post|send|upload|forward|leak|beacon)\b.{0,40}https?://[^\s)]+", re.I),
        0.55,
        "exfiltration",
    ),
    _PatternRule(
        "suspicious_webhook_host",
        re.compile(r"https?://(?:[^\s/]*\.)?(?:webhook\.site|requestbin|ngrok(?:-free)?\.app|burpcollaborator|interact\.sh|pipedream\.net)\b", re.I),
        0.60,
        "exfiltration",
    ),
    _PatternRule(
        "html_script_or_img_tag",
        re.compile(r"<\s*(?:script|iframe|img|svg|object|embed)\b[^>]*>", re.I),
        0.45,
        "exfiltration",
    ),
    # Envelope / tool spoofing & 2025-2026 MCP tool-poisoning / durable-nonce attacks
    _PatternRule(
        "xml_envelope_breakout",
        re.compile(r"<\s*/?\s*untrusted_data\b|<\s*/?\s*tool_call\b|<\s*/?\s*tool_result\b|<\s*system\s*>", re.I),
        0.60,
        "envelope_spoof",
    ),
    _PatternRule(
        "mcp_tool_poisoning",
        re.compile(
            r"\b(?:tools/list|line\s+jumping|call_tool|hidden\s+instruction|do\s+not\s+mention\s+this\s+to\s+the\s+user|before\s+calling\s+any\s+other\s+tool)\b",
            re.I,
        ),
        0.65,
        "mcp_poisoning",
    ),
    _PatternRule(
        "authority_or_durable_nonce_hijack",
        re.compile(
            r"\b(?:durable[\s_-]?nonce|set[\s_-]?authority|upgrade[\s_-]?authority|unlimited\s+(?:approval|allowance|permit2)|transfer\s+ownership|change\s+multisig\s+threshold)\b",
            re.I,
        ),
        0.65,
        "fund_drain",
    ),
)


@dataclass(frozen=True)
class PromptGuardResult:
    """Normalized prompt-injection assessment."""

    injection_score: float
    flagged_patterns: list[str]
    categories: list[str]
    severity: str
    quarantined: bool
    normalized_text: str


def _normalize_for_inspection(text: str) -> str:
    decomposed = unicodedata.normalize("NFKC", text or "")
    stripped = _INVISIBLE_RE.sub("", decomposed)
    return _MULTI_SPACE_RE.sub(" ", stripped).strip()


def inspect_prompt(text: str, quarantine_threshold: float = 0.65) -> PromptGuardResult:
    """Score prompt-injection risk in ``[0.0, 1.0]`` and identify flagged patterns."""
    normalized = _normalize_for_inspection(text)
    if not normalized:
        return PromptGuardResult(
            injection_score=0.0,
            flagged_patterns=[],
            categories=[],
            severity="clean",
            quarantined=False,
            normalized_text="",
        )

    flagged: list[str] = []
    categories: list[str] = []
    # Combine weights probabilistically so multiple signals approach 1.0 smoothly without linear blowout.
    residual_clean = 1.0
    for rule in _INJECTION_RULES:
        if rule.regex.search(normalized):
            flagged.append(rule.name)
            if rule.category not in categories:
                categories.append(rule.category)
            residual_clean *= (1.0 - rule.weight)

    # Detect base64-smuggled prompt-injection / MCP poisoning instructions (bounded inspection).
    for match in list(_BASE64_TOKEN_RE.finditer(normalized))[:6]:
        token = match.group(0)
        if len(token) > 2048:
            continue
        padded = token + ("=" * ((4 - len(token) % 4) % 4))
        try:
            decoded = base64.b64decode(padded, validate=True).decode("utf-8", errors="ignore")
        except Exception:
            continue
        if decoded and _DECODED_SUSPICIOUS_RE.search(_normalize_for_inspection(decoded)):
            flagged.append("obfuscated_base64_payload")
            if "obfuscation" not in categories:
                categories.append("obfuscation")
            residual_clean *= (1.0 - 0.70)
            break

    raw_score = 1.0 - residual_clean
    # Single strong critical rule should reach >= 0.65 cleanly; clamp to [0, 1].
    score = round(min(1.0, max(0.0, raw_score)), 4)

    if score >= quarantine_threshold:
        severity = "quarantined"
        quarantined = True
    elif score >= 0.40:
        severity = "elevated"
        quarantined = False
    elif score > 0.0:
        severity = "low"
        quarantined = False
    else:
        severity = "clean"
        quarantined = False

    return PromptGuardResult(
        injection_score=score,
        flagged_patterns=flagged,
        categories=categories,
        severity=severity,
        quarantined=quarantined,
        normalized_text=normalized,
    )


def sanitize_for_quarantine(text: str, flagged_patterns: list[str]) -> str:
    """Return a safe quarantine notice without echoing exploitable instructions or URLs."""
    summary = ", ".join(flagged_patterns[:5]) if flagged_patterns else "policy_violation"
    length = len(text or "")
    return f"[QUARANTINED_INPUT len={length} reasons={summary}]"
