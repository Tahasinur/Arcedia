"""Arcedia AI service (FastAPI): shopping assistant, semantic search, recommendations and the
seller copywriter. Routes live under /ai so the gateway can forward /api/ai/* unchanged."""

from __future__ import annotations

import asyncio
import contextlib
import hmac
import logging
import time
from contextlib import asynccontextmanager
from typing import Literal

from fastapi import Depends, FastAPI, HTTPException, Query, Request, Response
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, Counter, Histogram, generate_latest
from pydantic import BaseModel, Field
from pymongo import AsyncMongoClient
from redis.asyncio import Redis

from .assistant import Assistant, Tools, Turn
from .auth import User, current_user, optional_user, require_role
from .clients import Services
from .config import in_production, redis_enabled, settings
from .copywriter import Copywriter
from .embeddings import make_embedder
from .indexer import EventConsumer, Indexer
from .search import SearchService
from .vectors import VectorStore

logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s %(message)s")
log = logging.getLogger("ai")

# Same name, labels and buckets as the Node services, so one Grafana dashboard covers all.
HTTP_DURATION = Histogram(
    "http_server_duration_seconds",
    "HTTP request duration",
    ["service", "method", "route", "status"],
    buckets=[0.01, 0.05, 0.1, 0.25, 0.5, 1, 2, 5],
)
ASSISTANT = Counter("ai_assistant_replies_total", "Assistant replies", ["provider"])

Currency = Literal["BDT", "USD"]


class State:
    mongo: AsyncMongoClient
    redis: Redis | None = None
    services: Services
    store: VectorStore
    indexer: Indexer
    search: SearchService
    assistant: Assistant
    copywriter: Copywriter
    consumer: EventConsumer | None = None
    provider: str = "local"


state = State()


async def _initial_index() -> None:
    # Catalog may still be starting (same container in the demo): retry for a while.
    for attempt in range(30):
        try:
            if (await state.indexer.sync_all())["ok"]:
                return
        except Exception as error:
            log.warning("initial index attempt %d failed: %s", attempt + 1, error)
        await asyncio.sleep(min(2 + attempt, 10))


async def _periodic_sync(interval_seconds: int) -> None:
    """Without Redis there are no catalog events: re-sync instead. Only changed products are
    embedded again (content hash), so a pass over an unchanged catalog is cheap."""
    while True:
        await asyncio.sleep(interval_seconds)
        try:
            await state.indexer.sync_all()
        except Exception as error:
            log.warning("periodic index sync failed: %s", error)


@asynccontextmanager
async def lifespan(app: FastAPI):
    cfg = settings()
    state.mongo = AsyncMongoClient(cfg.mongo_uri)
    db = state.mongo[cfg.mongo_db]
    if redis_enabled(cfg.redis_url):
        state.redis = Redis.from_url(cfg.redis_url, decode_responses=True)
    else:
        log.info("redis disabled: in-process chat limits, periodic index sync instead of events")
    state.services = Services(cfg)
    embedder = make_embedder(cfg.gemini_api_key, cfg.embedding_model)
    state.provider = "gemini" if cfg.gemini_api_key else "local"
    state.store = VectorStore(db, embedder)
    await state.store.ensure_index()
    state.indexer = Indexer(state.services, state.store, embedder)
    state.search = SearchService(state.services, state.store, embedder)
    state.assistant = Assistant(
        Tools(state.services, state.search),
        cfg.gemini_api_key,
        cfg.gemini_model,
        cfg.gemini_fallback_model,
    )
    state.copywriter = Copywriter(cfg.gemini_api_key, cfg.gemini_model)
    background: list[asyncio.Task] = []
    if cfg.index_on_boot:
        background.append(asyncio.create_task(_initial_index()))
    if cfg.consume_events and state.redis is not None:
        state.consumer = EventConsumer(cfg.redis_url, state.indexer)
        state.consumer.start()
    elif cfg.consume_events:
        background.append(asyncio.create_task(_periodic_sync(cfg.resync_interval_seconds)))
    log.info("ai service ready (provider=%s, atlas=%s)", state.provider, state.store.atlas)
    yield
    for task in background:
        task.cancel()
        with contextlib.suppress(asyncio.CancelledError):
            await task
    if state.consumer:
        await state.consumer.stop()
    await state.services.close()
    if state.redis is not None:
        await state.redis.aclose()
    await state.mongo.close()


app = FastAPI(
    title="Arcedia AI",
    description="Shopping assistant (Gemini function calling), semantic search with Atlas "
    "Vector Search, recommendations and the seller copywriter.",
    version="1.0.0",
    lifespan=lifespan,
    # Documentation pages and OpenAPI schema are for development only.
    docs_url=None if in_production() else "/docs",
    openapi_url=None if in_production() else "/openapi.json",
    redoc_url=None,
)


@app.middleware("http")
async def gateway_only(request: Request, call_next):
    """The service has a public address on the free host, but only the gateway may use it: it
    limits each client and is the one that says who the client is (`x-client-ip`)."""
    open_paths = {"/health"}
    if not in_production():
        open_paths |= {"/metrics", "/docs", "/openapi.json"}
    if request.url.path not in open_paths:
        key = request.headers.get("x-internal-key", "")
        if not hmac.compare_digest(key.encode(), settings().internal_key.encode()):
            return JSONResponse({"detail": "Not found"}, status_code=404)
    return await call_next(request)


@app.middleware("http")
async def metrics_middleware(request: Request, call_next):
    started = time.perf_counter()
    response = await call_next(request)
    route = request.scope.get("route")
    path = getattr(route, "path", "unmatched")
    if path not in ("/metrics", "/health"):
        HTTP_DURATION.labels("ai", request.method, path, str(response.status_code)).observe(
            time.perf_counter() - started
        )
    return response


# ----- operations -----


@app.get("/health", tags=["ops"])
async def health(response: Response):
    checks = {}
    probes = [("mongodb", lambda: state.mongo.admin.command("ping"))]
    if state.redis is not None:
        probes.append(("redis", lambda: state.redis.ping()))
    for name, probe in probes:
        try:
            await asyncio.wait_for(probe(), 2)
            checks[name] = "up"
        except Exception:
            checks[name] = "down"
    status = "up" if all(v == "up" for v in checks.values()) else "down"
    if status != "up":
        response.status_code = 503
    return {"status": status, "service": "ai", "checks": checks}


@app.get("/metrics", include_in_schema=False)
async def metrics():
    return Response(generate_latest(), media_type=CONTENT_TYPE_LATEST)


@app.get("/ai/status", tags=["ops"])
async def status():
    return {
        "provider": state.provider,
        "embeddings": state.store.embedder.name,
        "vectorSearch": "atlas" if state.store.atlas else "memory",
        "indexedProducts": await state.store.count(),
    }


@app.post("/ai/admin/reindex", tags=["ops"])
async def reindex(_: User = Depends(require_role("admin"))):
    return await state.indexer.sync_all()


# ----- search and recommendations -----


@app.get("/ai/search", tags=["search"])
async def semantic_search(
    request: Request,
    q: str = Query(min_length=2, max_length=200),
    currency: Currency = "USD",
    limit: int = Query(12, ge=1, le=48),
    category: str | None = None,
    maxPrice: float | None = Query(None, gt=0, le=1e9, allow_inf_nan=False),  # noqa: N803 (public query name)
    user: User | None = Depends(optional_user),
):
    await rate_limit(request, user, "search", settings().search_limit)
    started = time.perf_counter()
    items = await state.search.search(q, currency, limit, category, maxPrice)
    return {
        "query": q,
        "items": items,
        "tookMs": round((time.perf_counter() - started) * 1000),
        "engine": state.store.embedder.name,
    }


@app.get("/ai/similar/{product_id}", tags=["search"])
async def similar(
    product_id: str,
    request: Request,
    currency: Currency = "USD",
    limit: int = Query(8, ge=1, le=24),
    user: User | None = Depends(optional_user),
):
    await rate_limit(request, user, "search", settings().search_limit)
    return {"items": await state.search.similar(product_id, currency, limit)}


@app.get("/ai/recommendations", tags=["search"])
async def recommendations(
    request: Request,
    currency: Currency = "USD",
    user: User = Depends(current_user),
):
    await rate_limit(request, user, "search", settings().search_limit)
    return await state.search.for_user(user, currency)


# ----- assistant -----


class ChatTurn(BaseModel):
    role: Literal["user", "assistant"]
    text: str = Field(max_length=2000)


class ChatRequest(BaseModel):
    message: str = Field(min_length=1, max_length=1000)
    history: list[ChatTurn] = Field(default_factory=list, max_length=20)
    currency: Currency = "USD"
    locale: Literal["es", "en"] = "en"


MAX_LOCAL_RATE_KEYS = 10_000
_local_counts: dict[str, tuple[int, float]] = {}
ATOMIC_INCR_LUA = """
local c = redis.call('INCR', KEYS[1])
if c == 1 or redis.call('TTL', KEYS[1]) < 0 then
  redis.call('EXPIRE', KEYS[1], tonumber(ARGV[1]))
end
return c
"""


def _local_increment(key: str, window_seconds: int) -> int:
    """Bounded LRU chat/search limit counter kept in this process when Redis is off."""
    now = time.monotonic()
    if len(_local_counts) >= MAX_LOCAL_RATE_KEYS:
        for stale in [k for k, (_, expires) in _local_counts.items() if expires <= now]:
            del _local_counts[stale]
        while len(_local_counts) >= MAX_LOCAL_RATE_KEYS:
            _local_counts.pop(next(iter(_local_counts)))
    existing = _local_counts.pop(key, None)
    count, expires = existing if existing and existing[1] > now else (0, now + window_seconds)
    _local_counts[key] = (count + 1, expires)
    return count + 1


async def rate_limit(request: Request, user: User | None, kind: str, limit: int) -> None:
    cfg = settings()
    client_host = request.client.host if request.client else "unknown"
    who = user.id if user else request.headers.get("x-client-ip") or client_host
    key = f"ai:{kind}:{who}"
    if state.redis is None:
        count = _local_increment(key, cfg.chat_window_seconds)
    else:
        try:
            count = int(await state.redis.eval(ATOMIC_INCR_LUA, 1, key, cfg.chat_window_seconds))
        except Exception:
            return  # fail open, like the gateway limiter
    if count > limit:
        raise HTTPException(429, "Too many requests, try again in a few minutes")


@app.post("/ai/assistant", tags=["assistant"])
async def assistant(
    body: ChatRequest, request: Request, user: User | None = Depends(optional_user)
):
    await rate_limit(request, user, "chat", settings().chat_limit)
    result = await state.assistant.reply(
        [Turn(t.role, t.text) for t in body.history],
        body.message,
        user,
        body.currency,
        body.locale,
    )
    ASSISTANT.labels(result["provider"]).inc()
    return result


# ----- seller copywriter -----


class CopyRequest(BaseModel):
    title: str = Field(min_length=3, max_length=160)
    features: str = Field("", max_length=2000)
    category: str | None = None
    tone: Literal["professional", "friendly", "premium"] = "professional"
    locale: Literal["es", "en"] = "en"


@app.post("/ai/copywriter", tags=["seller"])
async def copywriter(
    body: CopyRequest, request: Request, user: User = Depends(require_role("seller"))
):
    await rate_limit(request, user, "chat", settings().chat_limit)
    return await state.copywriter.write(
        body.title, body.features, body.category, body.tone, body.locale
    )
