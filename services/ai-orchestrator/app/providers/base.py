"""Typed LLM provider abstraction supporting Gemini, OpenAI, and Anthropic over httpx."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Dict, List, Optional, Protocol


@dataclass(frozen=True)
class LLMToolSpec:
    name: str
    description: str
    parameters: Dict[str, Any]


@dataclass(frozen=True)
class LLMToolCall:
    id: str
    name: str
    arguments: Dict[str, Any]


@dataclass(frozen=True)
class LLMResult:
    provider: str
    model: str
    is_live_llm: bool
    text: str
    tool_calls: List[LLMToolCall] = field(default_factory=list)
    input_tokens: int = 0
    output_tokens: int = 0
    error: Optional[str] = None


class LLMProvider(Protocol):
    name: str
    model: str
    is_live_llm: bool

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        tools: Optional[List[LLMToolSpec]] = None,
        max_tokens: int = 420,
        timeout_seconds: float = 12.0,
    ) -> LLMResult: ...
