"""HTTP clients for the data the AI service reads from other services.

Product data comes from catalog (never from its database). Calls made on behalf of a user
(their orders, their wishlist) forward the user's own access token, so the owning service
applies its usual authorization.
"""

from __future__ import annotations

import logging
import re
import time
from typing import Any
from urllib.parse import quote, urlencode

import httpx

from .config import Settings

log = logging.getLogger("ai.clients")

# What the assistant is asked for ends up in an internal address, so only real ones pass.
SLUG = re.compile(r"[a-z0-9-]{1,120}")
TRADE = re.compile(r"AR\d{8,12}")

# Tests swap the network for an httpx.MockTransport that fakes the other services.
transport_override: httpx.AsyncBaseTransport | None = None


class Services:
    def __init__(self, cfg: Settings, transport: httpx.AsyncBaseTransport | None = None):
        self.cfg = cfg
        # Every call carries the internal key: in the free demo the neighbours are reached
        # through the gateway's key-protected /api/_svc/<service> route.
        self.http = httpx.AsyncClient(
            timeout=8.0,
            transport=transport or transport_override,
            headers={"x-internal-key": cfg.internal_key},
        )
        self._rate: tuple[float, float] | None = None

    async def close(self) -> None:
        await self.http.aclose()

    async def _get(self, url: str, token: str | None = None) -> Any:
        headers = {"Authorization": f"Bearer {token}"} if token else {}
        try:
            res = await self.http.get(url, headers=headers)
        except httpx.HTTPError as error:
            log.warning("GET %s failed: %s", url, error)
            return None
        if res.status_code >= 400:
            log.info("GET %s -> %s", url, res.status_code)
            return None
        return res.json()

    # ----- catalog -----

    async def export_products(
        self, ids: list[str] | None = None, *, strict: bool = False, page_size: int = 2000
    ) -> list[dict]:
        if ids is not None:
            if not ids:
                return []
            all_rows: list[dict] = []
            # Catalog caps /internal/products/export at 500 explicit IDs per request.
            for start in range(0, len(ids), 500):
                chunk = ids[start : start + 500]
                rows = await self._get(
                    f"{self.cfg.catalog_url}/internal/products/export?ids={quote(','.join(chunk))}"
                )
                if rows is None:
                    if strict:
                        raise RuntimeError("Catalog export failed")
                    return []
                all_rows.extend(rows)
            return all_rows

        all_rows = []
        skip = 0
        # Paginate through the entire active catalog so products beyond the per-page cap
        # are indexed instead of silently purged by Indexer.sync_all().
        while True:
            rows = await self._get(
                f"{self.cfg.catalog_url}/internal/products/export?limit={page_size}&skip={skip}"
            )
            if rows is None:
                if strict:
                    raise RuntimeError("Catalog export failed")
                return []
            all_rows.extend(rows)
            if len(rows) < page_size:
                break
            skip += len(rows)
        return all_rows

    async def products_by_ids(self, ids: list[str], currency: str = "USD") -> list[dict]:
        """Display-ready summaries (price in the viewer's currency), in the order given."""
        if not ids:
            return []
        try:
            res = await self.http.post(
                f"{self.cfg.catalog_url}/products/by-ids",
                json={"ids": ids, "currency": currency},
            )
            rows = res.json() if res.status_code < 400 else []
        except httpx.HTTPError as error:
            log.warning("by-ids failed: %s", error)
            rows = []
        by_id = {r["id"]: r for r in rows}
        return [by_id[i] for i in ids if i in by_id]

    async def product(self, slug: str, currency: str = "USD") -> dict | None:
        if not SLUG.fullmatch(slug):
            return None
        return await self._get(f"{self.cfg.catalog_url}/products/{slug}?currency={currency}")

    async def usd_to_bdt(self) -> float:
        now = time.monotonic()
        if self._rate and now - self._rate[1] < 3600:
            return self._rate[0]
        res = await self._get(f"{self.cfg.catalog_url}/currency/rates")
        rate = float(((res or {}).get("rates") or {}).get("BDT") or 122)
        self._rate = (rate, now)
        return rate

    async def keyword_search(
        self,
        query: str,
        currency: str,
        limit: int,
        category: str | None = None,
        max_price_minor: float | None = None,
    ) -> list[dict]:
        """Catalog's own search (Atlas Search): the fallback when embeddings are unavailable."""
        params = {"q": query, "currency": currency, "limit": str(limit)}
        if category:
            params["category"] = category
        if max_price_minor:
            params["maxPrice"] = str(int(max_price_minor // 100))  # catalog takes major units
        res = await self._get(f"{self.cfg.catalog_url}/products?{urlencode(params)}")
        return (res or {}).get("items", [])

    async def bestsellers(self, currency: str = "USD", limit: int = 8) -> list[dict]:
        res = await self._get(
            f"{self.cfg.catalog_url}/products?sort=bestselling&limit={limit}&currency={currency}"
        )
        return (res or {}).get("items", [])

    # ----- on behalf of the user -----

    async def my_orders(self, token: str) -> list[dict]:
        res = await self._get(f"{self.cfg.orders_url}/orders", token=token)
        if isinstance(res, dict):
            return res.get("items", [])
        return res or []

    async def wishlist_ids(self, token: str) -> list[str]:
        return await self._get(f"{self.cfg.engagement_url}/wishlist/ids", token=token) or []

    async def track(self, reference: str) -> dict | None:
        number = reference.strip().upper()
        if not TRADE.fullmatch(number):
            return None
        return await self._get(f"{self.cfg.trades_url}/trades/track/{number}")
