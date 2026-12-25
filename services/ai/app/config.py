"""Settings. Like the Node services, `AI_<KEY>` overrides `<KEY>` so one process can host
several services with different values (the free demo bundle)."""

import os
from dataclasses import dataclass
from functools import lru_cache


def env(key: str, default: str = "") -> str:
    return os.environ.get(f"AI_{key}") or os.environ.get(key) or default


def in_production() -> bool:
    return env("ENVIRONMENT") == "production"


def internal_key() -> str:
    """Shared with the Node services. The fallback is public, so production must set its own."""
    key = env("INTERNAL_API_KEY")
    if in_production() and key in ("", "dev-internal-key"):
        raise RuntimeError("Set INTERNAL_API_KEY to the same private value as the API")
    return key or "dev-internal-key"


def service_url(service: str, port: int) -> str:
    """`<SERVICE>_URL` if set; with API_PUBLIC_URL (hosted without a private network) the
    gateway's key-protected route; otherwise the local port."""
    if url := env(f"{service.upper()}_URL"):
        return url
    if api := env("API_PUBLIC_URL"):
        return f"{api.rstrip('/')}/api/_svc/{service}"
    return f"http://localhost:{port}"


REDIS_OFF = {"", "none", "off", "disabled", "false", "memory"}


def redis_enabled(url: str) -> bool:
    """An empty REDIS_URL or `disabled`/`none`/`off` turns Redis off (see the Node services)."""
    return url.strip().lower() not in REDIS_OFF


@dataclass(frozen=True)
class Settings:
    mongo_uri: str
    mongo_db: str
    redis_url: str
    jwks_url: str
    internal_key: str
    catalog_url: str
    orders_url: str
    trades_url: str
    engagement_url: str
    gemini_api_key: str
    gemini_model: str
    gemini_fallback_model: str
    embedding_model: str
    consume_events: bool
    index_on_boot: bool
    # Protects the free Gemini quota: assistant messages per user (or IP) per window.
    chat_limit: int
    chat_window_seconds: int
    # Searches use the same quota (each one is embedded), per user or IP in the same window.
    search_limit: int
    # Without Redis (no catalog events) the index is re-synced on this interval.
    resync_interval_seconds: int


@lru_cache
def settings() -> Settings:
    return Settings(
        mongo_uri=env("MONGODB_URI", "mongodb://localhost:27017/?directConnection=true"),
        mongo_db=env("MONGODB_DB", "ai"),
        # Read directly so that an empty value means "off" rather than the local default.
        redis_url=os.environ.get(
            "AI_REDIS_URL", os.environ.get("REDIS_URL", "redis://localhost:6379")
        ),
        jwks_url=env("JWKS_URL") or service_url("identity", 4001) + "/.well-known/jwks.json",
        internal_key=internal_key(),
        catalog_url=service_url("catalog", 4002),
        orders_url=service_url("orders", 4003),
        trades_url=service_url("trades", 4005),
        engagement_url=service_url("engagement", 4006),
        gemini_api_key=env("GEMINI_API_KEY"),
        gemini_model=env("GEMINI_MODEL", "gemini-3.5-flash-lite"),
        gemini_fallback_model=env("GEMINI_FALLBACK_MODEL", "gemini-3.5-flash"),
        embedding_model=env("GEMINI_EMBEDDING_MODEL", "gemini-embedding-001"),
        consume_events=env("CONSUME_EVENTS", "true") == "true",
        index_on_boot=env("INDEX_ON_BOOT", "true") == "true",
        chat_limit=int(env("CHAT_LIMIT", "30")),
        chat_window_seconds=int(env("CHAT_WINDOW_SECONDS", "600")),
        search_limit=int(env("SEARCH_LIMIT", "120")),
        resync_interval_seconds=int(env("RESYNC_INTERVAL_SECONDS", "300")),
    )
