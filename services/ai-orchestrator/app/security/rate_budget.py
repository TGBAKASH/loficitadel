"""Thread-safe rolling per-IP/session rate limiter and daily token/request budget tracker."""

from __future__ import annotations

import math
import threading
import time
from collections import deque
from dataclasses import dataclass
from datetime import datetime, timezone


@dataclass(frozen=True)
class RateLimitDecision:
    """Decision returned by the rolling window rate limiter."""

    allowed: bool
    key: str
    remaining: int
    limit: int
    retry_after_seconds: int


@dataclass(frozen=True)
class BudgetStatus:
    """Snapshot of the daily token and request budget."""

    day_utc: str
    tokens_used: int
    tokens_limit: int
    tokens_remaining: int
    requests_used: int
    requests_limit: int
    requests_remaining: int
    utilization_pct: float
    exhausted: bool


def estimate_tokens(text: str) -> int:
    """Deterministic lightweight token estimate (~4 chars/token, min 1 for non-empty)."""
    if not text:
        return 0
    return max(1, math.ceil(len(text) / 4))


class RateLimiter:
    """Thread-safe sliding-window per-client rate limiter."""

    def __init__(self, max_requests: int = 120, window_seconds: int = 60) -> None:
        self.max_requests = max(1, max_requests)
        self.window_seconds = max(1, window_seconds)
        self._lock = threading.Lock()
        self._buckets: dict[str, deque[float]] = {}

    def _evict_expired(self, bucket: deque[float], cutoff: float) -> None:
        while bucket and bucket[0] <= cutoff:
            bucket.popleft()

    def check(self, key: str, now: float | None = None) -> RateLimitDecision:
        """Record a hit for ``key`` if allowed within the rolling window."""
        ts = time.monotonic() if now is None else now
        cutoff = ts - self.window_seconds
        safe_key = (key or "anonymous")[:128]

        with self._lock:
            bucket = self._buckets.get(safe_key)
            if bucket is None:
                bucket = deque()
                self._buckets[safe_key] = bucket
            self._evict_expired(bucket, cutoff)

            if len(bucket) >= self.max_requests:
                oldest = bucket[0]
                retry_after = max(1, math.ceil((oldest + self.window_seconds) - ts))
                return RateLimitDecision(
                    allowed=False,
                    key=safe_key,
                    remaining=0,
                    limit=self.max_requests,
                    retry_after_seconds=retry_after,
                )

            bucket.append(ts)
            remaining = max(0, self.max_requests - len(bucket))
            return RateLimitDecision(
                allowed=True,
                key=safe_key,
                remaining=remaining,
                limit=self.max_requests,
                retry_after_seconds=0,
            )

    def reset(self) -> None:
        """Clear all tracked client windows."""
        with self._lock:
            self._buckets.clear()


class DailyBudgetTracker:
    """Thread-safe daily UTC token and request budget tracker."""

    def __init__(self, daily_token_limit: int = 500_000, daily_request_limit: int = 5_000) -> None:
        self.daily_token_limit = max(1, daily_token_limit)
        self.daily_request_limit = max(1, daily_request_limit)
        self._lock = threading.Lock()
        self._current_day = self._today_utc()
        self._tokens_used = 0
        self._requests_used = 0

    @staticmethod
    def _today_utc() -> str:
        return datetime.now(timezone.utc).strftime("%Y-%m-%d")

    def _roll_if_needed(self, day_override: str | None = None) -> None:
        today = day_override or self._today_utc()
        if today != self._current_day:
            self._current_day = today
            self._tokens_used = 0
            self._requests_used = 0

    def status(self, day_override: str | None = None) -> BudgetStatus:
        """Return current daily utilization without mutating counters."""
        with self._lock:
            self._roll_if_needed(day_override)
            return self._build_status()

    def _build_status(self) -> BudgetStatus:
        tokens_rem = max(0, self.daily_token_limit - self._tokens_used)
        req_rem = max(0, self.daily_request_limit - self._requests_used)
        tok_pct = (self._tokens_used / self.daily_token_limit) * 100.0
        req_pct = (self._requests_used / self.daily_request_limit) * 100.0
        exhausted = tokens_rem == 0 or req_rem == 0
        return BudgetStatus(
            day_utc=self._current_day,
            tokens_used=self._tokens_used,
            tokens_limit=self.daily_token_limit,
            tokens_remaining=tokens_rem,
            requests_used=self._requests_used,
            requests_limit=self.daily_request_limit,
            requests_remaining=req_rem,
            utilization_pct=round(min(100.0, max(tok_pct, req_pct)), 2),
            exhausted=exhausted,
        )

    def consume(self, tokens: int = 0, requests: int = 1, day_override: str | None = None) -> tuple[bool, BudgetStatus]:
        """Attempt to consume budget atomically; returns ``(allowed, updated_status)``."""
        tok = max(0, int(tokens))
        req = max(0, int(requests))
        with self._lock:
            self._roll_if_needed(day_override)
            if (
                self._tokens_used + tok > self.daily_token_limit
                or self._requests_used + req > self.daily_request_limit
            ):
                return False, self._build_status()
            self._tokens_used += tok
            self._requests_used += req
            return True, self._build_status()

    def reset(self, day_override: str | None = None) -> None:
        """Reset daily counters."""
        with self._lock:
            self._current_day = day_override or self._today_utc()
            self._tokens_used = 0
            self._requests_used = 0
