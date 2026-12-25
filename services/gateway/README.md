# API gateway

The only public entry point (`/api/*`). It forwards each resource to the service that owns it
and adds the cross-cutting concerns.

|               |                                                  |
| ------------- | ------------------------------------------------ |
| Port          | 4000                                             |
| Routing table | [`src/routing/routes.ts`](src/routing/routes.ts) |

- **Resource routing**: `/api/products` → catalog, `/api/auth` → identity, `/api/realtime` →
  engagement (WebSockets), and so on. Bodies are streamed, never parsed.
- **Internal endpoints are unreachable** from outside (`/internal/*` → 404).
- **Zero trust**: the gateway forwards the bearer token; each service verifies it itself.
- **Rate limiting in Redis** (shared by all replicas): 20/min for sign-in endpoints, 120/min for
  writes, 600/min for reads, per client. The website forwards the visitor's address with
  `WEB_PROXY_KEY`; without that key the gateway ignores `x-client-ip`.
- **Circuit breaker per service** with fast `503 + Retry-After` while it is open.
- **API composition**: `GET /api/storefront/home` builds the home page from catalog and
  identity in one call, degrading sections that fail.
- **Aggregated health** (`/api/health`) and a **unified Swagger UI** (`/docs`) with a selector
  per service. Specs are fetched live and rewritten to go through the gateway.
  Off in production unless `API_DOCS=true`. `/metrics` then needs the `x-internal-key` header.

```bash
npm run build -w @arcedia/gateway && npm start -w @arcedia/gateway
npm test -w @arcedia/gateway    # 25 tests (routing, breaker, e2e with fake services)
```
