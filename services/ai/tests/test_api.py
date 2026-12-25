"""API tests against real MongoDB and Redis, with the neighbour services faked."""

import json

import pytest

from app.config import internal_key
from app.main import state
from tests.conftest import STORE, bearer, make_token


def test_health_and_status(client):
    assert client.get("/health").json() == {
        "status": "up",
        "service": "ai",
        "checks": {"mongodb": "up", "redis": "up"},
    }
    status = client.get("/ai/status").json()
    assert status["provider"] == "local"
    assert status["indexedProducts"] == 4


def test_semantic_search_in_spanish_returns_hydrated_products(client):
    res = client.get(
        "/ai/search", params={"q": "música para una batalla", "limit": 2, "currency": "BDT"}
    ).json()
    assert res["items"][0]["id"] == "p-boss"
    assert res["items"][0]["price"] == 8900 * 120  # BDT minor units from the catalog
    assert res["items"][0]["score"] > res["items"][1]["score"]


def test_price_and_category_filters(client):
    # ৳3,000 = $25: the $89 battle music is out, the $12 chimes are in.
    res = client.get(
        "/ai/search",
        params={"q": "battle music", "maxPrice": 300_000, "limit": 4, "currency": "BDT"},
    ).json()
    ids = [p["id"] for p in res["items"]]
    assert "p-boss" not in ids
    assert "p-chimes" in ids
    people = client.get("/ai/search", params={"q": "art", "category": "characters"}).json()
    assert [p["id"] for p in people["items"]] == ["p-hero"]


def test_similar_products_exclude_the_product_itself(client):
    items = client.get("/ai/similar/p-boss", params={"limit": 2}).json()["items"]
    assert items[0]["id"] == "p-chimes"
    assert "p-boss" not in [p["id"] for p in items]


def test_recommendations_use_history_or_fall_back_to_best_sellers(client, fake):
    token = make_token()
    assert client.get("/ai/recommendations").status_code == 401
    cold = client.get("/ai/recommendations", headers=bearer(token)).json()
    assert cold["basedOn"] == 0
    assert cold["items"][0]["id"] == "p-chimes"  # best seller

    fake.wishlist = ["p-boss"]
    warm = client.get("/ai/recommendations", headers=bearer(token)).json()
    fake.wishlist = []
    assert warm["basedOn"] == 1
    assert warm["items"][0]["id"] == "p-chimes"
    assert "p-boss" not in [p["id"] for p in warm["items"]]


def test_assistant_searches_with_a_budget(client):
    res = client.post(
        "/ai/assistant",
        json={"message": "busco efectos de sonido por menos de $20", "locale": "es"},
    ).json()
    assert res["provider"] == "local"
    assert res["tools"] == ["search_products"]
    assert [p["id"] for p in res["products"]] == ["p-chimes"]
    assert res["reply"].startswith("Encontré 1 opción por menos de $20.00")


def test_assistant_orders_need_a_session_and_tracking_works(client, fake):
    guest = client.post(
        "/ai/assistant", json={"message": "¿dónde está mi pedido?", "locale": "es"}
    ).json()
    assert "ingresa" in guest["reply"]

    fake.orders = [
        {"number": 5003, "status": "paid", "total": 240_000, "currency": "BDT", "items": []}
    ]
    mine = client.post(
        "/ai/assistant",
        json={"message": "mis pedidos", "locale": "es"},
        headers=bearer(make_token(sub="u-orders")),
    ).json()
    assert "#5003: paid, ৳2,400" in mine["reply"]

    tracked = client.post(
        "/ai/assistant", json={"message": "rastrea AR0000000001", "locale": "en"}
    ).json()
    assert "ready for the buyer to check" in tracked["reply"]
    assert "Deadline: 2026-10-02" in tracked["reply"]


def test_assistant_is_rate_limited(client):
    headers = {"x-client-ip": "203.0.113.9"}
    codes = [
        client.post("/ai/assistant", json={"message": "hola"}, headers=headers).status_code
        for _ in range(6)
    ]
    assert codes == [200] * 5 + [429]


def test_search_is_rate_limited_per_visitor(client):
    def search(ip):
        headers = {"x-client-ip": ip}
        return client.get("/ai/search", params={"q": "music"}, headers=headers).status_code

    codes = [search("203.0.113.10") for _ in range(21)]
    assert codes == [200] * 20 + [429]
    assert search("203.0.113.11") == 200


def test_only_the_gateway_can_use_the_service(client):
    for key in ("", "wrong"):
        headers = {"x-internal-key": key}
        assert client.get("/ai/search", params={"q": "music"}, headers=headers).status_code == 404
        body = {"message": "hola"}
        assert client.post("/ai/assistant", json=body, headers=headers).status_code == 404
        assert client.get("/health", headers=headers).status_code == 200


def test_production_needs_its_own_key(monkeypatch):
    monkeypatch.setenv("ENVIRONMENT", "production")
    monkeypatch.delenv("INTERNAL_API_KEY", raising=False)
    with pytest.raises(RuntimeError, match="INTERNAL_API_KEY"):
        internal_key()
    monkeypatch.setenv("INTERNAL_API_KEY", "private")
    assert internal_key() == "private"


def test_assistant_input_cannot_reach_other_internal_addresses(client, fake):
    before = len(fake.calls)
    for bad in ("../internal/orders/1", "AR1/../../x", "AR0000000001?x=1"):
        assert client.portal.call(state.services.track, bad) is None
        assert client.portal.call(state.services.product, bad) is None
    assert len(fake.calls) == before
    assert client.portal.call(state.services.track, " ar0000000001 ")["state"] == "reviewing"


def test_copywriter_is_for_sellers_only(client):
    body = {"title": "Cave Tiles", "features": "120 tiles; autotile ready"}
    assert client.post("/ai/copywriter", json=body).status_code == 401
    buyer = bearer(make_token(sub="u-buyer2"))
    assert client.post("/ai/copywriter", json=body, headers=buyer).status_code == 403
    seller = bearer(make_token(sub="u-seller", roles=("buyer", "seller"), store_id=STORE))
    res = client.post("/ai/copywriter", json=body, headers=seller)
    assert res.status_code == 200
    assert res.json()["bullets"] == ["120 tiles", "Autotile ready"]


def test_catalog_events_keep_the_index_fresh(client, fake):
    from app.config import settings
    from app.indexer import EventConsumer

    consumer = EventConsumer(settings().redis_url, state.indexer)

    async def run():
        await consumer.ensure_group()
        fake.products.append(
            {
                "id": "p-lantern",
                "slug": "lantern-props",
                "title": "Lantern Props",
                "description": "Twelve low-poly lanterns with one texture.",
                "category": "models-3d",
                "subcategory": "props",
                "tags": ["lantern"],
                "storeId": STORE,
                "storeName": "Pixel Foundry",
                "priceUsd": 2999,
                "status": "active",
            }
        )
        event = {"id": "evt-1", "type": "product.published", "data": {"productId": "p-lantern"}}
        await consumer.handle([("1-0", {"event": json.dumps(event)})])
        # The same event again is ignored (idempotency key).
        await consumer.handle([("1-1", {"event": json.dumps(event)})])
        fake.products[-1]["status"] = "archived"
        gone = {"id": "evt-2", "type": "product.unpublished", "data": {"productId": "p-lantern"}}
        found = await state.store.get("p-lantern")
        await consumer.handle([("1-2", {"event": json.dumps(gone)})])
        await consumer.handle([("1-3", {"event": "{broken"})])
        dlq = await consumer.redis.xlen("arcedia:events:dlq")
        await consumer.redis.aclose()
        return found, await state.store.get("p-lantern"), dlq

    found, after, dlq = client.portal.call(run)
    assert found["title"] == "Lantern Props"
    assert after is None
    assert dlq == 1
    fake.products.pop()


def test_search_falls_back_to_keywords_when_embeddings_fail(client, fake):
    original = state.search.embedder.embed_query

    async def broken(_text):
        raise RuntimeError("429 RESOURCE_EXHAUSTED")

    state.search.embedder.embed_query = broken
    try:
        res = client.get("/ai/search", params={"q": "music"}).json()
    finally:
        state.search.embedder.embed_query = original
    assert "GET /products" in fake.calls
    assert [p["id"] for p in res["items"]] == ["p-chimes", "p-hero", "p-boss", "p-forest"]
