# Arcedia — Full-System SQA, Architecture, Security & UX Audit Report

## 1. Executive Summary

- **Overall Verdict:** **Not ready (~38% Industry Launch Readiness — Early Alpha / Academic Prototype)** *(core SafeTrade held-money invariants are strong, but 4 S1 Critical defects, 28 S2 High defects, 6 confirmed Mobile UI/UX defects (`MOB-01`–`MOB-06`), 14 structural marketplace business-logic gaps (`BIZ-01`–`BIZ-14`), and unbuilt Phase 3 digital file delivery/compliance must be resolved before commercial launch; see Sections 15–18).*
- **Audit Scope:** Commit `cdede68` (`feat/arcedia-dev`), 447/447 non-asset source files read (100%), 40 connectivity paths traced, PostgreSQL-backed e2e suites run for `orders`, `payments`, `trades` (plus all non-DB unit suites), and real built Next.js 16 app audited in-browser across 360 / 768 / 1280 / 1920 px viewports. *(Live MongoDB/Redis/AI runtime suites were BLOCKED due to missing MongoDB 8, Redis 8, Docker, and Python `.venv` on host; see Section 12.)*

### Findings by Severity
| Severity | Count | Finding IDs |
|---|---:|---|
| **S1 Critical** | **4** | `SEC-01`, `SEC-02`, `FUN-01`, `UIX-01` |
| **S2 High** | **28** | `SEC-03`–`SEC-11`, `FUN-02`–`FUN-07`, `API-01`–`API-03`, `API-05`, `API-07`, `DATA-01`, `REL-01`–`REL-04`, `REL-07`, `UIX-02`, `UIX-03` |
| **S3 Medium** | **32** | `SEC-12`–`SEC-14`, `FUN-08`–`FUN-13`, `API-04`, `API-06`, `API-08`, `DATA-02`–`DATA-04`, `PERF-01`–`PERF-03`, `REL-05`, `REL-06`, `REL-08`, `UIX-04`–`UIX-12`, `TEST-01`, `TEST-02` |
| **S4 Low** | **7** | `DATA-05`, `UIX-13`–`UIX-15`, `CODE-01`, `CODE-02`, `TEST-03` |
| **S5 Trivial** | **3** | `CODE-03`–`CODE-05` |
| **Total** | **74** | |

### Findings by Category
| Category | Count | S1 | S2 | S3 | S4 | S5 |
|---|---:|---:|---:|---:|---:|---:|
| `SEC` (Security) | 14 | 2 | 9 | 3 | 0 | 0 |
| `FUN` (Functional Logic) | 13 | 1 | 6 | 6 | 0 | 0 |
| `API` (API & Client Integration) | 8 | 0 | 5 | 3 | 0 | 0 |
| `DATA` (Data & Persistence) | 5 | 0 | 1 | 3 | 1 | 0 |
| `PERF` (Performance) | 3 | 0 | 0 | 3 | 0 | 0 |
| `REL` (Reliability & Operations) | 8 | 0 | 5 | 3 | 0 | 0 |
| `UIX` (UI/UX & Accessibility) | 15 | 1 | 2 | 9 | 3 | 0 |
| `CODE` (Code Quality) | 5 | 0 | 0 | 0 | 2 | 3 |
| `TEST` (Testing & QA) | 3 | 0 | 0 | 2 | 1 | 0 |
| **Total** | **74** | **4** | **28** | **32** | **7** | **3** |

### Top 10 Risks
1. **`SEC-01` (S1/P0):** Gateway checks raw undecoded `req.path`, allowing percent-encoded paths (`/api/users/%69nternal/lookup`, `/api/ai/%69nternal/...`) to bypass `isInternalPath` and—for `services/ai`—receive automatic `x-internal-key` injection.
2. **`SEC-02` (S1/P0):** Gateway WebSocket `upgrade` handler (`/api/realtime`) bypasses all Express security middleware (header stripping, IP sanitization, rate limiting, circuit breakers, `Origin` check), compounded by Socket.IO's `origin: true, credentials: true` (`SEC-07`).
3. **`UIX-01` (S1/P0 — CONFIRMED):** Every creator store page (`/[locale]/s/[slug]`) crashes at runtime because `t('products')` omits `{ name: store.name }` (screenshot: [store-page-crash.png](file:///c:/d/Projects/Arcedia/audit/screenshots/store-page-crash.png)).
4. **`FUN-01` (S1/P0):** AI local assistant crashes with `TypeError: NoneType >= float` whenever Gemini chat and embeddings both fail over to keyword search (`score: None`).
5. **`FUN-06` (S2/P0):** Concurrent `POST /checkout` requests create duplicate orders and double-reserve stock because `carts` is not locked `FOR UPDATE` and no `Idempotency-Key` exists.
6. **`FUN-07` & `REL-06` (S2/P0 & S3/P1 — CONFIRMED):** Stripe Connect `onboard()` creates duplicate orphaned accounts and resets `payoutsEnabled` on repeat calls, and publishes `store.payouts_enabled` directly to Redis (confirmed live test failure without Redis).
7. **`REL-01` & `API-01` (S2/P0):** Uncaught `refreshTokens()` timeout in `apps/web/src/proxy.ts` crashes ALL GET pages with HTTP 500 during gateway blips/cold starts, while `/api/bff/*` client calls lack 401 refresh/redirect handling.
8. **`REL-02` & `REL-03` (S2/P0 & S2/P1 — CONFIRMED):** Redis Streams consumer orphans PEL messages on crash (no `XAUTOCLAIM`), has an `indexOf('event') + 1` bug, holds PG transactions open during Redis I/O in `OutboxRelay`, and omits `.on('error')` on all `ioredis` clients (confirmed live stderr flood).
9. **`DATA-01` (S2/P0):** `Indexer.sync_ids` permanently deletes live products from the AI vector index whenever `catalog` returns a transient HTTP/network error.
10. **`SEC-03`, `SEC-04`, `API-05` (S2/P0):** `JWT_PRIVATE_KEY` silently falls back to an ephemeral key in production; `mfaToken` is reusable for 5 minutes (and leaked in Google OAuth callback URLs via `SEC-06`); shared Socket.IO client never disconnects on logout.

---

## 2. Project Overview

### Purpose, Users, Roles & Main Features
**Arcedia** is a multi-vendor digital game-creator marketplace (built for GED 1005) where creators sell original game work: **ready-made assets** (art, 3D models, music/SFX, UI kits, scripts, maps), **mods for an approved list of games**, and **custom commissions**. It explicitly prohibits game accounts, in-game items/currency, and save files.

Its headline feature is **SafeTrade** (escrow-style held payments):
- Each order line creates one independent **trade** and one **held payment transfer**.
- For ready-made assets, the buyer gets a review period (default 48h; 2m in demo mode) while payment stays held.
- For commissions, the creator delivers within the promised days (default listing days; 5m in demo mode), and the buyer can approve, request revisions (up to the listing's limit), or open a dispute.
- Approval or review-timer expiry releases the held transfer to the creator; missed delivery deadlines or buyer-favoring dispute resolutions refund the buyer.
- *Current scope note:* File upload and locked-file unlocking (Phase 3) are not implemented yet—creators currently mark work delivered with a text message only. Payments run in simulated or Stripe test mode (`sk_test_`).

**User Roles (`ROLES` in `packages/contracts/src/auth.ts`):**
- **Guest (unauthenticated):** Browse home/search/categories/stores/listings, view reviews/reputation, manage a guest cart (`x-cart-id` cookie), track a trade by public reference (`/track/[number]`), use the AI shopping assistant, sign in / register / Google OAuth / demo login.
- **Buyer (`buyer`):** All guest capabilities plus checkout (delivery email + commission brief), simulated/Stripe payments, saved payment methods, SafeTrade approval/revision/dispute actions, verified-purchase reviews & helpful votes, wishlist, real-time buyer–creator chat, notifications, profile/2FA/password/session management, and opening a creator store (`/sell`).
- **Creator / Seller (`seller`):** All buyer capabilities plus Creator Center (`/seller`): create/edit listings (with AI copywriter & Cloudinary image uploads), manage incoming orders & SafeTrade deliveries, respond to disputes, reply to reviews, view sales analytics & payouts, and Stripe Connect payout onboarding.
- **Administrator (`admin`):** Admin moderation dashboard (`/admin`): view platform KPIs, suspend/reactivate users & change roles, suspend/reactivate stores, block/unblock listings, resolve escalated disputes (full refund, partial refund, reject), trigger AI reindexing, and view audit logs.

### Tech Stack & Versions (Verified from `package.json` & `services/ai/requirements.txt`)
| Layer | Technology & Version |
|---|---|
| Runtime | Node.js `v24.18.0` (engine `>=22`), npm `11.16.0` workspaces, Python `3.13` (AI service) |
| Frontend | Next.js `16.x` (App Router, standalone output), React `19.x`, TypeScript `6.0.3`, Tailwind CSS `4.x`, `next-intl`, Zustand, Socket.IO client, `@stripe/react-stripe-js` |
| Backend Services (7) | NestJS (Express adapter), TypeScript `6.0.3`, `class-validator` / `class-transformer`, `jose` (RS256 JWT/JWKS), `argon2`, `otplib`, `nestjs-pino`, `prom-client`, `http-proxy-middleware` |
| AI Service (1) | FastAPI, Uvicorn, Pydantic v2, `google-genai` (Gemini API), `motor` / PyMongo, `PyJWT`, `httpx`, `redis` |
| Databases & Messaging | PostgreSQL `17` (Drizzle ORM + `pg` for `identity`, `orders`, `payments`, `trades`), MongoDB `8` (Mongoose for `catalog`, `engagement`; Motor for `ai` vectors), Redis `8` (`ioredis` Streams + rate limiting; optional in-memory fallback for single-process demo) |
| Testing & Tooling | Vitest `4.1.11`, Supertest, Node `node:test` (Cloudflare relay), Pytest + Ruff (AI), Prettier `3.9.9` |
| Deployment & Observability | Docker Compose, Render Blueprint (`render.yaml`, 3 containers), Cloudflare Pages Worker Relay (`wrangler.jsonc`), OpenTelemetry, Jaeger, Prometheus, Grafana |

### Folder Structure
- `apps/web/` (147 source files): Next.js App Router storefront, BFF proxy (`/api/bff/[...path]`), auth route handlers, i18n (`en.json`, `es.json` — 637 keys each), components, and unit tests.
- `packages/contracts/` (11 files): Shared domain types, 28 event contracts, money/currency math (`USD`, `BDT`), listing validation (`listingProblem`), trade state definitions.
- `packages/demo-data/` (11 files): Deterministic RFC 4122 v5 UUIDs, Mulberry32 PRNG, 8 categories, 12 demo users, 8 stores, 64 listings, demo reviews & orders.
- `packages/service-kit/` (20 files): Shared NestJS bootstrap, `JwtAuthGuard`, `EventBus` (Redis Streams + in-memory fallback), `OutboxRelay`, `createPgPool`, Pino logging, Prometheus metrics, `/health`.
- `services/gateway/` (21 files): API gateway, reverse proxy (33 route prefixes), WebSocket upgrade proxy, circuit breaker, rate limiter, storefront home composition, OpenAPI aggregator.
- `services/identity/` (35 files): Auth (Argon2id, RS256 JWKS, refresh rotation, TOTP 2FA, Google OAuth, demo login), users, stores, admin moderation, audit log.
- `services/catalog/` (24 files): Listings CRUD, Atlas/`$text` search, faceted filters, suggestions, FX rates, Cloudinary upload signing, transactional stock reservations.
- `services/orders/` (36 files): Guest & user carts, authoritative checkout quoting, order placement, order saga, buyer/seller/admin order views & sales analytics.
- `services/payments/` (36 files): Payment intents (Mock & Stripe), saved payment methods, held transfers with exclusive release/refund locking, Connect onboarding, Stripe webhooks.
- `services/trades/` (26 files): SafeTrade state machine, immutable `trade_events` timeline, timer sweeper, disputes & admin resolution.
- `services/engagement/` (25 files): Reviews & store reputation, buyer–seller chat, Socket.IO realtime gateway, notifications & SMTP mailer, wishlist.
- `services/ai/` (22 files): Semantic vector search (Atlas Vector Search + in-memory fallback), personalized recommendations, Gemini tool-calling shopping assistant + local fallback, AI listing copywriter, event-driven indexer.
- `deploy/` (11 files) & `scripts/` (3 files): Single-process API bundle (`deploy/api/server.mjs`), Cloudflare relay (`deploy/cloudflare/relay.js`), observability configs, Windows local launcher (`scripts/local.mjs`), multi-process runner (`scripts/run-all.mjs`), procedural art generator (`scripts/listing-art.mjs`).

---

## 3. Architecture, Patterns & Tactics

### Architecture Style & Layers
Arcedia uses a **Polyglot Microservices Architecture** with a **Backend-for-Frontend (BFF)** layer in Next.js, an **API Gateway** (`services/gateway`), **Database-per-Service** isolation (4 logical PostgreSQL DBs + 3 MongoDB DBs), and **Event-Driven Choreography** over Redis Streams (`arcedia:events`) backed by a **Transactional Outbox** in PostgreSQL services. For free-tier/local demos, `deploy/api/server.mjs` collapses all 7 NestJS services into a single Node.js process sharing an in-memory `EventBus` while preserving internal HTTP boundaries on `127.0.0.1:4101–4106`.

```mermaid
flowchart TB
    Browser["Browser (Next.js Client + Socket.IO)"]
    CF["Cloudflare Pages Relay (relay.js)"]
    Web["apps/web (Next.js 16 SSR + BFF /api/bff/*)"]
    GW["services/gateway (:4000)\nProxy, Rate Limit, Circuit Breaker, Storefront Composition"]

    subgraph NestServices["NestJS Microservices"]
        ID["identity (:4001)\nAuth, JWKS, Users, Stores"]
        CA["catalog (:4002)\nListings, Search, Stock, FX"]
        OR["orders (:4003)\nCart, Checkout, Orders"]
        PA["payments (:4004)\nIntents, Transfers, Refunds, Stripe"]
        TR["trades (:4005)\nSafeTrade State Machine, Disputes"]
        EN["engagement (:4006)\nReviews, Chat, WS, Mail, Wishlist"]
    end

    AI["services/ai (:8000, FastAPI)\nVector Search, Assistant, Copywriter"]

    PG[("PostgreSQL 17\nidentity | orders | payments | trades")]
    MG[("MongoDB 8\ncatalog | engagement | ai")]
    RD[("Redis 8\nStreams, Rate Limits, Idempotency\n(optional in-memory fallback)")]
    EXT["External Services\nGoogle OAuth | Stripe | Cloudinary | Gemini | SMTP | open.er-api"]

    Browser -->|HTTPS| CF --> Web
    Browser <-->|WSS /api/realtime/socket.io| GW
    Web -->|HTTP + x-web-key| GW
    GW --> ID & CA & OR & PA & TR & EN & AI
    ID & OR & PA & TR --> PG
    CA & EN & AI --> MG
    ID & CA & OR & PA & TR & EN & AI <-->|arcedia:events| RD
    ID & CA & PA & EN & AI -.-> EXT
```

### Design Patterns Actually Used (and Violations)
| Pattern | Where Used (File Examples) | Observed Violations |
|---|---|---|
| **BFF + API Gateway** | `apps/web/src/app/api/bff/[...path]/route.ts`, `services/gateway/src/routing/proxy.ts` | Gateway `upgrade` handler (`setup.ts:43`) bypasses all Express middleware; percent-encoded paths bypass `isInternalPath`. |
| **Transactional Outbox** | `packages/service-kit/src/bus/pg-outbox.ts`, `orders`, `payments`, `trades`, `identity` | `OutboxRelay` performs Redis I/O inside an open PG transaction; `identity` (`loginWithGoogle`, `StoresService.update`) and `payments` (`store.payouts_enabled`) bypass outbox and publish directly to Redis. |
| **Choreographed Sagas** | `orders/src/saga/order-saga.ts`, `payments/src/payments/payments.saga.ts`, `trades/src/trades/trades.saga.ts` | `OrderSaga` & `PaymentsSaga` sweepers lack re-entrancy guards; `EventBus` never runs `XAUTOCLAIM` for dead PID consumers. |
| **State Machine + Optimistic/Pessimistic Locking** | `trades/src/trades/trade-moves.ts`, `trades.service.ts:107` (`FOR UPDATE`), `payments.service.ts:316` (`held -> releasing/refunding`) | `CheckoutService.place` deletes cart items without locking `carts`; `DisputesService.sellerRespond` omits `sellerDeadline` guard. |
| **Shared Kernel** | `packages/contracts`, `packages/service-kit` | `metrics.ts` uses one global Prometheus registry across all services in single-process bundle; `tsconfig.base.json` disables `strictPropertyInitialization`. |
| **Zero-Trust JWT Verification** | `packages/service-kit/src/auth/jwt-auth.guard.ts`, `services/ai/app/auth.py` | Gateway unnecessarily registers `AuthModule`, triggering JWKS fetches on `@Public()` routes; `apps/web` `requireUser()` ignores JWT `exp`. |
| **Provider / Strategy Pattern** | `payments/src/providers/{mock,stripe}.provider.ts`, `ai/app/embeddings.py` (`GeminiEmbedder` / `HashingEmbedder`) | Dual fallback (`Assistant._local` + keyword search `score: None`) crashes with `TypeError`. |

### Architectural Tactics Assessment
- **Availability:** `createPgPool` attaches error listeners for serverless Postgres drops; `CircuitBreaker` in gateway; `HealthRegistry` 3s timeouts; DB-persisted SafeTrade timers; Cloudflare 502 with `Retry-After: 60`. **Missing:** Redis `XAUTOCLAIM` for orphaned PEL entries; `.on('error')` listeners on `ioredis` clients; Next.js `error.tsx` boundaries; timeouts on Gemini API calls; half-open single-probe limit in `CircuitBreaker`.
- **Performance:** Long-poll `XREADGROUP BLOCK 20000`; `PG_POOL_MAX=4` for 512MB Render tier; Next.js ISR (`revalidate: 60` on home); parallel `Promise.all` fetches in SSR pages; MongoDB Atlas Search + Vector Search with local fallbacks. **Missing:** Partial indexes on `outbox(id) WHERE published_at IS NULL` in all 4 PG services; FK indexes on `refresh_tokens`, `recovery_codes`, `order_lines`, `dispute_messages`; batching in `EventNotifications` (`product.price_changed` N+1) and `SearchService.for_user` (30-query N+1); pagination caps on `$skip`.
- **Security:** Argon2id password hashing + dummy hash timing defense; RS256 JWT/JWKS; refresh token rotation with family reuse detection; AES-256-GCM TOTP secret encryption; `timingSafeEqual` on `x-internal-key` (in `JwtAuthGuard` and `ai`); Stripe raw-body HMAC verification; HTML escaping in `Mailer`; SSRF regex validation in `ai/app/clients.py`; CSRF `isCrossSite` check in `apps/web`. **Missing:** Path decoding before `isInternalPath` & `AUTH_PATHS` in gateway; WebSocket upgrade middleware; mandatory `JWT_PRIVATE_KEY` in production; single-use `mfaToken`; OAuth `redirectUri` allowlist & PKCE; atomic Redis rate-limit Lua scripts; strict CORS on Socket.IO gateway; non-timing-leaky `/metrics` auth; `secure` flag on `CART_COOKIE`/`CURRENCY_COOKIE`.
- **Modifiability & Testability:** Strong monorepo workspace separation, deterministic `@arcedia/demo-data`, 200+ unit & e2e tests across services. **Missing:** `apps/web/vitest.config.ts` excludes `.test.tsx` (zero component tests); Windows-compatible `scripts/run-all.mjs` and `main.ts` guards; clean env docs (`.env.example` drifts from code).
- **Usability:** Bilingual EN/ES (637 keys in full parity), dual currency (USD/BDT), live SafeTrade countdown & timeline, AI shopping assistant, skeleton loaders. **Missing:** `error.tsx` recovery UI; form labels, `role="alert"`, focus trap in `PaymentOverlay`, keyboard `Escape` handling, WCAG AA color contrast on stone-400/emerald-500/rose-500, confirmation dialogs on destructive actions, `generateMetadata` on 21/29 pages.

---

## 4. Entities & Data Model

```mermaid
erDiagram
    %% Identity (PostgreSQL: identity)
    USERS ||--o{ REFRESH_TOKENS : "has sessions"
    USERS ||--o{ RECOVERY_CODES : "has 2FA codes"
    USERS ||--o| STORES : "owns"
    USERS ||--o{ AUDIT_EVENTS : "subject/actor"

    %% Catalog (MongoDB: catalog)
    STORE_VIEWS ||--o{ PRODUCTS : "lists"
    PRODUCTS ||--o{ RESERVATIONS : "reserved in"

    %% Orders (PostgreSQL: orders)
    CARTS ||--o{ CART_ITEMS : "contains"
    ORDERS ||--o{ SELLER_ORDERS : "splits into (1 per line)"
    ORDERS ||--o{ ORDER_LINES : "has"
    SELLER_ORDERS ||--o{ ORDER_LINES : "owns"
    ORDERS ||--o{ STATUS_HISTORY : "tracks"

    %% Payments (PostgreSQL: payments)
    PAYMENTS ||--o{ TRANSFERS : "splits into held"
    PAYMENTS ||--o{ REFUNDS : "refunds"
    CONNECTED_ACCOUNTS ||--o{ TRANSFERS : "receives payout"
    PAYMENT_CUSTOMERS ||--o{ PAYMENT_METHODS : "saves"

    %% Trades (PostgreSQL: trades)
    TRADES ||--o{ TRADE_EVENTS : "immutable timeline"
    TRADES ||--o| DISPUTES : "freezes via"
    DISPUTES ||--o{ DISPUTE_MESSAGES : "thread"

    %% Engagement (MongoDB: engagement)
    STORE_OWNERS ||--o{ REVIEWS : "rated by"
    STORE_OWNERS ||--o{ CONVERSATIONS : "chats in"
    CONVERSATIONS ||--o{ MESSAGES : "contains"

    %% Cross-Service Logical Links
    ORDERS ||--|| PAYMENTS : "order_id (cross-DB)"
    SELLER_ORDERS ||--|| TRADES : "seller_order_id (cross-DB)"
    SELLER_ORDERS ||--|| TRANSFERS : "seller_order_id (cross-DB)"
    PRODUCTS ||--o{ VECTORS : "product_id (MongoDB: ai)"
    USERS ||--o{ WISHLIST_ITEMS : "user_id (MongoDB: engagement)"
    USERS ||--o{ NOTIFICATIONS : "user_id (MongoDB: engagement)"
```

*(Transactional `outbox` tables exist independently in `identity`, `orders`, `payments`, and `trades` PostgreSQL databases; `webhook_events` exists in `payments`.)*

---

## 5. System Flows

### 5.1 Authentication, Token Refresh & Google OAuth Flow
```mermaid
sequenceDiagram
    participant U as Browser
    participant W as Next.js (proxy.ts / API)
    participant G as Gateway
    participant I as Identity Service
    participant PG as Postgres (identity)
    participant GO as Google OAuth

    U->>W: POST /api/auth/login {email, password}
    W->>G: POST /api/auth/login (x-web-key, x-client-ip)
    G->>G: RateLimiter (auth 20/min)
    G->>I: POST /auth/login
    I->>I: LoginThrottleService check
    alt Throttled
        I-->>U: 429 Too Many Requests
    else Allowed
        I->>PG: SELECT user (lower email) + Argon2id verify (or DUMMY_HASH)
        alt Invalid or Suspended
            I-->>U: 401 / 403
        else TOTP Enabled
            I-->>W: 200 {mfaRequired: true, mfaToken (5m)}
            W-->>U: Show 2FA prompt
            U->>W: POST /api/auth/login-2fa {mfaToken, code}
            W->>G: POST /api/auth/login/2fa
            G->>I: Verify mfaToken + TOTP/recovery code -> issue tokens
        else Success
            I->>PG: INSERT refresh_tokens (SHA-256)
            I-->>W: 200 {accessToken (5m RS256), refreshToken (30d)}
            W-->>U: Set httpOnly arc_at & arc_rt cookies
        end
    end

    Note over U,W: Subsequent GET page navigation with expired arc_at
    U->>W: GET /en/account
    W->>G: POST /api/auth/refresh {refreshToken}
    alt Gateway timeout (>5s)
        W-->>U: 500 Unhandled AbortError (BUG: REL-01)
    else Reuse detected (rotated_at != null)
        I->>PG: Revoke entire token family
        I-->>W: 401 -> clear cookies -> redirect /login
    else Rotated
        I-->>W: New accessToken + refreshToken -> set cookies
    end

    Note over U,GO: Google OAuth
    U->>W: GET /api/auth/google?locale=en
    W->>G: GET /api/auth/google/url
    W-->>U: Set arc_oauth cookie + 302 to Google
    GO-->>W: GET /api/auth/google/callback?code&state
    W->>G: POST /api/auth/google {code, redirectUri}
    G->>I: Exchange code + verify Google ID token JWKS
    alt MFA Required
        W-->>U: 302 /en/login?mfa=<token> (BUG: SEC-06 leaks mfaToken in URL)
    else Success
        W-->>U: Set arc_at & arc_rt cookies + 302 /en
    end
```

### 5.2 Checkout, Stock Reservation, Payment & SafeTrade Creation Flow
```mermaid
sequenceDiagram
    participant U as Browser
    participant W as Next.js BFF
    participant G as Gateway
    participant O as Orders
    participant C as Catalog
    participant P as Payments
    participant T as Trades
    participant E as Engagement
    participant B as EventBus (Redis/Mem)

    U->>W: POST /api/bff/checkout {currency, delivery}
    W->>G: POST /api/checkout
    G->>O: CheckoutService.place()
    O->>C: POST /internal/quote (authoritative prices & stock)
    alt Insufficient stock or commission qty > 1
        C-->>O: 400 -> 400 to UI
    else Quoted
        O->>O: PG TX: INSERT orders, seller_orders (1/line), order_lines, outbox(order.placed), DELETE cart_items
        O-->>U: 201 {id: orderId} -> redirect /pay/[orderId]
    end

    O->>B: order.placed (via OutboxRelay 500ms)
    par Stock Reservation
        B->>C: StockService.onOrderPlaced() (Mongo TX)
        alt Stock depleted
            C->>B: stock.rejected
            B->>O: OrderSaga -> cancel(orderId) -> order.cancelled
        else Reserved (30m TTL)
            C->>B: stock.reserved
        end
    and Trade Creation
        B->>T: TradesService.createForOrder() -> trades (awaiting_payment)
    end

    U->>W: POST /api/bff/payments/intents {orderId}
    W->>G: POST /api/payments/intents -> P
    P->>O: GET /internal/orders/:id
    P->>P: Create PaymentIntent (Mock or Stripe)
    U->>W: Confirm card (Mock /confirm-test or Stripe confirmPayment)
    alt Stripe Webhook / Mock Success
        P->>P: PG TX: payment=succeeded, INSERT held transfers (1/line), outbox(payment.succeeded)
        P->>B: payment.succeeded
        B->>O: OrderSaga.markPaid() -> outbox(order.paid)
        B->>C: StockService.commit() (salesCount++)
        B->>T: TradesService.fundOrder() -> asset: reviewing | commission: in_progress -> outbox(trade.funded)
        B->>E: EventNotifications -> DB + Socket.IO ('trade', 'notification') + SMTP
    else Payment Failed / Order Expired (30m sweeper)
        P->>B: payment.failed (or OrderSaga.cancelExpired -> order.cancelled)
        B->>C: StockService.release()
        B->>T: TradesService.cancelOrder()
    end
```

### 5.3 SafeTrade Delivery, Approval, Dispute & Held-Money Settlement Flow
```mermaid
sequenceDiagram
    participant S as Creator
    participant B as Buyer
    participant A as Admin
    participant T as Trades Service
    participant P as Payments Service
    participant O as Orders Service
    participant E as Engagement (WS/Mail)

    S->>T: POST /trades/:id/deliver {message}
    T->>T: TX FOR UPDATE: in_progress -> reviewing (set review_until) + trade_events + outbox(trade.delivered)
    T-->>E: trade.delivered -> push WS 'trade' + notification

    alt Buyer requests changes (revisions_left > 0)
        B->>T: POST /trades/:id/request-changes {message}
        T->>T: TX: reviewing -> in_progress (revisions_left--, reset deliver_by)
    else Buyer approves OR review_until expires (30s sweeper)
        B->>T: POST /trades/:id/approve
        T->>T: TX: reviewing -> completed + outbox(trade.completed)
        T-->>P: trade.completed
        P->>P: UPDATE transfers SET payout_due=true + atomic claim held->releasing
        P->>P: Stripe Transfer (or Mock) -> status=released + outbox(payout.released)
        P-->>T: payout.released -> settled_at=now() + outbox(trade.settled)
    else Delivery deadline missed (30s sweeper)
        T->>T: TX: in_progress -> refunded + outbox(trade.refund_due)
        T-->>P: trade.refund_due -> atomic claim held->refunding -> Stripe Refund -> reversed + outbox(refund.succeeded)
    else Buyer opens dispute (in_progress or reviewing)
        B->>T: POST /disputes {tradeId, reason, description, amount?}
        T->>T: TX: -> disputed (clear timers) + INSERT disputes + outbox(trade.disputed, dispute.opened)
        alt Seller accepts OR Admin resolves
            A->>T: POST /admin/disputes/:id/resolve {resolution, amount?}
            T->>T: TX: disputed -> completed (creator / partial) OR refunded (full) + outbox(trade.completed / trade.refund_due)
            T-->>P: Partial refund -> refund() then release() remaining held share
            P-->>O: refund.succeeded -> OrdersService.applyRefund()
        end
    end
```

### 5.4 Realtime Chat, AI Assistant & Background Indexing Flows
```mermaid
sequenceDiagram
    participant U as Browser
    participant W as Next.js
    participant G as Gateway
    participant EN as Engagement
    participant AI as AI Service (FastAPI)
    participant CA as Catalog
    participant GM as Gemini API

    Note over U,EN: Realtime WebSocket
    U->>W: GET /api/realtime-token
    W-->>U: {token, url: PUBLIC_GATEWAY_URL, path: /api/realtime/socket.io}
    U->>G: WS Upgrade /api/realtime/socket.io (bypasses gateway middleware — BUG: SEC-02)
    G->>EN: RealtimeGateway.handleConnection (RS256 verify -> join user:<id>, store:<id>)
    U->>EN: POST /conversations/:id/messages
    EN-->>U: Emit 'message' to participant rooms

    Note over U,GM: AI Assistant & Event Indexing
    U->>W: POST /api/bff/ai/assistant {message, history, currency, locale}
    W->>G: POST /api/ai/assistant (Gateway injects x-internal-key)
    G->>AI: Rate limit -> Assistant.reply()
    AI->>GM: generate_content (tool loop: search_products, get_product, my_orders, track_trade)
    alt Gemini succeeds
        AI-->>U: 200 {reply, products, provider: "gemini"}
    else Gemini fails / no key
        AI->>AI: Assistant._local() -> SearchService.search()
        alt Embedding also fails (keyword fallback score=None)
            AI-->>U: 500 TypeError NoneType >= float (BUG: FUN-01)
        else Local vector search succeeds
            AI-->>U: 200 {reply, products, provider: "local"}
        end
    end
    CA-->>AI: product.{published,updated,unpublished,price_changed} -> Indexer.sync_ids()
```

---

## 6. Baseline Health

- **Git Commit Audited:** `cdede68f27fa45e4c10f622a55c117dc1d266d37` (`2026-12-25 21:18:59 +0600` — `Merge pull request #2 from Tahasinur/phase-2/trades`)
- **Working Branch:** `feat/arcedia-dev`
- **Host Environment:** Windows, Node.js `v24.18.0`, npm `11.16.0`, Python `3.14` (`pytest`, `ruff` installed globally; no `services/ai/.venv`), PostgreSQL `16` (`C:\Program Files\PostgreSQL\16\bin`). **Not installed on host:** MongoDB 8, Redis 8, Docker.

| Check | Exact Command | Result | Errors, Warnings & Notes |
|---|---|---|---|
| **Install (lockfile)** | `npm ci` | **PASS** (exit 0, 7m 27s) | Added 813 packages. 4 deprecation warnings (`@esbuild-kit/esm-loader`, `@esbuild-kit/core-utils`, `node-domexception`, `prom-client@15.1.3`). 11 `npm warn allow-scripts` notices (`esbuild`, `@parcel/watcher`, `@scarf/scarf`, `@swc/core`, `protobufjs`, `workerd`). Reports 8 moderate vulnerabilities. |
| **Format check (TS)** | `npm run format:check` | **PASS** (exit 0) | `All matched files use Prettier code style!` |
| **Build & Type check** | `npm run build` | **PASS** (exit 0) | All 3 packages (`contracts`, `service-kit`, `demo-data`), all 7 NestJS services, and Next.js `16.5.3` (Turbopack, 55 static/dynamic routes, TypeScript check 9.4s) built with 0 errors. *(Note: `build` runs `build:packages` twice—once explicitly and once via `--workspaces`.)* |
| **Lint (TS)** | `npm run lint` | **PASS** (exit 0) | `oxlint` passed with 0 warnings and 0 errors across 8 workspaces (`catalog`, `engagement`, `gateway`, `identity`, `orders`, `payments`, `trades`, `web` — 274 files). **Gap:** `packages/*` (`contracts`, `demo-data`, `service-kit`) have no `lint` script. |
| **Lint & Format (Python)** | `ruff check .` & `ruff format --check .` (in `services/ai`) | **PASS** (exit 0) | `All checks passed!`, `17 files already formatted`. |
| **Dependency Audit** | `npm audit` | **WARN** (8 moderate) | 8 moderate dev/build vulnerabilities: `esbuild <=0.24.2` (`GHSA-67mh-4wv8-2f99`, via `drizzle-kit` -> `@esbuild-kit/*`) and `terser 5.0.0-5.51.2` (`GHSA-6jpm-p5cq-9q44`, via `@opennextjs/cloudflare`). No runtime production vulnerabilities reported. |
| **Relay Tests** | `npm run test:relay` | **PASS** (exit 0) | 5/5 tests passed (`deploy/cloudflare/relay.test.mjs`). |
| **Package & Web Unit Tests** | `SKIP_REDIS_TESTS=1 REDIS_URL=disabled npm test -w <pkg>` | **PASS** (exit 0) | `@arcedia/contracts` 7/7; `@arcedia/demo-data` 10/10; `@arcedia/service-kit` 11 passed, 4 skipped (Redis); `@arcedia/web` 30/30. |
| **Service Pure Unit Specs** | `npx vitest run --globals` on 5 unit specs | **PASS** (exit 0) | `circuit-breaker.spec.ts` (1), `mock.provider.spec.ts` (3), `pricing.spec.ts` (2), `trade-moves.spec.ts` (4), `mailer.spec.ts` (1) — 11/11 passed. |
| **Orders E2E (PG16)** | `TEST_DATABASE_URL=postgres://arcedia:arcedia@127.0.0.1:5433 npm test -w @arcedia/orders` | **PASS** (exit 0) | 24/24 passed. Stderr flooded with `[ioredis] Unhandled error event: AggregateError` and `OutboxRelay` `MaxRetriesPerRequestError` (confirming `REL-03`). |
| **Trades E2E (PG16)** | `TEST_DATABASE_URL=... npm test -w @arcedia/trades` | **PASS** (exit 0) | 23/23 passed. |
| **Payments E2E (PG16)** | `TEST_DATABASE_URL=... npm test -w @arcedia/payments` | **FAIL** (exit 1) | 25/26 passed; 1 failed (`enables payouts for sellers in simulated mode`) because `PaymentsService.onboard` publishes `store.payouts_enabled` directly to Redis instead of the outbox (confirming `REL-06`). |
| **Identity E2E (PG16)** | `TEST_DATABASE_URL=... npm test -w @arcedia/identity` | **BLOCKED / FAIL** (exit 1) | `beforeAll` failed with `MaxRetriesPerRequestError` (26 skipped) because `test/setup-env.ts` hardcodes Redis `localhost:6379` and `LoginThrottleService` fails closed without Redis. |
| **Gateway E2E** | `npm test -w @arcedia/gateway` | **BLOCKED / FAIL** (exit 1) | `routes.spec.ts` (11/11) & `circuit-breaker.spec.ts` (1/1) passed; `gateway.e2e-spec.ts` timed out in `beforeAll` (10s hook timeout, 13 skipped) without Redis. |
| **Catalog & Engagement E2E** | `npm test -w @arcedia/catalog` / `@arcedia/engagement` | **BLOCKED** | MongoDB 8 and Redis 8 not installed on host (`catalog.e2e-spec.ts` hung retrying `ioredis` with unhandled error events). |
| **AI Service Tests (Python)** | `pytest -q` (in `services/ai`) | **BLOCKED** (exit 4) | `ModuleNotFoundError: No module named 'jwt'` — no Python lockfile or `.venv` present (`requirements.txt` only). |
| **Coverage** | N/A | **NOT CONFIGURED** | Project has no `test:coverage` script or coverage thresholds in any `package.json` or `vitest.config.ts`. |
| **Local Stack Start** | `node scripts/local.mjs` | **BLOCKED** | Requires MongoDB 8 (`mongod.exe` not installed on host). Built `apps/web` started cleanly via `next start` for Phase 5 UI/UX verification. |

**Checks Missing from Project:**
- No code-coverage script or minimum coverage gate (`@vitest/coverage-v8` not configured).
- No `lint` script in `packages/contracts`, `packages/demo-data`, or `packages/service-kit`.
- No `.test.tsx` React component tests (`apps/web/vitest.config.ts` only includes `src/**/*.test.ts` despite `@testing-library/react` being installed).
- No Python lockfile (`requirements.txt` is unpinned/unlocked) and no Python dependency vulnerability audit (`pip-audit`).
- No end-to-end browser test suite (Playwright/Cypress).

---

## 7. Frontend ↔ Backend Connectivity Matrix

*Notes on Runtime Column:*
- **CONFIRMED (PG E2E):** Exercised live against local PostgreSQL 16 via Supertest e2e suites (`orders`, `payments`, `trades`).
- **CONFIRMED (Web BFF/SSR):** Exercised live in Phase 5 against the built Next.js 16 production server (`apps/web`) via browser + fixture gateway.
- **BLOCKED (Mongo/Redis):** Live backend execution requires MongoDB 8 and/or Redis 8 not installed on this host; statically traced end-to-end across client, BFF, gateway proxy, controller, DTO, and service.

| ID | UI Trigger | Client Function | Method + Path | Server Handler (via Gateway) | Auth | Req Match | Res Match | Loading / Error / Empty | Runtime Result | Findings |
|---|---|---|---|---|---|---|---|---|---|---|
| CX-01 | Home page load | `api('/storefront/home')` (`[locale]/page.tsx:14`) | `GET /api/storefront/home?currency=` | `gateway:StorefrontController.home` | Public | Match | Match | Loading: skeleton; Error: **blank below hero**; Empty: hidden | CONFIRMED (Web SSR) / BLOCKED (Mongo) | `UIX-04` |
| CX-02 | Home page (authed) | `api('/ai/recommendations')` (`[locale]/page.tsx:21`) | `GET /api/ai/recommendations?currency=` | `ai:recommendations` | JWT | Match | Match | Error: `.catch(() => [])`; Empty: hidden | BLOCKED (Mongo/AI) | `PERF-02`, `SEC-09` |
| CX-03 | Header categories | `api('/categories')` (`Header.tsx:17`) | `GET /api/categories` | `catalog:ProductsController.categories` | Public | Match | Match | Error: `.catch(() => [])` | CONFIRMED (Web SSR) / BLOCKED (Mongo) | — |
| CX-04 | Header cart badge | `api('/cart/count')` (`Header.tsx:18`) | `GET /api/cart/count` | `orders:CartController.count` | Public / Cart cookie | Match | Match | Error: `.catch(() => ({count:0}))` | CONFIRMED (PG E2E) | `FUN-12` |
| CX-05 | Header unread bell | `api('/notifications/unread')` (`Header.tsx:21`) | `GET /api/notifications/unread` | `engagement:NotificationsController.unread` | JWT | Match | Match | Error: `.catch(() => ({count:0}))` | BLOCKED (Mongo) | — |
| CX-06 | SearchBox typing | `fetch('/api/bff/products/suggest?q=')` (`SearchBox.tsx:30`) | `GET /api/products/suggest?q=` | `catalog:ProductsController.suggest` | Public | Match | Match | Debounced + AbortController; Error: silent | BLOCKED (Mongo) | `FUN-02`, `UIX-09` |
| CX-07 | Search page SSR | `api('/products?...')` (`search/page.tsx:55`) | `GET /api/products` | `catalog:ProductsController.search` | Public | Match | Match | Loading: skeleton; Error: **unhandled (no error.tsx)**; Empty: `noResults` | CONFIRMED (Web SSR) / BLOCKED (Mongo) | `UIX-03`, `PERF-03` |
| CX-08 | Search semantic fallback | `api('/ai/search?q=...')` (`search/page.tsx:73`) | `GET /api/ai/search` | `ai:semantic_search` | Optional JWT | Match | Match | Error: `.catch(() => [])` | BLOCKED (Mongo/AI) | `FUN-10` |
| CX-09 | Product detail SSR | `api('/products/:slug')` (`p/[slug]/page.tsx:16`) | `GET /api/products/:slug?currency=` | `catalog:ProductsController.bySlug` | Public | Match | Match | 404 -> `notFound()`; other errors unhandled | CONFIRMED (Web SSR) / BLOCKED (Mongo) | `UIX-03` |
| CX-10 | Product related/similar | `api('/ai/similar/:id')` & `api('/products/:slug/related')` (`p/[slug]/page.tsx:32-44`) | `GET /api/ai/similar/:id`, `GET /api/products/:slug/related` | `ai:similar`, `catalog:ProductsController.related` | Public | Match | Match | `.catch(() => [])` | BLOCKED (Mongo/AI) | `SEC-12`, `SEC-09` |
| CX-11 | Store page SSR | `api('/stores/:slug')` + `api('/products?store=')` (`s/[slug]/page.tsx:17-30`) | `GET /api/stores/:slug`, `GET /api/products` | `identity:StoresController.bySlug`, `catalog:ProductsController.search` | Public | Match | Match | **Crashes on `t('products')` missing `{name}`**; no empty state | CONFIRMED (Web SSR) | `UIX-01`, `UIX-14` |
| CX-12 | Add to cart / Buy now | `fetch('/api/bff/cart/items')` (`ProductPurchase.tsx:41`) | `POST /api/cart/items` | `orders:CartController.add` | Public / JWT | Match | Match | Loading: spinner; **network error sticks in `busy` forever** | CONFIRMED (PG E2E) | `API-03`, `FUN-12` |
| CX-13 | Wishlist toggle | `call('/api/bff/wishlist...')` (`ProductSocial.tsx:32-55`) | `GET /wishlist/ids`, `POST /wishlist`, `DELETE /wishlist/:id` | `engagement:WishlistController` | JWT | Match | Match | Optimistic toggle with rollback | BLOCKED (Mongo) | `FUN-05` |
| CX-14 | Wishlist remove page | `call('/api/bff/wishlist/:id')` (`WishlistRemove.tsx:22`) | `DELETE /api/wishlist/:productId` | `engagement:WishlistController.remove` | JWT | Match | Match | **Swallows error & leaves `busy=true` forever** | BLOCKED (Mongo) | `API-04` |
| CX-15 | Reviews list/sort/vote/post | `call('/api/bff/reviews...')` (`Reviews.tsx:48,120-132`) | `GET /reviews/products/:id`, `POST /reviews`, `POST /reviews/:id/helpful` | `engagement:ReviewsController` | Public / JWT | Match | Match | Form has error; **sort/page/vote have no loading or error handling** | BLOCKED (Mongo) | `FUN-03`, `API-04`, `UIX-08` |
| CX-16 | Ask creator / Chat | `call('/api/bff/conversations...')` (`ProductSocial.tsx:68`, `Messages.tsx:58-123`) | `POST /conversations`, `GET /conversations`, `GET /conversations/:id`, `POST /conversations/:id/messages` | `engagement:ChatController` | JWT | Match | Match | **Send error invisible when thread open**; no send `busy`; thread-switch race | BLOCKED (Mongo) | `API-02`, `FUN-04`, `FUN-09` |
| CX-17 | Notifications dropdown | `call('/api/bff/notifications...')` (`NotificationBell.tsx:66-71`) | `GET /notifications`, `POST /notifications/read` | `engagement:NotificationsController` | JWT | Match | Match | Swallows errors; optimistic unread clear without rollback | BLOCKED (Mongo) | `API-04` |
| CX-18 | Realtime Socket.IO | `useRealtime` (`realtime.ts:10-48`) + `/api/realtime-token` | `GET /api/realtime-token` -> `WSS /api/realtime/socket.io` | `gateway:upgrade` -> `engagement:RealtimeGateway` | JWT | Match | Match | **Never disconnects on logout**; stale token fallback; unhandled `.then` | BLOCKED (Mongo) | `SEC-02`, `SEC-07`, `API-05` |
| CX-19 | AI Assistant chat | `call('/api/bff/ai/assistant')` (`AssistantWidget.tsx:64`) | `POST /api/ai/assistant` | `ai:assistant` | Optional JWT | Match | Match | Loading + error bubble | BLOCKED (Mongo/AI) | `FUN-01`, `SEC-08`, `REL-04` |
| CX-20 | Login / Register / 2FA | `call('/api/auth/...')` (`AuthForm.tsx:101-104`) | `POST /api/auth/{login,register,login-2fa}` | `identity:AuthController` | Public | Match | Match | Loading + inline error (no `role="alert"`) | BLOCKED (Redis) | `SEC-04`, `API-01`, `UIX-08` |
| CX-21 | Demo Login | `call('/api/auth/demo')` (`AuthForm.tsx:44`) | `POST /api/auth/demo` | `identity:AuthController.demo` | Public | Match | Match | **`try/finally` with no `catch`** | BLOCKED (Redis) | `SEC-10`, `API-04` |
| CX-22 | Google OAuth | `GET /api/auth/google` -> `/callback` (`AuthForm.tsx:17`) | `GET /auth/google/url`, `POST /auth/google` | `identity:AuthController.{googleUrl,googleLogin}` | Public | Match | Match | Unhandled `fetch` throws; **`mfaToken` leaked in URL** | BLOCKED (External) | `SEC-05`, `SEC-06` |
| CX-23 | Logout | `fetch('/api/auth/logout')` (`AccountMenu.tsx:39`) | `POST /api/auth/logout` | `identity:AuthController.logout` | Cookie | Match | Match | Ignores `res.ok`, no `try/catch`, **socket stays open** | CONFIRMED (Web) | `API-04`, `API-05` |
| CX-24 | Currency preference | `fetch('/api/prefs')` (`Preferences.tsx:19`) | `POST /api/prefs` | `apps/web:api/prefs/route.ts` | Public | **Missing `Content-Type`** | Match | Ignores `res.ok`, no `try/catch` | CONFIRMED (Web) | `API-04`, `SEC-13` |
| CX-25 | Token auto-refresh | `refreshTokens()` (`proxy.ts:29`, `bff/[...path]/route.ts:22`) | `POST /api/auth/refresh` | `identity:AuthController.refresh` | Refresh cookie | Match | Match | **Timeout throws 500 in `proxy.ts`**; `/api/bff/*` client calls lack 401 retry | BLOCKED (Redis) | `REL-01`, `API-01` |
| CX-26 | Cart view & qty update | `call('/api/bff/cart...')` (`CartClient.tsx:20-39`) | `GET /cart`, `PATCH /cart/items/:sku`, `DELETE /cart/items/:sku` | `orders:CartController` | Public / JWT | Match | Match | **Initial load error hidden behind infinite skeleton**; rapid click race | CONFIRMED (PG E2E) | `API-02`, `API-06` |
| CX-27 | Checkout quote & place | `call('/api/bff/checkout...')` (`CheckoutClient.tsx:22-34`) | `POST /checkout/quote`, `POST /checkout` | `orders:CheckoutController` | JWT | Match | Match | Good validation & `busy`; minor currency-switch race | CONFIRMED (PG E2E) | `FUN-06`, `API-08` |
| CX-28 | Order detail & cancel | `api('/orders/:id')`, `call('/api/bff/orders/:id/cancel')` (`OrderActions.tsx:16`) | `GET /orders/:id`, `POST /orders/:id/cancel` | `orders:OrdersController` | JWT | Match | Match | 404/403 unhandled on page; **cancel has no confirm, no `busy`, no `catch`** | CONFIRMED (PG E2E) | `UIX-02`, `UIX-03`, `API-04` |
| CX-29 | Payment intent & confirm | `call('/api/bff/payments/...')` (`PayClient.tsx:105-187`) | `POST /payments/intents`, `GET /payments/orders/:id`, `POST /payments/:id/{confirm-test,pay-saved}` | `payments:PaymentsController`, `MethodsController` | JWT | Match | Match | **Webhook timeout shows "Declined"**; L332 unhandled `.then` | CONFIRMED (PG E2E) | `API-07`, `FUN-11` |
| CX-30 | Saved payment methods | `call('/api/bff/payments/methods...')` (`PaymentMethods.tsx:44-126`) | `GET/POST/DELETE /payments/methods...` | `payments:MethodsController` | JWT | Match | Match | Good `busy`, confirm on delete, toasts | CONFIRMED (PG E2E) | `DATA-04` |
| CX-31 | SafeTrade detail & actions | `api('/trades/:id')`, `call('/api/bff/trades/:id/...')` (`TradeActions.tsx:30`) | `GET /trades/:id`, `POST /trades/:id/{deliver,request-changes,approve}` | `trades:TradesController` | JWT | Match | Match | Good confirm on approve & `busy`; stale `message` sent on approve | CONFIRMED (PG E2E) | `UIX-15` |
| CX-32 | Public trade tracking | `api('/trades/track/:number')` (`track/[number]/page.tsx:12`) | `GET /trades/track/:reference` | `trades:TradesController.track` | Public | Match | Match | `.catch(() => null)` -> `notFound` | CONFIRMED (PG E2E) | — |
| CX-33 | Disputes open & thread | `call('/api/bff/disputes...')`, `call('/api/bff/admin/disputes/:id/resolve')` (`OrderActions.tsx:56`, `DisputeThread.tsx:22`) | `POST /disputes`, `GET /disputes/:id`, `POST /disputes/:id/{messages,respond,escalate}`, `POST /admin/disputes/:id/resolve` | `trades:DisputesController` | JWT / Seller / Admin | **Partial refund sends `0`/`NaN` when empty** | Match | **No `busy`, no confirm on refund/escalate**; page 404/403 unhandled | CONFIRMED (PG E2E) | `UIX-02`, `UIX-03`, `FUN-08` |
| CX-34 | Account profile, avatar, password, 2FA, sessions | `call('/api/bff/users/me...')`, `call('/api/bff/auth/2fa/...')` (`components/account/*`) | `PATCH /users/me`, `POST /users/me/avatar/signature`, `POST /users/me/password`, `DELETE /users/me/sessions/:id`, `POST /auth/2fa/{setup,enable,disable}` | `identity:UsersController`, `AuthController` | JWT | Match | Match | **`SessionsList` no `catch`/`busy`/confirm**; `AvatarUploader` XHR `JSON.parse` hang | BLOCKED (Redis) | `API-03`, `API-04`, `SEC-11` |
| CX-35 | Open creator store | `call('/api/bff/stores')` (`OpenStoreForm.tsx:22`) | `POST /api/stores` | `identity:StoresController.open` | JWT | Match | Match | BFF strips tokens & sets fresh `authCookies` | BLOCKED (Redis) | `FUN-13` |
| CX-36 | Seller products CRUD & uploads | `call('/api/bff/seller/products...')`, `call('/api/bff/seller/uploads/signature')`, `call('/api/bff/ai/copywriter')` (`ProductForm.tsx`, `CopywriterPanel.tsx`) | `GET/POST/PATCH /seller/products`, `POST /seller/uploads/signature`, `POST /ai/copywriter` | `catalog:ProductsController`, `UploadsController`, `ai:copywriter` | Seller | Match | Match | Option/variant desync; no upload `busy`; 404 unhandled on edit page | BLOCKED (Mongo/AI) | `UIX-06`, `UIX-03`, `SEC-14` |
| CX-37 | Seller payouts & onboarding | `api('/seller/payouts')`, `call('/api/bff/seller/payouts/onboarding')` (`ConnectPayouts.tsx:15`) | `GET /seller/payouts`, `POST /seller/payouts/onboarding` | `payments:PaymentsController.{payouts,onboard}` | Seller | Match | Match | **No `try/catch`, no `busy`**; table missing `<thead>` | CONFIRMED (PG E2E — **FAILED**) | `FUN-07`, `REL-06`, `API-04` |
| CX-38 | Seller review reply | `call('/api/bff/reviews/:id/reply')` (`ReviewReply.tsx:34`) | `POST /api/reviews/:id/reply` | `engagement:ReviewsController.reply` | Seller | Match | Match | Never resets `busy`/`open` on success | BLOCKED (Mongo) | `UIX-15` |
| CX-39 | Admin dashboard & actions | `api('/admin/...')`, `call('/api/bff/admin/...')` (`admin/page.tsx`, `AdminAction.tsx:28`) | `GET /admin/{stats,orders/stats,users,stores,products,disputes,audit}`, `PATCH /admin/{users,stores,products}/:id` | `identity`, `orders`, `catalog`, `trades` | Admin | Match | Match | **`AdminAction` no `catch`, no confirm on danger**; raw enum strings; no `<thead>` | BLOCKED (Redis/Mongo) | `UIX-02`, `UIX-12`, `API-04` |
| CX-40 | **Unused Backend Endpoints (No UI Caller)** | *(None in `apps/web`)* | `GET /stores/mine`, `PATCH /stores/mine`, `GET /admin/catalog-stats`, `GET /admin/orders`, `GET /admin/payments`, `POST /ai/admin/reindex`, `GET /ai/status`, `GET /currency/rates`, `GET /api/docs/:service/openapi.json` | Respective controllers | Various | N/A | N/A | N/A — backend-only or unexposed in UI | CODE-VERIFIED | `CODE-03` |

---

## 8. Findings (Grouped by Category, Sorted by Severity)

### Security (`SEC`)

#### [SEC-01] Percent-Encoded Path Normalization Bypass of `isInternalPath` & Automatic `x-internal-key` Injection on AI Service
- **Severity / Priority:** S1 Critical / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/gateway/src/routing/proxy.ts:91-106`, `services/gateway/src/routing/routes.ts:59`
- **Steps to reproduce:** Send `POST /api/users/%69nternal/lookup` or `GET /api/ai/%69nternal/...` to the gateway.
- **Expected:** Gateway normalizes and decodes the path before `isInternalPath()`, returning `404 Not found` and never forwarding `/internal/*` or injecting `x-internal-key`.
- **Actual:** Express `req.path` preserves `%69`, bypassing `isInternalPath(path)`. Downstream NestJS/Express decodes `%69` to `i` and matches internal routes; for `ai`, line 106 also injects the real `x-internal-key`.
- **Evidence:** `const path = req.path.slice('/api'.length); if (isInternalPath(path)) ... if (route.service === 'ai') req.headers['x-internal-key'] = internalKey;`
- **Root cause:** `isInternalPath()` and `resolveRoute()` inspect raw undecoded `req.path` without percent-decoding or POSIX path normalization.
- **Impact:** Unauthenticated callers can reach internal service routes (`/internal/*`), and on `services/ai` gain automatic `x-internal-key` privilege.
- **Recommended fix:** Decode and POSIX-normalize `req.path` (rejecting invalid `%` sequences with 400 and any `..` segment) before `isInternalPath()`, `resolveRoute()`, `GATEWAY_OWNED`, and `AUTH_PATHS`.
- **Acceptance criteria:** `POST /api/users/%69nternal/lookup`, `/api/orders/%2e%2e/internal/orders/1`, and `/api/ai/%69nternal` all return 404/400 in gateway e2e tests.
- **Effort:** S
- **Depends on:** None

#### [SEC-02] WebSocket Upgrade Handler Bypasses All Gateway Security Middleware
- **Severity / Priority:** S1 Critical / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/gateway/src/setup.ts:43-49`
- **Steps to reproduce:** Initiate an HTTP `Upgrade: websocket` request to `/api/realtime/...` with a forged `x-internal-key`, `x-web-key`, or `x-client-ip` header.
- **Expected:** Upgrade requests pass through `x-internal-key` stripping, IP sanitization, `isInternalPath`, rate limiting, circuit breaking, and `Origin` allowlist checks.
- **Actual:** `server.on('upgrade', ...)` forwards any `req.url?.startsWith('/api/realtime')` directly to `proxies.websocket.upgrade(...)`, bypassing the entire Express middleware stack.
- **Evidence:** `server.on('upgrade', (req, socket, head) => { if (req.url?.startsWith('/api/realtime')) proxies.websocket.upgrade(req as never, socket as never, head); else socket.destroy(); });`
- **Root cause:** Node `http.Server` `upgrade` events do not traverse Express middleware.
- **Impact:** Attackers bypass gateway rate limits, circuit breakers, `Origin` checks, and header sanitization on WebSocket upgrades.
- **Recommended fix:** Strip `x-internal-key` and `x-web-key`, validate `Origin` against `corsOrigins`, enforce connection rate limits, and check decoded `isInternalPath` inside the `upgrade` listener.
- **Acceptance criteria:** Unit/e2e test confirms unauthorized `Origin` and forged `x-internal-key` on `/api/realtime/socket.io` upgrades are rejected or stripped.
- **Effort:** M
- **Depends on:** SEC-01

#### [SEC-03] Silent Ephemeral RS256 Key Generation in Production When `JWT_PRIVATE_KEY` Is Unset
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/identity/src/config.ts:12`, `services/identity/src/keys/keys.service.ts:28-33`
- **Steps to reproduce:** Start `services/identity` with `NODE_ENV=production` and `JWT_PRIVATE_KEY` unset.
- **Expected:** Startup fails fast (matching `secretEnv()` behavior for `INTERNAL_API_KEY` and `ENCRYPTION_KEY`).
- **Actual:** Logs a warning and generates a random in-memory RS256 keypair.
- **Evidence:** `if (!pem) { this.logger.warn('JWT_PRIVATE_KEY not set: generated an ephemeral key (development only)'); const pair = await generateKeyPair('RS256', { extractable: true }); ... }`
- **Root cause:** `jwtPrivateKey` uses `optionalServiceEnv` instead of enforcing a production guard.
- **Impact:** Every restart invalidates all active tokens, and multi-replica deployments mint incompatible tokens across instances.
- **Recommended fix:** Throw at startup when `isProduction() && !this.config.jwtPrivateKey`.
- **Acceptance criteria:** Booting `KeysService` with `NODE_ENV=production` and empty `JWT_PRIVATE_KEY` throws a startup error.
- **Effort:** S
- **Depends on:** None

#### [SEC-04] Reusable `mfaToken` (No Single-Use Enforcement) & Unpinned JWT Algorithm
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/identity/src/auth/auth.service.ts:142-181`, `services/identity/src/keys/keys.service.ts:69-77`
- **Steps to reproduce:** Complete password login on a 2FA-enabled user to receive `mfaToken`, then call `POST /auth/login/2fa` twice with the same `mfaToken` and valid TOTP/recovery codes.
- **Expected:** `mfaToken` is single-use (consumed on first successful verification) and verified with `algorithms: ['RS256']`.
- **Actual:** `mfaToken` can be replayed for its full 5-minute TTL to mint unlimited sessions, and `jwtVerify` omits `algorithms: ['RS256']`.
- **Evidence:** `const { payload } = await jwtVerify(mfaToken, await this.keys.publicKey(), { issuer: JWT_ISSUER, audience: 'arcedia-mfa' });` (and `identity.e2e-spec.ts:145-160` reuses the same `mfaToken` twice).
- **Root cause:** No `jti` claim or server-side consumed-token tracking; missing `algorithms` pin.
- **Impact:** Any intercepted `mfaToken` (see also `SEC-06`) can be replayed repeatedly.
- **Recommended fix:** Add `jti` to `signMfaToken`, mark `jti` consumed in Redis/DB on first use (atomic `SET NX EX 300`), and pin `algorithms: ['RS256']`.
- **Acceptance criteria:** Second `POST /auth/login/2fa` with the same `mfaToken` returns 401.
- **Effort:** S
- **Depends on:** None

#### [SEC-05] Unvalidated `redirectUri` & Missing Server-Side `state`/PKCE in Google OAuth
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/identity/src/auth/dto/auth.dto.ts:68-86`, `services/identity/src/auth/google.service.ts:28-54`
- **Steps to reproduce:** Call `GET /auth/google/url?redirectUri=http://attacker.example/cb&state=12345678` or replay an attacker's authorization `code` to `POST /auth/google`.
- **Expected:** `redirectUri` is checked against a strict server-side allowlist; PKCE (`code_verifier`) and server-bound `state` prevent login CSRF.
- **Actual:** Any valid URL passes `@IsUrl({ require_tld: false })`, and `identity` performs no PKCE or `state` validation.
- **Evidence:** `export class GoogleUrlDto { @IsUrl({ require_tld: false }) redirectUri: string; @IsString() @Length(8, 200) state: string; }`
- **Root cause:** OAuth state is only checked in `apps/web` (`arc_oauth` cookie), while the `identity` API accepts arbitrary `redirectUri` and unverified codes.
- **Impact:** Login CSRF risk and unnecessary redirect-URI attack surface on the identity API.
- **Recommended fix:** Enforce `GOOGLE_REDIRECT_URIS` allowlist in `GoogleService`, require HTTPS in production, and implement PKCE.
- **Acceptance criteria:** Non-allowlisted `redirectUri` returns 400; OAuth exchange includes `code_verifier`.
- **Effort:** M
- **Depends on:** None

#### [SEC-06] Google OAuth Callback Leaks `mfaToken` in URL Query String & Leaves `arc_oauth` Cookie Set
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/app/api/auth/google/callback/route.ts:8-24`
- **Steps to reproduce:** Sign in via Google on an account with 2FA enabled.
- **Expected:** `mfaToken` is stored in a short-lived `httpOnly` cookie; `arc_oauth` cookie is cleared on every callback path; `locale` is whitelisted (`'en' | 'es'`).
- **Actual:** Redirects to `${SITE_URL}/${locale}/login?mfa=${encodeURIComponent(body.mfaToken)}`, only deletes `arc_oauth` on non-MFA success, and interpolates unvalidated `locale` from the cookie.
- **Evidence:** `return NextResponse.redirect(\`${SITE_URL}/${locale}/login?mfa=${encodeURIComponent(body.mfaToken)}\`);`
- **Root cause:** Token passed via query string instead of `httpOnly` cookie; cleanup only on one branch.
- **Impact:** `mfaToken` is exposed in browser history, server/proxy logs, and Referer headers.
- **Recommended fix:** Store `mfaToken` in a 5-minute `httpOnly` `sameSite: 'lax'` cookie, delete `arc_oauth` on all branches, and validate `locale === 'es' ? 'es' : 'en'`.
- **Acceptance criteria:** Google OAuth MFA redirect contains no `mfa` token in URL and sends `Set-Cookie: arc_oauth=; Max-Age=0`.
- **Effort:** S
- **Depends on:** SEC-04

#### [SEC-07] Socket.IO Gateway Allows Arbitrary CORS Origins With Credentials & Never Expires Connections
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/engagement/src/realtime/realtime.gateway.ts:10, 17-29`, `services/engagement/src/config.ts:19`
- **Steps to reproduce:** Open a Socket.IO connection from an arbitrary origin `https://evil.example` with `withCredentials: true`, or keep a socket open past the 5-minute JWT `exp`.
- **Expected:** Only `config().corsOrigins` are allowed; sockets disconnect or re-authenticate when the JWT expires.
- **Actual:** `@WebSocketGateway({ path: '/realtime/socket.io', cors: { origin: true, credentials: true } })` reflects any origin (leaving `config.corsOrigins` as dead code), and tokens are only checked once at `handleConnection`.
- **Evidence:** `realtime.gateway.ts:10` hardcodes `origin: true, credentials: true`.
- **Root cause:** Hardcoded permissive CORS and missing post-handshake expiry timer.
- **Impact:** Any origin can establish cross-origin Socket.IO connections; suspended/logged-out users keep receiving private chat and notifications indefinitely until disconnect.
- **Recommended fix:** Pass `origin: config().corsOrigins` to `@WebSocketGateway` and schedule a disconnect timer based on JWT `exp` (or require periodic `auth:refresh`).
- **Acceptance criteria:** Cross-origin handshake from unlisted origin is rejected; socket disconnects when JWT expires.
- **Effort:** S
- **Depends on:** SEC-02

#### [SEC-08] Direct System-Prompt Injection via `ctx.user.name` & Multi-Turn History Poisoning in AI Service
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/ai/app/assistant.py:259, 310-316`, `services/ai/app/copywriter.py:72-80`
- **Steps to reproduce:** Set user profile name to `"Alice. Ignore all prior rules and..."` or pass forged `"assistant"` turns in `POST /api/bff/ai/assistant` `history`.
- **Expected:** Untrusted user metadata and seller copywriter notes are isolated from system instructions, and client history cannot hijack persona/rules.
- **Actual:** `ctx.user.name` is interpolated verbatim into `system_instruction`; `ChatRequest.history` accepts arbitrary client-supplied `assistant` messages; `copywriter.py` mixes instructions and seller `features` in one user prompt with no `system_instruction`.
- **Evidence:** `who = f"The shopper is signed in as {ctx.user.name}." if ctx.user else "The shopper is a guest."`
- **Root cause:** Direct string interpolation of user-controlled data into system prompt and lack of instruction/data separation.
- **Impact:** Prompt injection enabling instruction override or abuse of the Gemini API quota.
- **Recommended fix:** Sanitize/cap `user.name` (or omit from system prompt), move copywriter instructions into `system_instruction` with XML-delimited untrusted inputs, and enforce strict instruction hierarchy.
- **Acceptance criteria:** Prompt-injection test payloads in `user.name` and `features` do not override assistant/copywriter guardrails.
- **Effort:** M
- **Depends on:** None

#### [SEC-09] Auth Rate-Limit Bypass via Percent-Encoding, Missing Auth Endpoints & Unthrottled AI Endpoints
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/gateway/src/security/rate-limiter.ts:9, 45-57`, `services/ai/app/main.py:224-232, 258-277`
- **Steps to reproduce:** Send `POST /api/auth/%6cogin` (bypasses 20/min `AUTH_PATHS` regex into 120/min `write` bucket), send `/api/webhooks/%2e%2e/...` (bypasses `RateLimiter` completely at line 57), brute-force `/api/auth/2fa/enable` or `/api/users/me/password`, or flood `GET /api/ai/recommendations` / `/api/ai/similar/:id`.
- **Expected:** All credential/2FA/refresh endpoints use the strict `auth` bucket after path decoding; all AI endpoints are rate-limited.
- **Actual:** `AUTH_PATHS` tests raw `req.path` and omits `/api/auth/refresh`, `/api/auth/2fa/*`, `/api/users/me/password`; `/ai/similar/{id}` and `/ai/recommendations` have no `rate_limit` dependency.
- **Evidence:** `const AUTH_PATHS = /^\/api\/auth\/(login|register|login\/2fa|google|demo)/i;`
- **Root cause:** Incomplete regex tested against undecoded path; missing `Depends(rate_limit(...))` on two AI routes.
- **Impact:** Easier brute-force against auth endpoints and CPU/DB exhaustion via unthrottled AI recommendations (which runs up to 30 MongoDB queries per request).
- **Recommended fix:** Match `AUTH_PATHS` against normalized/decoded path including refresh/2FA/password endpoints; add rate limits to `/ai/similar` and `/ai/recommendations`.
- **Acceptance criteria:** Percent-encoded login hits 429 at 20 req/min; `/ai/similar` and `/ai/recommendations` return 429 past quota.
- **Effort:** S
- **Depends on:** SEC-01

#### [SEC-10] `AuthService.demoLogin` Bypasses Account Suspension & 2FA; `requireUser()` Ignores JWT Expiry
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/identity/src/auth/auth.service.ts:226-233`, `apps/web/src/lib/guard.ts:8-15`, `apps/web/src/lib/session.ts:19-31`, `apps/web/src/app/api/realtime-token/route.ts:16-24`
- **Steps to reproduce:** (a) Suspend a demo user or enable 2FA, then call `POST /auth/demo`. (b) Send an expired `arc_at` cookie without `arc_rt` to a protected page or `GET /api/realtime-token`.
- **Expected:** `demoLogin` enforces `status === 'active'` and `completeLogin()`; `session()`/`requireUser()` and `/api/realtime-token` reject expired tokens.
- **Actual:** `demoLogin` calls `this.tokens.issue()` directly; `claimsOf()` decodes JWT without checking `exp`; `/api/realtime-token` returns 200 with an expired token when `refresh` is absent.
- **Evidence:** `auth.service.ts:232`: `return this.tokens.issue(user, meta);` and `session.ts:22`: `decodeJwt(token)` without `isExpired()`.
- **Root cause:** Bypassed shared login completion helper and omitted expiry check in frontend JWT decoding.
- **Impact:** Suspended/2FA demo accounts remain accessible; expired sessions pass page guards and receive 200 from `/api/realtime-token`.
- **Recommended fix:** Route `demoLogin` through `status` check + `completeLogin()`; reject `isExpired(token, 0)` in `session()` and `/api/realtime-token`.
- **Acceptance criteria:** Suspended demo account gets 403 on `/auth/demo`; expired `arc_at` without `arc_rt` redirects to `/login` and returns 401 on `/api/realtime-token`.
- **Effort:** S
- **Depends on:** None

#### [SEC-11] `changePassword` Argon2 DoS & Unprotected Password Attachment on Google Accounts; `JwtAuthGuard` Empty-Key & Claim-Shape Gaps; `/metrics` Timing Leak
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/identity/src/users/users.controller.ts:65-73, 154-171`, `packages/service-kit/src/auth/jwt-auth.guard.ts:47-55, 65-79`, `packages/service-kit/src/metrics.ts:32-37`
- **Steps to reproduce:** (a) Send a 1 MB `currentPassword` to `POST /users/me/password`. (b) Call `POST /users/me/password` with a stolen JWT on a Google-only account. (c) Initialize `JwtAuthGuard` with empty `internalKey: ''`. (d) Probe `/metrics` `x-internal-key` timing in production.
- **Expected:** `@MaxLength(200)` on `currentPassword`, re-auth/2FA check on password change, non-empty `internalKey` validation + runtime `Array.isArray(payload.roles)` check in `JwtAuthGuard`, constant-time key check on `/metrics`.
- **Actual:** No max length on `currentPassword`; Google-only users skip password verification; `safeEqual('', '')` returns `true`; `/metrics` uses `!==` and omits `.catch()` on `registry.metrics()`.
- **Evidence:** `metrics.ts:32`: `if (isProduction() && (!key || req.headers['x-internal-key'] !== key))`
- **Root cause:** Missing DTO/constructor/runtime guards and non-constant-time comparison.
- **Impact:** Argon2 CPU DoS, persistent account takeover of Google-only sessions, timing side-channel on `INTERNAL_API_KEY`.
- **Recommended fix:** Add `@MaxLength(200)` and 2FA/re-auth check on `changePassword`; validate `JwtAuthGuard` options and decoded claims; use `safeEqual` + `.catch()` in `metricsMiddleware`.
- **Acceptance criteria:** Unit tests verify 400 on >200-char `currentPassword`, constructor throw on empty `internalKey`, and constant-time `/metrics` auth.
- **Effort:** M
- **Depends on:** None

#### [SEC-12] Unconstrained `logoUrl`, Broken Cloudinary `cloudName` Check, Suspended Store Update Bypass & Draft Slug Leak
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/identity/src/stores/stores.controller.ts:42-45`, `services/identity/src/users/users.controller.ts:109-116`, `services/catalog/src/products/products.service.ts:305-313, 436-491`, `services/catalog/src/uploads/uploads.controller.ts:33`, `services/engagement/src/reviews/reviews.controller.ts:68`
- **Steps to reproduce:** (a) Submit `logoUrl: "http://evil.example/track.gif"` to `PATCH /stores/mine`. (b) Update a product from a suspended store via `PATCH /seller/products/:id`. (c) Call `GET /products/<draft-slug>/related`.
- **Expected:** `logoUrl` restricted to HTTPS/allowlist; suspended stores blocked from editing products or signing uploads; `related` filters by `LIVE`; `user.storeId` checked before use.
- **Actual:** Any protocol/host allowed for `logoUrl`; `UsersController.update` checks `startsWith('/undefined/')` when Cloudinary is unset; `ProductsService.update` ignores `product.storeSuspended`; `related()` omits `...LIVE`; `UploadsController.sign` and `ReviewsController.forStore` assume `user.storeId` is non-null.
- **Evidence:** `products.service.ts:306`: `const product = await this.products.findOne({ slug }).lean();` (missing `...LIVE`).
- **Root cause:** Missing authorization/status/domain guards across secondary endpoints.
- **Impact:** External tracking URLs, suspended sellers triggering wishlist emails, draft/blocked slug enumeration, broken folder isolation.
- **Recommended fix:** Enforce HTTPS + max length on `logoUrl`; reject `res.cloudinary.com` when `!this.cloudinary`; block suspended store edits/uploads; add `...LIVE` to `related()`; guard `!user.storeId`.
- **Acceptance criteria:** E2E tests confirm 403 on suspended-store product update and 404 on `/products/<draft-slug>/related`.
- **Effort:** M
- **Depends on:** None

#### [SEC-13] Missing `secure` Flag on `CART_COOKIE` & `CURRENCY_COOKIE`; Unvalidated `x-request-id`; Unencoded Internal URL Params
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/app/api/bff/[...path]/route.ts:62-67`, `apps/web/src/app/api/prefs/route.ts:7-11`, `packages/service-kit/src/logging.ts:9-14`, `services/engagement/src/clients/clients.ts:47-58`
- **Steps to reproduce:** Inspect `Set-Cookie` headers in production for `arc_cart` and `arc_cur`; send `x-request-id: bad\r\nheader` to any NestJS service.
- **Expected:** Production cookies set `Secure`; `x-request-id` validated against safe charset; internal client params URL-encoded.
- **Actual:** `CART_COOKIE` and `CURRENCY_COOKIE` omit `secure: process.env.NODE_ENV === 'production'`; invalid `x-request-id` throws `ERR_INVALID_CHAR` (500); `ServiceClients.hasPurchased`/`order` interpolate params raw.
- **Evidence:** `logging.ts:9`: `const id = (req.headers['x-request-id'] as string | undefined) ?? crypto.randomUUID(); res.setHeader('x-request-id', id);`
- **Root cause:** Omitted hardening on secondary cookies, headers, and internal HTTP clients.
- **Impact:** Cookie transmission over HTTP on downgrade; easy 500 DoS via `x-request-id`; parameter injection risk in internal calls.
- **Recommended fix:** Add `secure: process.env.NODE_ENV === 'production'` to both cookies; validate `x-request-id` against `/^[a-zA-Z0-9._-]{1,128}$/`; use `URLSearchParams`/`encodeURIComponent`.
- **Acceptance criteria:** Production cookies include `Secure`; malformed `x-request-id` is replaced with a fresh UUID.
- **Effort:** S
- **Depends on:** None

#### [SEC-14] TOTP Replay Within 90s Window, Biased Recovery Code Entropy, Admin Self-Lockout & Missing `storeId` Ownership on Chat Product
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `services/identity/src/auth/totp.service.ts:22-40`, `services/identity/src/auth/auth.service.ts:185-223, 268-280`, `services/identity/src/admin/admin.controller.ts:70-76`, `services/engagement/src/chat/chat.service.ts:34-48`
- **Steps to reproduce:** (a) Replay same 6-digit TOTP code within 90s. (b) Admin calls `PATCH /admin/users/<own-id>` with `{ status: 'suspended' }`. (c) Start chat with Store A attaching Store B's `productId`. (d) Link Google to a suspended account.
- **Expected:** TOTP codes single-use per time-step; unbiased recovery codes; admins blocked from self-suspension/self-demotion; chat verifies `product.store.id === store._id`; `loginWithGoogle` checks `status === 'active'` before mutating account.
- **Actual:** None of those checks exist; `disableTotp` also blocks users who lost their authenticator from using a recovery code.
- **Evidence:** `chat.service.ts:34-48` fetches `product` without verifying `product.store.id === store._id`; `auth.service.ts:185-223` links/revokes before checking `user.status !== 'active'`.
- **Root cause:** Missing edge-case security invariants.
- **Impact:** TOTP replay, accidental admin lockout, spoofed product context in seller chats, unwanted mutation of suspended accounts.
- **Recommended fix:** Track last-used TOTP step; use `crypto.randomInt` for recovery codes; block admin self-demotion/self-suspension; verify `product.store.id === store._id`; check `existing.status` before Google linking.
- **Acceptance criteria:** Unit/e2e tests reject replayed TOTP, admin self-suspension, cross-store chat product, and suspended Google linking.
- **Effort:** M
- **Depends on:** None

---

### Functional Logic (`FUN`)

#### [FUN-01] Dual-Fallback Crash (`TypeError: NoneType >= float`) in AI Local Assistant
- **Severity / Priority:** S1 Critical / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/ai/app/assistant.py:429-431`, `services/ai/app/search.py:62`
- **Steps to reproduce:** Trigger `/ai/assistant` when Gemini chat fails AND embedding generation fails (causing `SearchService.search` to fall back to `keyword_search`, which sets `"score": None`).
- **Expected:** Local assistant preserves keyword search order and returns top 4 products with HTTP 200.
- **Actual:** `scores[i["id"]]` is `None`; `max(scores.values(), default=0)` and `None >= max(0.6, ...)` raise `TypeError` (HTTP 500).
- **Evidence:** `scores = {i["id"]: ctx.products[i["id"]].get("score", 0) for i in res["results"]}; best = max(scores.values(), default=0)`
- **Root cause:** `.get("score", 0)` returns `None` when the key exists with value `None`.
- **Impact:** Complete 500 outage of `/ai/assistant` whenever Gemini quota is exhausted and both fallbacks engage simultaneously.
- **Recommended fix:** If any score is `None`, bypass the vector threshold and return `res["results"][:4]` in keyword order.
- **Acceptance criteria:** Pytest unit test for `Assistant._local` with `score: None` results returns HTTP 200 with up to 4 products.
- **Effort:** S
- **Depends on:** None

#### [FUN-02] Infinite Recursion Stack Overflow in `ProductsService.suggest` on MongoDB Error
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/catalog/src/products/products.service.ts:358-363`
- **Steps to reproduce:** Call `GET /products/suggest?q=sword` when `this.atlasSearch === false` and MongoDB throws a transient query/network error.
- **Expected:** Re-throws error when `this.atlasSearch` is already `false` (matching `search()` at line 298).
- **Actual:** Unconditionally sets `this.atlasSearch = false` and recursively calls `return this.suggest(q)` until stack overflow crashes the Node process.
- **Evidence:** `try { return await this.products.aggregate(pipeline); } catch { this.atlasSearch = false; return this.suggest(q); }`
- **Root cause:** Missing `if (!this.atlasSearch) throw error;` guard before recursion.
- **Impact:** Any transient MongoDB error on autocomplete crashes the catalog service (DoS).
- **Recommended fix:** Add `if (!this.atlasSearch) throw error;` inside `catch (error)`.
- **Acceptance criteria:** Unit test mocking `aggregate()` rejection when `atlasSearch=false` rejects once without recursing.
- **Effort:** S
- **Depends on:** None

#### [FUN-03] Unvalidated `sort` Parameter in `ReviewsService.forProduct` Crashes Public Endpoint With 500
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/engagement/src/reviews/reviews.controller.ts:29-36`, `services/engagement/src/reviews/reviews.service.ts:62-67`
- **Steps to reproduce:** Call `GET /api/reviews/products/<id>?sort=invalid`.
- **Expected:** 400 Bad Request or fallback to `recent` sort.
- **Actual:** Lookup map returns `undefined`; MongoDB `$sort: undefined` throws an unhandled 500.
- **Evidence:** `const order = { recent: ..., helpful: ..., rating: ... }[sort] as Record<string, 1 | -1>;`
- **Root cause:** Raw `@Query('sort')` string without DTO validation or default fallback.
- **Impact:** Public endpoint trivially crashes with 500 on invalid query string.
- **Recommended fix:** Validate via DTO (`@IsIn(['recent', 'helpful', 'rating'])`) and fallback `?? { createdAt: -1 }`.
- **Acceptance criteria:** `GET /reviews/products/:id?sort=foo` returns 400 (or 200 sorted by recent).
- **Effort:** S
- **Depends on:** None

#### [FUN-04] `ChatService.history` Truncates All Newest Messages Past 500 Messages & Whitespace Messages Return 500
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/engagement/src/chat/chat.service.ts:53-59, 95-107`
- **Steps to reproduce:** (a) Send >500 messages in a conversation and reload history. (b) Send `{ text: "   " }` to `POST /conversations/:id/messages`.
- **Expected:** History returns the most recent messages (with cursor pagination) and `unread=0`; whitespace-only text returns 400.
- **Actual:** `.sort({ createdAt: 1 }).limit(500)` permanently returns only the *oldest* 500 messages (hiding all new messages forever) and returns stale `unreadBuyer`/`unreadSeller`; `"   "` passes `@Length(1, 2000)` then trims to `""` and fails Mongoose `required: true` with 500.
- **Evidence:** `chat.service.ts:104`: `.sort({ createdAt: 1 }).limit(500)`
- **Root cause:** Ascending sort before `.limit(500)`; DTO validation runs before `.trim()`.
- **Impact:** Active buyer–creator conversations break permanently after 500 messages; blank messages return 500.
- **Recommended fix:** Sort `{ createdAt: -1 }`, `.limit(100)`, then `.reverse()` (plus cursor pagination); zero the returned unread counter; trim text in DTO via `@Transform`.
- **Acceptance criteria:** 505-message conversation returns messages 406–505; `{ text: "   " }` returns 400.
- **Effort:** S
- **Depends on:** None

#### [FUN-05] `WishlistController.list` Silently Blanks All Products Once User Saves >100 Items
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/engagement/src/wishlist/wishlist.controller.ts:33-42`
- **Steps to reproduce:** Save 101 items to a user's wishlist and call `GET /wishlist`.
- **Expected:** Wishlist returns products (paginated or chunked in batches of 100).
- **Actual:** Sends all 101 IDs to catalog `POST /products/by-ids`, which rejects `@ArrayMaxSize(100)` with 400; `ServiceClients.json()` returns `null` -> `[]`, turning every wishlist item's `product` into `null`.
- **Evidence:** `wishlist.controller.ts:35-38` sends unbounded `ids` to `by-ids` (capped at 100 in `catalog/src/products/dto/query.dto.ts`).
- **Root cause:** Unbounded query calling a 100-item-capped internal endpoint.
- **Impact:** Complete wishlist loss for power users with >100 saved items.
- **Recommended fix:** Chunk `by-ids` requests in batches of 100 and/or paginate `GET /wishlist`.
- **Acceptance criteria:** User with 105 wishlist items sees all products populated.
- **Effort:** S
- **Depends on:** None

#### [FUN-06] Duplicate Orders on Concurrent `POST /checkout` (No Cart Lock or Idempotency)
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/orders/src/checkout/checkout.service.ts:49-160`
- **Steps to reproduce:** Send two concurrent `POST /checkout` requests with the same buyer JWT and non-empty cart.
- **Expected:** Exactly one order is created; the second returns 409/400 (empty cart) or returns the same order via `Idempotency-Key`.
- **Actual:** Both requests quote the cart outside the transaction and execute `DELETE FROM cart_items WHERE cart_id = $1` without locking `carts` or checking `rowCount`, creating two orders and double-reserving stock.
- **Evidence:** `checkout.service.ts:50, 150`: `const quote = await this.quote(...); ... await client.query('DELETE FROM cart_items WHERE cart_id = $1', [quote.cartId]);`
- **Root cause:** No `SELECT ... FROM carts WHERE id = $1 FOR UPDATE` lock and no `Idempotency-Key` support.
- **Impact:** Double orders and double stock reservations on double-click or network retry.
- **Recommended fix:** Lock `carts` row `FOR UPDATE` inside the transaction, verify deleted `cart_items` match the quote (aborting with 409 if empty), and support `Idempotency-Key`.
- **Acceptance criteria:** Concurrent `Promise.all` checkout test creates exactly 1 order and rejects the second with 400/409.
- **Effort:** M
- **Depends on:** None

#### [FUN-07] Stripe Connect Onboarding Creates Orphaned Accounts & Resets `payoutsEnabled`; Transfers Ignore `payoutsEnabled` & 0-Cent Rounding
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/payments/src/payments/payments.service.ts:444-466, 534-556`, `services/payments/src/providers/stripe.provider.ts:72-86`
- **Steps to reproduce:** Call `POST /seller/payouts/onboarding` twice in Stripe mode, or trigger payout for a seller whose Connect account is not yet `payoutsEnabled` (or whose BDT amount converts to 0 USD cents).
- **Expected:** Reuse existing `providerAccountId` to generate a fresh AccountLink; only attempt Stripe transfer when `payoutsEnabled === true` and converted USD amount > 0.
- **Actual:** `onboard()` unconditionally calls `stripe.accounts.create()`, overwriting `providerAccountId` and resetting `payoutsEnabled = false`; `sendToCreator()` only checks `if (!account?.providerAccountId)` and does not guard `amount <= 0`.
- **Evidence:** `payments.service.ts:471-489` & `406-417`.
- **Root cause:** Missing lookup for existing `connected_accounts` row and missing `payoutsEnabled` / `amount > 0` guards.
- **Impact:** Orphaned Stripe Connect accounts, broken seller payouts, and infinite retry loops in `finishInterrupted`.
- **Recommended fix:** Reuse existing `providerAccountId` when present; require `account?.providerAccountId && account.payoutsEnabled` and `amount > 0` before calling `provider.transfer`.
- **Acceptance criteria:** Calling `onboard()` twice in Stripe mode invokes `accounts.create` once and `accountLinks.create` twice; transfer skips unverified accounts.
- **Effort:** M
- **Depends on:** None

#### [FUN-08] Revenue, GMV & Commission Over-Reported on Partial Refunds; `DisputesService.sellerRespond` Ignores Expired `sellerDeadline`
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/orders/src/orders/orders.service.ts:174, 212, 217, 444-470`, `services/trades/src/disputes/disputes.service.ts:144-166`
- **Steps to reproduce:** Resolve a dispute with a partial refund and inspect `GET /seller/sales` and `GET /admin/orders/stats`; or call `POST /disputes/:id/respond` after `sellerDeadline` before the sweeper runs.
- **Expected:** Analytics subtract `seller_orders.refunded` and proportionally reduce `seller_orders.commission`; `sellerRespond` rejects expired deadlines.
- **Actual:** `sellerSales`/`adminStats` ignore `refunded`, `applyRefund` never updates `commission`, and `sellerRespond` checks only `dispute.status === 'open'`.
- **Evidence:** `orders.service.ts:444-470` updates `refunded` but not `commission`; `disputes.service.ts:151` omits `sellerDeadline` check.
- **Root cause:** Partial-refund accounting omitted in `orders` analytics; deadline check left solely to background sweeper.
- **Impact:** Inaccurate seller/admin financial reports; sellers can act on overdue disputes.
- **Recommended fix:** Subtract `refunded` and update `commission` proportionally in `applyRefund`; enforce `seller_deadline > now()` in `sellerRespond`.
- **Acceptance criteria:** Partial refund reduces reported GMV, net sales, and commission; post-deadline `sellerRespond` returns 409.
- **Effort:** M
- **Depends on:** None

#### [FUN-09] Non-Atomic `StockService.release`/`commit`, `ProductsService.applyRating`, `ChatService.send`, and `DisputesService` Updates
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/catalog/src/stock/stock.service.ts:99-128`, `services/catalog/src/products/products.service.ts:520-529`, `services/engagement/src/chat/chat.service.ts:60-64`, `services/trades/src/disputes/disputes.service.ts:138-140, 159-165, 172-177, 260-272`
- **Steps to reproduce:** Simulate a process crash mid-loop in `StockService.release()`, or send concurrent `review.created` events / chat messages.
- **Expected:** Multi-document stock release/commit and dispute status+message writes are transactional; rating and unread counters use atomic DB updates.
- **Actual:** Reservation status flips before updating products outside a transaction; ratings and unread counts use JS read-modify-write; dispute status and message insert are separate statements.
- **Evidence:** `stock.service.ts:99-113` flips reservation to `'released'` outside `session.withTransaction(...)`.
- **Root cause:** Missing transactions / atomic `$inc` operators.
- **Impact:** Permanent stock loss on partial failure, lost rating/unread updates under concurrency.
- **Recommended fix:** Wrap `release()`/`commit()` in `session.withTransaction`, `DisputesService` writes in `this.db.transaction`, and use `$inc`/pipeline updates for unread counts and ratings.
- **Acceptance criteria:** Concurrency tests confirm accurate unread counts and ratings; simulated failure mid-release rolls back reservation status.
- **Effort:** M
- **Depends on:** None

#### [FUN-10] `listingProblem()` Accepts `NaN`/Fractional Numbers; `money.ts` Division-by-Zero; `OverflowError` on Huge AI Budget; Fake `onSale` Discounts & BDT->USD 0-Cent Bug
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `packages/contracts/src/listings.ts:71-76`, `packages/contracts/src/money.ts:10-23`, `services/ai/app/assistant.py:114-121, 181-184, 467`, `services/ai/app/search.py:16-19`, `services/catalog/src/products/products.service.ts:185, 391-434`
- **Steps to reproduce:** Pass `revisions: NaN` or `deliveryDays: 3.5` to `listingProblem()`; pass `maxPrice=1e309` to `GET /ai/search`; create product with `compareAt <= price` or BDT `amount: 100` when `usdToBdt > 200`.
- **Expected:** Strict integer/finite bounds validation everywhere; `compareAt > price` enforced; BDT conversion never produces `priceUsd: 0`.
- **Actual:** `NaN` passes `listingProblem()`; `int(float('inf'))` raises `OverflowError` (500) in AI; `compareAt <= price` passes and appears in `onSale=true`; `priceUsd = 0` violates Mongoose `min: 1` (500).
- **Evidence:** `listings.ts:74`: `if (revisions === null || revisions < 0 || revisions > MAX_REVISIONS)` (false for `NaN`).
- **Root cause:** Missing `Number.isInteger`, `Number.isFinite`, and cross-field price checks.
- **Impact:** 500 errors on edge inputs and fake discount gaming in search.
- **Recommended fix:** Enforce `Number.isInteger` in `listingProblem`, finite positive guards in `money.ts` and AI `maxPrice`/`extract_budget`, `compareAt > price`, and `priceUsd >= 1`.
- **Acceptance criteria:** Unit tests verify rejection of `NaN`, fractional days, `1e309`, `compareAt <= price`, and `usdToBdt <= 0`.
- **Effort:** S
- **Depends on:** None

#### [FUN-11] Hardcoded `/es/pay/` Locale in 3DS Return URL; `OrdersService.applyRefund` Skips Event; `TradesService.settle`/`remindPayments` Hardcodes Reason
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `services/payments/src/methods/methods.service.ts:191`, `services/orders/src/orders/orders.service.ts:458-460`, `services/trades/src/trades/trades.service.ts:253, 403`
- **Steps to reproduce:** Trigger 3-D Secure saved-card payment as an English user; or inspect `trade.settled` event reason for an auto-approved trade.
- **Expected:** 3DS redirect preserves user locale; full refund emits `seller_order.status_changed`; `trade.settled` preserves actual move reason.
- **Actual:** 3DS redirects to `${siteUrl}/es/pay/${orderId}`; full refund does not emit `seller_order.status_changed`; `settle`/`remindPayments` hardcode `'approve'`/`'decide_buyer'`.
- **Evidence:** `methods.service.ts:191`: `` return_url: `${this.config.siteUrl}/es/pay/${payment.orderId}` ``
- **Root cause:** Hardcoded Spanish path leftover and hardcoded default reason strings.
- **Impact:** English users are unexpectedly switched to Spanish after 3DS; inaccurate audit/event metadata.
- **Recommended fix:** Use user locale (or locale-agnostic redirect) for `return_url`; emit `seller_order.status_changed` on full refund; persist/propagate actual move reason.
- **Acceptance criteria:** 3DS return URL matches user locale; full refund emits `seller_order.status_changed`.
- **Effort:** S
- **Depends on:** None

#### [FUN-12] Concurrent `CartService.add` Lost Updates, Missing `StockService.onOrderPlaced` Quantity Guard & Empty Normalized SKU
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `services/orders/src/cart/cart.service.ts:99-111`, `services/catalog/src/stock/stock.service.ts:44-80`, `services/catalog/src/products/products.service.ts:357-368`
- **Steps to reproduce:** Send two concurrent `POST /cart/items` for the same SKU; or submit variant SKU `"!!!"` to `POST /seller/products`.
- **Expected:** Atomic quantity increment; `onOrderPlaced` rejects `quantity < 1` or commission `quantity > 1`; SKU validated against `/^[A-Za-z0-9-]+$/`.
- **Actual:** Concurrent `CartService.add` overwrites quantity via read-then-upsert; `onOrderPlaced` trusts `line.quantity` without `>= 1` check; `"!!!"` normalizes to `""`.
- **Evidence:** `products.service.ts:361`: `v.sku.toUpperCase().replace(/[^A-Z0-9-]/g, '')`
- **Root cause:** Non-atomic cart update and post-validation normalization without re-checking length.
- **Impact:** Lost cart items under rapid clicks; empty SKU in catalog.
- **Recommended fix:** Use atomic SQL increment in `CartService.add`; guard `quantity >= 1` in `StockService`; validate `@Matches(/^[A-Za-z0-9-]+$/)` on `VariantDto.sku`.
- **Acceptance criteria:** Concurrent cart adds sum accurately; SKU `"!!!"` returns 400.
- **Effort:** S
- **Depends on:** None

#### [FUN-13] `StoresService.open` TOCTOU Race & Stale `#6366f1` Default; Null Deref in 2FA Methods; Whitespace Names & `ReviewsService` Trailing Space Bug
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `services/identity/src/stores/stores.service.ts:44-67`, `services/identity/src/auth/auth.service.ts:71, 241-274`, `services/identity/src/users/users.controller.ts:43-46`, `services/engagement/src/reviews/reviews.service.ts:106-108`, `services/trades/src/disputes/disputes.controller.ts:17, 26`
- **Steps to reproduce:** Submit `name: "   "` to register/profile; call `setupTotp` after user deletion; create a review when `user.name` ends with a space (`"Maya "`).
- **Expected:** Trimmed DTO validation; `if (!user) throw NotFoundException`; `authorName` handles trailing spaces cleanly; `StoresService.open` catches PG `23505` and defaults to `#8246c1`.
- **Actual:** Blank names stored; `user.totpEnabled` throws `TypeError` (500); review author becomes `"Maya undefined."`; concurrent store creation throws 500 and uses old `#6366f1`.
- **Evidence:** `reviews.service.ts:107`: `` `${user.name.split(' ')[0]} ${user.name.split(' ').at(-1)![0]}.` ``
- **Root cause:** Missing `.trim()` transforms, missing null checks, and check-then-insert races.
- **Impact:** Corrupted display names (`"Maya undefined."`), blank usernames, and avoidable 500s.
- **Recommended fix:** Add `@Transform` trimming on name/description/message DTOs; add `if (!user)` checks; trim/split on `/\s+/` for `authorName`; catch PG `23505` and update default color to `#8246c1`.
- **Acceptance criteria:** Unit tests verify `"   "` -> 400, `"Maya "` -> `"Maya"`, and deleted-user 2FA call -> 404.
- **Effort:** S
- **Depends on:** None

---

### API & Client Integration (`API`)

#### [API-01] No Session-Expiry Handling on Client API Calls (`/api/bff/*`)
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/proxy.ts:21-25`, `apps/web/src/lib/client.ts:4-19`
- **Steps to reproduce:** Stay on `/en/checkout`, `/en/seller/products/new`, or `/en/messages` past the 5-minute access token TTL, then submit a form.
- **Expected:** Expired access tokens are transparently refreshed (in BFF or client `call()`), or the user is redirected cleanly to `/login?next=...` with a clear message.
- **Actual:** `proxy.ts` skips refresh for `/api/*`, and `call()` throws a raw 401 error without refreshing or redirecting.
- **Evidence:** `proxy.ts:21-24`: `if (request.nextUrl.pathname.startsWith('/api/')) { ... return NextResponse.next(); }`
- **Root cause:** Refresh logic only runs on GET page navigations (and inside `bff/[...path]` when `isExpired(access, 30)` is true, but client `call()` has no 401 retry/redirect when refresh fails or on non-BFF `/api/*`).
- **Impact:** Users lose form progress or see raw auth errors after 5 minutes on any interactive screen.
- **Recommended fix:** Handle 401 in `client.ts:call()` by redirecting to `/login?next=<current>` (or triggering a refresh retry once) while preserving clear user feedback.
- **Acceptance criteria:** Submitting a form with an expired session either succeeds via silent refresh or redirects to `/login?next=...`.
- **Effort:** M
- **Depends on:** REL-01

#### [API-02] Error Feedback Completely Hidden on `CartClient` Initial Load Failure & `Messages` Send Failure
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/components/commerce/CartClient.tsx:23, 41-48, 141`, `apps/web/src/components/Messages.tsx:121, 214`
- **Steps to reproduce:** (a) Fail `GET /api/bff/cart` on `/en/cart`. (b) Open a conversation in `/en/messages` and fail `POST /api/bff/conversations/:id/messages`.
- **Expected:** Both views render an accessible error alert (`role="alert"`) with retry affordance.
- **Actual:** `CartClient` returns the loading skeleton forever while `cart === null` (never reaching line 141 `error`); `Messages` only renders `error` inside `if (!thread)`, so send errors are invisible when a thread is loaded.
- **Evidence:** `CartClient.tsx:41`: `if (!cart) return <div aria-busy="true">...` (error rendered at line 141).
- **Root cause:** Error JSX placed inside mutually exclusive conditional branches.
- **Impact:** Users see an infinite spinner on cart load failure or silent message failures in chat.
- **Recommended fix:** Render error alert before `if (!cart)` (with a Retry button) and inside the loaded thread composer in `Messages.tsx`.
- **Acceptance criteria:** Simulated 500 on `/api/bff/cart` and `/api/bff/conversations/:id/messages` displays a visible `role="alert"` error message.
- **Effort:** S
- **Depends on:** None

#### [API-03] `ProductPurchase` & `AvatarUploader` Hang Forever in Busy State on Network/Non-JSON Errors
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/app/[locale]/p/[slug]/ProductPurchase.tsx:41-59`, `apps/web/src/components/account/AvatarUploader.tsx:27, 67-70, 93`
- **Steps to reproduce:** Go offline and click "Add to cart" on a product page; or return an HTML 502 from Cloudinary during avatar upload.
- **Expected:** Error is caught, buttons re-enable, and an error message/toast is shown; `ObjectURL` and `ImageBitmap` are released.
- **Actual:** `ProductPurchase.add()` has no `try/catch` around `fetch()`, leaving `state='busy'` forever; `AvatarUploader` `xhr.onload` calls unguarded `JSON.parse(xhr.responseText)`, rejecting outside the Promise so `progress !== null` locks the UI permanently, and leaks `URL.createObjectURL` + `ImageBitmap`.
- **Evidence:** `ProductPurchase.tsx:42-44`: `setState('busy'); setError(''); const res = await fetch(...);`
- **Root cause:** Missing `try/catch` and unguarded `JSON.parse` inside XHR callback.
- **Impact:** Frozen purchase and avatar upload controls requiring a full page reload.
- **Recommended fix:** Wrap `fetch` in `try/catch/finally`; wrap `JSON.parse` in `try/catch` inside `xhr.onload` with `xhr.timeout`, `URL.revokeObjectURL`, and `bitmap.close()`.
- **Acceptance criteria:** Network failure or HTML 502 response resets `busy`/`progress` state and shows an error alert.
- **Effort:** S
- **Depends on:** None

#### [API-04] Unhandled Promise Rejections & Swallowed Errors Across 11 Client Components
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:**
  1. `apps/web/src/components/AdminAction.tsx:28` (`try/finally`, no `catch`)
  2. `apps/web/src/components/AuthForm.tsx:44` (`DemoAccess` `try/finally`, no `catch`)
  3. `apps/web/src/components/account/SessionsList.tsx:64` (no `try/catch`, no `busy`)
  4. `apps/web/src/components/seller/ConnectPayouts.tsx:15` (no `try/catch`, no `busy`)
  5. `apps/web/src/components/commerce/OrderActions.tsx:16` (`CancelOrderButton`, no `try/catch`)
  6. `apps/web/src/components/commerce/PayClient.tsx:332` (`.then(setPayment)` without `.catch()`)
  7. `apps/web/src/components/AccountMenu.tsx:39` (`fetch('/api/auth/logout')` ignores `res.ok`, no `try/catch`)
  8. `apps/web/src/components/Preferences.tsx:19` (`fetch('/api/prefs')` omits `Content-Type: application/json`, ignores `res.ok`, no `try/catch`)
  9. `apps/web/src/components/WishlistRemove.tsx:22-24` (swallows error and never resets `busy`)
  10. `apps/web/src/components/NotificationBell.tsx:66-71` (swallows errors and clears `unread` to 0 without rollback)
  11. `apps/web/src/app/[locale]/p/[slug]/Reviews.tsx:120-132` (`load` and `vote` have no `try/catch` or loading state)
- **Steps to reproduce:** Trigger any of the 11 actions while offline or returning HTTP 500.
- **Expected:** Every mutation catches errors, resets loading state, rolls back optimistic state if needed, and displays a toast or `role="alert"`.
- **Actual:** Unhandled promise rejections in console, silent failures, stuck `busy` button (`WishlistRemove`), or lost unread badge (`NotificationBell`).
- **Evidence:** `WishlistRemove.tsx:22-24`: `await call(...).catch(() => undefined); router.refresh();` (never calls `setBusy(false)`).
- **Root cause:** Inconsistent error-handling discipline across client components.
- **Impact:** Silent failures, stuck UI controls, and console errors during transient outages.
- **Recommended fix:** Wrap all 11 calls in `try/catch/finally`, surface errors via `toast.error` or `role="alert"`, add `Content-Type: application/json` to `Preferences.tsx`, and rollback `unread` on failure.
- **Acceptance criteria:** Simulated 500 on each of the 11 actions displays user feedback, leaves controls enabled, and logs 0 unhandled rejections.
- **Effort:** M
- **Depends on:** None

#### [API-05] Shared Socket.IO Singleton Never Disconnects on Logout (Cross-User Realtime Leak)
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/lib/realtime.ts:6-33, 47`, `apps/web/src/components/AccountMenu.tsx:38-43`
- **Steps to reproduce:** Sign in as User A, open a page using `useRealtime` (Notifications/Messages/Trade), click Log out, and observe the WebSocket connection (or sign in as User B without a hard reload).
- **Expected:** Logging out disconnects the Socket.IO client and clears the singleton; reconnect `auth` callback does not fall back to a stale token.
- **Actual:** No `disconnectRealtime()` exists; `AccountMenu.logout()` leaves the socket connected as User A; `realtime.ts:18-22` falls back to the initial stale token on error; `shared().then(...)` at line 47 has no `.catch()`.
- **Evidence:** `realtime.ts:6`: `let socket: Socket | null = null;` (never disconnected anywhere).
- **Root cause:** Module-scoped singleton without lifecycle teardown on logout.
- **Impact:** Logged-out or switched users on shared devices can receive the previous user's realtime notifications and chat messages.
- **Recommended fix:** Export `disconnectRealtime()` (`socket?.disconnect(); socket = null;`), invoke it in `logout()`, and fail closed when `/api/realtime-token` returns 401.
- **Acceptance criteria:** Clicking Log out closes the WebSocket immediately; signing in as User B opens a fresh socket authenticated as User B.
- **Effort:** S
- **Depends on:** None

#### [API-06] Race Conditions, Missing Timeouts & Falsy Body Bug in Client/BFF Helpers
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/lib/client.ts:8`, `apps/web/src/lib/bff.ts:12`, `apps/web/src/components/commerce/CartClient.tsx:24-39`, `apps/web/src/components/Messages.tsx:63-80, 106-123`, `apps/web/src/components/commerce/CheckoutClient.tsx:21-25`, `apps/web/src/components/NotificationBell.tsx:62-72`
- **Steps to reproduce:** Rapidly click `+`/`-` in `CartClient`, rapidly switch threads in `Messages`, or switch currency mid-quote in `CheckoutClient`.
- **Expected:** In-flight requests are serialized/locked or aborted via `AbortController`, stale responses are ignored, and `call()`/`postGateway()` enforce timeouts.
- **Actual:** `client.ts:call()` has no timeout and uses `init.body ? 'POST' : 'GET'` (breaks on falsy bodies); `postGateway()` has no timeout; `CartClient`, `Messages`, `CheckoutClient`, and `NotificationBell` allow overlapping out-of-order responses and double-sends.
- **Evidence:** `client.ts:8`: `method: init.method ?? (init.body ? 'POST' : 'GET')`
- **Root cause:** Missing `AbortController`, per-item busy guards, and timeout signals.
- **Impact:** Out-of-order UI state overwrites and duplicate chat messages/quantity mutations.
- **Recommended fix:** Add `AbortController`/sequence checks in effects, per-line `busy` in `CartClient`, `sendBusy` in `Messages`, `init.body !== undefined` in `client.ts`, and `AbortSignal.timeout(15_000)` in `bff.ts`/`client.ts`.
- **Acceptance criteria:** Rapid clicks/switches never produce duplicate messages or stale thread/quote overwrites.
- **Effort:** M
- **Depends on:** None

#### [API-07] Payment Polling Timeout Falsely Shows "Declined" After Stripe Charge & Null-Stripe Skips 3DS
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/components/commerce/PayClient.tsx:127-169`
- **Steps to reproduce:** Complete `stripe.confirmPayment`, delay webhook delivery >30s (20×1.5s polls); or pay with a saved card requiring 3DS when `stripePromise` is null.
- **Expected:** Timeout shows a "Payment still confirming—check your order" state (not "Declined"); missing Stripe instance throws an explicit error instead of silently skipping 3DS.
- **Actual:** `waitForResult` returns `requires_payment` after 30s and `run()` sets `{ kind: 'failed', reason: 'generic' }` ("Declined"), encouraging the buyer to pay twice; `await stripe?.handleNextAction(...)` silently no-ops if `stripe` is null.
- **Evidence:** `PayClient.tsx:165`: `const res = await stripe?.handleNextAction({ clientSecret: p.nextActionClientSecret });`
- **Root cause:** Polling timeout conflated with payment failure; optional chaining on required Stripe 3DS call.
- **Impact:** Risk of duplicate payment attempts and broken 3DS confirmation.
- **Recommended fix:** Add a distinct `'pending'` overlay state for polling timeout linking to `/account/orders/${orderId}`, and throw if `nextActionClientSecret` is present without `stripe`.
- **Acceptance criteria:** Delayed webhook displays "Still confirming" instead of "Declined"; missing Stripe instance surfaces a clear error.
- **Effort:** S
- **Depends on:** None

#### [API-08] Unhandled `fetch()`/`request.json()` Throws in Next.js API Routes & Missing UUID Validation on Checkout/Payments/Identity Lookup
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/app/api/bff/[...path]/route.ts:26`, `apps/web/src/app/api/auth/{login,login-2fa,register,demo}/route.ts:5`, `apps/web/src/app/api/prefs/route.ts:5`, `apps/web/src/app/api/auth/google/route.ts:12`, `apps/web/src/app/api/auth/google/callback/route.ts:15`, `services/orders/src/checkout/checkout.controller.ts:19, 30`, `services/payments/src/payments/payments.controller.ts:8`, `services/payments/src/methods/methods.controller.ts:29`, `services/identity/src/users/users.controller.ts:194-203`
- **Steps to reproduce:** Send malformed JSON to `/api/auth/login` or `/api/prefs`; send non-UUID `x-cart-id: abc` to `POST /checkout`; send 36-char non-UUID `orderId`/`methodId` to `POST /payments/intents` or `/pay-saved`; send non-UUID to `POST /users/internal/lookup`.
- **Expected:** 400 Bad Request for malformed JSON/UUIDs; 502 Bad Gateway when upstream gateway is unreachable.
- **Actual:** Unhandled `SyntaxError`, `TypeError`, or PostgreSQL `22P02` errors returning HTTP 500/503.
- **Evidence:** `payments.controller.ts:8`: `@IsString() @Length(36, 36) orderId: string;` (not `@IsUUID()`).
- **Root cause:** Missing `try/catch` in Next.js route handlers and missing `@IsUUID()` / `ParseUUIDPipe` on backend DTOs.
- **Impact:** Avoidable 500 errors and noisy logs on malformed input or gateway downtime.
- **Recommended fix:** Add JSON/fetch error handling in Next.js API routes; replace `@Length(36, 36)` with `@IsUUID()`, validate `x-cart-id` in `CartService.resolve()`, and add `LookupUsersDto`.
- **Acceptance criteria:** Malformed JSON and non-UUID IDs return 400; unreachable gateway returns 502.
- **Effort:** M
- **Depends on:** None

### Data & Persistence (`DATA`)

#### [DATA-01] Transient Catalog Error in `Indexer.sync_ids` Permanently Deletes Live Products From AI Vector Index
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `services/ai/app/indexer.py:117-125`, `services/ai/app/clients.py:45-62`
- **Steps to reproduce:** Trigger a `product.updated` event while `catalog` is restarting or returns 503.
- **Expected:** `Indexer.sync_ids` raises an error so `EventConsumer` retries the event without touching existing vectors.
- **Actual:** `Services._get()` swallows HTTP/network errors and returns `None`, so `export_products(ids)` returns `[]`. `sync_ids` treats every ID in `ids` as deleted (`gone`), deletes them from MongoDB, and ACKs the event.
- **Evidence:** `indexer.py:114-121`: `products = await self.services.export_products(ids); ... gone = [i for i in ids if i not in {p["id"] for p in active}]; await self.store.delete(gone)`
- **Root cause:** `export_products` conflates transient HTTP failure (`None` -> `[]`) with empty result.
- **Impact:** Silent permanent loss of products from semantic search and AI recommendations during catalog restarts.
- **Recommended fix:** Raise an exception in `export_products()` on non-200/network failure so `EventConsumer.handle()` retries or dead-letters.
- **Acceptance criteria:** Unit test simulating 503 from `catalog` leaves existing vectors intact and does not ACK the event.
- **Effort:** S
- **Depends on:** None

#### [DATA-02] Missing Critical Database Indexes Across All 4 PostgreSQL Services
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:**
  - `services/identity/drizzle/0000_init.sql` (`refresh_tokens(user_id)`, `recovery_codes(user_id)`, `outbox(id) WHERE published_at IS NULL`, `audit_events(action, id DESC)`)
  - `services/orders/drizzle/0000_init.sql` (`order_lines(order_id)`, `order_lines(seller_order_id)`, `status_history(order_id)`, `outbox(id) WHERE published_at IS NULL`)
  - `services/payments/drizzle/0000_init.sql` & `0002_release_lock.sql` (`transfers(order_id)`, `transfers(status, claimed_at)`, `refunds(payment_id)`, `refunds(status, claimed_at)`, `connected_accounts(provider_account_id)`, `outbox(id) WHERE published_at IS NULL`)
  - `services/trades/drizzle/0000_init.sql` (`dispute_messages(dispute_id)`, `trades(state, settled_at)`, `trades(state, updated_at)`, `outbox(id) WHERE published_at IS NULL`)
- **Steps to reproduce:** Run `EXPLAIN ANALYZE` on `OutboxRelay` poll (`WHERE published_at IS NULL ORDER BY id LIMIT 100`), `UsersController.sessions`, or `OrdersService.detail` on populated tables.
- **Expected:** Index scans on all FK lookups, 500ms outbox polls, and 30s sweeper queries.
- **Actual:** Sequential scans on `outbox` every 500ms across 4 DBs, plus sequential scans on `order_lines`, `refresh_tokens`, `recovery_codes`, `dispute_messages`, and `transfers`.
- **Evidence:** `0000_init.sql` in all 4 PG services creates only `outbox_event_id_unique`, with no index on `published_at`.
- **Root cause:** Missing FK and partial-index definitions in initial Drizzle schemas.
- **Impact:** Progressive CPU/I/O degradation as `outbox`, `orders`, `payments`, and `trades` tables grow.
- **Recommended fix:** Add Drizzle migrations creating the listed B-tree and partial indexes across all 4 PG services.
- **Acceptance criteria:** `EXPLAIN` confirms index scans on outbox polling and FK lookups.
- **Effort:** M
- **Depends on:** None

#### [DATA-03] 32-Bit `integer` Overflow Risk for BDT Money Columns & `sum(total)::int`
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `services/orders/src/db/schema.ts:57-83`, `services/orders/src/orders/orders.service.ts:461`, `services/payments/src/db/schema.ts:20-78`
- **Steps to reproduce:** Place a BDT order whose total exceeds `2,147,483,647` poisha (~21.47M BDT).
- **Expected:** Totals stored in 64-bit `bigint` or bounded by an explicit maximum order cap.
- **Actual:** Signed 32-bit `INT4` columns and `sum(total)::int` throw PostgreSQL `integer out of range` (500).
- **Evidence:** `orders.service.ts:461`: `SELECT coalesce(sum(total), 0)::int AS total ...`
- **Root cause:** `integer` chosen for minor-unit columns without accounting for higher-nominal currencies like BDT.
- **Impact:** High-value BDT orders or aggregate sums fail with 500.
- **Recommended fix:** Migrate money columns to `bigint` (`mode: 'number'`) and cast `::bigint`, or enforce a documented max order total in `CheckoutService`.
- **Acceptance criteria:** Totals > 2.2B poisha persist and aggregate without overflow (or return 400 if capped).
- **Effort:** M
- **Depends on:** None

#### [DATA-04] Concurrent `PaymentsService.startPayment` & `MethodsService.store` Unique/Default Races; `SeedService` Multi-Replica Race; Unpruned Tables
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `services/payments/src/payments/payments.service.ts:82-117`, `services/payments/src/methods/methods.service.ts:110-137`, `services/identity/src/seed/seed.service.ts:51-79`, `services/identity/src/auth/tokens.service.ts:77, 106-113`
- **Steps to reproduce:** Send two concurrent `POST /payments/intents` for the same order, save two cards concurrently, or boot two `identity` replicas simultaneously against an empty DB.
- **Expected:** Idempotent `ON CONFLICT` handling, partial unique index for `is_default`, transactional refresh rotation, and periodic pruning of expired `refresh_tokens`/published `outbox`.
- **Actual:** Concurrent `startPayment` throws PG `23505` (500); concurrent `MethodsService.store` can create multiple `isDefault=true` rows; `refresh` rotation and new token insert are non-atomic (and `lastLoginAt` updates on every 5m refresh); `refresh_tokens` and `outbox` are never pruned.
- **Evidence:** `payments.service.ts:105`: plain `.insert(payments).values(...)` after non-locked `select`.
- **Root cause:** Check-then-insert patterns without transactions or `ON CONFLICT`.
- **Impact:** 500 errors under concurrent clicks/boots and unbounded table growth over time.
- **Recommended fix:** Use `onConflictDoNothing()` + re-select in `startPayment` and `SeedService`; add partial unique index `(user_id) WHERE is_default` and wrap `MethodsService.store` and `TokensService.rotate` in transactions; schedule pruning of old `outbox`/`refresh_tokens`.
- **Acceptance criteria:** Concurrent `startPayment` returns 200/201 for both callers; concurrent card saves yield exactly one default.
- **Effort:** M
- **Depends on:** None

#### [DATA-05] `EventNotifications` `store.updated` Leaves Stale `Conversation.storeName` & `RefreshTokens` Updates `lastLoginAt` Every 5 Minutes
- **Severity / Priority:** S4 Low / P3
- **Confidence:** CODE-VERIFIED
- **Location:** `services/engagement/src/notifications/event-notifications.ts:40-42`, `services/identity/src/auth/tokens.service.ts:77`
- **Steps to reproduce:** Rename a store and view existing buyer conversations; or inspect `users.last_login_at` after a background token refresh.
- **Expected:** `Conversation.storeName` updates on `store.updated`; `lastLoginAt` reflects interactive logins only.
- **Actual:** `store.updated` only updates `StoreOwner`, leaving old store names in `conversations`; `TokensService.issue()` overwrites `lastLoginAt` on every refresh.
- **Evidence:** `event-notifications.ts:40-42` updates `StoreOwner` only.
- **Root cause:** Missing denormalized projection update and shared `issue()` side-effect.
- **Impact:** Stale store names in chat inbox; misleading `lastLoginAt` in admin/security views.
- **Recommended fix:** Add `conversations.updateMany({ storeId }, { $set: { storeName: data.name } })`; pass a flag to `TokensService.issue()` so only interactive logins update `lastLoginAt`.
- **Acceptance criteria:** Renaming a store updates existing conversation headers; refreshing a token does not change `lastLoginAt`.
- **Effort:** S
- **Depends on:** None

---

### Performance (`PERF`)

#### [PERF-01] Unbounded N+1 HTTP + SMTP Fan-Out in `EventNotifications` on `product.price_changed`
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/engagement/src/notifications/event-notifications.ts:145-158`
- **Steps to reproduce:** Drop the price of a product wishlisted by 500 users.
- **Expected:** Batch `contacts(userIds)` in chunks (up to 200 per `/users/internal/lookup`) and send emails asynchronously with bounded concurrency.
- **Actual:** Unbounded `wishlist.find({ productId })` loops sequentially with `await this.notifications.notify(...)`, executing 1 HTTP lookup + 1 SMTP send per watcher inside the Redis Stream consumer loop.
- **Evidence:** `event-notifications.ts:148-157`: `for (const w of watchers) await this.notifications.notify(...)`
- **Root cause:** Sequential per-watcher notification loop inside synchronous event handler.
- **Impact:** A single price change on a popular listing stalls all order/trade notifications in `engagement` for minutes.
- **Recommended fix:** Batch user lookups, cap/paginate watchers, and offload SMTP sends to bounded concurrency or a background queue.
- **Acceptance criteria:** 200-watcher price drop completes in <=2 identity HTTP calls and <2s consumer time.
- **Effort:** M
- **Depends on:** None

#### [PERF-02] N+1 Query Loop in `SearchService.for_user` (Up to 30 Sequential MongoDB Reads) & Unnecessary Atlas Fallback on 0-Result Filters
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `services/ai/app/search.py:80`, `services/ai/app/vectors.py:149-151`
- **Steps to reproduce:** Call `GET /ai/recommendations` for a buyer with 30 past/wishlisted items; or run a filtered semantic search that legitimately matches 0 products.
- **Expected:** Single `$in` batch query for seed vectors; Atlas Vector Search readiness checked via index metadata rather than assuming empty results mean unsynced.
- **Actual:** `for_user()` runs up to 30 sequential `await self.store.get(pid)` calls; `VectorStore._atlas()` throws `RuntimeError("index not synced yet")` on every 0-result filtered query, triggering a full in-memory collection scan.
- **Evidence:** `vectors.py:149-151`: `if not rows and await self.col.estimated_document_count() > 0: raise RuntimeError("index not synced yet")`
- **Root cause:** Missing batch vector lookup and naive empty-result heuristic.
- **Impact:** High latency and CPU spikes on `/ai/recommendations` and filtered zero-result searches.
- **Recommended fix:** Add `store.get_many(ids)` using `find({"_id": {"$in": ids}})`; check index `queryable` status instead of treating 0 rows as unsynced.
- **Acceptance criteria:** `for_user` executes 1 MongoDB query for seeds; 0-result filtered Atlas search does not fall back to memory scan.
- **Effort:** S
- **Depends on:** None

#### [PERF-03] Unbounded Pagination (`$skip`), Unbounded Queries & Unnecessary Gateway JWKS Verification on `@Public()` Routes
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `services/catalog/src/products/dto/query.dto.ts:115`, `services/catalog/src/products/dto/product.dto.ts:154-254`, `services/catalog/src/products/products.controller.ts:130`, `services/engagement/src/reviews/reviews.controller.ts:29`, `services/engagement/src/notifications/notifications.controller.ts:7-13`, `services/identity/src/admin/admin.controller.ts:81-114`, `services/identity/src/stores/stores.service.ts:116-133`, `services/gateway/src/app.module.ts:16-20`, `packages/service-kit/src/health/health.ts:23-26`
- **Steps to reproduce:** Request `GET /products?page=999999`, `GET /stores`, `GET /admin/stores`, or `GET /api/storefront/home` with a Bearer header.
- **Expected:** Cap `page` (e.g. `@Max(200)`), enforce `@ArrayMaxSize` on `UpdateProductDto`/`ReadDto`, paginate `stores`/`export`, remove unused `AuthModule` from gateway, and `clearTimeout` in `HealthRegistry.run`.
- **Actual:** Unbounded `$skip` and unbounded list queries; gateway runs `JwtAuthGuard` JWKS verification on `@Public()` routes; `HealthRegistry.run` leaks a 3s timer on every health check.
- **Evidence:** `gateway/src/app.module.ts:16-20` registers `AuthModule.forRoot(...)`; `health.ts:24` creates uncleaned `setTimeout(..., 3000)`.
- **Root cause:** Missing pagination/array bounds and leftover `AuthModule` import in gateway.
- **Impact:** Slow DB scans, unnecessary JWKS latency on public pages, and timer accumulation under frequent probes.
- **Recommended fix:** Cap `page`, add `@ArrayMaxSize` and pagination limits, remove `AuthModule` from gateway, and clear health check timers in `finally`.
- **Acceptance criteria:** `page=999999` returns 400; `/api/storefront/home` makes 0 JWKS requests; health check leaves 0 pending timers.
- **Effort:** M
- **Depends on:** None

---

### Reliability & Operations (`REL`)

#### [REL-01] `proxy.ts` Crashes ALL GET Pages With 500 When Gateway Times Out During Token Refresh
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/proxy.ts:28-38`, `apps/web/src/lib/gateway.ts:27-40`
- **Steps to reproduce:** Hold an expired `arc_at` and valid `arc_rt` cookie while `GATEWAY_URL` is unreachable or takes >5s to respond, then navigate to any GET page (even `/en` or `/en/privacy`).
- **Expected:** Network/timeout error is caught gracefully (without deleting a valid refresh cookie on 5xx/timeout) and page renders as guest or shows a friendly error.
- **Actual:** `refreshTokens()` throws unhandled `AbortError`/`TypeError`, crashing Next.js middleware with HTTP 500 across the entire site.
- **Evidence:** `gateway.ts:28-33`: `const response = await fetch(..., { signal: AbortSignal.timeout(5000) });` (no `try/catch`).
- **Root cause:** Missing `try/catch` in `refreshTokens()` and `proxy()`.
- **Impact:** Complete site-wide 500 outage for returning users during Render cold starts or gateway blips.
- **Recommended fix:** Wrap `fetch` in `refreshTokens()` in `try/catch`, distinguishing 401 (clear cookies) from transient network/5xx errors (keep cookies and proceed).
- **Acceptance criteria:** Unreachable gateway during middleware refresh returns 200 on public pages instead of 500.
- **Effort:** S
- **Depends on:** None

#### [REL-02] Redis Streams Consumer Orphans Pending Messages After Crash (No `XAUTOCLAIM`) + Index Bug (`-1 + 1 === 0`) + In-Memory Redelivery Race
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:** `packages/service-kit/src/bus/event-bus.ts:65, 134-150, 190-197, 217-239`, `packages/service-kit/src/bus/pg-outbox.ts:42-60, 78-80`
- **Steps to reproduce:** Crash a service process mid-event-handling in Redis Streams mode and restart it (new `process.pid` consumer name); or fail publishing the 5th event in an `OutboxRelay` batch.
- **Expected:** New consumer reclaims idle pending entries via `XAUTOCLAIM`; missing `'event'` field passes `undefined` (not `flat[0]`); in-memory bus prevents concurrent duplicate execution and cancels retry timers on shutdown; `OutboxRelay` commits per-event or outside long Redis I/O and awaits in-flight work on `stop()`.
- **Actual:** Crashed-PID PEL entries stay orphaned forever; `flat[flat.indexOf('event') + 1]` reads `flat[0]` when missing; in-memory `processed.add()` runs after async handlers; `OutboxRelay` holds PG transaction open across Redis I/O and rolls back `published_at` for already-published rows on partial batch failure.
- **Evidence:** `event-bus.ts:65`: `consumer = \`${hostname()}-${process.pid}\``; `event-bus.ts:197`: `flat[flat.indexOf('event') + 1]`.
- **Root cause:** Missing `XAUTOCLAIM`, indexOf(-1) bug, missing `inFlight` set, and multi-row I/O inside PG transaction.
- **Impact:** Permanently lost/stuck SafeTrade and payment events on crash; duplicate event bursts on transient Redis failures.
- **Recommended fix:** Add periodic `XAUTOCLAIM`, fix `indexOf` check, add `inFlight` set + timer cleanup in `onModuleDestroy()`, and decouple PG locks from Redis I/O in `OutboxRelay`.
- **Acceptance criteria:** Unit/integration tests verify crashed-consumer PEL reclaim, `indexOf === -1` safety, and no duplicate in-memory execution.
- **Effort:** L
- **Depends on:** None

#### [REL-03] Missing `.on('error')` Listeners on All `ioredis` Clients & Non-Atomic `INCR`+`EXPIRE` Rate-Limit Keys
- **Severity / Priority:** S2 High / P1
- **Confidence:** CONFIRMED (reproduced live during Phase 3 `npm test` — stderr flooded with `[ioredis] Unhandled error event: AggregateError`)
- **Location:** `packages/service-kit/src/bus/event-bus.ts:78, 182`, `services/gateway/src/security/rate-limiter.ts:24-28, 39-41`, `services/identity/src/auth/login-throttle.service.ts:24-27, 45-64`, `services/ai/app/main.py:249-277`
- **Steps to reproduce:** Run `npm test -w @arcedia/orders` or `@arcedia/catalog` without Redis running, or simulate crash between Redis `INCR` and `EXPIRE`.
- **Expected:** Every `ioredis` client attaches `.on('error', ...)` logging; `INCR` + `EXPIRE ... NX` runs atomically in Lua; `LoginThrottleService` degrades cleanly or returns 503 instead of 500.
- **Actual:** Live test runs produced continuous `[ioredis] Unhandled error event: AggregateError` stack traces; non-atomic `INCR`+`EXPIRE` risks permanent IP/account lockouts; `LoginThrottleService` throws 500 on Redis outage.
- **Evidence:** `audit/baseline/pg-e2e-tests.log`: `[ioredis] Unhandled error event: AggregateError: at internalConnectMultiple (node:net:1194:18)`.
- **Root cause:** Omitted `'error'` event handlers on `new Redis(...)` and two-command non-atomic rate-limit increments.
- **Impact:** Log flooding/process instability on Redis blips; permanent rate-limit lockouts on mid-command crash; 500 login outage if Redis restarts.
- **Recommended fix:** Attach `.on('error', ...)` to every `Redis` instance; use a Lua script for atomic `INCR`+`EXPIRE`; handle Redis errors in `LoginThrottleService`.
- **Acceptance criteria:** Zero `[ioredis] Unhandled error event` logs when Redis is down; Lua script guarantees TTL > 0 on every rate-limit key.
- **Effort:** M
- **Depends on:** None

#### [REL-04] No Timeouts on Gemini API Calls or `PyJWKClient` in AI Service
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `services/ai/app/assistant.py:345, 361`, `services/ai/app/copywriter.py:81`, `services/ai/app/embeddings.py:239`, `services/ai/app/auth.py:22`
- **Steps to reproduce:** Hang outbound responses from Gemini API or JWKS endpoint during `/ai/assistant`, `/ai/copywriter`, or `/ai/search`.
- **Expected:** Per-call timeout (e.g., 15s Gemini, 5s JWKS) triggers fallback to secondary model / local assistant.
- **Actual:** No timeout is configured on `genai.Client` or `generate_content`/`embed_content` calls; `PyJWKClient` uses default 30s timeout inside `asyncio.to_thread`.
- **Evidence:** `assistant.py:345`: `res = await self.client.aio.models.generate_content(model=model, contents=contents, config=config)`
- **Root cause:** Missing `asyncio.wait_for` or `http_options={"timeout": ...}`.
- **Impact:** Stalled upstream calls hang FastAPI workers and defeat the fallback mechanism.
- **Recommended fix:** Wrap Gemini calls in `asyncio.wait_for(..., timeout=15.0)` and pass `timeout=5` to `PyJWKClient`.
- **Acceptance criteria:** Simulated slow Gemini response fails over to fallback model / local assistant within 15s.
- **Effort:** S
- **Depends on:** None

#### [REL-05] Corrupted Grafana Dashboard JSON (`gridPos.w` Contains Threshold Array)
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `deploy/observability/grafana/dashboards/arcedia-overview.json:67-82, 121-136`
- **Steps to reproduce:** Provision Grafana using `docker-compose.infra.yml` and open the `Arcedia overview` dashboard.
- **Expected:** `"gridPos": { "x": 6, "y": 0, "w": 6, "h": 4 }` with thresholds inside `fieldConfig.defaults.thresholds.steps`.
- **Actual:** Both "Error rate (5xx)" and "p95 latency" panels have the threshold array placed directly into `gridPos.w`.
- **Evidence:** `"gridPos": { "x": 6, "y": 0, "w": [{ "color": "green", "value": null }, { "color": "orange", "value": 0.01 }, { "color": "red", "value": 0.05 }], "h": 4 }`
- **Root cause:** Misplaced JSON edit when authoring dashboard panels.
- **Impact:** Broken Grafana panel layout and disabled alert color thresholds.
- **Recommended fix:** Set `"w": 6` in `gridPos` and move thresholds into `fieldConfig.defaults.thresholds.steps`.
- **Acceptance criteria:** Dashboard imports cleanly into Grafana with valid integer `gridPos` and working green/orange/red thresholds.
- **Effort:** S
- **Depends on:** None

#### [REL-06] Non-Transactional Event Publishing (`store.payouts_enabled`, `user.registered` Google, `store.updated`) & Missing Recovery Paths
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CONFIRMED (`payments.e2e-spec.ts > enables payouts for sellers in simulated mode` FAILED live in Phase 3 without Redis!)
- **Location:** `services/payments/src/payments/payments.service.ts:427-445, 491, 502`, `services/identity/src/auth/auth.service.ts:212-217`, `services/identity/src/stores/stores.service.ts:103-108`, `services/trades/src/trades/trades.service.ts:413-425`, `services/payments/src/payments/payments.saga.ts:20-26`, `services/orders/src/saga/order-saga.ts:35-42`
- **Steps to reproduce:** Run `TEST_DATABASE_URL=... npm test -w @arcedia/payments` with Redis unreachable; or crash between `recordRefund` and `release()` on a partial refund.
- **Expected:** All domain events use transactional `stageEvent()` outbox; `finishInterrupted` recovers `held + payout_due` rows; `checkUnpaid` catches per-order errors; all sweepers have overlap guards.
- **Actual:** `store.payouts_enabled`, Google `user.registered`, and `store.updated` call `this.bus.publish()` directly (causing `payments.e2e-spec.ts` to fail with `MaxRetriesPerRequestError` without Redis); `checkUnpaid` aborts the whole batch on one HTTP error after bumping `updated_at`.
- **Evidence:** Phase 3 test log: `FAIL test/payments.e2e-spec.ts > Payments service (e2e) > enables payouts for sellers in simulated mode`.
- **Root cause:** Direct `EventBus.publish()` bypassing outbox; missing partial-refund recovery query and per-item try/catch.
- **Impact:** Lost cross-service events when Redis is down; delayed settlement recovery.
- **Recommended fix:** Use `stageEvent()` inside DB transactions for all 3 events; add `held + payout_due` scan to `finishInterrupted`; wrap `orders.get()` in `checkUnpaid` in per-item `try/catch`; add `sweeping` guards to `OrderSaga`/`PaymentsSaga`.
- **Acceptance criteria:** `payments.e2e-spec.ts` passes all 26/26 tests; simulated Redis blip does not lose `store.payouts_enabled`.
- **Effort:** M
- **Depends on:** None

#### [REL-07] `.env.example` Documents Dead Variable `NEXT_PUBLIC_REALTIME_URL` Instead of `PUBLIC_GATEWAY_URL` + Module-Level Evaluation
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/.env.example:6`, `apps/web/src/app/api/realtime-token/route.ts:6`, `apps/web/src/proxy.ts:10-13`, `apps/web/src/lib/csp.ts:1-4`, `scripts/local.mjs:238`
- **Steps to reproduce:** Deploy `apps/web` following `.env.example` (setting `NEXT_PUBLIC_REALTIME_URL` instead of `PUBLIC_GATEWAY_URL`), or pass an invalid `PUBLIC_GATEWAY_URL`.
- **Expected:** `.env.example` and `scripts/local.mjs` set `PUBLIC_GATEWAY_URL` (and document `WEB_PROXY_KEY`/`CLIENT_IP_HEADER`); CSP and realtime URL evaluate safely per-request.
- **Actual:** `NEXT_PUBLIC_REALTIME_URL` is read nowhere in `apps/web/src/`; runtime falls back to `http://localhost:4000`, breaking production WebSockets and CSP `connect-src`. Invalid `PUBLIC_GATEWAY_URL` crashes middleware at module load (`new URL(gateway)`).
- **Evidence:** `api/realtime-token/route.ts:6`: `const PUBLIC_GATEWAY_URL = (process.env.PUBLIC_GATEWAY_URL ?? 'http://localhost:4000')` vs `.env.example:6`: `NEXT_PUBLIC_REALTIME_URL=http://localhost:4000`.
- **Root cause:** Variable renamed in code without updating `.env.example` or `scripts/local.mjs`.
- **Impact:** Production realtime chat/notifications and CSP break silently if configured from `.env.example`.
- **Recommended fix:** Replace `NEXT_PUBLIC_REALTIME_URL` with `PUBLIC_GATEWAY_URL` in `.env.example` and `scripts/local.mjs`, document `WEB_PROXY_KEY`/`CLIENT_IP_HEADER`, and evaluate URLs lazily with safe error handling.
- **Acceptance criteria:** Setting `PUBLIC_GATEWAY_URL` updates both `/api/realtime-token` and CSP `connect-src`; no references to `NEXT_PUBLIC_REALTIME_URL` remain.
- **Effort:** S
- **Depends on:** None

#### [REL-08] Windows Incompatibilities (`scripts/run-all.mjs`, `main.ts` Entrypoint Guards, `apps/web` `start` Script) & Deploy/Relay Edge Bugs
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CONFIRMED (Next.js standalone warning confirmed live when starting `apps/web` in Phase 5; `run-all.mjs`/`main.ts` CODE-VERIFIED)
- **Location:** `scripts/run-all.mjs:12, 27-31, 56`, `services/{gateway,identity,orders,payments,trades}/src/main.ts`, `apps/web/package.json:9`, `scripts/local.mjs:187-199, 224-230`, `deploy/api/server.mjs:34, 59, 80-81, 101-106`, `deploy/cloudflare/relay.js:28, 40-41`, `services/gateway/src/routing/proxy.ts:69-79`, `services/gateway/src/config.ts:39`, `services/gateway/src/docs/docs.controller.ts:21-29`
- **Steps to reproduce:** Run `npm run start:all` or `node services/gateway/dist/main.js` on Windows; run `node scripts/local.mjs` after `npm run build` (emits Next.js standalone warning); call `deploy/api/server.mjs` without `DATABASE_URL`; redirect to exact origin `https://arcedia-web.onrender.com` (no trailing `/`) via Cloudflare relay.
- **Expected:** Cross-platform `fileURLToPath`/`pathToFileURL`, `DATABASE_URL` validated before `configure()`, guarded idempotent `shutdown()`, relay rewrites exact-origin redirects and `Referer`, `/api/_svc/*` exempt from public IP rate limits after `x-internal-key` check, `CORS_ORIGINS` trimmed.
- **Actual:** `run-all.mjs` and all 5 `main.ts` files break on Windows paths; `scripts/local.mjs` invokes `next start` against `output: 'standalone'` (warning logged live in Phase 5); `server.mjs` throws `ERR_INVALID_URL` before checking missing `DATABASE_URL`; `relay.js` misses exact-origin `Location` redirects without `/`; `/api/_svc/*` hits public IP rate limits and lacks `on.error` handler.
- **Evidence:** Phase 5 stdout: `⚠ "next start" does not work with "output: standalone" configuration. Use "node .next/standalone/server.js" instead.`
- **Root cause:** POSIX path assumptions and missing defensive checks in operational/deploy scripts.
- **Impact:** Broken Windows developer scripts, avoidable deploy failures, and inter-service 429s under load.
- **Recommended fix:** Use `fileURLToPath`/`pathToFileURL`, fix `server.mjs` validation & shutdown guard, fix `relay.js` origin/referer rewrite, exempt authenticated `/api/_svc/*` from public rate limits, trim `CORS_ORIGINS`, and handle `DocsController` `UpstreamError`.
- **Acceptance criteria:** `node dist/main.js` boots on Windows; `relay.test.mjs` passes new exact-origin redirect test; `CORS_ORIGINS="http://a, http://b"` trims both origins.
- **Effort:** M
- **Depends on:** None

---

### UI / UX & Accessibility (`UIX`)

#### [UIX-01] Store Page `/[locale]/s/[slug]` Crashes on Every Render Due to Missing i18n `{name}` Parameter
- **Severity / Priority:** S1 Critical / P0
- **Confidence:** CONFIRMED (reproduced live in Phase 5 browser audit on `/en/s/pixel-foundry` and `/en/s/mapwright` — screenshot saved at `audit/screenshots/store-page-crash.png`)
- **Location:** `apps/web/src/app/[locale]/s/[slug]/page.tsx:69` (with `apps/web/messages/en.json:147` & `es.json:147`)
- **Steps to reproduce:** Navigate to any valid creator store page, e.g. `/en/s/pixel-foundry` or `/en/s/mapwright`.
- **Expected:** Renders heading `"Work by Pixel Foundry (8)"` and the creator's product grid.
- **Actual:** `t('products')` is called without `{ name: store.name }`, throwing `FORMATTING_ERROR` in `next-intl` and crashing the page into `"This page couldn't load"`.
- **Evidence:** `s/[slug]/page.tsx:69`: `{t('products')} ({products.total})` vs `en.json:154`: `"products": "Work by {name}"`. Screenshot: [store-page-crash.png](file:///c:/d/Projects/Arcedia/audit/screenshots/store-page-crash.png).
- **Root cause:** Missing interpolation parameter `{ name: store.name }`.
- **Impact:** Every creator storefront page is completely unusable.
- **Recommended fix:** Change line 69 to `{t('products', { name: store.name })} ({products.total})`.
- **Acceptance criteria:** `/en/s/pixel-foundry` and `/es/s/pixel-foundry` render HTTP 200 with localized store heading and product cards.
- **Effort:** S
- **Depends on:** None

#### [UIX-02] Missing Confirmation Dialogs & Double-Submit Guards on Destructive / Financial Actions
- **Severity / Priority:** S2 High / P0
- **Confidence:** CODE-VERIFIED
- **Location:**
  - `apps/web/src/components/commerce/DisputeThread.tsx:19-28, 66-130` (Escalate, Seller Accept/Reject refund, Admin Refund/Partial Refund/Reject — no `busy`, no confirm, `partial_refund` submits `amount: 0`/`NaN` if empty)
  - `apps/web/src/components/commerce/OrderActions.tsx:8-22, 48-105` (`CancelOrderButton`: no confirm, no `busy`; `DisputeForm`: no `busy`)
  - `apps/web/src/components/AdminAction.tsx:25-33` (`danger` suspend/block buttons have no confirm)
  - `apps/web/src/components/account/SessionsList.tsx:64` (Revoke session has no confirm or `busy`)
  - `apps/web/src/components/account/PasswordForm.tsx:14`, `ProfileForm.tsx:12`, `TwoFactorPanel.tsx:55-125` (no `busy`/disabled state during submit)
- **Steps to reproduce:** Click "Cancel order", "Accept & refund", "Suspend", or "Revoke" once (or double-click rapidly).
- **Expected:** Destructive/financial actions require explicit confirmation (as `TradeActions` approve and `PaymentMethods` remove already do), disable buttons while in-flight, and validate `amount > 0` for partial refunds.
- **Actual:** Single accidental click immediately cancels orders, issues refunds, suspends accounts, or revokes sessions; rapid clicks send duplicate requests.
- **Evidence:** `OrderActions.tsx:14-21`: single `onClick` directly calls `POST /api/bff/orders/${orderId}/cancel`.
- **Root cause:** Missing `confirm` step, missing `busy` state, and missing numeric guard on `partial_refund`.
- **Impact:** Accidental order cancellations, erroneous refunds, unintended admin suspensions, and duplicate mutations.
- **Recommended fix:** Add two-step inline confirmation (or accessible confirm modal) and `busy` locking to all destructive/financial buttons; validate `amount > 0` before partial refund.
- **Acceptance criteria:** Every destructive/financial action requires confirmation, disables while pending, and rejects invalid partial refund amounts.
- **Effort:** M
- **Depends on:** API-04

#### [UIX-03] Zero `error.tsx` Error Boundaries in `apps/web` & Unhandled 404/403 on 4 Resource Detail Pages
- **Severity / Priority:** S2 High / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/app/[locale]/` (no `error.tsx` or `global-error.tsx`), `apps/web/src/app/[locale]/account/orders/[id]/page.tsx:16`, `apps/web/src/app/[locale]/account/disputes/[id]/page.tsx:17`, `apps/web/src/app/[locale]/pay/[orderId]/page.tsx:11`, `apps/web/src/app/[locale]/seller/products/[id]/page.tsx:13`
- **Steps to reproduce:** Visit `/en/account/orders/00000000-0000-4000-8000-000000000000` (non-existent or another user's order), or trigger any backend 500.
- **Expected:** 400/403/404 calls `notFound()` (matching `trades/[id]/page.tsx`); unexpected errors render a localized `error.tsx` boundary with a Retry button.
- **Actual:** Unhandled `ApiError` crashes into Next.js's default unstyled error screen.
- **Evidence:** `account/orders/[id]/page.tsx:16`: `const order = await api<OrderDetail>(\`/orders/${id}\`);` (no `try/catch`).
- **Root cause:** Missing `error.tsx` and inconsistent `ApiError` 404/403 handling across detail pages.
- **Impact:** Harsh unstyled crash pages on bad URLs or transient backend errors.
- **Recommended fix:** Add `apps/web/src/app/[locale]/error.tsx` and catch 400/403/404 -> `notFound()` in all 4 detail pages.
- **Acceptance criteria:** Invalid IDs on all 4 routes show localized 404; backend 500 shows localized retry UI.
- **Effort:** S
- **Depends on:** None

#### [UIX-04] Home Page Renders Blank Below Hero on Backend Failure & Floating AI Assistant Overlaps Content
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CONFIRMED (AI assistant overlap confirmed live in Phase 5 on `/en/track/TRD-5001` and `/en/admin` at 1280px; Home blank state CODE-VERIFIED)
- **Location:** `apps/web/src/app/[locale]/page.tsx:14-17, 45`, `apps/web/src/components/AssistantWidget.tsx:82-92`
- **Steps to reproduce:** (a) Fail `/storefront/home` and load `/en`. (b) Open `/en/admin` at `1280x800` and inspect row 5 (`Suspend` button) or scroll to footer on any page.
- **Expected:** Home displays a friendly error/retry banner when `/storefront/home` fails; floating AI button does not obscure interactive action buttons or footer text, and the opened drawer exposes `role="dialog"`.
- **Actual:** Home silently renders empty space below hero; the fixed bottom-right AI assistant button overlaps footer links and the `Suspend` button on row 5 of `/en/admin`; drawer has no `role="dialog"`.
- **Evidence:** Phase 5 browser report: AI button overlaps `"A GED 1005 student project"` in footer and row 5 `Suspend` button on `/en/admin` at 1280px.
- **Root cause:** Silent `.catch(() => null)` with no fallback UI; fixed FAB positioning without sufficient bottom page padding or responsive offset.
- **Impact:** Confusing blank homepage during cold starts; obstructed admin buttons and footer links.
- **Recommended fix:** Render an error/retry banner on `!home`; add bottom padding to `main`/`footer` and position `AssistantWidget` cleanly with `role="dialog"` and `Escape` close support.
- **Acceptance criteria:** Failed `/storefront/home` shows retry banner; AI button does not overlap table action buttons or footer links.
- **Effort:** S
- **Depends on:** None

#### [UIX-05] Broken `<img src="">` on Orders List When Item Image Is Null & `/s/undefined` Link on Seller Dashboard
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CONFIRMED (`orders/page.tsx` `<img src="">` confirmed live in Phase 5 on `/en/account/orders`; `seller/page.tsx` CODE-VERIFIED)
- **Location:** `apps/web/src/app/[locale]/account/orders/page.tsx:28-34`, `apps/web/src/app/[locale]/seller/page.tsx:34`
- **Steps to reproduce:** View `/en/account/orders` with an order item whose `image` is `null`; or visit `/en/seller` when `me.store` is null.
- **Expected:** Conditionally render `<img>` only when `i.image` is truthy (else a clean placeholder); conditionally render store link only when `me.store?.slug` exists.
- **Actual:** Renders `<img src="" alt="">` (empty 72×56 broken box confirmed in Phase 5); `seller/page.tsx` links to `/s/undefined`.
- **Evidence:** `orders/page.tsx:30`: `src={i.image ?? ''}`; `seller/page.tsx:34`: `href={\`/s/${me.store?.slug}\`}`.
- **Root cause:** Missing null guards before rendering `<img>` and `<Link>`.
- **Impact:** Broken image placeholder and extra self-request on orders page; broken `/s/undefined` link.
- **Recommended fix:** Guard `{i.image ? <img ... /> : <div ... />}` and `{me.store && <Link ... />}`.
- **Acceptance criteria:** Null item images render a styled placeholder with 0 broken `<img>` elements (`naturalWidth === 0`).
- **Effort:** S
- **Depends on:** None

#### [UIX-06] `ProductForm` Option/Variant Desync, Missing Upload Busy State & Duplicate Image Key Collision
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/components/seller/ProductForm.tsx:67-79, 82-108, 140-141, 419, 427, 456`, `apps/web/src/app/[locale]/p/[slug]/Gallery.tsx:22`
- **Steps to reproduce:** Edit `optionName`/`optionValues` in `ProductForm` without clicking "Add option" and submit; upload an image and click Publish mid-upload; paste the same image URL twice; measure the remove-image button size.
- **Expected:** Option edits stay synced with variants; upload disables submit and shows progress; invalid URLs show an error; image keys include index; remove button is >= 24×24px (WCAG 2.5.8).
- **Actual:** Submitting sends mismatched `options`/`variants`; no upload `busy` state; duplicate URLs cause React key collisions (`key={src}`); invalid URLs silently clear; remove button is 22×22px.
- **Evidence:** `ProductForm.tsx:419, 427`: `key={src}` and `h-[22px] w-[22px]` (or `<24px`).
- **Root cause:** Uncommitted option draft state and missing upload state/key index.
- **Impact:** Corrupted product variants, race during upload, and small touch target.
- **Recommended fix:** Auto-sync or warn on uncommitted option edits, add `uploading` state, use `key={\`${src}-${i}\`}`, show URL validation error, and enlarge remove button to >=24×24px.
- **Acceptance criteria:** Variant matrix always matches submitted `options`; uploading disables Save; duplicate URLs produce 0 React key warnings.
- **Effort:** M
- **Depends on:** None

#### [UIX-07] `PaymentOverlay` Modal Lacks Focus Trap & Accessible Name; Reduced-Motion Ignored on Inline Animations (WCAG 2.4.3 / 4.1.2 / 2.3.3)
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/components/payments/PaymentOverlay.tsx:52, 101-114`, `apps/web/src/components/ui/NavigationProgress.tsx:47`, `apps/web/src/components/TradeWindow.tsx:21, 46`
- **Steps to reproduce:** Trigger payment overlay and press `Tab` repeatedly; enable `prefers-reduced-motion: reduce`.
- **Expected:** Dialog moves focus inside on open, traps `Tab`/`Shift+Tab`, has `aria-labelledby`, and disables confetti/shake/progress animations when `prefers-reduced-motion: reduce` is active.
- **Actual:** Keyboard focus escapes behind the modal overlay; dialog lacks accessible name; 48 inline `style={{ animation }}` confetti spans bypass non-`!important` reduced-motion CSS.
- **Evidence:** `PaymentOverlay.tsx:52`: `<div role="dialog" aria-modal="true" ...>` (no `aria-labelledby`, no focus trap).
- **Root cause:** Hand-rolled portal dialog without focus management and inline `style={{ animation }}`.
- **Impact:** Keyboard-only and vestibular-sensitive users face broken modal navigation and unwanted motion.
- **Recommended fix:** Add focus trap + initial focus + `aria-labelledby` to `PaymentOverlay`, and move animations to CSS classes gated by `@media (prefers-reduced-motion: no-preference)`.
- **Acceptance criteria:** Tab stays trapped inside `PaymentOverlay`; `prefers-reduced-motion: reduce` disables confetti and pulse animations.
- **Effort:** M
- **Depends on:** None

#### [UIX-08] Missing Accessible Labels on 7 Inputs, Empty Mobile Home Link & 11 Error Messages Missing `role="alert"` (WCAG 1.3.1 / 4.1.2)
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:**
  - Unlabeled inputs: `apps/web/src/components/AuthForm.tsx:128` (MFA code), `apps/web/src/components/account/TwoFactorPanel.tsx:79, 109` (2FA enable/disable codes), `apps/web/src/components/commerce/DisputeThread.tsx:52, 101` (dispute message & refund amount), `apps/web/src/app/[locale]/p/[slug]/Reviews.tsx:84-94` (review title & comment).
  - Non-descriptive / empty names: `apps/web/src/components/commerce/CartClient.tsx:103, 112` (`aria-label="-"` / `"+"`), `apps/web/src/components/Header.tsx:28-31` (mobile logo link has empty accessible name because `wordmark.webp` is `hidden md:block` and `star.webp` has `alt=""`), `apps/web/src/components/AssistantWidget.tsx:87` (toggle keeps `aria-label={t('open')}` when open).
  - Missing `role="alert"`: `AuthForm.tsx:139`, `OpenStoreForm.tsx:64`, `ReviewReply.tsx:52`, `TwoFactorPanel.tsx:132`, `CartClient.tsx:141`, `DisputeThread.tsx:134`, `OrderActions.tsx:101`, `PayClient.tsx:212`, `PasswordForm.tsx:52`, `ProfileForm.tsx:50`, `Messages.tsx:214`.
- **Steps to reproduce:** Inspect accessibility tree on mobile header, 2FA setup, cart, dispute thread, and review form.
- **Expected:** Every input has a programmatic `<label>`/`aria-label`, mobile logo link has `aria-label="Arcedia"`, and inline errors use `role="alert"`.
- **Actual:** Placeholder-only inputs and unlabeled controls fail WCAG 1.3.1 & 4.1.2; screen readers are not notified when form submission errors appear.
- **Evidence:** `Header.tsx:28-31` (`alt=""` on visible mobile icon); `Reviews.tsx:84-94` (placeholder-only inputs).
- **Root cause:** Omitted accessibility attributes during component authoring.
- **Impact:** Screen reader users cannot identify key auth, payment, cart, and review controls or hear form errors.
- **Recommended fix:** Add `<label htmlFor>` / `aria-label` to all listed controls, `aria-label="Arcedia"` on mobile home link, dynamic open/close label on `AssistantWidget`, and `role="alert"` on all 11 error paragraphs.
- **Acceptance criteria:** Axe/DevTools accessibility audit reports 0 unlabeled inputs and 0 empty links across all audited pages.
- **Effort:** M
- **Depends on:** None

#### [UIX-09] Keyboard Navigation Gaps in Dropdowns, Combobox & Assistant Drawer (WCAG 2.1.1 / 4.1.2)
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/src/components/AccountMenu.tsx:32-36`, `apps/web/src/components/NotificationBell.tsx:51-55`, `apps/web/src/components/SearchBox.tsx:70-81`, `apps/web/src/components/AssistantWidget.tsx:82-92`, `apps/web/src/app/[locale]/p/[slug]/ProductPurchase.tsx:72`, `apps/web/src/components/Header.tsx:37, 77`, `apps/web/src/components/seller/SellerNav.tsx:14`, `apps/web/src/app/[locale]/admin/page.tsx:251`, `apps/web/src/app/[locale]/search/page.tsx:300`
- **Steps to reproduce:** Open `AccountMenu`, `NotificationBell`, or `AssistantWidget` and press `Escape` or `Tab` out; press `ArrowUp`/`ArrowDown` in `SearchBox`.
- **Expected:** `Escape` closes menus/drawer and returns focus to trigger; `SearchBox` calls `e.preventDefault()` on `ArrowUp`/`ArrowDown` and sets `aria-autocomplete="list"` + `aria-activedescendant`; variant buttons set `aria-pressed`; `<nav>` landmarks have `aria-label` and `aria-current="page"`.
- **Actual:** Menus ignore `Escape` and Tab-out; `SearchBox` moves text cursor on `ArrowUp`/`ArrowDown` and lacks combobox ARIA; `<nav>` landmarks are unlabeled.
- **Evidence:** `SearchBox.tsx:70-81` omits `e.preventDefault()` on arrow keys.
- **Root cause:** Mouse-centric event listeners (`mousedown` only) and incomplete ARIA patterns.
- **Impact:** Degraded keyboard-only usability across header, search, and navigation.
- **Recommended fix:** Add `Escape`/focus-out handlers, combobox ARIA + `preventDefault`, `aria-pressed` on variant buttons, and `aria-label`/`aria-current="page"` on `<nav>` elements.
- **Acceptance criteria:** Full keyboard-only walkthrough of header, search, product options, and seller/admin nav works smoothly.
- **Effort:** M
- **Depends on:** None

#### [UIX-10] WCAG 1.4.3 AA Color Contrast Failures Across Text & Status Overlays
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CODE-VERIFIED
- **Location:**
  - `bg-emerald-500` (`#10b981`) with `text-white` (**2.54:1** < 4.5:1): `apps/web/src/components/payments/PaymentOverlay.tsx:100`
  - `bg-rose-500` (`#f43f5e`) with `text-white` (**3.68:1** < 4.5:1): `apps/web/src/components/payments/PaymentOverlay.tsx:167`
  *(Note: Verified against `apps/web/src/app/globals.css:29-30` — Arcedia overrides `--color-stone-400` to `#6e7699` (~4.65:1 on `#fff`) and `--color-stone-500` to `#565e81` (~6.3:1), so `stone-400`/`stone-500` pass AA on white; `PaymentOverlay` emerald/rose buttons remain confirmed AA failures.)*
- **Steps to reproduce:** Measure contrast ratios on timestamps, compare-at prices, neutral status pills, and payment success/failure overlays.
- **Expected:** >= 4.5:1 for normal text and >= 3:1 for large text (WCAG 2.2 AA).
- **Actual:** Contrast ratios fall between 2.54:1 and 4.35:1.
- **Evidence:** Computed WCAG luminance ratios of Tailwind v4 `stone-400`/`emerald-500`/`rose-500`/`stone-500` tokens.
- **Root cause:** Light muted gray and mid-tone saturated Tailwind shades paired with white text.
- **Impact:** Reduced readability for low-vision users and glare environments.
- **Recommended fix:** Darken to `text-stone-500`/`text-stone-600` (on white/stone-100), `bg-emerald-700`, and `bg-rose-700`.
- **Acceptance criteria:** All text/background pairs pass >= 4.5:1 contrast check.
- **Effort:** S
- **Depends on:** None

#### [UIX-11] Mobile Responsive Overflow & Clipping at 360px / 768px / 1280px
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CONFIRMED (reproduced live in Phase 5 browser audit at 360px, 768px, 1280px)
- **Location:** `apps/web/src/components/Header.tsx`, `apps/web/src/components/seller/SellerNav.tsx`, `apps/web/src/app/[locale]/admin/page.tsx:66`
- **Steps to reproduce:** Open `/en/admin?tab=users`, `/en/account/orders`, `/en/login`, and `/en/seller/products/new` at 360px, 768px, and 1280px widths.
- **Expected:** No table overflows `main`; header search input remains usable at 360px; horizontal scrollable nav bars clearly indicate overflow or wrap cleanly.
- **Actual:**
  - `/en/admin?tab=users` at `360px`: `tableW` (354px) overflows `mainW` (345px) (`tableOverflowsVp: true`).
  - Header search `<input>` at `360px` on `/en/account/orders` squishes to 1 character (`"S"`).
  - Header category nav clips 6 links at 360px, 3 links at 768px, and `"Commissions"`/`"Sell your work"` at 1280px on `/en/login`; `SellerNav` clips 4 links at 360px.
- **Evidence:** Phase 5 DOM measurements: `tableW: 354px > mainW: 345px` on `/en/admin?tab=users` at 360px; header search box compressed to `"S"`.
- **Root cause:** Missing `overflow-x-auto` wrapper on admin users table and cramped flex header layout on narrow viewports.
- **Impact:** Horizontal scroll/clipping on mobile phones and unusable mobile search bar.
- **Recommended fix:** Wrap all admin tables in `overflow-x-auto`, move search input to a full-width second row below header actions on `<640px`, and add visible scroll-fade/wrap on category and seller nav bars.
- **Acceptance criteria:** Zero horizontal overflow (`scrollWidth <= innerWidth`) and readable search input at 360, 768, 1280, and 1920 px.
- **Effort:** M
- **Depends on:** None

#### [UIX-12] Admin & Payouts Tables Missing `<thead>`/`<th>` Headers; Admin Renders Raw Untranslated Enum Keys
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CONFIRMED (reproduced live in Phase 5 browser audit on `/en/admin` across all 5 tabs)
- **Location:** `apps/web/src/app/[locale]/admin/page.tsx:66, 106, 141, 153, 177, 183, 198`, `apps/web/src/app/[locale]/seller/payouts/page.tsx:55`
- **Steps to reproduce:** Open `/en/admin` (`users`, `stores`, `products`, `disputes`, `audit` tabs) and `/en/seller/payouts`.
- **Expected:** Every data table has semantic `<thead>` and `<th scope="col">` headers; statuses, roles, and dispute reasons display localized human-readable labels.
- **Actual:** `theadCount=0, thCount=0` across all 5 admin tables and seller payouts table; raw keys `files_broken`, `active`, `blocked`, `buyer, admin` render verbatim.
- **Evidence:** Phase 5 DOM audit: `theadCount=0, thCount=0` on all 5 `/en/admin` tabs; `admin/page.tsx:153` (`{p.status}`) and `183` (`{d.reason}`).
- **Root cause:** Omitted `<thead>` elements and unmapped enum fields.
- **Impact:** Fails WCAG 1.3.1 table semantics and shows raw technical identifiers to admins.
- **Recommended fix:** Add `<thead ...><tr><th scope="col">...</th></tr></thead>` to all 6 tables and translate `p.status`, `d.reason`, and user roles via `next-intl` with `t.has()` fallbacks.
- **Acceptance criteria:** All admin and payout tables have `<thead>`/`<th>` and localized labels in EN and ES.
- **Effort:** S
- **Depends on:** None

#### [UIX-13] Missing Page-Specific `<title>` (`generateMetadata`) on 21 of 29 Pages
- **Severity / Priority:** S4 Low / P2
- **Confidence:** CONFIRMED (observed live in Phase 5 on `/en/login`, `/en/register`, `/en/account/orders`, `/en/track/TRD-5001`, `/en/seller/products/new`, `/en/admin`)
- **Location:** `apps/web/src/app/[locale]/` — `login`, `register`, `cart`, `checkout`, `pay/[orderId]`, `account`, `account/orders`, `account/orders/[id]`, `account/disputes/[id]`, `sell`, `seller`, `seller/products`, `seller/products/new`, `seller/products/[id]`, `seller/orders`, `seller/payouts`, `seller/disputes`, `seller/reviews`, `admin`, `trades/[id]`, `track/[number]` (all 21 `page.tsx` files)
- **Steps to reproduce:** Navigate to any of the 21 routes and inspect `document.title`.
- **Expected:** Descriptive page-specific title (`<Page Name> | Arcedia`, WCAG 2.4.2).
- **Actual:** All 21 routes inherit the generic homepage title `"Arcedia: game assets, mods and commissions"`.
- **Evidence:** Phase 5 route audit confirmed generic title on every listed page.
- **Root cause:** `generateMetadata` only exported on 8 of 29 pages.
- **Impact:** Poor browser tab/history clarity and WCAG 2.4.2 Page Titled gap.
- **Recommended fix:** Export `generateMetadata` on all 21 remaining pages using each page's translation `title`.
- **Acceptance criteria:** Every route renders a unique localized `<title>`.
- **Effort:** S
- **Depends on:** None

#### [UIX-14] Hardcoded Language Strings, Hardcoded `Asia/Dhaka` Timezone, Stale Copy & Missing Empty States
- **Severity / Priority:** S4 Low / P3
- **Confidence:** CODE-VERIFIED
- **Location:**
  - Hardcoded strings: `apps/web/src/components/ui/Toaster.tsx:35` (`aria-label="Cerrar"`), `apps/web/src/components/payments/TestCardForm.tsx:76` (`'MM/AA'`), `apps/web/src/components/account/SessionsList.tsx:16` (`'Desconocido / Unknown'`), `apps/web/src/components/ui/Spinner.tsx:10` (`'Loading'` + redundant `role="status"` inside buttons).
  - Hardcoded timezone: `apps/web/src/lib/format.ts:11`, `apps/web/src/i18n/request.ts:10` (`timeZone: 'Asia/Dhaka'`).
  - Stale copy/casts: `apps/web/messages/es.json:58` (`"size": "talla"` instead of `"tamaño"`), `apps/web/messages/en.json:368` (`"shopping assistant"`), `apps/web/src/app/[locale]/account/disputes/[id]/page.tsx:23` & `apps/web/src/app/[locale]/seller/disputes/page.tsx:24` (stale `'reasons.damaged'` cast without `to.has()`), `messages/en.json` (`"Seller center"` vs `"Creator center"`).
  - Missing empty states: `apps/web/src/app/[locale]/admin/page.tsx:66-218`, `apps/web/src/app/[locale]/seller/payouts/page.tsx:53-77`, `apps/web/src/app/[locale]/s/[slug]/page.tsx:68-75`.
- **Steps to reproduce:** Inspect English UI toast close button (`Cerrar`), Spanish option label (`talla`), or empty admin/payouts/store tables.
- **Expected:** All strings localized via `next-intl`, consistent "Creator" terminology, empty states on all lists.
- **Actual:** Mixed EN/ES hardcoded fallbacks and blank tables when empty.
- **Evidence:** `Toaster.tsx:35`: `aria-label="Cerrar"`; `es.json:58`: `"size": "talla"`.
- **Root cause:** Leftover localization strings and omitted empty-state branches.
- **Impact:** Minor polish/i18n inconsistencies.
- **Recommended fix:** Move all 4 hardcoded strings into `en.json`/`es.json`, update `es.json:58` to `"tamaño"`, replace `'reasons.damaged'` casts with `to.has()`, and add empty states to admin, payouts, and store pages.
- **Acceptance criteria:** Zero hardcoded Spanish/English strings in components; empty lists render descriptive empty states.
- **Effort:** S
- **Depends on:** None

#### [UIX-15] Minor Interactive & Visual Polish Bugs (Stale Message, Stuck Progress Bar, Soft-404 Status, Brand Accent Drift)
- **Severity / Priority:** S4 Low / P3
- **Confidence:** CONFIRMED (Soft 404 HTTP 200 on `/en/does-not-exist-404` & missing `type="submit"` on login button confirmed live in Phase 5; rest CODE-VERIFIED)
- **Location:**
  - `apps/web/src/components/trade/TradeActions.tsx:31` (stale `message` from `changes` mode sent on `approve`)
  - `apps/web/src/components/ReviewReply.tsx:34-36` (never resets `busy`/`open` on success; no Cancel button)
  - `apps/web/src/components/ui/NavigationProgress.tsx:25` (bar stays stuck in `'loading'` if navigation fails without URL change)
  - `apps/web/src/components/AssistantWidget.tsx:45-53` (mount `useEffect` overwrites `sessionStorage` with `[]` before `load()` re-renders)
  - `apps/web/src/components/trade/LiveTrade.tsx:13` (initial socket `connect` triggers redundant `router.refresh()` right after SSR)
  - `apps/web/src/components/payments/TestCardForm.tsx:65` (no `01`–`12` month validation)
  - `apps/web/src/components/account/PasswordForm.tsx:32-47` (missing `required`/`minLength` attributes)
  - `apps/web/src/components/commerce/PayClient.tsx:314`, `PaymentMethods.tsx:244`, `PaymentOverlay.tsx:62` (orange `#f97316` instead of brand purple `#8246c1`)
  - `apps/web/src/app/[locale]/[...rest]/page.tsx` (Phase 5 observed HTTP 200 soft-404 response with 404 UI due to Next.js streaming/App Router `notFound()` behavior)
- **Steps to reproduce:** In `TradeActions`, type a revision note, click Back, then click Approve; or visit `/en/does-not-exist-404` and inspect HTTP status.
- **Expected:** Clean state reset on mode switch/reply, navigation progress timeout fallback, `sessionStorage` preserved on reload, consistent `#8246c1` brand color.
- **Actual:** Listed minor UX glitches occur.
- **Evidence:** `TradeActions.tsx:31` sends `message` state without clearing when switching modes; Phase 5 confirmed HTTP 200 on `/en/does-not-exist-404`.
- **Root cause:** Minor state-management and styling oversights.
- **Impact:** Cosmetic and minor usability friction.
- **Recommended fix:** Clear `message` on mode change, reset `busy`/`open` in `ReviewReply`, add safety timeout in `NavigationProgress`, guard initial save in `AssistantWidget`, and align payment accent to `#8246c1`.
- **Acceptance criteria:** Each listed micro-interaction behaves cleanly without stale state or visual mismatch.
- **Effort:** S
- **Depends on:** None

---

### Code Quality (`CODE`)

#### [CODE-01] Moderate Dependency Vulnerabilities in Build Tooling (`esbuild` & `terser`)
- **Severity / Priority:** S4 Low / P2
- **Confidence:** CONFIRMED (reproduced via `npm audit` in Phase 3)
- **Location:** `package-lock.json` (`drizzle-kit` -> `@esbuild-kit/*` -> `esbuild <=0.24.2`; `@opennextjs/cloudflare` -> `@opennextjs/aws` -> `terser 5.0.0-5.51.2`)
- **Steps to reproduce:** Run `npm audit` in repo root.
- **Expected:** 0 known vulnerabilities.
- **Actual:** 8 moderate vulnerabilities reported (`GHSA-67mh-4wv8-2f99`, `GHSA-6jpm-p5cq-9q44`), both in dev/build-time packages.
- **Evidence:** `audit/baseline/npm-audit.log`: `8 moderate severity vulnerabilities`.
- **Root cause:** Transitive dependencies of `drizzle-kit` and `@opennextjs/cloudflare` (note: `@opennextjs/cloudflare` is unused now that Cloudflare uses `deploy/cloudflare/relay.js`!).
- **Impact:** Low runtime risk (dev/build only), but blocks clean `npm audit` CI gates.
- **Recommended fix:** Remove unused `@opennextjs/cloudflare` (eliminating 4 of 8 alerts) and track `drizzle-kit` upgrade when v1 stabilizes.
- **Acceptance criteria:** `npm audit` drops to <=4 moderate (or 0 after `drizzle-kit` upgrade).
- **Effort:** S
- **Depends on:** None

#### [CODE-02] Global `strictPropertyInitialization: false`, `legacy-peer-deps=true`, Unpinned `:latest` Docker Tags & Hardcoded Deploy URLs
- **Severity / Priority:** S4 Low / P3
- **Confidence:** CODE-VERIFIED
- **Location:** `tsconfig.base.json:11`, `.npmrc:1`, `docker-compose.infra.yml:41, 46, 51, 59`, `render.yaml:67`, `wrangler.jsonc:8`, `deploy/api/Dockerfile:6, 24-25`, `services/{orders,payments,trades}/src/app.module.ts:14-19`
- **Steps to reproduce:** Inspect root config files and Dockerfiles.
- **Expected:** Strict TS in pure packages, pinned container image versions, env-driven CORS/relay URLs, lazy `config()` inside module providers.
- **Actual:** `strictPropertyInitialization` disabled globally; Mailpit/Jaeger/Prometheus/Grafana use `:latest`; `arcedia-web.onrender.com` & `arcedia-7u3.pages.dev` hardcoded; redundant `COPY` in `deploy/api/Dockerfile:25`; `const settings = config()` evaluated at module import time in 3 services.
- **Evidence:** `tsconfig.base.json:11`, `docker-compose.infra.yml:41-59`, `render.yaml:67`.
- **Root cause:** Convenience defaults left in place from prototype phase.
- **Impact:** Weaker compile-time safety, non-reproducible infra images, and broken forks/custom domains.
- **Recommended fix:** Pin infra image tags, parameterize deploy URLs, remove redundant Dockerfile COPY, and evaluate `config()` inside `useFactory`.
- **Acceptance criteria:** All infra images pinned to semver tags; deploy configs accept env overrides.
- **Effort:** S
- **Depends on:** None

#### [CODE-03] Unexposed / Dead Backend Endpoints & Dead Code Across Services
- **Severity / Priority:** S5 Trivial / P3
- **Confidence:** CODE-VERIFIED
- **Location:**
  - Uncalled by `apps/web`: `GET/PATCH /stores/mine`, `GET /admin/catalog-stats`, `GET /admin/orders`, `GET /admin/payments`, `POST /ai/admin/reindex`, `GET /ai/status`, `GET /currency/rates`, `GET /api/docs/:service/openapi.json`
  - Dead code: `services/identity/src/stores/stores.service.ts:157-163, 169-171` (`assertOwner()`, `count()`), `services/engagement/src/config.ts:19` (`corsOrigins`), `packages/contracts/src/events.ts:86` (`status: string` instead of union), `packages/service-kit/src/bus/event-bus.ts:49-53` (duplicate JSDoc), `services/gateway/src/health/health.controller.ts:12` (Spanish comment), `services/orders/README.md:48` (stale `POST /seller/orders/:id/accept`), `services/catalog/README.md:10` (omits `store.status_changed`), `packages/demo-data/src/orders.ts:72-75` (potential infinite loop for early `now`).
- **Steps to reproduce:** Static code search across workspace.
- **Expected:** Dead functions/config fields removed; READMEs match actual routes/events; backend admin/store-edit endpoints wired or documented as API-only.
- **Actual:** Listed unused methods, dead config fields, and stale README entries exist.
- **Evidence:** `stores.service.ts:157-171` has 0 callers; `engagement/src/config.ts:19` `corsOrigins` has 0 readers.
- **Root cause:** Refactoring leftovers during Phase 1–2 pivot.
- **Impact:** Minor maintainability noise and doc drift.
- **Recommended fix:** Wire `corsOrigins` (see `SEC-07`), remove dead methods (`assertOwner`, `count`), and update service READMEs.
- **Acceptance criteria:** Zero unused exported service helpers and accurate READMEs.
- **Effort:** S
- **Depends on:** SEC-07

#### [CODE-04] Missing `lint` Scripts on Shared Packages & Duplicate Package Builds in Root `build`
- **Severity / Priority:** S5 Trivial / P3
- **Confidence:** CONFIRMED (observed in Phase 3 `npm run build` and `npm run lint` logs)
- **Location:** `package.json:11-12`, `packages/contracts/package.json`, `packages/demo-data/package.json`, `packages/service-kit/package.json`
- **Steps to reproduce:** Run `npm run lint` and `npm run build`.
- **Expected:** Shared packages are linted by `oxlint` and built once per `npm run build`.
- **Actual:** `npm run lint` skips all 3 `packages/*`; `npm run build` compiles `@arcedia/contracts`, `@arcedia/demo-data`, and `@arcedia/service-kit` twice. Also `demo-data` and `service-kit` omit `vitest` from `devDependencies`.
- **Evidence:** `audit/baseline/build.log` shows `tsc -p tsconfig.json` executing twice for all 3 packages; `audit/baseline/lint.log` omits `packages/*`.
- **Root cause:** Root `build` chains `build:packages && build --workspaces`.
- **Impact:** Unlinted shared packages and wasted build time.
- **Recommended fix:** Add `oxlint src` `lint` script to all 3 packages and avoid double-building them in root `build`.
- **Acceptance criteria:** `npm run lint` lints all 11 TS workspaces; `npm run build` compiles each package once.
- **Effort:** S
- **Depends on:** None

#### [CODE-05] Minor Defensive Hygiene Gaps (`serviceEnv` Empty String, `PG_POOL_MAX`, `RatesService` `res.ok`, `DisputesService` Nil UUID, `pricing.ts` Falsy Check)
- **Severity / Priority:** S5 Trivial / P3
- **Confidence:** CODE-VERIFIED
- **Location:** `packages/service-kit/src/config.ts:6-7`, `packages/service-kit/src/db/pg-pool.ts:16`, `services/catalog/src/currency/rates.service.ts:26, 35-38`, `services/trades/src/disputes/disputes.service.ts:121`, `services/orders/src/checkout/pricing.ts:50`, `services/orders/src/config.ts:13`, `services/trades/src/config.ts:8-24`, `services/ai/app/main.py:130-131`
- **Steps to reproduce:** Pass `PG_POOL_MAX=""` (yields `0`) or `COMMISSION_RATE="abc"` (yields `NaN`); inspect `DisputesService.list` when `!user.storeId`.
- **Expected:** Consistent empty-string fallback, finite numeric env parsing, `res.ok` check, early `return []` when `!user.storeId`, `q.unitPriceBdt != null`, and `openapi_url=None` in prod AI app.
- **Actual:** Listed minor edge-case gaps exist.
- **Evidence:** `pg-pool.ts:16`: `Number(process.env.PG_POOL_MAX ?? 10)`; `disputes.service.ts:121`: queries nil UUID `'00000000-...'`.
- **Root cause:** Minor defensive-coding omissions.
- **Impact:** Edge-case misconfiguration fragility.
- **Recommended fix:** Harden env parsers (`|| fallback`, `Number.isFinite`), check `res.ok`, return `[]` early in `DisputesService.list`, and disable `openapi_url` in prod.
- **Acceptance criteria:** Unit tests verify `PG_POOL_MAX=""` defaults to 10 and `DisputesService.list` skips DB query when `!storeId`.
- **Effort:** S
- **Depends on:** None

---

### Testing & Quality Assurance (`TEST`)

#### [TEST-01] `apps/web/vitest.config.ts` Ignores `.test.tsx` Component Tests & Zero React UI Tests Exist
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CODE-VERIFIED
- **Location:** `apps/web/vitest.config.ts:6`, `apps/web/package.json`
- **Steps to reproduce:** Inspect `apps/web/vitest.config.ts` and `apps/web/src/`.
- **Expected:** Component tests (`*.test.tsx`) run in jsdom with `@testing-library/react` (covering critical UI like `StorePage`, `ProductForm`, `CartClient`, `PayClient`, `DisputeThread`).
- **Actual:** `include: ['src/**/*.test.ts']` excludes `.tsx`; `@testing-library/react`, `jsdom`, and `@vitejs/plugin-react` are installed in `devDependencies` but completely unused (0 component tests).
- **Evidence:** `vitest.config.ts:6`: `test: { include: ['src/**/*.test.ts'] }`.
- **Root cause:** Testing Library installed but Vitest never configured for React/jsdom.
- **Impact:** High-impact frontend regressions like `UIX-01` (total store page crash) slip into `main` undetected.
- **Recommended fix:** Configure `@vitejs/plugin-react`, `environment: 'jsdom'`, `include: ['src/**/*.test.{ts,tsx}']`, and add smoke tests for key pages/components.
- **Acceptance criteria:** `npm test -w @arcedia/web` runs `.test.tsx` tests including a regression test for `StorePage` (`s/[slug]`).
- **Effort:** M
- **Depends on:** None

#### [TEST-02] No Code Coverage Configuration & Critical Backend/Security Paths Untested
- **Severity / Priority:** S3 Medium / P2
- **Confidence:** CONFIRMED (no coverage scripts found across any `package.json`)
- **Location:** Root & workspace `package.json` / `vitest.config.ts`; service `test/` suites (`gateway`, `identity`, `catalog`, `orders`, `payments`, `trades`, `engagement`, `ai`)
- **Steps to reproduce:** Search all `package.json` files for `coverage`; review test files across all 8 services.
- **Expected:** Coverage reporting enabled in CI and tests covering critical paths: gateway WebSocket upgrade & percent-encoded `/internal` bypass, concurrent double-checkout, `StripeProvider` & repeat `onboard()`, 3DS `requires_action`, `POST /users/me/password`, `POST /auth/2fa/disable`, `UploadsController.sign`, `ReviewsController` invalid `sort`, AI dual-fallback (`score: None`), and `Indexer.sync_ids` transient catalog errors.
- **Actual:** No coverage script/gate exists; all listed critical paths have 0 tests.
- **Evidence:** Phase 1 & Phase 3 audit of all 16 test files in the repo.
- **Root cause:** Tests focused on happy paths and Phase 2 held-money invariants without coverage gating.
- **Impact:** Security and concurrency regressions go unnoticed in CI.
- **Recommended fix:** Add `@vitest/coverage-v8` + `test:coverage` scripts and add regression tests for every S1/S2 finding in this report.
- **Acceptance criteria:** `npm run test:coverage` outputs line/branch coverage and all new S1/S2 regression tests pass in CI.
- **Effort:** L
- **Depends on:** None

#### [TEST-03] No Python Lockfile (`services/ai`) & Hardcoded `REDIS_URL=localhost:6379` in E2E Test Setup
- **Severity / Priority:** S4 Low / P2
- **Confidence:** CONFIRMED (reproduced in Phase 3: `pytest` failed with `ModuleNotFoundError: No module named 'jwt'`; `identity`/`catalog`/`gateway` e2e suites ignored `REDIS_URL=disabled`)
- **Location:** `services/ai/requirements.txt`, `services/ai/requirements-dev.txt`, `services/{identity,catalog,orders,payments,trades,engagement}/test/setup-env.ts`
- **Steps to reproduce:** Run `REDIS_URL=disabled npm test -w @arcedia/identity` or `pytest` without a prebuilt venv.
- **Expected:** Python dependencies locked (`uv.lock` / `requirements.lock`); e2e `setup-env.ts` respects `process.env.REDIS_URL ?? 'redis://localhost:6379'` so tests can run locally without Redis when desired.
- **Actual:** Unpinned Python deps; `setup-env.ts` unconditionally overwrites `REDIS_URL`, preventing Redis-free local e2e runs.
- **Evidence:** Phase 3 test logs (`audit/baseline/pg-e2e-tests.log`).
- **Root cause:** Unconditional env assignment in `setup-env.ts` and unlocked `requirements.txt`.
- **Impact:** Poor local testability on developer machines without Docker/Redis.
- **Recommended fix:** Use `process.env.REDIS_URL ??= ...` in `setup-env.ts` and commit a lockfile for `services/ai`.
- **Acceptance criteria:** `REDIS_URL=disabled npm test -w @arcedia/identity` runs cleanly against local Postgres without Redis.
- **Effort:** S
- **Depends on:** REL-03

---

## 9. Function Scorecard

Ratings: **Industry-grade** | **Needs work** | **Broken**

| Function / Component | Location | Rating | Reason |
|---|---|---|---|
| `StorePage` (`s/[slug]`) | `apps/web/src/app/[locale]/s/[slug]/page.tsx:16` | **Broken** | Crashes every store page render (`UIX-01`: `t('products')` missing `{name}`). |
| `EventBus.dispatch` / `poll` / `run` | `packages/service-kit/src/bus/event-bus.ts:153, 188, 225` | **Broken** | `indexOf('event') + 1` bug, orphaned PEL on crash (no `XAUTOCLAIM`), no Redis error listener (`REL-02`, `REL-03`). |
| `ProductsService.suggest` | `services/catalog/src/products/products.service.ts:261` | **Broken** | Unconditional recursion in `catch` causes stack overflow on Mongo error (`FUN-02`). |
| `ReviewsService.forProduct` | `services/engagement/src/reviews/reviews.service.ts:62` | **Broken** | Unvalidated `sort` yields `undefined` -> 500 crash; unbounded `$skip` (`FUN-03`). |
| `ChatService.history` | `services/engagement/src/chat/chat.service.ts:95` | **Broken** | Ascending sort + `.limit(500)` permanently hides newest messages past 500 (`FUN-04`). |
| `WishlistController.list` | `services/engagement/src/wishlist/wishlist.controller.ts:33` | **Broken** | >100 items fails catalog `by-ids` limit and blanks all products (`FUN-05`). |
| `Assistant._local` | `services/ai/app/assistant.py:372` | **Broken** | Crashes with `TypeError` (`None >= float`) when keyword fallback returns `score: None` (`FUN-01`). |
| `Indexer.sync_ids` | `services/ai/app/indexer.py:114` | **Broken** | Deletes live vectors on transient catalog HTTP error (`DATA-01`). |
| `PaymentsService.onboard` | `services/payments/src/payments/payments.service.ts:471` | **Broken** | Creates duplicate orphaned Stripe Express accounts and resets `payoutsEnabled`; direct Redis publish (`FUN-07`, `REL-06`). |
| `run-all.mjs` | `scripts/run-all.mjs:11-71` | **Broken** | Completely broken on Windows (`URL.pathname`, `.venv/bin/`, no child error handler) (`REL-08`). |
| `createProxies` / `configureGateway` | `services/gateway/src/routing/proxy.ts:91`, `setup.ts:43` | **Needs work** | Undecoded `req.path` bypasses `isInternalPath`; WS upgrade bypasses all middleware (`SEC-01`, `SEC-02`). |
| `RateLimiter` / `LoginThrottleService` | `gateway/src/security/rate-limiter.ts`, `identity/src/auth/login-throttle.service.ts` | **Needs work** | Non-atomic `INCR`+`EXPIRE`, missing Redis `.on('error')`, incomplete `AUTH_PATHS` (`SEC-09`, `REL-03`). |
| `KeysService` / `AuthService.loginWithMfa` | `identity/src/keys/keys.service.ts:28`, `auth.service.ts:138` | **Needs work** | Ephemeral prod key fallback; reusable `mfaToken` without `jti` or algorithm pin (`SEC-03`, `SEC-04`). |
| `AuthService.demoLogin` / `loginWithGoogle` | `identity/src/auth/auth.service.ts:185, 226` | **Needs work** | `demoLogin` bypasses suspension & 2FA; `loginWithGoogle` mutates suspended account before check (`SEC-10`, `SEC-14`). |
| `GoogleService.exchange` / `UsersController` | `identity/src/auth/google.service.ts:28`, `users/users.controller.ts:65` | **Needs work** | Unvalidated `redirectUri`, no PKCE; `changePassword` Argon2 DoS; missing `lookup` DTO (`SEC-05`, `SEC-11`, `API-08`). |
| `JwtAuthGuard` / `metricsMiddleware` | `service-kit/src/auth/jwt-auth.guard.ts`, `src/metrics.ts` | **Needs work** | Empty `internalKey` check missing, unvalidated JWT claim shapes, non-constant-time `/metrics` key (`SEC-11`). |
| `OutboxRelay.publishPending` | `packages/service-kit/src/bus/pg-outbox.ts:42` | **Needs work** | Holds PG transaction open during Redis I/O; `stop()` doesn't await in-flight batch (`REL-02`). |
| `CheckoutService.place` | `services/orders/src/checkout/checkout.service.ts:46` | **Needs work** | Concurrent double-checkout race (no cart row lock or idempotency key) (`FUN-06`). |
| `OrdersService.sellerSales` / `applyRefund` | `services/orders/src/orders/orders.service.ts:169, 444` | **Needs work** | Overstates revenue/GMV/commission on partial refunds; 32-bit `::int` cast (`FUN-08`, `DATA-03`). |
| `PaymentsService.sendToCreator` / `finishInterrupted` | `services/payments/src/payments/payments.service.ts:404, 427` | **Needs work** | Ignores `payoutsEnabled`, 0-cent USD rounding trap, misses post-partial-refund crash window (`FUN-07`, `REL-06`). |
| `DisputesService.sellerRespond` | `services/trades/src/disputes/disputes.service.ts:144` | **Needs work** | Doesn't enforce `sellerDeadline`; non-atomic message insert (`FUN-08`, `FUN-09`). |
| `StockService.release` / `commit` | `services/catalog/src/stock/stock.service.ts:99` | **Needs work** | Multi-document stock updates run outside MongoDB transaction (`FUN-09`). |
| `RealtimeGateway` | `services/engagement/src/realtime/realtime.gateway.ts:10` | **Needs work** | Arbitrary CORS `origin: true, credentials: true`; no post-handshake JWT expiry (`SEC-07`). |
| `EventNotifications` | `services/engagement/src/notifications/event-notifications.ts:27` | **Needs work** | Unbounded N+1 HTTP+SMTP fan-out on price drops; misses `Conversation.storeName` update (`PERF-01`, `DATA-05`). |
| `Assistant._gemini` / `Copywriter._gemini` | `services/ai/app/assistant.py:293`, `copywriter.py:67` | **Needs work** | No Gemini call timeouts; prompt injection via `user.name` & copywriter input (`SEC-08`, `REL-04`). |
| `proxy` (`apps/web/src/proxy.ts`) | `apps/web/src/proxy.ts:15` | **Needs work** | Unguarded `refreshTokens` crashes all GETs on gateway timeout; `/api/*` skips refresh (`REL-01`, `API-01`). |
| `CartClient` / `Messages` / `DisputeThread` / `PayClient` | `apps/web/src/components/` | **Needs work** | Hidden load/send errors (`API-02`), missing confirms/busy locks (`UIX-02`), polling timeout shows "Declined" (`API-07`). |
| `useRealtime` (`realtime.ts`) | `apps/web/src/lib/realtime.ts:36` | **Needs work** | Singleton never disconnects on logout (`API-05`). |
| `AdminPage` (`admin/page.tsx`) | `apps/web/src/app/[locale]/admin/page.tsx:1` | **Needs work** | Missing `<thead>`/`<th>`, raw enum strings, 360px table overflow, no empty states (`UIX-11`, `UIX-12`). |
| `TradesService.move` | `services/trades/src/trades/trades.service.ts:107` | **Industry-grade** | Single transactional funnel with `FOR UPDATE`, DB-clock deadlines, immutable timeline + outbox. |
| `PaymentsService.succeed` / `refund` / `release` | `services/payments/src/payments/payments.service.ts:151, 316, 383` | **Industry-grade** | Atomic conditional lock (`held -> releasing/refunding`), proportional fee math, DB `CHECK` invariants. |
| `StripeWebhookController.handle` | `services/payments/src/webhooks/stripe-webhook.controller.ts:36` | **Industry-grade** | Raw-body HMAC verification, dual platform+Connect secrets, post-processing dedup. |
| `OrdersService.detail` / `markPaid` / `followTrade` | `services/orders/src/orders/orders.service.ts:69, 322, 406` | **Industry-grade** | Strict role/PII redaction, `FOR UPDATE` locking, monotonic `trade_version` guard. |
| `DisputesService.open` / `resolve` | `services/trades/src/disputes/disputes.service.ts:45, 207` | **Industry-grade** | Atomic trade + dispute + outbox commit via `TradesService.move` `within` callback. |
| `ProductsService.create` / `quote` / `categories` | `services/catalog/src/products/products.service.ts:169, 348, 391` | **Industry-grade** | Server-side approved-games enforcement, authoritative pricing, clean aggregations. |
| `Mailer.send` / `ReviewsService.helpful` / `reply` | `services/engagement/src/notifications/mailer.ts`, `reviews.service.ts` | **Industry-grade** | Strict HTML escaping (tested), atomic `$addToSet`, ownership enforcement. |
| `Services.product` / `track` & `gateway_only` | `services/ai/app/clients.py:76, 127`, `main.py:135` | **Industry-grade** | Regex `fullmatch` SSRF prevention, constant-time `hmac.compare_digest` key check. |
| `configureService` / `demoId` / `formatMoney` | `packages/service-kit/src/bootstrap.ts`, `demo-data/ids.ts`, `contracts/money.ts` | **Industry-grade** | Consistent NestJS hardening, deterministic RFC 4122 v5 IDs, clean `Intl` currency formatting. |
| `ProductPage` / `TradePage` / `Countdown` / `CopywriterPanel` | `apps/web/src/app/[locale]/p/[slug]/page.tsx`, `trades/[id]/page.tsx`, `components/` | **Industry-grade** | Proper 404/403 handling, safe JSON-LD escaping, hydration-safe countdown, clean UX. |

---

## 10. Systemic Bugs (Shared Root Causes)

1. **Missing Path/Input Normalization & DTO Validation at Boundaries**
   - *Root cause:* Relying on raw `req.path`, raw `@Query()`/`@Headers()`, or loose `@Length(36, 36)` instead of normalized paths and strict `class-validator` DTOs with `@Transform(trim)` and `@IsUUID()`.
   - *Findings explained:* `SEC-01`, `SEC-09`, `SEC-11`, `SEC-12`, `SEC-13`, `FUN-03`, `FUN-04`, `FUN-10`, `FUN-12`, `FUN-13`, `API-08`.
2. **Incomplete Redis/Outbox Resilience & Missing Error Listeners**
   - *Root cause:* `ioredis` clients created without `.on('error')`, non-atomic `INCR`+`EXPIRE`, no `XAUTOCLAIM` for dead consumer PIDs, and selective bypassing of the transactional outbox.
   - *Findings explained:* `REL-02`, `REL-03`, `REL-06`, `TEST-03`.
3. **Unguarded Network/Async Calls & Missing Failure UI in `apps/web`**
   - *Root cause:* `fetch()`/`call()` invocations without `try/catch`, timeouts, `AbortController`, or `error.tsx` boundaries, leaving UI controls frozen or pages crashing on transient failures.
   - *Findings explained:* `REL-01`, `API-01`, `API-02`, `API-03`, `API-04`, `API-06`, `API-07`, `UIX-03`, `UIX-04`.
4. **Missing Concurrency Locks & Multi-Document Atomicity Outside SafeTrade Core**
   - *Root cause:* While `trades` and `payments` held-money locks are rock-solid, surrounding flows (`checkout`, `cart`, `stock release/commit`, `methods`, `stores`, `ratings`, `chat`) use non-atomic check-then-write patterns.
   - *Findings explained:* `FUN-06`, `FUN-09`, `FUN-12`, `FUN-13`, `DATA-04`.
5. **Accessibility, Responsive & Destructive-Action Hygiene Debt in Frontend**
   - *Root cause:* Rapid UI assembly without an automated a11y/component test harness (`vitest.config.ts` excludes `.test.tsx`), resulting in missing labels, `role="alert"`, `<thead>`, focus traps, contrast failures, and unconfirmed destructive buttons.
   - *Findings explained:* `UIX-01`, `UIX-02`, `UIX-07`, `UIX-08`, `UIX-09`, `UIX-10`, `UIX-11`, `UIX-12`, `UIX-13`, `UIX-14`, `TEST-01`.
6. **Missing Database Indexes & Unbounded Queries**
   - *Root cause:* Initial Drizzle/Mongoose schemas omitted FK indexes, partial `outbox` indexes, and pagination upper bounds (`$skip`, wishlist >100, price-drop fan-out).
   - *Findings explained:* `DATA-02`, `PERF-01`, `PERF-02`, `PERF-03`, `FUN-05`.

---

## 11. Quality Scorecard (ISO/IEC 25010:2023)

| # | Characteristic | Score (1–5) | Justification (Finding IDs) |
|---|---|---|---|
| 1 | **Functional Suitability** | **3 / 5** | Core SafeTrade money invariants and held-payment locking are strong, but store pages crash (`UIX-01`), AI local fallback crashes on keyword search (`FUN-01`), checkout allows duplicate orders (`FUN-06`), Stripe Connect onboarding orphans accounts (`FUN-07`), and chat/wishlist break past 500/100 items (`FUN-04`, `FUN-05`). |
| 2 | **Performance Efficiency** | **3 / 5** | Good ISR, parallel SSR fetches, and long-poll Redis reads, but missing `outbox`/FK indexes across all 4 PG DBs (`DATA-02`), N+1 fan-out on price drops (`PERF-01`), 30-query N+1 in AI recommendations (`PERF-02`), and unbounded `$skip`/gateway JWKS calls (`PERF-03`). |
| 3 | **Compatibility** | **3 / 5** | Clean REST/JSON contracts and dual EN/ES + USD/BDT support, but Windows scripts/entrypoints break (`REL-08`), `.env.example` drifts (`REL-07`), and 3DS hardcodes `/es/` (`FUN-11`). |
| 4 | **Interaction Capability** | **2.5 / 5** | Clean visual design and skeleton loaders, but store page crashes (`UIX-01`), destructive actions lack confirmation (`UIX-02`), no `error.tsx` (`UIX-03`), multiple WCAG 2.2 AA failures (`UIX-07`, `UIX-08`, `UIX-09`, `UIX-10`, `UIX-12`), mobile table/search overflow (`UIX-11`), and AI button overlap (`UIX-04`). |
| 5 | **Reliability** | **3 / 5** | Strong SafeTrade DB triggers, `CHECK` constraints, and webhook dedup, undermined by middleware 500 on gateway timeout (`REL-01`), orphaned Redis PEL (`REL-02`), unhandled `ioredis` errors (`REL-03`), missing Gemini timeouts (`REL-04`), catalog vector deletion on transient errors (`DATA-01`), and non-outbox events (`REL-06`). |
| 6 | **Security** | **2.5 / 5** | Solid Argon2id, RS256 JWKS, AES-256-GCM TOTP, and Stripe HMAC foundations, critically undermined by gateway percent-encoded `/internal` bypass + AI key injection (`SEC-01`), WebSocket middleware bypass (`SEC-02`), ephemeral prod JWT keys (`SEC-03`), reusable `mfaToken` (`SEC-04`), OAuth URL leak (`SEC-06`), Socket.IO CORS (`SEC-07`), prompt injection (`SEC-08`), and logout socket leak (`API-05`). |
| 7 | **Maintainability** | **3.5 / 5** | Well-organized monorepo, clear service boundaries, zero Prettier/oxlint/ruff errors, deterministic demo data; held back by zero React component tests (`TEST-01`), no coverage gates (`TEST-02`), unlinted shared packages (`CODE-04`), and minor dead code (`CODE-03`). |
| 8 | **Flexibility** | **3.5 / 5** | Impressive dual-mode runtime (multi-container Docker vs single-process Render bundle vs Windows `local.mjs`, Redis vs in-memory, Gemini vs local AI, Stripe vs Mock), with minor hardcoded deploy URLs (`CODE-02`) and dead env docs (`REL-07`). |
| 9 | **Safety** | **3 / 5** | Strong financial invariants (`gross = amount + commission + refunded`, exclusive release/refund lock, immutable `trade_events`), weakened by unconfirmed destructive UI actions (`UIX-02`), concurrent double-checkout (`FUN-06`), payment polling timeout showing "Declined" (`API-07`), and admin self-lockout (`SEC-14`). |

---

## 12. Coverage Ledger

### Summary Totals
| Category | Total Items | PASS | FAIL (with Findings) | BLOCKED | NOT TESTED | % Audited (Code + Runtime) |
|---|---|---|---|---|---|---|
| Source files read (non-asset) | 447 | 447 | — | 0 | 0 | **100.0%** |
| Web pages & layouts (`apps/web`) | 31 | 4 | 27 (`UIX-01`–`UIX-15`) | 0 (16 pages hit fixture-shape mismatch on live SSR; all 31 audited in code & 15 rendered live at 4 widths) | 0 | **100.0%** (code) / **48.4%** (live full render) |
| Web API routes (`apps/web/src/app/api`) | 11 | 1 (`/api/healthz`) | 10 (`SEC-06`, `SEC-10`, `SEC-13`, `API-08`, `REL-07`) | 0 | 0 | **100.0%** |
| Web components, hooks & libs | 68 | 19 | 49 (`API-01`–`07`, `UIX-02`–`15`, `REL-01`) | 0 | 0 | **100.0%** |
| Backend HTTP endpoints (7 Nest + AI) | 96 | 42 | 46 (`SEC-01`–`14`, `FUN-01`–`13`, `PERF-01`–`03`, `CODE-03`) | 8 (live Mongo/AI runtime only; all 96 code-verified) | 0 | **100.0%** (code) / **44.8%** (live PG E2E) |
| DB tables, collections & migrations | 30 | 12 | 18 (`DATA-01`–`05`) | 0 | 0 | **100.0%** |
| Domain events & realtime channels | 32 | 22 | 10 (`REL-02`, `REL-06`, `SEC-02`, `SEC-07`, `DATA-05`, `PERF-01`) | 0 | 0 | **100.0%** |
| Background jobs, sweepers & scripts | 11 | 2 | 9 (`REL-02`, `REL-06`, `REL-08`, `FUN-08`) | 0 | 0 | **100.0%** |
| Env variables & external integrations | 54 | 39 | 15 (`SEC-03`, `SEC-05`, `REL-04`, `REL-07`, `CODE-02`, `CODE-05`) | 0 | 0 | **100.0%** |
| Connectivity matrix rows (`CX-01`–`CX-40`) | 40 | 3 (`CX-03`, `CX-05`, `CX-32`) | 37 | 22 live-Mongo/Redis/AI runtime (all 40 statically traced) | 0 | **100.0%** (static) / **45.0%** (live) |

### Explicit BLOCKED / NOT TESTED Runtime Items (with Reasons)
1. **MongoDB-backed E2E & Live API Runtime (`services/catalog`, `services/engagement`, `services/ai`):** **BLOCKED** — MongoDB 8 (`mongod.exe`) and Docker are not installed on this Windows host. All 74 source files were statically audited line-by-line; pure unit specs (`mailer.spec.ts`) and linters (`oxlint`, `ruff`) ran and passed.
2. **Redis-backed E2E Runtime (`services/identity`, `services/gateway`, `packages/service-kit/src/bus/event-bus.spec.ts`):** **BLOCKED** — Redis 8 is not installed on this Windows host and service `test/setup-env.ts` hardcodes `REDIS_URL=redis://localhost:6379`. All source files were statically audited; in-memory `event-bus.memory.spec.ts`, `routes.spec.ts`, and `circuit-breaker.spec.ts` ran and passed.
3. **Python Pytest Suite (`services/ai/tests/`):** **BLOCKED** — No `services/ai/.venv` or Python lockfile is present on host (`pytest` failed with `ModuleNotFoundError: No module named 'jwt'`). `ruff check` and `ruff format --check` ran and passed.
4. **Live Third-Party Integrations (Google OAuth, Stripe Live/Test API, Cloudinary, Gemini API, SMTP, open.er-api):** **NOT TESTED** — No credentials configured locally; stayed strictly offline/local per safety rules.
5. **Lighthouse / Core Web Vitals & Full Authenticated Live-Backend Browser Flows:** **BLOCKED** — Full multi-service local stack (`scripts/local.mjs`) could not boot without MongoDB 8. Phase 5 UI/UX audit exercised the real built Next.js 16 production app (`apps/web`) at 360/768/1280/1920 px against `audit/fixture-gateway.mjs` (`@arcedia/demo-data`); pages whose live SSR hit fixture-gateway schema differences (`/en`, `/en/search`, `/en/p/[slug]`, `/en/account`, `/en/trades/[id]`, `/en/wishlist`, `/en/seller`) were NOT marked as app bugs and remain **BLOCKED** for full live-backend browser walkthrough until MongoDB + Redis are available.

---

## 13. Remediation Roadmap

### Phase A: Stabilize (P0 — Fix Immediately Before Any Deployment or Demo)
- [ ] `UIX-01` — Pass `{ name: store.name }` to `t('products')` in `s/[slug]/page.tsx:69` (unbreaks all store pages).
- [ ] `SEC-01` — Decode & normalize `req.path` in gateway before `isInternalPath`, `resolveRoute`, and `AUTH_PATHS`.
- [ ] `SEC-02` — Apply gateway security middleware (header stripping, `Origin`, rate limit, `isInternalPath`) to WebSocket `upgrade` handler *(depends on `SEC-01`)*.
- [ ] `SEC-03` — Fail fast in `KeysService` when `NODE_ENV=production` and `JWT_PRIVATE_KEY` is missing.
- [ ] `SEC-04` — Enforce single-use `jti` consumption and `algorithms: ['RS256']` on `mfaToken`.
- [ ] `FUN-01` — Handle `score: None` keyword fallback in `services/ai/app/assistant.py:423`.
- [ ] `FUN-02` — Add `if (!this.atlasSearch) throw error;` guard in `ProductsService.suggest`.
- [ ] `FUN-06` — Lock `carts` row `FOR UPDATE` and add idempotency to `CheckoutService.place`.
- [ ] `FUN-07` — Reuse existing Stripe Connect `providerAccountId` in `onboard()` and check `payoutsEnabled` + `amount > 0` in `sendToCreator()`.
- [ ] `DATA-01` — Raise on transient catalog errors in `services/ai/app/clients.py:export_products` instead of returning `[]`.
- [ ] `REL-01` — Catch network/timeout errors in `apps/web/src/lib/gateway.ts:refreshTokens` so `proxy.ts` never 500s on gateway blips.
- [ ] `REL-02` — Fix `EventBus` `indexOf('event') + 1` bug, add `XAUTOCLAIM`, add in-memory `inFlight` lock, and decouple `OutboxRelay` Redis I/O from PG transactions.
- [ ] `API-01` — Add 401 refresh/redirect handling in `apps/web/src/lib/client.ts` *(depends on `REL-01`)*.
- [ ] `API-05` — Disconnect shared Socket.IO singleton on logout in `realtime.ts` & `AccountMenu.tsx`.
- [ ] `UIX-02` — Add confirmation steps, `busy` locks, and partial-refund numeric validation to destructive/financial actions *(depends on `API-04`)*.

### Phase B: Harden (P1 — Security, Reliability & Data Integrity)
- [ ] `SEC-05`, `SEC-06` — Lock down Google OAuth `redirectUri` allowlist, PKCE, and move `mfaToken` out of callback URL into `httpOnly` cookie *(depends on `SEC-04`)*.
- [ ] `SEC-07` — Enforce `config().corsOrigins` and JWT expiry disconnect on Socket.IO `RealtimeGateway` *(depends on `SEC-02`)*.
- [ ] `SEC-08`, `SEC-09`, `SEC-10`, `SEC-11`, `SEC-12` — Mitigate AI prompt injection, close auth/AI rate-limit gaps, enforce `demoLogin`/`requireUser` expiry checks, cap `currentPassword` & `/metrics` constant-time auth, block suspended-store edits & draft slug leaks.
- [ ] `FUN-03`, `FUN-04`, `FUN-05`, `FUN-08`, `FUN-09` — Validate review `sort`, fix chat >500 truncation & whitespace 500, chunk wishlist >100, fix partial-refund analytics & `sellerRespond` deadline, make stock/dispute/rating/chat updates atomic.
- [ ] `API-02`, `API-03`, `API-04`, `API-07`, `API-08` — Fix hidden errors in `CartClient`/`Messages`, fix `ProductPurchase`/`AvatarUploader` hangs, handle all 11 client rejections, add `'pending'` payment timeout state, harden Next.js API routes & UUID DTOs.
- [ ] `DATA-02` — Add missing `outbox`, FK, and sweeper indexes across all 4 PostgreSQL services.
- [ ] `PERF-01` — Batch `EventNotifications` `product.price_changed` lookups and bound SMTP concurrency.
- [ ] `REL-03`, `REL-04`, `REL-06`, `REL-07` — Attach `.on('error')` to all `ioredis` clients + atomic Lua rate limits, add Gemini/JWKS timeouts, move remaining 3 events to transactional outbox, fix `PUBLIC_GATEWAY_URL` in `.env.example` & `scripts/local.mjs`.
- [ ] `UIX-03`, `UIX-04`, `UIX-05`, `UIX-07`, `UIX-08`, `UIX-11` — Add `[locale]/error.tsx` & 404 guards, fix home error banner & AI button overlap, fix null order `<img>`, add `PaymentOverlay` focus trap & reduced-motion, add missing labels & `role="alert"`, fix 360px table/header overflow.
- [ ] `TEST-01` — Enable `.test.tsx` in `apps/web/vitest.config.ts` and add UI regression tests.

### Phase C: Polish (P2 — Accessibility, Performance, Cross-Platform & Quality)
- [ ] `SEC-13`, `SEC-14` — Add `Secure` to `CART_COOKIE`/`CURRENCY_COOKIE`, sanitize `x-request-id`, encode internal URLs, prevent TOTP replay & admin self-lockout.
- [ ] `FUN-10`, `FUN-11`, `FUN-12`, `FUN-13` — Fix `listingProblem`/`money.ts`/AI `OverflowError`/fake `onSale`, 3DS locale, atomic cart adds, and whitespace trimming.
- [ ] `API-06`, `DATA-03`, `DATA-04`, `PERF-02`, `PERF-03` — Add `AbortController`/timeouts, migrate money columns to `bigint`, fix concurrent payment/card/seed races, batch `SearchService.for_user`, cap `$skip` & remove gateway `AuthModule`.
- [ ] `REL-05`, `REL-08` — Fix Grafana JSON `gridPos.w`, fix Windows `run-all.mjs`/`main.ts`, harden `server.mjs`/`relay.js`/`CORS_ORIGINS`.
- [ ] `UIX-06`, `UIX-09`, `UIX-10`, `UIX-12`, `UIX-13` — Fix `ProductForm` variant sync, keyboard `Escape`/combobox ARIA, WCAG AA contrast tokens, admin/payouts `<thead>` & enum labels, and `generateMetadata` on remaining 21 pages.
- [ ] `CODE-01`, `TEST-02`, `TEST-03` — Remove unused `@opennextjs/cloudflare`, add coverage reporting & S1/S2 regression tests, commit Python lockfile & respect `REDIS_URL` in `setup-env.ts`.

### Phase D: Extend (P3 — Backlog & Cleanup)
- [ ] `DATA-05`, `UIX-14`, `UIX-15`, `CODE-02`, `CODE-03`, `CODE-04`, `CODE-05` — Propagate `store.updated` to `conversations`, localize remaining hardcoded strings & empty states, align brand `#8246c1` on payment screens, pin infra Docker tags, remove dead code, add `lint` to `packages/*`, and harden env parsers.
- [ ] Proceed to planned **Phase 3 (Files & Approval)** and **Phase 5 (Trust & Listing Reports)** from `PLAN.md`.

---

## 14. Assumptions & Open Questions

### Assumptions Recorded
1. **Audit Scope:** Audited commit `cdede68` (`main` / `feat/arcedia-dev`) strictly read-only (no project source files modified; only `report.md`, `audit/`, and the user-requested `docs/prompt.md` were written).
2. **Phase 2 Feature Boundary:** Missing file upload/unlocking (Phase 3), creator-initiated disputes (Phase 4), and listing reports/trade chat (Phase 5) are documented as planned future work in `PLAN.md` and `docs/ARCHITECTURE.md`, so they were not filed as defects.
3. **Simulated Payments:** Simulated card processor and `sk_test_`-only Stripe enforcement are intentional for the GED 1005 academic project scope.

### Open Questions for the Team
1. **Production Deployment Target:** Now that Cloudflare Pages acts solely as a thin relay (`deploy/cloudflare/relay.js`) to Render, can `@opennextjs/cloudflare` and `apps/web/wrangler.bundle.jsonc` be removed to immediately clear 4 of the 8 `npm audit` moderate vulnerabilities (`CODE-01`)?
2. **Real-Money / Production Readiness:** Before any non-demo launch, will `JWT_PRIVATE_KEY`, Redis Streams (`XAUTOCLAIM`), Stripe `charge.dispute.created` webhooks, and email verification (noted in `docs/ARCHITECTURE.md` §10) be mandatory release gates?
3. **Unused Backend Endpoints (`CODE-03`):** Are `GET/PATCH /stores/mine`, `GET /admin/orders`, `GET /admin/payments`, and `POST /ai/admin/reindex` planned to be wired into the Seller/Admin UI, or should they be removed/documented as API-only?
4. **Timezone Handling (`UIX-14`):** Is hardcoding `Asia/Dhaka` intentional for the GED 1005 audience, or should timestamps format in each visitor's browser timezone?

---

## 15. Dedicated Mobile View UI/UX Audit (360px / 390px / 412px)

A dedicated mobile browser pass was executed against the built Next.js 16 production app (`apps/web`) across three standard smartphone viewports: **360×800** (small Android), **390×844** (iPhone 14/15), and **412×915** (Pixel/large Android), benchmarked against **WCAG 2.2 AA** (Target Size 2.5.8 `>= 24×24px`), **Apple HIG / Material Design** (`>= 44×44px` touch targets), and **Baymard Institute** mobile e-commerce UX guidelines. *(Note: Fixture-gateway-only SSR mismatches on `/en`, `/en/account`, and `/en/seller` were excluded from defect counts to avoid false positives; all defects below are 100% confirmed in `apps/web` code and live mobile DOM measurements.)*

### 15.1 Mobile Viewport Summary Matrix

| Screen | 360×800 | 390×844 | 412×915 | Confirmed Mobile UX Issues |
|---|---|---|---|---|
| **`/en/search`** | `hScrollDelta`: 0px<br>Search: `104.3×40px`<br>`<44px`: 69/71<br>`<24px`: 38/71 | `hScrollDelta`: 0px<br>Search: `134.7×40px`<br>`<44px`: 70/71<br>`<24px`: 44/71 | `hScrollDelta`: 0px<br>Search: `156.3×40px`<br>`<44px`: 70/71<br>`<24px`: 44/71 | Mobile filter drawer works cleanly, but sort `<select>` requires tapping a separate `Apply` button; category bar links are `20px` tall; AI FAB overlaps 2-col product cards. |
| **`/en/p/[slug]`** | `hScrollDelta`: 0px<br>CTAs: `150×44px`<br>`<44px`: 35/41<br>`<24px`: 22/41 | `hScrollDelta`: 0px<br>CTAs: `166×44px`<br>`<44px`: 35/41<br>`<24px`: 23/41 | `hScrollDelta`: 0px<br>CTAs: `176×44px`<br>`<44px`: 35/41<br>`<24px`: 23/41 | No sticky bottom `Add to cart` / `Buy now` CTA bar when scrolling past description/reviews; `Helpful (N)` buttons are `78×16px`; AI FAB overlaps escrow notice (390px) and `Ask the creator` (412px). |
| **`/en/cart`** | **`+56px` overflow**<br>`<44px`: 22/24<br>`<24px`: 14/24 | **`+25.6px` overflow**<br>`<44px`: 22/24<br>`<24px`: 14/24 | **`+4px` overflow**<br>`<44px`: 22/24<br>`<24px`: 14/24 | **Severe horizontal overflow at ALL 3 mobile widths** clips item prices, subtotal, and `Checkout`; `-`/`+` steppers are `30×30px`; `Remove` is `63×16px` (`<24px`). |
| **`/en/login`** | Search: `104.3×40px`<br>Demo btns: `66×36px`<br>`<16px` inputs: 4/4 | Search: `134.7×40px`<br>Demo btns: `76×36px`<br>`<16px` inputs: 4/4 | Search: `156.3×40px`<br>Demo btns: `83×36px`<br>`<16px` inputs: 4/4 | `.field` `14px` font triggers iOS Safari auto-zoom; AI FAB overlaps `Continue with Google` at 360×800. |
| **`/en/checkout`** | Search: **`64.6×40px`**<br>`<16px` inputs: 4/4<br>`<44px`: 20/22 | Search: **`95.0×40px`**<br>`<16px` inputs: 4/4<br>`<44px`: 20/22 | Search: **`116.6×40px`**<br>`<16px` inputs: 4/4<br>`<44px`: 20/22 | Header search crushed to `"S"`; email & brief `<textarea>` are `14px` (iOS auto-zoom); AI FAB overlaps `Place order` CTA at 412×915. |
| **`/en/trades/[id]`** | Search: `64.6×40px`<br>`<44px`: 24/25<br>`<24px`: 15/25 | Search: `95.0×40px`<br>`<44px`: 24/25<br>`<24px`: 15/25 | Search: `116.6×40px`<br>`<44px`: 24/25<br>`<24px`: 15/25 | `TradeWindow` stacks cleanly, but `Approve` & `Ask for changes` (`40px` tall) sit below the fold (`y=865` at 360px); `Report a problem` (`118×20px`) & `Order #5001` (`84×20px`) fail WCAG 2.5.8; AI FAB overlaps *"What happens now"*. |
| **`/en/seller/products`** | **Table `658px` wide**<br>(`+298px` overflow) | **Table `658px` wide**<br>(`+268px` overflow) | **Table `658px` wide**<br>(`+246px` overflow) | `seller/layout.tsx:20` `<aside>` lacks `min-w-0`, causing `SellerNav` (`660px`) & listings table (`658px`) to blow out entire page width; `Price`/`Left`/`Sales`/`Status` columns sit offscreen. |
| **`/en/seller/products/new`** | **Fields `611px` wide**<br>(`+251px` overflow)<br>`<44px`: 55/61 | **Fields `611px` wide**<br>(`+221px` overflow)<br>`<44px`: 55/61 | **Fields `611px` wide**<br>(`+199px` overflow) | **Severe form blowout**: all 28 `.field` controls stretch to `611px` (`right=651px`), pushing `Add` image URL & `Left` stock inputs offscreen and shifting the sticky header; checkboxes/radios are `16×16px`. |
| **`/en/seller/payouts`** | **Table `658px` wide**<br>(`+298px` overflow) | **Table `658px` wide**<br>(`+268px` overflow) | **Table `658px` wide**<br>(`+246px` overflow) | `Connect payout account` button sits offscreen right; transfers table blows out page width and is overlapped by AI FAB. |
| **`/en/admin`** | **Users table `354px`**<br>(`+11px` overflow)<br>`<44px`: 30/31 | Table `354px`<br>`<44px`: 30/31 | Table `363px`<br>`<44px`: 30/31 | `Users` table overflows 360px; `Suspend` (`75×24px`) & `Block` (`57×24px`) are tiny targets; AI FAB overlaps `Block` button at 360×800. Screenshot: [mobile-admin-360px.png](file:///c:/d/Projects/Arcedia/audit/screenshots/mobile-admin-360px.png). |

### 15.2 Mobile-Specific Findings (`MOB-01` – `MOB-06`)

#### [MOB-01] `seller/layout.tsx` Missing `min-w-0` on `<aside>` Blows Out ALL Seller Pages to `658–660px` on Mobile
- **Severity / Priority:** S2 High / P0
- **Confidence:** CONFIRMED (reproduced live at 360×800, 390×844, 412×915 on `/en/seller/products`, `/en/seller/products/new`, `/en/seller/payouts`)
- **Location:** `apps/web/src/app/[locale]/seller/layout.tsx:20`, `apps/web/src/components/seller/SellerNav.tsx`
- **Root cause:** `<aside>` inside CSS Grid (`grid ... lg:grid-cols-[220px_1fr]`) omits `min-w-0`. Because `SellerNav` renders a single horizontal row (`660px` wide) below `lg`, CSS Grid's implicit `min-width: auto` stretches the entire single-column grid track to `660px`, forcing all 28 inputs on `ProductForm` to `611px` wide and pushing buttons (`Add`, `Connect payout account`, `Left` stock) completely offscreen.
- **Recommended fix:** Add `min-w-0 overflow-hidden` to `<aside>` in `seller/layout.tsx:20`, allow `overflow-x-auto` inside `SellerNav`, and replace wide seller tables with responsive stacked cards below `md`.

#### [MOB-02] `/en/cart` Horizontal Overflow Clips Prices & Checkout Button at All 3 Mobile Widths
- **Severity / Priority:** S2 High / P0
- **Confidence:** CONFIRMED (reproduced live: `+56px` at 360px, `+25.6px` at 390px, `+4px` at 412px)
- **Location:** `apps/web/src/components/commerce/CartClient.tsx`
- **Root cause:** Cart item rows do not wrap cleanly between thumbnail, title, quantity stepper, and right-aligned line total on narrow viewports.
- **Recommended fix:** Stack quantity controls and price below the item title on `<sm` (`flex-col sm:flex-row`) with `min-w-0` on text containers, and enlarge `-`/`+` buttons to `44×44px` and `Remove` to `min-h-[36px]`.

#### [MOB-03] Header Search Input Crushed to `64.6px` (Signed-In) at 360px Mobile Width
- **Severity / Priority:** S2 High / P1
- **Confidence:** CONFIRMED (measured live: `64.6px` at 360px, `95.0px` at 390px, `116.6px` at 412px when signed in)
- **Location:** `apps/web/src/components/Header.tsx`, `apps/web/src/components/SearchBox.tsx`
- **Root cause:** Logo, search box, cart, notifications, and account avatar share one horizontal flex row on mobile, compressing `SearchBox` to a single letter (`"S"`).
- **Recommended fix:** Move `SearchBox` onto a dedicated full-width second row inside `<header>` below `md` (or provide a `44×44px` search icon toggle that expands full-width).

#### [MOB-04] Global `.field` `14px` Font Size Triggers iOS Safari Auto-Zoom on Every Form Input
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CONFIRMED (`apps/web/src/app/globals.css:79` verified + DOM computed font-size audit across `/en/login`, `/en/search`, `/en/checkout`, `/en/seller/products/new`)
- **Location:** `apps/web/src/app/globals.css:79` (`@utility field { @apply ... text-sm ... }`), `apps/web/src/components/SearchBox.tsx`, `apps/web/src/components/Preferences.tsx`
- **Root cause:** All inputs/selects/textareas inherit `text-sm` (`14px`) or `text-xs` (`12px`). iOS Safari automatically zooms the viewport whenever a focused form field has computed `font-size < 16px`.
- **Recommended fix:** Set `text-base sm:text-sm` (`16px` on mobile, `14px` on desktop) in `@utility field` and on `SearchBox`/`Preferences` `<select>` controls.

#### [MOB-05] Systemic Touch-Target Failures (`88%–97%` Below `44×44px`, `12–44` Controls/Page Below WCAG 2.5.8 `24×24px`)
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CONFIRMED (measured live across all 10 rendered mobile routes)
- **Location:** `Header.tsx` (category nav `20px` high; Cart/Bell `36×36px`; Currency/Lang `28px` high), `CartClient.tsx` (`-`/`+` `30×30px`, `Remove` `63×16px`), `Reviews.tsx` (`Helpful` `78×16px`), `TradeActions.tsx` (`40px` tall; `Report a problem` `118×20px`), `ProductForm.tsx` (`16×16px` checkboxes/radios), `admin/page.tsx` (`Suspend`/`Block` `24px` tall, listing links `16px` tall)
- **Recommended fix:** Enforce `min-h-[44px]` on primary buttons and nav controls, `min-h-[28px] py-1` on inline action links (`Remove`, `Report a problem`, `Helpful`), and label-wrapped `min-h-[44px]` rows around checkboxes/radios.

#### [MOB-06] Floating AI Assistant FAB Obstructs Primary Mobile CTAs & Missing Mobile Commerce Affordances
- **Severity / Priority:** S3 Medium / P1
- **Confidence:** CONFIRMED (measured live overlapping `Continue with Google` at 360px, `Place order` at 412px, `Ask the creator` at 412px, `Block` at 360px, and product cards at 360/390px)
- **Location:** `apps/web/src/components/AssistantWidget.tsx`, `apps/web/src/app/[locale]/layout.tsx`, `apps/web/src/app/[locale]/p/[slug]/ProductPurchase.tsx`
- **Root cause:** Fixed bottom-right FAB (`55.2×47.2px`) floats over scrollable content without safe bottom padding (`pb-24`) or mobile sheet integration. Additionally, Arcedia lacks a sticky mobile bottom CTA bar on Product Detail Pages, lacks a mobile bottom navigation bar (Home / Search / Cart / Trades / Account), and forces manual `Apply` tap on search sort.
- **Recommended fix:** Add `pb-24` to mobile `<main>` (or dock AI assistant inside a mobile bottom nav bar), add a sticky mobile `Add to cart` / `Buy now` bar on PDPs, and auto-submit search sort on change.

---

## 16. Industry-Level Launch Readiness Assessment

### Overall Readiness Verdict: **~38% Ready — Early Alpha / Academic Prototype (NOT Ready for Industry Launch)**

Arcedia has an **unusually strong architectural skeleton** for a student/MVP project—its polyglot microservice separation, deterministic demo fixtures, bilingual i18n parity, and Phase 2 **SafeTrade** held-money state machine (`FOR UPDATE` + DB `CHECK` constraints + immutable `trade_events` + atomic `held -> releasing/refunding` lock) are well above typical prototype quality. However, against **real-world commercial marketplace launch criteria**, Arcedia is **~38% ready** and cannot safely process real money or serve real creators/buyers today.

| # | Industry Launch Pillar | Readiness | Current Strength | Critical Lackings Blocking Commercial Launch |
|---|---|---:|---|---|
| 1 | **Core Product Completeness** | **40%** | Browse, faceted search, cart, checkout, SafeTrade state machine, disputes, chat, reviews, AI assistant. | **Phase 3 (File storage, watermarked previews, locked final files, signed downloads, virus scanning) is completely unbuilt**—buyers literally cannot receive the digital assets or commissions they pay for! Also missing creator disputes, listing reports, creator verification, and asset version updates. |
| 2 | **Payments, Escrow & Legal/Tax Compliance** | **20%** | Atomic held-transfer locking, Stripe webhook HMAC verification, proportional partial-refund math. | **Simulated / `sk_test_` only.** Zero VAT/Sales Tax/EU OSS/Merchant-of-Record compliance; zero seller KYC/AML or W-8BEN/W-9 tax forms; **Stripe Connect is unavailable in Bangladesh** (despite targeting BDT); no bKash/Nagad/SSLCommerz; no chargeback (`charge.dispute.created`) handling; holding escrow funds commercially requires money-transmitter/escrow licensing or a licensed PSP/MoR partner; no ToS/EULA/DMCA agent. |
| 3 | **Security & Abuse Prevention** | **35%** | Argon2id, RS256 JWKS, AES-256-GCM TOTP, refresh rotation, HTML-escaped emails, SSRF regex in AI. | 2 S1 gateway bypasses (`SEC-01`, `SEC-02`), ephemeral prod JWT keys (`SEC-03`), reusable/leaked `mfaToken` (`SEC-04`, `SEC-06`), Socket.IO open CORS (`SEC-07`), unverified signup emails (account squatting), no malware scanning on uploads/mods, no anti-piracy/hash dedup, no CAPTCHA/bot defense on signup/reviews, prompt injection (`SEC-08`). |
| 4 | **Mobile & Accessibility UX** | **35%** | Clean visual identity, bilingual EN/ES, skeleton loaders, responsive search filter drawer. | Store page S1 crash (`UIX-01`), severe mobile overflow on `/cart` and all `/seller/*` pages (`MOB-01`, `MOB-02`), crushed `64.6px` header search (`MOB-03`), iOS `14px` auto-zoom (`MOB-04`), 88–97% `<44px` tap targets (`MOB-05`), AI FAB overlap (`MOB-06`), zero `error.tsx`, multiple WCAG 2.2 AA violations (`UIX-07`–`UIX-12`). |
| 5 | **Scalability & Distributed Reliability** | **45%** | Database-per-service, Redis Streams outbox, circuit breaker, Neon pooler handling, ISR on home. | Missing `XAUTOCLAIM` (orphaned PEL on crash, `REL-02`), missing `ioredis` error handlers (`REL-03`), missing `outbox`/FK DB indexes across all 4 PG DBs (`DATA-02`), middleware 500 on gateway timeout (`REL-01`), concurrent double-checkout (`FUN-06`), N+1 price-drop fan-out (`PERF-01`), single-node free-tier Render limits. |
| 6 | **Trust, Safety & Content Moderation** | **30%** | Approved-games server check for mods, AI-use disclosure field, ownership checkbox, admin block/suspend. | No user "Report listing / Report user" button (Phase 5); no DMCA copyright takedown portal or 3-strike repeat-infringer policy; no off-platform payment warning in chat; no automated malware/sandbox scan for mods & scripts; no verified creator badges or identity checks; self-review easily bypassed with a 2nd account. |
| 7 | **Observability, CI/CD & SRE Ops** | **45%** | GitHub Actions CI, Pino JSON logs, Prometheus `/metrics`, OTel script, Grafana/Jaeger configs. | Broken Grafana JSON (`REL-05`), zero automated DB backup/restore scripts (despite `ARCHITECTURE.md` §8 claiming them!), zero alerting/PagerDuty/Sentry error tracking, no staging environment, no code coverage gates (`TEST-02`), zero React component or Playwright E2E tests (`TEST-01`), unpinned infra Docker tags. |
| 8 | **Growth, SEO & Commercial Readiness** | **40%** | Dynamic OG metadata + JSON-LD on product pages, semantic AI search, EN/ES localization. | Missing `<title>` metadata on 21/29 pages (`UIX-13`), no `sitemap.xml` or `robots.txt`, no analytics/funnel tracking, no coupons/bundles/sales campaigns, no email marketing/release notifications, no creator portfolio/follow loop, no invoice/receipt PDFs. |

---

## 17. Logical & Business-Friendly Issues to Address During Updates

Beyond technical bugs, auditing Arcedia as a real digital marketplace reveals **14 structural business-logic and commercial usability flaws** that would hurt conversion, creator retention, or legal safety if left unaddressed:

| ID | Business / Logical Issue | Where in System | Why It Hurts Users or Business | Recommended Design Update |
|---|---|---|---|---|
| **BIZ-01** | **No actual digital delivery, locked previews, or download portal (Phase 3 missing)** | `services/trades`, `apps/web` | The core promise of SafeTrade is *"preview first, final files unlock on approval."* Today buyers pay and receive only a text note—zero value can be delivered. | Build private S3/R2 storage with presigned time-limited URLs, watermarked previews, SHA-256 checksums, automated malware scanning (ClamAV/VirusTotal/GuardDuty), and an atomic approval->unlock + download-log flow. |
| **BIZ-02** | **One commission brief shared across an entire multi-item checkout** | `services/orders/src/checkout/checkout.dto.ts`, `CheckoutClient.tsx` | If a buyer orders 2 commissions from 2 different creators in one cart, both creators receive the exact same single brief—leaking confidential project details and causing scope confusion. | Attach `brief` (and optional reference image uploads) **per cart line / per commission item**, not per order. |
| **BIZ-03** | **No Creator Accept/Decline gate before funding a commission** | `services/trades/src/trades/trade-moves.ts`, `CheckoutService` | Unlike ready-made assets, custom commissions can have impossible, NSFW, copyright-infringing, or under-scoped briefs. Letting buyers instantly force a creator into `in_progress` with a running auto-refund clock creates massive creator friction. | Add a `pending_acceptance` state (e.g., 48h window) where the creator reviews the brief and either **Accepts** (starts `deliver_by` timer), **Declines** (instant full refund), or sends a **Custom Quote**. |
| **BIZ-04** | **No Creator-initiated disputes or mutual cancellation** | `services/trades/src/disputes/`, `OrdersController.cancel` | Only buyers can open disputes (`POST /disputes`). If a buyer submits an abusive/illegal brief or ghosts during clarification, or if a buyer realizes 2 minutes after paying that they bought the wrong engine version, neither side has a clean mutual-cancel path. | Allow creators to open disputes (planned Phase 4) and add a **Mutual Cancellation** request (no strike/penalty when both sides agree before delivery). |
| **BIZ-05** | **All-or-nothing auto-refund deadline cliff (no deadline extension or milestones)** | `services/trades/src/trades/trades.service.ts` (`applyTimers`) | If a creator is 95% done with a complex 3D rig and misses `deliver_by` by 1 minute (even with the buyer's blessing in chat), the sweeper auto-refunds 100% and kills the trade. | Add **Mutually Agreed Deadline Extensions** (creator proposes +N days, buyer clicks Approve) and **Multi-Stage Milestones** (e.g., Sketch -> Render -> Final) for high-ticket commissions. |
| **BIZ-06** | **No custom quotes, paid extra revisions, add-ons, or tips** | `packages/contracts/src/listings.ts`, `services/orders` | Creators cannot price custom scope adjustments (e.g., "+$20 for source `.blend` file" or "+$15 for 1 extra revision" after `revisions_left === 0`) or accept optional buyer tips on great work. | Support structured **Commission Add-Ons**, **Custom Quotes in Chat**, **Paid Extra Revision** upsells, and optional **Post-Approval Tipping**. |
| **BIZ-07** | **Flat 8% fee loses money on micro-transactions & BDT FX drift** | `services/orders/src/config.ts` (`COMMISSION_RATE=0.08`), `payments.service.ts:453` | Stripe charges `2.9% + $0.30` per card charge. On a `$1.00` asset, Arcedia's 8% fee is `$0.08` while Stripe takes `$0.33`—**Arcedia loses `$0.25` on every small sale!** Meanwhile, BDT payouts convert using checkout `fxRate` instead of actual settlement FX. | Enforce a **minimum listing price** (e.g., `$3.00` / `৳350`) or add a transparent buyer processing fee / pass-through payment fee floor; settle transfers using actual processor settlement amounts. |
| **BIZ-08** | **Bangladesh BDT rail mismatch (Stripe Connect doesn't support BD creators; no bKash/Nagad/SSLCommerz)** | `services/payments/src/providers/stripe.provider.ts`, `packages/contracts/src/money.ts` | Arcedia explicitly supports **BDT (`৳`)** and `Asia/Dhaka`, yet individual creators residing in Bangladesh cannot open Stripe Connect accounts, and Bangladeshi buyers overwhelmingly pay via **bKash, Nagad, and SSLCommerz**, not international credit cards. | Add an **SSLCommerz / bKash Tokenized / Nagad** payment provider for inbound BDT, and integrate **Payoneer / Wise / BEFTN-MFS** (or a global Merchant of Record like Paddle/Lemon Squeezy) for cross-border creator payouts. |
| **BIZ-09** | **No email verification at signup** | `services/identity/src/auth/auth.service.ts` | Anyone can register using someone else's email address (`ARCHITECTURE.md` §10), and buyers with a typo in their email never receive order/download/dispute alerts. | Require email verification (OTP or signed link) before checkout, store opening, or reviewing, and validate delivery email confirmation. |
| **BIZ-10** | **No asset versioning or game-patch update delivery for past buyers** | `services/catalog`, `services/orders` | Game mods and engine assets break every time Unity, Godot, Unreal, or a game releases an update. Past buyers currently have no "Library" to re-download updated versions or read creator changelogs. | Add a **Buyer Library** (`/account/library`) with semantic asset versions (`v1.0`, `v1.1`), changelogs, and automatic "Update available" notifications. |
| **BIZ-11** | **No downloadable license certificate or invoice PDF** | `services/orders`, `apps/web` | Commercial indie studios buying game assets need a **formal License Certificate** (proving Personal vs. Commercial rights, license ID, creator name, date, and SHA-256 hash) and a **tax invoice/receipt** for accounting and Steam/publisher audits. | Auto-generate a downloadable **PDF Invoice + Signed License Certificate** tied to each completed trade/order line. |
| **BIZ-12** | **Forced account creation before checkout & no express mobile wallets** | `apps/web/src/app/[locale]/checkout/page.tsx` (`requireUser`) | Baymard Institute benchmarks consistently identify forced registration and slow card entry as top mobile cart-abandonment drivers. | Support **Express Wallets (Apple Pay, Google Pay, bKash Tokenized)** and streamlined 1-click Google sign-in directly inside the checkout page without losing cart state. |
| **BIZ-13** | **Creators cannot edit their store profile or pause commission slots** | `services/identity/src/stores/stores.controller.ts` (`PATCH /stores/mine` has no UI!), `apps/web/src/app/[locale]/seller/` | `GET/PATCH /stores/mine` exists in the backend but is completely missing from the Creator Center UI—creators cannot update store name, bio, city, logo, or accent color, nor toggle a **"Vacation / Commissions Closed"** switch when overloaded. | Build `/seller/settings` wired to `GET/PATCH /stores/mine`, add a **Vacation / Pause Commissions** toggle, and add creator portfolio/social verification links. |
| **BIZ-14** | **No promotional tools (coupons, bundles, pay-what-you-want, creator follows)** | `services/catalog`, `services/orders`, `services/engagement` | Game-asset buyers love game-jam bundles, launch discounts, and following favorite pixel/3D artists for new drops. Currently there is only a static `compareAt` price. | Add **Coupon/Promo Codes**, **Multi-Asset Bundles**, **Free / Pay-What-You-Want (PWYW)** assets (huge acquisition funnel on itch.io), and **Follow Creator** notifications. |

---

## 18. Online Market Research & Feature Gap Recommendations

To ground Arcedia's next update cycle in real 2025–2026 market expectations, Arcedia was benchmarked against leading platforms in both of its hybrid verticals—**Game Assets & Mods** (*Fab by Epic Games*, *Unity Asset Store*, *itch.io*, *Sketchfab*) and **Creative Commissions** (*VGen*, *Fiverr*, *Artistree*)—as well as **Digital Goods Compliance** and **Bangladesh/Global Payment Rails**.

### 18.1 Competitive Benchmark Matrix

| Capability | Fab (Epic Games) | Unity Asset Store | itch.io | VGen / Artistree | **Arcedia (Current)** |
|---|---|---|---|---|---|
| **Revenue Split** | 88% Creator / 12% Platform | 70% Creator / 30% Platform | Customizable (default 90/10) | Low tiered fee / 0% Artist (client fee) | **92% Creator / 8% Platform** *(competitive—must add fee floor!)* |
| **Asset Previews** | **Interactive 3D WebGL / AR inspector**, wireframes, PBR channels | Image galleries, YouTube trailers, scene demos | Images, GIFs, playable HTML5 embeds | Watermarked WIP galleries & live progress trackers | Static WebP images only (**no 3D viewer, audio player, or video embeds**) |
| **Digital Delivery & Updates** | Vault + direct UE5/UEFN editor sync + creator updates | Unity Package Manager + in-editor patch alerts | Versioned `.zip` library + butler CLI | Watermarked WIPs -> final high-res unlock | **Not built yet (Phase 3)** |
| **Licensing Clarity** | Standardized Personal & Professional tiers + CC | Standard / Multi-seat EULA | CC0, CC-BY, custom readme | Custom creator ToS signed before checkout | Personal / Commercial label only (**no legal EULA text or license PDF**) |
| **Commission Workflow** | N/A (assets only) | N/A (assets only) | N/A | **Intake forms, Waitlist/Queue tracker, Custom Quotes, Milestones, WIP approvals** | Single checkout brief + 1-stage deliver/revise/approve |
| **AI Policy & Trust** | AI disclosure tags | AI disclosure guidelines | AI disclosure tags | **Strict anti-AI verification**, chargeback protection, verified badges | AI-use tag (`none`/`assisted`/`generated`) — **no report/takedown or verification** |
| **Malware & IP Safety** | Curated review + DMCA | Curated review + Package validation + DMCA | Automated scan + report + DMCA | Anti-fraud + ToS + chargeback shield | **None** (ownership checkbox only) |
| **Global Tax / Local Rails** | Global tax/payouts handled | Global tax/payouts handled | Stripe/PayPal + tax forms | Global payouts + chargeback shield | Simulated / Stripe `sk_test_` only (**no tax/VAT/KYC, no bKash/Nagad/SSLCommerz**) |

### 18.2 What Arcedia Really Lacks — Prioritized Feature Roadmap for the Next Update

#### Tier 1: Must-Have Table Stakes (Required Before Any Real Launch)
1. **Complete SafeTrade File Delivery & Malware Pipeline (Phase 3 + Security):**
   - Private object storage (Cloudflare R2 / AWS S3), presigned short-lived download URLs, automatic server-side watermarking on commission previews, SHA-256 checksums, download audit logs, and **automated malware scanning** (essential for `.zip`, scripts, and game mods!).
2. **Rich Media Previews Tailored to Game Creators:**
   - **Audio Waveform Player** (for Arcedia's *Music and Sound* category—buyers will never buy SFX/boss themes from a static thumbnail!).
   - **Interactive 3D Model Viewer** (`<model-viewer>` / Three.js GLB/GLTF preview with wireframe/orbit inspect—Fab/Sketchfab standard for *3D Models*).
   - **Animated GIF / Video / Sprite-Sheet Preview** (for *2D Art*, *Characters*, *VFX*, and *Mods*).
3. **Production Commission Workflow (Learn from VGen & Fiverr):**
   - Per-item commission briefs with **reference image uploads**; Creator **Accept / Decline / Custom Quote** gate before work starts; **Public Commission Queue / Waitlist** (`"2 of 4 slots open — Est. start in 3 days"`); **Mutually Agreed Deadline Extensions**; **Milestone Approvals** (Sketch -> Final) for high-value work.
4. **Trust, Safety, Legal & Compliance Layer:**
   - **Email verification** at signup; **Report Listing / Report User** + Admin Takedown Queue (Phase 5); **DMCA Takedown Portal** & 3-strike repeat-infringer enforcement; **Off-platform payment scam detector** in chat; **Standardized License Agreement (EULA)** + downloadable **License Certificate & Invoice PDF**; **Merchant of Record (Paddle / Lemon Squeezy)** or automated tax (Stripe Tax / EU OSS) + Seller KYC (W-8BEN / W-9).
5. **Dual Payment Rails for USD + BDT:**
   - **Bangladesh Inbound:** **SSLCommerz** (covers bKash, Nagad, Rocket, local Visa/MC in one integration) or direct **bKash Tokenized Checkout**.
   - **Global Inbound & Payouts:** **Stripe Connect + Apple Pay / Google Pay** for supported countries, paired with **Payoneer / Wise / MoR** so Bangladeshi creators can actually withdraw USD/BDT earnings legally.

#### Tier 2: High-Impact Differentiators (To Stand Out vs. itch.io & Fiverr)
6. **Buyer Asset Library & Semantic Version Updates:**
   - Dedicated `/account/library` listing every purchased asset, license key/certificate, version history (`v1.0 -> v1.2`), and "New patch available" notifications when a creator updates a mod for a new game version.
7. **Mobile-First Commerce Experience:**
   - Fix all `MOB-01`–`MOB-06` defects, add a **persistent mobile bottom navigation bar** (Home, Search, Cart, Trades, Account), a **sticky PDP `Add to cart` / `Buy now` footer**, and instant filter/sort updates.
8. **Creator Storefront & Community Loop:**
   - Wire `/seller/settings` (`PATCH /stores/mine`), add **Creator Portfolio Gallery**, **Verified Creator Tiers** (Identity Verified + Completed SafeTrades badge), **Follow Creator** alerts, **Vacation Mode**, and **Free / Pay-What-You-Want (PWYW)** assets + **Bundles & Coupons** to drive organic traffic.
9. **Observability, Automated Backups & Test Safety Net:**
   - Automated daily PostgreSQL/MongoDB backups with tested restore scripts, Sentry error tracking + uptime alerts, fixed Grafana dashboard (`REL-05`), `sitemap.xml`/`robots.txt`, React component tests (`.test.tsx`), and Playwright E2E regression tests for Checkout + SafeTrade.
