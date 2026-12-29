# Deployment

## Free demo (Render)

The services are built to run in separate containers, but the free tier gives 512 MB per
instance, no private network, and instances sleep when idle. The demo therefore uses three
web services (`render.yaml`):

```
            browser
               │  https
   ┌───────────┴───────────┐
   ▼                       ▼  Socket.IO
arcedia-web ──────► arcedia-api  (one Node process, ~220 MB)
 Next.js BFF          gateway :$PORT → identity, catalog, orders, payments,
                                        trades, engagement on 127.0.0.1
                            ▲   │
          /api/_svc/* + key │   │ /api/ai/*
                            │   ▼
                        arcedia-ai  (FastAPI)

 MongoDB Atlas M0 · Neon Postgres
```

- **`deploy/api`** starts every NestJS service in one process (`server.mjs`). Nothing in the
  services changes: each keeps its own Nest module, database, outbox relay and consumer
  group; `<SERVICE>_<KEY>` variables (see `service-kit`) give each one its port and database.
  On boot it creates one Postgres database per service on the Neon server if missing, and
  each service applies its migrations and seeds the demo data.
- **`/api/_svc/<service>/…`** is how the AI container reaches internal endpoints (catalog
  export, JWKS) without a private network: the gateway forwards it only with the
  `x-internal-key` header (constant-time comparison), over HTTPS.
- **Secrets**: Render generates `INTERNAL_API_KEY`, `ENCRYPTION_KEY`, `WEB_PROXY_KEY` and
  `ADMIN_PASSWORD`. You must also supply `JWT_PRIVATE_KEY` (an RS256 PEM or base64-encoded PEM,
  e.g. `openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 | base64 -w0`); in
  production (`NODE_ENV=production`), `arcedia-api` refuses to boot without `INTERNAL_API_KEY`,
  `ENCRYPTION_KEY`, and `JWT_PRIVATE_KEY`.
- **Cold starts**: a free instance sleeps after 15 minutes without visitors and takes about a
  minute to wake up. Trade deadlines are checked again as soon as the API wakes.

### Put it online ($0/month free stack)

Everything in Arcedia — authentication, 2FA, AI assistant, SafeTrade escrow vault, PDF licenses/invoices, Bangladesh BDT (bKash/Nagad/Rocket) sandbox, Stripe test mode, realtime chat, DMCA triage, and all seeded demo data — runs on **100% free tiers** without removing any security controls:

| Layer | Free Provider | Free Limits | What runs there |
|---|---|---|---|
| **PostgreSQL (4 DBs)** | **Neon** (neon.com) | 0.5 GB storage, auto-suspend | `identity`, `orders`, `payments`, `trades` (auto-created + migrated + seeded on boot) |
| **MongoDB** | **MongoDB Atlas M0** (mongodb.com/atlas) | 512 MB shared cluster | `catalog`, `engagement`, `ai` search index (auto-seeded on boot) |
| **Backend API + AI + Web** | **Render** (render.com) | 3 Free Docker Web Services (512 MB RAM each) | `arcedia-api` (bundled 6 NestJS services + Gateway), `arcedia-ai` (FastAPI), `arcedia-web` (Next.js 16) |
| **Google OAuth** *(optional)* | **Google Cloud Auth Platform** | Free (no billing required) | Real "Continue with Google" PKCE login |
| **AI Assistant** *(optional)* | **Google AI Studio** (`GEMINI_API_KEY`) | Free tier RPM/day | Live Gemini chat & copywriter (falls back to built-in search assistant if omitted) |
| **Email OTP** *(optional)* | **Brevo / Resend** (`SMTP_URL`) | Free 300/day (Brevo) or 100/day (Resend) | Live 6-digit email verification OTP for newly registered accounts (seeded accounts are pre-verified) |
| **Persistent Vault** *(optional)* | **Cloudflare R2** (`S3_*`) | Free 10 GB/month | Persistent SafeTrade deliverables across container restarts (falls back to private `/tmp/arcedia-files` vault if omitted) |

1. **Neon** (neon.com): create a free project in Singapore and copy its **direct** connection string.
2. **MongoDB Atlas** (mongodb.com/atlas): create a free M0 cluster in Singapore, add a database
   user, allow access from anywhere (`0.0.0.0/0`, because free Render services have no fixed
   address), then copy the *Drivers* connection string and put the user's password in it.
3. **Generate `JWT_PRIVATE_KEY`** (required in production — RS256 keypair, never committed):
   ```bash
   openssl genpkey -algorithm RSA -pkeyopt rsa_keygen_bits:2048 | base64 -w0
   ```
   *(On macOS/PowerShell without `-w0`, remove newlines so it is one single line of base64.)*
4. **Render** (render.com): *New → Blueprint*, choose this repository and your branch (`feat/arcedia-dev`), then paste:
   - `DATABASE_URL` → Neon connection string
   - `MONGODB_URI` → MongoDB Atlas connection string (on both `arcedia-api` and `arcedia-ai`)
   - `JWT_PRIVATE_KEY` → the base64 RS256 key from step 3
   - `CORS_ORIGINS` → your `https://<arcedia-web>.onrender.com` URL (or leave blank to default to `SITE_URL`)
   - `GOOGLE_REDIRECT_URIS` → `https://<arcedia-web>.onrender.com/api/auth/google/callback` (if using Google OAuth)

Never commit these strings. On the first boot, all 6 services automatically seed **realistic demo data across every sector**:
- **Accounts & Stores:** 14 users (buyers, sellers, admin — all pre-verified) & 8 creator studios with Partner/Verified tiers, completed trade counts, social links, and availability settings.
- **Catalog & Previews:** 64 listings including bundled playable Audio waveform previews (`/demo/preview-chiptune.wav`), interactive 3D model viewers, Free/PWYW/Bundle badges, semantic version history (`v1.2.0`), commission add-ons, and sample Moderation Reports + DMCA Claims for `/en/admin?tab=dmca`.
- **Orders & Coupons:** 80 historical orders + 4 live promo codes (`WELCOME15`, `DEMO20`, `INDIE10`, `LAUNCH5`) for `/en/checkout`.
- **Payments & KYC:** Simulated cards + Bangladesh BDT SSLCommerz sandbox (`bKash`/`Nagad`/`Rocket`), saved Visa test cards, cross-border payout profiles (`Payoneer`/`Wise`/`bKash`/`Stripe` + `W-8BEN`/`W-9`/`BD_TIN` KYC), and 1 resolved chargeback record.
- **SafeTrade Phase 3 & Library:** 80+ trades with active milestones, open/escalated disputes, and pre-seeded malware-scanned vault deliverables (unlocked in `/en/account/library` with 60s signed downloads + `%PDF-1.4` licenses, and escrow-locked on active `reviewing` trades).
- **Engagement:** Reviews, creator follows, buyer wishlist with price drops, trade-linked conversations, and live notifications.

The sign-in page has one-click buttons for **Demo Buyer** and **Demo Seller**. The **Admin** account stays private (`DEMO_ADMIN=false`): sign in as `admin@arcedia.dev` with the `ADMIN_PASSWORD` that Render generates under `arcedia-api → Environment` (or temporarily set `DEMO_ADMIN=true` during a live university grading demo, then flip it back to `false`).

Settings on `arcedia-api` that decide what is public:

| Setting | In `render.yaml` | Effect |
|---|---|---|
| `DEMO_LOGIN` | `true` | Demo buttons, and the published demo password. `false` closes both |
| `DEMO_ADMIN` | `false` | `true` opens the admin to everyone too. Never do this with real data |
| `SIMULATED_PAYMENTS` | `true` | Pretend payments. Remove it once Stripe test keys are set |
| `API_DOCS` | not set | `true` publishes the API documentation |

### Google sign-in

Optional. In the Google Cloud console, under *Google Auth Platform*:

1. *Branding*: name the app, give a contact address, and link the home page and `/en/privacy`. *Audience*: External, then publish the app;
   while it is in testing only listed people can sign in. The name, email address and picture are all
   Arcedia asks for, which needs no review by Google.
2. *Clients → Create client → Web application*, with one authorized redirect URI per address of the
   site: `https://<site>/api/auth/google/callback` (and `http://localhost:3000/api/auth/google/callback`
   to use it in development).
3. Put the client ID and secret in `GOOGLE_CLIENT_ID` and `GOOGLE_CLIENT_SECRET` on `arcedia-api`.

Without them the button says that Google sign-in is not configured.

## Website on Cloudflare Pages

Optional: a second address for the website. The site itself keeps running on Render, and Pages
passes every visit on to it ([`cloudflare/relay.js`](cloudflare/relay.js)). Arcedia builds its pages
on the server, which needs more than the 10 ms of processing per visit that the free Cloudflare plan
allows; passing visits on needs almost none.

*Workers & Pages → Create application → Pages → Import an existing Git repository*, then:

| Setting | Value |
|---|---|
| Production branch | the branch to publish |
| Framework preset | None |
| Build command | `npm run build:pages` |
| Build output directory | `apps/web/.open-next/pages` |
| Root directory | empty (the repository root) |

[`wrangler.jsonc`](../wrangler.jsonc) holds the plain settings: change `RENDER_SITE` there if your site
has another address, and list the Pages address in the API's `CORS_ORIGINS` (in `render.yaml`).

One value is a secret, so it goes in the dashboard instead (*Settings → Variables and Secrets*):
`WEB_PROXY_KEY`, copied from the `arcedia-web-key` group on Render. With it the relay can tell the site
who the visitor is. Without it every visitor counts as one for the sign-in limit, and people get "too
many requests" for no reason.

After that, every push to the branch publishes the relay again.

## Local, all in containers

`docker compose up --build` runs the same three images plus MongoDB (Atlas Local), Postgres,
Redis and Mailpit. For development with hot reload, run only the infrastructure
(`npm run infra:up`) and the apps on the host.

## Observability (local)

```bash
docker compose -f docker-compose.infra.yml up -d jaeger prometheus grafana
npm run build && npm run start:traced   # every service as its own process, traced
```

- **Traces** (OpenTelemetry → Jaeger, http://localhost:16686): the Node services use the
  zero-code auto-instrumentation (`node --import @opentelemetry/auto-instrumentations-node/register`),
  the AI service runs under `opentelemetry-instrument`. HTTP, Express, pg, MongoDB, ioredis,
  httpx and pymongo spans are linked by W3C trace context, so one trace follows a request
  from the gateway through the AI service to catalog.
- **Metrics** (Prometheus, http://localhost:9090): every service exposes `/metrics` with the
  same `http_server_duration_seconds` histogram (service, method, route, status) plus process
  and event-loop metrics; the AI service adds `ai_assistant_replies_total` by provider.
- **Dashboard** (Grafana, http://localhost:3030): *Arcedia · Service overview* is provisioned
  from `deploy/observability/grafana/dashboards`: throughput, 5xx rate, p95 per service,
  slowest routes, memory, event-loop lag and assistant replies.
- Logs are structured JSON (pino) with the request id; tracing is off in the free demo to keep
  memory low.
