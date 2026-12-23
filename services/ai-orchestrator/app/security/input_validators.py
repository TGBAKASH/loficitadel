"""Strict regex validators for Sui identifiers, Walrus blobs, CoinTypes, and SSRF protection."""

from __future__ import annotations

import ipaddress
import re
from dataclasses import dataclass
from urllib.parse import urlsplit


# Sui addresses are 0x followed by 1..64 hex chars (canonical full form is 64 hex chars).
SUI_ADDRESS_RE = re.compile(r"^0x[0-9a-fA-F]{1,64}$")
SUI_CANONICAL_ADDRESS_RE = re.compile(r"^0x[0-9a-f]{64}$")

# Walrus Blob IDs are base64url strings (typically 43 chars for 32-byte SHA/blob hash).
WALRUS_BLOB_ID_RE = re.compile(r"^[A-Za-z0-9_-]{16,128}$")

# Move identifier segment (module or struct/type name).
_MOVE_IDENT_RE = re.compile(r"^[A-Za-z_][A-Za-z0-9_]{0,63}$")

# Maximum nested generic angle-bracket depth for CoinType parsing.
_MAX_COIN_TYPE_DEPTH = 4
_MAX_COIN_TYPE_LEN = 256

_DISALLOWED_HOST_SUFFIXES = (
    ".localhost",
    ".local",
    ".internal",
    ".arpa",
)
_DISALLOWED_HOSTNAMES = frozenset({
    "localhost",
    "metadata.google.internal",
    "metadata",
    "instance-data",
})


@dataclass(frozen=True)
class ValidationErrorDetail:
    """Structured validation result for security & audit responses."""

    valid: bool
    normalized: str | None
    reason: str | None = None


def is_valid_sui_address(value: str, require_full_length: bool = False) -> bool:
    """Check whether a string is a valid Sui hex address."""
    if not isinstance(value, str):
        return False
    candidate = value.strip()
    if require_full_length:
        return bool(SUI_CANONICAL_ADDRESS_RE.match(candidate.lower()))
    return bool(SUI_ADDRESS_RE.match(candidate))


def normalize_sui_address(value: str) -> str:
    """Normalize a valid Sui address to lowercase 0x + 64 zero-padded hex characters."""
    if not is_valid_sui_address(value):
        raise ValueError(f"Invalid Sui address syntax: {value!r}")
    body = value.strip()[2:].lower()
    return "0x" + body.zfill(64)


def validate_sui_address(value: str, require_full_length: bool = False) -> ValidationErrorDetail:
    """Validate and normalize a Sui address."""
    if not is_valid_sui_address(value, require_full_length=require_full_length):
        return ValidationErrorDetail(False, None, "Address must match 0x followed by hex digits (max 64).")
    return ValidationErrorDetail(True, normalize_sui_address(value), None)


def is_valid_walrus_blob_id(value: str) -> bool:
    """Check whether a string is a valid base64url Walrus Blob ID."""
    if not isinstance(value, str):
        return False
    candidate = value.strip()
    if ".." in candidate or "/" in candidate or "+" in candidate or "=" in candidate:
        return False
    return bool(WALRUS_BLOB_ID_RE.match(candidate))


def validate_walrus_blob_id(value: str) -> ValidationErrorDetail:
    """Validate a base64url Walrus Blob ID."""
    if not is_valid_walrus_blob_id(value):
        return ValidationErrorDetail(
            False,
            None,
            "Walrus Blob ID must be 16..128 base64url characters [A-Za-z0-9_-].",
        )
    return ValidationErrorDetail(True, value.strip(), None)


def _split_top_level_commas(inner: str) -> list[str]:
    parts: list[str] = []
    depth = 0
    start = 0
    for idx, ch in enumerate(inner):
        if ch == "<":
            depth += 1
        elif ch == ">":
            depth -= 1
            if depth < 0:
                raise ValueError("Unbalanced '>' in generic CoinType arguments.")
        elif ch == "," and depth == 0:
            parts.append(inner[start:idx].strip())
            start = idx + 1
    if depth != 0:
        raise ValueError("Unbalanced '<' in generic CoinType arguments.")
    parts.append(inner[start:].strip())
    return parts


def _validate_coin_type_recursive(coin_type: str, depth: int) -> None:
    if depth > _MAX_COIN_TYPE_DEPTH:
        raise ValueError("CoinType generic nesting exceeds maximum depth.")
    if not coin_type or any(ch.isspace() for ch in coin_type.replace(" ", "")):
        raise ValueError("CoinType cannot be empty or contain control whitespace.")

    generic_start = coin_type.find("<")
    if generic_start != -1:
        if not coin_type.endswith(">"):
            raise ValueError("CoinType generic argument list must terminate with '>'.")
        base = coin_type[:generic_start].strip()
        inner = coin_type[generic_start + 1 : -1].strip()
        if not inner:
            raise ValueError("CoinType generic argument list cannot be empty.")
        _validate_coin_type_recursive(base, depth + 1)
        for arg in _split_top_level_commas(inner):
            _validate_coin_type_recursive(arg, depth + 1)
        return

    if ">" in coin_type or "," in coin_type:
        raise ValueError("Unexpected generic delimiter in CoinType.")

    segments = coin_type.split("::")
    if len(segments) != 3:
        raise ValueError("CoinType must have exactly 3 '::' segments (0xaddr::module::TYPE).")
    address, module, type_name = segments
    if not is_valid_sui_address(address):
        raise ValueError(f"Invalid Sui package address in CoinType: {address!r}")
    if not _MOVE_IDENT_RE.match(module):
        raise ValueError(f"Invalid Move module identifier: {module!r}")
    if not _MOVE_IDENT_RE.match(type_name):
        raise ValueError(f"Invalid Move type identifier: {type_name!r}")


def is_valid_coin_type(value: str) -> bool:
    """Return True if value matches strict Sui CoinType syntax."""
    if not isinstance(value, str):
        return False
    candidate = value.strip()
    if len(candidate) > _MAX_COIN_TYPE_LEN:
        return False
    try:
        _validate_coin_type_recursive(candidate, depth=0)
        return True
    except ValueError:
        return False


def validate_coin_type(value: str) -> ValidationErrorDetail:
    """Validate a Sui CoinType string."""
    if not isinstance(value, str):
        return ValidationErrorDetail(False, None, "CoinType must be a string.")
    candidate = value.strip()
    if len(candidate) > _MAX_COIN_TYPE_LEN:
        return ValidationErrorDetail(False, None, f"CoinType exceeds {_MAX_COIN_TYPE_LEN} characters.")
    try:
        _validate_coin_type_recursive(candidate, depth=0)
    except ValueError as exc:
        return ValidationErrorDetail(False, None, str(exc))
    return ValidationErrorDetail(True, candidate, None)


def _is_disallowed_ip_literal(hostname: str) -> bool:
    try:
        addr = ipaddress.ip_address(hostname)
    except ValueError:
        return False
    return (
        addr.is_private
        or addr.is_loopback
        or addr.is_link_local
        or addr.is_multicast
        or addr.is_reserved
        or addr.is_unspecified
    )


def validate_allowed_url(
    url: str,
    allowed_hosts: tuple[str, ...] | frozenset[str],
    require_https: bool = True,
) -> ValidationErrorDetail:
    """Strict anti-SSRF validator enforcing scheme, host allowlist, and no IP/local targets."""
    if not isinstance(url, str) or not url.strip():
        return ValidationErrorDetail(False, None, "URL must be a non-empty string.")

    candidate = url.strip()
    if any(ord(ch) < 0x20 or ord(ch) == 0x7F for ch in candidate):
        return ValidationErrorDetail(False, None, "URL contains illegal control characters.")

    parsed = urlsplit(candidate)
    scheme = parsed.scheme.lower()
    if require_https and scheme != "https":
        return ValidationErrorDetail(False, None, "Only https:// URLs are permitted.")
    if not require_https and scheme not in {"https", "http"}:
        return ValidationErrorDetail(False, None, "Unsupported URL scheme.")

    if parsed.username is not None or parsed.password is not None:
        return ValidationErrorDetail(False, None, "Userinfo credentials in URLs are prohibited.")

    hostname = (parsed.hostname or "").lower().rstrip(".")
    if not hostname:
        return ValidationErrorDetail(False, None, "URL is missing a valid hostname.")
    if hostname in _DISALLOWED_HOSTNAMES or any(hostname.endswith(s) for s in _DISALLOWED_HOST_SUFFIXES):
        return ValidationErrorDetail(False, None, f"Blocked internal/local hostname: {hostname}")
    if _is_disallowed_ip_literal(hostname):
        return ValidationErrorDetail(False, None, f"Blocked private/loopback IP literal: {hostname}")
    # Also reject raw numeric IP literals outright (anti-SSRF defense in depth).
    try:
        ipaddress.ip_address(hostname)
        return ValidationErrorDetail(False, None, "Raw IP literal hosts are disallowed.")
    except ValueError:
        pass

    normalized_allow = {host.lower().rstrip(".") for host in allowed_hosts}
    if hostname not in normalized_allow:
        return ValidationErrorDetail(False, None, f"Host {hostname!r} is not on the egress allowlist.")

    if parsed.port is not None and parsed.port not in ({443} if scheme == "https" else {80, 443}):
        return ValidationErrorDetail(False, None, f"Disallowed port {parsed.port} for allowlisted host.")

    return ValidationErrorDetail(True, candidate, None)
