"""LOFI CITADEL AI Orchestrator & Tactical Engine — FastAPI Application."""
from __future__ import annotations

import uuid
from typing import Any, Dict, List, Literal, Optional

from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse, StreamingResponse
from pydantic import BaseModel, Field

from app.agents import run_copilot_chat
from app.agents.squad import SQUAD_PRESETS, run_squad_mission
from app.agents.squad_orchestrator import stream_squad_mission
from app.providers import get_provider_status
from app.tools import CITADEL_TOOL_SPECS
from app.analyzers import (
    audit_move_capabilities,
    classify_spam_item,
    compute_holder_clusters,
    diff_move_audits,
)
from app.security import (
    DailyBudgetTracker,
    RateLimiter,
    inspect_prompt,
    wrap_untrusted,
)
from app.trials import choose_ai_move, coach_player


class ChatRequest(BaseModel):
    persona: str = Field(default="auditor")
    mode: str = Field(default="simple")
    message: str = Field(min_length=1, max_length=4000)
    context: Optional[Dict[str, Any]] = None


class ShieldAnalyzeRequest(BaseModel):
    packageId: str = Field(min_length=3, max_length=80)
    modules: Dict[str, Any] = Field(default_factory=dict)
    treasuryCapBurned: bool = False
    upgradeCapImmutable: bool = False


class ClusterRequest(BaseModel):
    coinType: str = Field(min_length=3, max_length=160)
    holders: List[Dict[str, Any]] = Field(max_length=100)


class SpamCheckRequest(BaseModel):
    items: List[Dict[str, Any]] = Field(max_length=50)


class DiffAuditRequest(BaseModel):
    before: Dict[str, Any]
    after: Dict[str, Any]


class AiMoveRequest(BaseModel):
    difficulty: str = Field(default="tactician", max_length=32)
    playerHistory: List[str] = Field(default_factory=list, max_length=50)
    seed: int = 42
    bossBias: Optional[str] = Field(default=None, max_length=16)


class CoachRequest(BaseModel):
    playerHistory: List[str] = Field(default_factory=list, max_length=50)
    opponentHistory: List[str] = Field(default_factory=list, max_length=50)
    round: int = Field(default=1, ge=1, le=20)


class FlurryBriefRequest(BaseModel):
    theme: str = Field(default="Clean Water Solar Victory", max_length=120)
    stage: str = Field(default="GlacierPeak", max_length=32)
    lensMm: str = Field(default="50", max_length=8)


class EnvelopeRequest(BaseModel):
    source: str = Field(default="onchain_name", max_length=48)
    itemId: str = Field(default="item_0", max_length=64)
    raw: str = Field(max_length=8000)


class SquadMissionRequest(BaseModel):
    preset: Literal[
        "check_before_ape",
        "quantum_audit",
        "red_team",
        "glow_up_wallet",
        "make_me_viral",
        "coach_my_duel",
        "custom",
    ] = "check_before_ape"
    query: str = Field(min_length=1, max_length=1200)
    targetId: Optional[str] = Field(default=None, max_length=120)
    mode: Literal["simple", "pro"] = "simple"


def create_app() -> FastAPI:
    app = FastAPI(
        title="LOFI CITADEL AI Orchestrator",
        version="1.0.0",
        docs_url=None,
        redoc_url=None,
    )
    rate_limiter = RateLimiter(max_requests=120, window_seconds=60)
    budget = DailyBudgetTracker(daily_token_limit=250_000)

    @app.middleware("http")
    async def security_headers_middleware(request: Request, call_next):
        req_id = request.headers.get("X-Request-Id") or uuid.uuid4().hex[:16]
        content_len = request.headers.get("content-length")
        if content_len and content_len.isdigit() and int(content_len) > 256 * 1024:
            return JSONResponse(status_code=413, content={"error": "PAYLOAD_TOO_LARGE"})
        client_key = request.client.host if request.client else "local"
        if request.url.path != "/health":
            decision = rate_limiter.check(client_key)
            if not decision.allowed:
                return JSONResponse(
                    status_code=429,
                    content={"error": "RATE_LIMITED", "retryAfterSeconds": decision.retry_after_seconds},
                )
        response = await call_next(request)
        response.headers["X-Request-Id"] = req_id
        response.headers["X-Content-Type-Options"] = "nosniff"
        response.headers["X-Frame-Options"] = "DENY"
        response.headers["Cross-Origin-Resource-Policy"] = "same-origin"
        response.headers["Permissions-Policy"] = "camera=(), microphone=(), geolocation=()"
        response.headers["Cache-Control"] = "no-store"
        return response

    @app.get("/health")
    def health() -> Dict[str, Any]:
        ps = get_provider_status()
        return {
            "ok": True,
            "service": "lofi-citadel-ai",
            "mode": ps["activeProvider"],
            "model": ps["activeModel"],
            "liveLlmAvailable": ps["liveLlmAvailable"],
        }

    @app.get("/v1/budget")
    def get_budget() -> Dict[str, Any]:
        st = budget.status()
        return {
            "dayKey": st.day_utc,
            "tokensUsed": st.tokens_used,
            "tokensLimit": st.tokens_limit,
            "remaining": st.tokens_remaining,
            "requestsCount": st.requests_used,
        }

    @app.post("/v1/copilot/chat")
    def copilot_chat(req: ChatRequest) -> Dict[str, Any]:
        est_tokens = max(32, len(req.message) // 3 + 96)
        allowed, _st = budget.consume(est_tokens)
        if not allowed:
            raise HTTPException(status_code=429, detail="Daily AI token budget reached.")
        return run_copilot_chat(req.persona, req.mode, req.message, req.context)

    @app.get("/v1/squad/presets")
    def squad_presets() -> Dict[str, Any]:
        return {"presets": SQUAD_PRESETS}

    @app.get("/v1/providers")
    def providers_status() -> Dict[str, Any]:
        return {**get_provider_status(), "tools": [t.name for t in CITADEL_TOOL_SPECS]}

    @app.post("/v1/squad/mission/stream")
    def squad_mission_stream(req: SquadMissionRequest) -> StreamingResponse:
        est_tokens = max(64, len(req.query) // 3 + 180)
        allowed, _st = budget.consume(est_tokens)
        if not allowed:
            raise HTTPException(status_code=429, detail="Daily AI token budget reached.")
        return StreamingResponse(
            stream_squad_mission(req.preset, req.query, req.targetId, req.mode),
            media_type="text/event-stream",
            headers={"Cache-Control": "no-cache", "X-Accel-Buffering": "no"},
        )

    @app.post("/v1/squad/mission")
    def squad_mission(req: SquadMissionRequest) -> Dict[str, Any]:
        est_tokens = max(64, len(req.query) // 3 + 180)
        allowed, _st = budget.consume(est_tokens)
        if not allowed:
            raise HTTPException(status_code=429, detail="Daily AI token budget reached.")
        return {"mission": run_squad_mission(req.preset, req.query, req.targetId, req.mode)}

    @app.post("/v1/shield/analyze")
    def shield_analyze(req: ShieldAnalyzeRequest) -> Dict[str, Any]:
        return audit_move_capabilities(req.model_dump())

    @app.post("/v1/shield/cluster")
    def shield_cluster(req: ClusterRequest) -> Dict[str, Any]:
        return compute_holder_clusters(req.coinType, req.holders)

    @app.post("/v1/shield/spam-check")
    def shield_spam(req: SpamCheckRequest) -> Dict[str, Any]:
        results = [classify_spam_item(item) for item in req.items]
        return {"count": len(results), "results": results}

    @app.post("/v1/shield/diff")
    def shield_diff(req: DiffAuditRequest) -> Dict[str, Any]:
        return diff_move_audits(req.before, req.after)

    @app.post("/v1/trials/ai-move")
    def trials_ai_move(req: AiMoveRequest) -> Dict[str, Any]:
        return choose_ai_move(req.difficulty, req.playerHistory, req.seed, req.bossBias)

    @app.post("/v1/trials/coach")
    def trials_coach(req: CoachRequest) -> Dict[str, Any]:
        return coach_player(req.playerHistory, req.opponentHistory, req.round)

    @app.post("/v1/flurry/brief")
    def flurry_brief(req: FlurryBriefRequest) -> Dict[str, Any]:
        env = wrap_untrusted(req.theme, source="user_query", item_id="flurry_theme")
        stage = req.stage if req.stage in ("GlacierPeak", "TokyoAlley", "SolarWellSite", "LunarOrbit") else "GlacierPeak"
        lens = req.lensMm if req.lensMm in ("35", "50", "85") else "50"
        return {
            "campaignId": f"flurry_{uuid.uuid4().hex[:10]}",
            "title": env.sanitized_content[:80],
            "stage": stage,
            "lensMm": lens,
            "pose": "celebrate_water" if "water" in req.theme.lower() else "shield_alert",
            "caption": f"{env.sanitized_content} — forged inside LOFI CITADEL on Sui & Walrus.",
            "hashtags": ["#LOFI", "#Sui", "#Walrus", "#CleanWater"],
            "telemetryOverlay": True,
        }

    @app.post("/v1/security/envelope")
    def security_envelope(req: EnvelopeRequest) -> Dict[str, Any]:
        env = wrap_untrusted(req.raw, source=req.source, item_id=req.itemId)
        guard = inspect_prompt(req.raw)
        return {
            "xml": env.xml,
            "neutralizedTags": env.neutralized_tags,
            "sha256": env.sha256,
            "injectionScore": guard.injection_score,
            "quarantined": guard.quarantined,
            "flaggedPatterns": list(guard.flagged_patterns),
        }

    return app


app = create_app()
