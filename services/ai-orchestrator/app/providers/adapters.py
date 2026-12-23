"""Concrete server-side LLM adapters (Gemini, OpenAI, Anthropic, local Ollama) with retries & strict timeouts."""
from __future__ import annotations

import json
import os
import time
import uuid
from typing import Any, Callable, Dict, List, Optional

import httpx

from app.providers.base import LLMProvider, LLMResult, LLMToolCall, LLMToolSpec

ALLOWED_LLM_HOSTS = (
    "generativelanguage.googleapis.com",
    "api.openai.com",
    "api.anthropic.com",
    "127.0.0.1",
    "localhost",
)


def _with_retries(fn: Callable[[], LLMResult], retries: int = 1) -> LLMResult:
    last_err = "unknown"
    for attempt in range(retries + 1):
        try:
            res = fn()
            if res.error is None:
                return res
            last_err = res.error
        except (httpx.TimeoutException, httpx.NetworkError, httpx.HTTPStatusError) as exc:
            last_err = f"{type(exc).__name__}: {str(exc)[:180]}"
        if attempt < retries:
            time.sleep(0.35 * (2 ** attempt))
    return LLMResult(provider="error", model="none", is_live_llm=False, text="", error=last_err)


class GeminiProvider:
    name = "gemini"
    is_live_llm = True

    def __init__(self, api_key: str, model: str = "gemini-3.5-flash-lite", client: Optional[httpx.Client] = None) -> None:
        self._api_key = api_key
        self.model = model
        self._client = client

    def build_payload(self, system_prompt: str, user_prompt: str, tools: Optional[List[LLMToolSpec]], max_tokens: int) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {"maxOutputTokens": max_tokens, "temperature": 0.2},
        }
        if tools:
            payload["tools"] = [{
                "functionDeclarations": [
                    {"name": t.name, "description": t.description, "parameters": t.parameters}
                    for t in tools
                ]
            }]
        return payload

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        tools: Optional[List[LLMToolSpec]] = None,
        max_tokens: int = 420,
        timeout_seconds: float = 12.0,
    ) -> LLMResult:
        url = f"https://generativelanguage.googleapis.com/v1beta/models/{self.model}:generateContent"
        payload = self.build_payload(system_prompt, user_prompt, tools, max_tokens)

        def call() -> LLMResult:
            headers = {"Content-Type": "application/json", "x-goog-api-key": self._api_key}
            if self._client is not None:
                resp = self._client.post(url, headers=headers, json=payload, timeout=timeout_seconds)
            else:
                with httpx.Client(timeout=timeout_seconds) as client:
                    resp = client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
            candidates = data.get("candidates") or []
            parts = ((candidates[0].get("content") or {}).get("parts") or []) if candidates else []
            text_chunks: List[str] = []
            calls: List[LLMToolCall] = []
            for p in parts:
                if "text" in p:
                    text_chunks.append(str(p["text"]))
                if "functionCall" in p:
                    fc = p["functionCall"]
                    calls.append(LLMToolCall(
                        id=f"tc_{uuid.uuid4().hex[:8]}",
                        name=str(fc.get("name", "")),
                        arguments=dict(fc.get("args") or {}),
                    ))
            usage = data.get("usageMetadata") or {}
            return LLMResult(
                provider=self.name,
                model=self.model,
                is_live_llm=True,
                text="\n".join(text_chunks).strip(),
                tool_calls=calls,
                input_tokens=int(usage.get("promptTokenCount") or 0),
                output_tokens=int(usage.get("candidatesTokenCount") or 0),
            )

        res = _with_retries(call)
        if res.error:
            return LLMResult(provider=self.name, model=self.model, is_live_llm=False, text="", error=res.error)
        return res


class OpenAIProvider:
    name = "openai"
    is_live_llm = True

    def __init__(self, api_key: str, model: str = "gpt-4o-mini", client: Optional[httpx.Client] = None) -> None:
        self._api_key = api_key
        self.model = model
        self._client = client

    def build_payload(self, system_prompt: str, user_prompt: str, tools: Optional[List[LLMToolSpec]], max_tokens: int) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": self.model,
            "temperature": 0.2,
            "max_tokens": max_tokens,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        if tools:
            payload["tools"] = [
                {
                    "type": "function",
                    "function": {"name": t.name, "description": t.description, "parameters": t.parameters},
                }
                for t in tools
            ]
        return payload

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        tools: Optional[List[LLMToolSpec]] = None,
        max_tokens: int = 420,
        timeout_seconds: float = 12.0,
    ) -> LLMResult:
        url = "https://api.openai.com/v1/chat/completions"
        payload = self.build_payload(system_prompt, user_prompt, tools, max_tokens)

        def call() -> LLMResult:
            headers = {"Content-Type": "application/json", "Authorization": f"Bearer {self._api_key}"}
            if self._client is not None:
                resp = self._client.post(url, headers=headers, json=payload, timeout=timeout_seconds)
            else:
                with httpx.Client(timeout=timeout_seconds) as client:
                    resp = client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
            msg = ((data.get("choices") or [{}])[0]).get("message") or {}
            calls: List[LLMToolCall] = []
            for tc in msg.get("tool_calls") or []:
                fn = tc.get("function") or {}
                raw_args = fn.get("arguments") or "{}"
                try:
                    parsed_args = json.loads(raw_args) if isinstance(raw_args, str) else dict(raw_args)
                except ValueError:
                    parsed_args = {}
                calls.append(LLMToolCall(
                    id=str(tc.get("id") or f"tc_{uuid.uuid4().hex[:8]}"),
                    name=str(fn.get("name") or ""),
                    arguments=parsed_args if isinstance(parsed_args, dict) else {},
                ))
            usage = data.get("usage") or {}
            return LLMResult(
                provider=self.name,
                model=self.model,
                is_live_llm=True,
                text=str(msg.get("content") or "").strip(),
                tool_calls=calls,
                input_tokens=int(usage.get("prompt_tokens") or 0),
                output_tokens=int(usage.get("completion_tokens") or 0),
            )

        res = _with_retries(call)
        if res.error:
            return LLMResult(provider=self.name, model=self.model, is_live_llm=False, text="", error=res.error)
        return res


class AnthropicProvider:
    name = "anthropic"
    is_live_llm = True

    def __init__(self, api_key: str, model: str = "claude-3-5-sonnet-20241022", client: Optional[httpx.Client] = None) -> None:
        self._api_key = api_key
        self.model = model
        self._client = client

    def build_payload(self, system_prompt: str, user_prompt: str, tools: Optional[List[LLMToolSpec]], max_tokens: int) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": self.model,
            "max_tokens": max_tokens,
            "system": system_prompt,
            "messages": [{"role": "user", "content": user_prompt}],
        }
        if tools:
            payload["tools"] = [
                {"name": t.name, "description": t.description, "input_schema": t.parameters}
                for t in tools
            ]
        return payload

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        tools: Optional[List[LLMToolSpec]] = None,
        max_tokens: int = 420,
        timeout_seconds: float = 12.0,
    ) -> LLMResult:
        url = "https://api.anthropic.com/v1/messages"
        payload = self.build_payload(system_prompt, user_prompt, tools, max_tokens)

        def call() -> LLMResult:
            headers = {
                "Content-Type": "application/json",
                "x-api-key": self._api_key,
                "anthropic-version": "2023-06-01",
            }
            if self._client is not None:
                resp = self._client.post(url, headers=headers, json=payload, timeout=timeout_seconds)
            else:
                with httpx.Client(timeout=timeout_seconds) as client:
                    resp = client.post(url, headers=headers, json=payload)
            resp.raise_for_status()
            data = resp.json()
            text_chunks: List[str] = []
            calls: List[LLMToolCall] = []
            for block in data.get("content") or []:
                btype = block.get("type")
                if btype == "text":
                    text_chunks.append(str(block.get("text") or ""))
                elif btype == "tool_use":
                    calls.append(LLMToolCall(
                        id=str(block.get("id") or f"tc_{uuid.uuid4().hex[:8]}"),
                        name=str(block.get("name") or ""),
                        arguments=dict(block.get("input") or {}),
                    ))
            usage = data.get("usage") or {}
            return LLMResult(
                provider=self.name,
                model=self.model,
                is_live_llm=True,
                text="\n".join(text_chunks).strip(),
                tool_calls=calls,
                input_tokens=int(usage.get("input_tokens") or 0),
                output_tokens=int(usage.get("output_tokens") or 0),
            )

        res = _with_retries(call)
        if res.error:
            return LLMResult(provider=self.name, model=self.model, is_live_llm=False, text="", error=res.error)
        return res


class OllamaProvider:
    """Zero-cost offline local LLM adapter strictly loopback-pinned to 127.0.0.1:11434."""

    name = "ollama"
    is_live_llm = True

    def __init__(
        self,
        model: str = "llama3.2",
        base_url: str = "http://127.0.0.1:11434",
        client: Optional[httpx.Client] = None,
    ) -> None:
        from urllib.parse import urlparse

        parsed = urlparse(base_url)
        if parsed.scheme not in ("http", "https") or (parsed.hostname or "").lower() not in ("127.0.0.1", "localhost"):
            raise ValueError("Ollama base_url must stay strictly on loopback (127.0.0.1 or localhost).")
        self.base_url = f"{parsed.scheme}://{parsed.netloc}".rstrip("/")
        self.model = model
        self._client = client

    def build_payload(self, system_prompt: str, user_prompt: str, tools: Optional[List[LLMToolSpec]], max_tokens: int) -> Dict[str, Any]:
        payload: Dict[str, Any] = {
            "model": self.model,
            "stream": False,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
            "options": {"num_predict": max_tokens, "temperature": 0.2},
        }
        if tools:
            payload["tools"] = [
                {
                    "type": "function",
                    "function": {"name": t.name, "description": t.description, "parameters": t.parameters},
                }
                for t in tools
            ]
        return payload

    def generate(
        self,
        system_prompt: str,
        user_prompt: str,
        tools: Optional[List[LLMToolSpec]] = None,
        max_tokens: int = 420,
        timeout_seconds: float = 20.0,
    ) -> LLMResult:
        url = f"{self.base_url}/api/chat"
        payload = self.build_payload(system_prompt, user_prompt, tools, max_tokens)

        def call() -> LLMResult:
            if self._client is not None:
                resp = self._client.post(url, json=payload, timeout=timeout_seconds)
            else:
                with httpx.Client(timeout=timeout_seconds) as client:
                    resp = client.post(url, json=payload)
            resp.raise_for_status()
            data = resp.json()
            msg = data.get("message") or {}
            calls: List[LLMToolCall] = []
            for tc in msg.get("tool_calls") or []:
                fn = tc.get("function") or {}
                raw_args = fn.get("arguments") or {}
                if isinstance(raw_args, str):
                    try:
                        parsed_args = json.loads(raw_args)
                    except ValueError:
                        parsed_args = {}
                else:
                    parsed_args = dict(raw_args) if isinstance(raw_args, dict) else {}
                calls.append(LLMToolCall(
                    id=f"tc_{uuid.uuid4().hex[:8]}",
                    name=str(fn.get("name") or ""),
                    arguments=parsed_args,
                ))
            return LLMResult(
                provider=self.name,
                model=self.model,
                is_live_llm=True,
                text=str(msg.get("content") or "").strip(),
                tool_calls=calls,
                input_tokens=int(data.get("prompt_eval_count") or 0),
                output_tokens=int(data.get("eval_count") or 0),
            )

        res = _with_retries(call)
        if res.error:
            return LLMResult(provider=self.name, model=self.model, is_live_llm=False, text="", error=res.error)
        return res


def get_provider_status() -> Dict[str, Any]:
    pref = os.getenv("LOFI_LLM_PROVIDER", "auto").strip().lower()
    configured = {
        "gemini": bool(os.getenv("GEMINI_API_KEY")),
        "openai": bool(os.getenv("OPENAI_API_KEY")),
        "anthropic": bool(os.getenv("ANTHROPIC_API_KEY")),
        "ollama": bool(os.getenv("OLLAMA_MODEL")),
    }
    active = resolve_provider()
    return {
        "preferred": pref,
        "configured": configured,
        "activeProvider": active.name if active else "deterministic_local",
        "activeModel": active.model if active else "rule_engine_v2",
        "liveLlmAvailable": active is not None,
    }


def resolve_provider() -> Optional[LLMProvider]:
    pref = os.getenv("LOFI_LLM_PROVIDER", "auto").strip().lower()
    if pref == "local":
        return None
    gem_key = os.getenv("GEMINI_API_KEY")
    oai_key = os.getenv("OPENAI_API_KEY")
    ant_key = os.getenv("ANTHROPIC_API_KEY")
    ollama_model = os.getenv("OLLAMA_MODEL")
    ollama_base = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434")

    if pref == "gemini" and gem_key:
        return GeminiProvider(gem_key, os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"))
    if pref == "openai" and oai_key:
        return OpenAIProvider(oai_key, os.getenv("OPENAI_MODEL", "gpt-4o-mini"))
    if pref == "anthropic" and ant_key:
        return AnthropicProvider(ant_key, os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-20241022"))
    if pref == "ollama":
        return OllamaProvider(ollama_model or "llama3.2", ollama_base)
    if pref == "auto":
        if gem_key:
            return GeminiProvider(gem_key, os.getenv("GEMINI_MODEL", "gemini-3.5-flash-lite"))
        if ant_key:
            return AnthropicProvider(ant_key, os.getenv("ANTHROPIC_MODEL", "claude-3-5-sonnet-20241022"))
        if oai_key:
            return OpenAIProvider(oai_key, os.getenv("OPENAI_MODEL", "gpt-4o-mini"))
        if ollama_model:
            return OllamaProvider(ollama_model, ollama_base)
    return None
