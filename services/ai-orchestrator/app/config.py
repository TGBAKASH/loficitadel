"""Environment-driven configuration for the AI Orchestrator microservice."""

from __future__ import annotations

import os
from dataclasses import dataclass, field


DEFAULT_UDS_PATH = "/run/lofi-citadel/ai.sock"
DEFAULT_DEV_HOST = "127.0.0.1"
DEFAULT_DEV_PORT = 8011

DEFAULT_ALLOWED_HOSTS = (
    "fullnode.mainnet.sui.io",
    "fullnode.testnet.sui.io",
    "aggregator.walrus-mainnet.walrus.space",
    "aggregator.walrus-testnet.walrus.space",
    "publisher.walrus-testnet.walrus.space",
    "api.deepbook.tech",
)


def _int_env(name: str, default: int, minimum: int = 1) -> int:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return max(minimum, int(raw.strip()))
    except ValueError:
        return default


def _float_env(name: str, default: float) -> float:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    try:
        return float(raw.strip())
    except ValueError:
        return default


def _tuple_env(name: str, default: tuple[str, ...]) -> tuple[str, ...]:
    raw = os.getenv(name)
    if raw is None or not raw.strip():
        return default
    items = tuple(part.strip().lower() for part in raw.split(",") if part.strip())
    return items or default


@dataclass(frozen=True)
class Settings:
    """Immutable runtime settings."""

    service_name: str = "lofi-citadel-ai-orchestrator"
    service_version: str = "1.0.0"
    environment: str = field(default_factory=lambda: os.getenv("LOFI_ENV", "local"))
    uds_path: str = field(default_factory=lambda: os.getenv("LOFI_AI_UDS_PATH", DEFAULT_UDS_PATH))
    dev_host: str = field(default_factory=lambda: os.getenv("LOFI_AI_HOST", DEFAULT_DEV_HOST))
    dev_port: int = field(default_factory=lambda: _int_env("LOFI_AI_PORT", DEFAULT_DEV_PORT))

    # Optional LLM provider hooks (never required; deterministic local mode is default)
    llm_provider: str = field(default_factory=lambda: os.getenv("LOFI_LLM_PROVIDER", "local").lower())
    gemini_api_key: str | None = field(default_factory=lambda: os.getenv("GEMINI_API_KEY") or None)
    openai_api_key: str | None = field(default_factory=lambda: os.getenv("OPENAI_API_KEY") or None)
    anthropic_api_key: str | None = field(default_factory=lambda: os.getenv("ANTHROPIC_API_KEY") or None)
    llm_timeout_seconds: float = field(default_factory=lambda: _float_env("LOFI_LLM_TIMEOUT_SEC", 12.0))

    # Security & limits
    rate_limit_requests: int = field(default_factory=lambda: _int_env("LOFI_RATE_LIMIT_REQ", 120))
    rate_limit_window_seconds: int = field(default_factory=lambda: _int_env("LOFI_RATE_LIMIT_WINDOW_SEC", 60))
    daily_token_budget: int = field(default_factory=lambda: _int_env("LOFI_DAILY_TOKEN_BUDGET", 500_000))
    daily_request_budget: int = field(default_factory=lambda: _int_env("LOFI_DAILY_REQUEST_BUDGET", 5_000))
    injection_quarantine_threshold: float = field(
        default_factory=lambda: _float_env("LOFI_INJECTION_QUARANTINE_THRESHOLD", 0.65)
    )
    max_body_bytes: int = field(default_factory=lambda: _int_env("LOFI_MAX_BODY_BYTES", 262_144))
    allowed_egress_hosts: tuple[str, ...] = field(
        default_factory=lambda: _tuple_env("LOFI_ALLOWED_EGRESS_HOSTS", DEFAULT_ALLOWED_HOSTS)
    )

    # Trusted proxy awareness (strictly opt-in; never blindly trusts X-Forwarded-For over TCP)
    trust_proxy_headers: bool = field(
        default_factory=lambda: os.getenv("LOFI_TRUST_PROXY_HEADERS", "false").lower() == "true"
    )

    @property
    def active_llm_backend(self) -> str:
        """Resolve which provider backend will be selected based on configured keys."""
        if self.llm_provider == "gemini" and self.gemini_api_key:
            return "gemini"
        if self.llm_provider == "openai" and self.openai_api_key:
            return "openai"
        if self.llm_provider == "anthropic" and self.anthropic_api_key:
            return "anthropic"
        return "deterministic_local"


def load_settings() -> Settings:
    """Create a fresh Settings snapshot from current environment variables."""
    return Settings()
