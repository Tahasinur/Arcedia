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
- **Secrets**: Render generates `INTERNAL_API_KEY` and `ENCRYPTION_KEY`. Without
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
a button for each. Everyone who opens the site can use them, the admin account included, so the
demo must only hold demo data. `DEMO_LOGIN=false` on `arcedia-api` turns off the one-click sign-in
only; the demo password keeps working.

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
