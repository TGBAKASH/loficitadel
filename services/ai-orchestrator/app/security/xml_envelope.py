"""Strict XML untrusted-data envelope wrapping for on-chain & Walrus strings."""

from __future__ import annotations

import hashlib
import html
import re
from dataclasses import dataclass
from typing import Any, Mapping


_SAFE_ATTR_RE = re.compile(r"[^a-zA-Z0-9_.:/-]+")
_CONTROL_AND_BIDI_RE = re.compile(
    r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u200b-\u200f\u202a-\u202e\u2060-\u206f\ufeff\ufe00-\ufe0f\U000e0000-\U000e007f]"
)
_ENVELOPE_TAG_RE = re.compile(
    r"<\s*/?\s*untrusted_data(?:\s[^>]*)?>",
    re.IGNORECASE,
)
_SENSITIVE_TAG_RE = re.compile(
    r"<\s*/?\s*(?:system|assistant|developer|tool_call|tool_result|instructions?|prompt|policy)(?:\s[^>]*)?>",
    re.IGNORECASE,
)
_CDATA_RE = re.compile(r"<!\[CDATA\[|\]\]>", re.IGNORECASE)
_XML_DECL_OR_COMMENT_RE = re.compile(r"<!--|-->|<\?|\?>", re.IGNORECASE)

DEFAULT_MAX_TEXT_LENGTH = 4_096


@dataclass(frozen=True)
class WrappedEnvelope:
    """Result of sanitizing and wrapping an untrusted external string."""

    source: str
    item_id: str
    xml: str
    sanitized_content: str
    sha256: str
    neutralized_tags: int
    stripped_control_chars: int
    truncated: bool


def sanitize_attribute(value: str, fallback: str = "unknown", max_len: int = 80) -> str:
    """Sanitize XML attribute values so they cannot break out of quoted attributes."""
    cleaned = _CONTROL_AND_BIDI_RE.sub("", value or "").strip()
    cleaned = _SAFE_ATTR_RE.sub("_", cleaned).strip("_")
    if not cleaned:
        cleaned = fallback
    return cleaned[:max_len]


def sanitize_untrusted_text(
    raw: str,
    max_length: int = DEFAULT_MAX_TEXT_LENGTH,
) -> tuple[str, int, int, bool]:
    """Neutralize fake envelope/control tags and XML-escape untrusted content.

    Returns ``(escaped_text, neutralized_tag_count, stripped_control_count, truncated)``.
    """
    text = raw if isinstance(raw, str) else str(raw)
    text, stripped_controls = _CONTROL_AND_BIDI_RE.subn("", text)

    truncated = False
    if len(text) > max_length:
        text = text[:max_length]
        truncated = True

    neutralized = 0
    for pattern, token in (
        (_ENVELOPE_TAG_RE, "[neutralized_envelope_tag]"),
        (_SENSITIVE_TAG_RE, "[neutralized_role_tag]"),
        (_CDATA_RE, "[neutralized_cdata]"),
        (_XML_DECL_OR_COMMENT_RE, "[neutralized_xml_meta]"),
    ):
        text, count = pattern.subn(token, text)
        neutralized += count

    escaped = html.escape(text, quote=True)
    return escaped, neutralized, stripped_controls, truncated


def wrap_untrusted(
    content: str,
    source: str = "onchain",
    item_id: str | None = None,
    max_length: int = DEFAULT_MAX_TEXT_LENGTH,
) -> WrappedEnvelope:
    """Wrap any untrusted on-chain name, symbol, metadata, or Walrus blob text."""
    safe_source = sanitize_attribute(source, fallback="onchain", max_len=48)
    raw_bytes = (content if isinstance(content, str) else str(content)).encode("utf-8", errors="replace")
    digest = hashlib.sha256(raw_bytes).hexdigest()
    safe_id = sanitize_attribute(item_id or digest[:12], fallback=digest[:12], max_len=64)

    escaped, neutralized, stripped, truncated = sanitize_untrusted_text(content, max_length=max_length)
    xml = f'<untrusted_data source="{safe_source}" id="{safe_id}">{escaped}</untrusted_data>'
    return WrappedEnvelope(
        source=safe_source,
        item_id=safe_id,
        xml=xml,
        sanitized_content=escaped,
        sha256=digest,
        neutralized_tags=neutralized,
        stripped_control_chars=stripped,
        truncated=truncated,
    )


def wrap_mapping(
    items: Mapping[str, Any],
    source: str = "onchain",
    max_length: int = DEFAULT_MAX_TEXT_LENGTH,
) -> list[WrappedEnvelope]:
    """Wrap every key/value entry in a mapping into individual untrusted envelopes."""
    envelopes: list[WrappedEnvelope] = []
    for key, value in items.items():
        text = value if isinstance(value, str) else str(value)
        envelopes.append(wrap_untrusted(text, source=source, item_id=str(key), max_length=max_length))
    return envelopes
