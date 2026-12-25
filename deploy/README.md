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
  `ADMIN_PASSWORD`. The API does not start in production without the first two. Without
  `JWT_PRIVATE_KEY` the signing key changes on every restart, so set it if people should stay
  signed in across deploys.
- **Cold starts**: a free instance sleeps after 15 minutes without visitors and takes about a
  minute to wake up. Trade deadlines are checked again as soon as the API wakes.

### Put it online

1. **Neon** (neon.com): create a free project in Singapore and copy its connection string.
2. **MongoDB Atlas** (mongodb.com/atlas): create a free cluster in Singapore, add a database
   user, allow access from anywhere (`0.0.0.0/0`, because free Render services have no fixed
   address), then copy the *Drivers* connection string and put the user's password in it.
3. **Render** (render.com): *New → Blueprint*, choose this repository and the branch, then paste
   the Neon string into `DATABASE_URL` and the Atlas string into both `MONGODB_URI` boxes.

Never commit these strings. The demo accounts are created on the first start; the sign-in page has
a button for the buyer and the seller. Everyone who opens the site can use those two, so they must
only hold demo data. The admin is private: sign in as `admin@arcedia.dev` with the `ADMIN_PASSWORD`
that Render shows under the environment of `arcedia-api`.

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

On the paid Cloudflare plan the website can run on Cloudflare itself: build it with
`npm run build -w @arcedia/contracts && npm run build:pages -w @arcedia/web`, add
`"compatibility_flags": ["nodejs_compat"]` to `wrangler.jsonc`, and replace `RENDER_SITE` with
`CLIENT_IP_HEADER` (`cf-connecting-ip`), `GATEWAY_URL` and `PUBLIC_GATEWAY_URL` (the API's address) and
`SITE_URL` (the Pages address).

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
